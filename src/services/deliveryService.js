import argon2 from "argon2";
import mongoose from "mongoose";
import { DeliveryBoy } from "../models/DeliveryBoy.js";
import { Delivery } from "../models/Delivery.js";
import { Order } from "../models/Order.js";
import { User } from "../models/User.js";
import { OneTimeToken } from "../models/OneTimeToken.js";
import { Notification } from "../models/Notification.js";
import { ROLES } from "../constants/roles.js";
import { USER_STATUS } from "../constants/statuses.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { randomToken } from "../utils/hash.js";
import { issueOneTimeToken } from "./authService.js";
import { sendInvitationEmail } from "./emailService.js";
import { logActivity } from "./activityLogService.js";
import { createNotification } from "./notificationService.js";
import { commitSale } from "./stockService.js";

export async function listDeliveryBoys(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.availability) filter.availability = query.availability;
  if (query.search) {
    filter.$or = [
      { name: { $regex: query.search, $options: "i" } },
      { employeeId: { $regex: query.search, $options: "i" } },
      { email: { $regex: query.search, $options: "i" } }
    ];
  }
  const [data, total] = await Promise.all([
    DeliveryBoy.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    DeliveryBoy.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function createDeliveryBoy(input) {
  const existing = await User.findOne({ email: input.email.toLowerCase() }).lean();
  if (existing) throw new ApiError(409, "A record with this value already exists");
  const employeeCount = await DeliveryBoy.countDocuments();
  const employeeId = input.employeeId || `DEL-${String(employeeCount + 1).padStart(4, "0")}`;
  const passwordHash = await argon2.hash(`${randomToken(16)}Invite`, { type: argon2.argon2id });
  const user = await User.create({
    email: input.email,
    passwordHash,
    role: ROLES.DELIVERY,
    status: USER_STATUS.INVITED,
    emailVerified: false,
    name: input.name,
    phone: input.phone || null
  });
  const deliveryBoy = await DeliveryBoy.create({
    employeeId,
    name: input.name,
    phone: input.phone,
    email: input.email.toLowerCase(),
    availability: input.availability || "Available",
    status: "active",
    user: user._id
  });
  user.profileModel = "DeliveryBoy";
  user.profileId = deliveryBoy._id;
  await user.save();
  await issueOneTimeToken(user, "invite", 48 * 60 * 60 * 1000, sendInvitationEmail);
  await logActivity({
    action: "delivery_employee_invited",
    module: "delivery",
    description: `Created delivery employee ${deliveryBoy.name}`,
    refModel: "DeliveryBoy",
    refId: deliveryBoy._id,
    actorRole: "super_admin"
  });
  return deliveryBoy;
}

export async function updateDeliveryBoy(id, input) {
  const deliveryBoy = await DeliveryBoy.findByIdAndUpdate(id, input, { new: true, runValidators: true });
  if (!deliveryBoy) throw new ApiError(404, "Delivery employee not found");
  return deliveryBoy;
}

export async function setDeliveryBoyStatus(id, status) {
  const deliveryBoy = await DeliveryBoy.findById(id);
  if (!deliveryBoy) throw new ApiError(404, "Delivery employee not found");
  deliveryBoy.status = status;
  await deliveryBoy.save();
  if (deliveryBoy.user) {
    await User.updateOne({ _id: deliveryBoy.user }, {
      $set: { status: status === "active" ? "active" : "inactive" }
    });
  }
  return deliveryBoy;
}

export async function resendDeliveryInvitation(id) {
  const deliveryBoy = await DeliveryBoy.findById(id);
  if (!deliveryBoy?.user) throw new ApiError(404, "Delivery employee invitation not found");
  const user = await User.findById(deliveryBoy.user);
  if (!user) throw new ApiError(409, "Delivery employee invitation account no longer exists");
  await OneTimeToken.updateMany(
    { user: user._id, type: "invite", usedAt: null },
    { $set: { usedAt: new Date() } }
  );
  await issueOneTimeToken(user, "invite", 48 * 60 * 60 * 1000, sendInvitationEmail);
  return deliveryBoy;
}

export async function cancelDeliveryInvitation(id) {
  const deliveryBoy = await DeliveryBoy.findById(id);
  if (!deliveryBoy) throw new ApiError(404, "Delivery employee not found");
  if (deliveryBoy.user) {
    await OneTimeToken.updateMany(
      { user: deliveryBoy.user, type: "invite", usedAt: null },
      { $set: { usedAt: new Date() } }
    );
  }
  return deliveryBoy;
}

export async function assignDelivery(orderId, deliveryBoyId) {
  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, "Order not found");
  const deliveryBoy = await DeliveryBoy.findById(deliveryBoyId);
  if (!deliveryBoy || deliveryBoy.status !== "active") {
    throw new ApiError(404, "Active delivery employee not found");
  }
  if (!["confirmed", "preparing", "ready_for_pickup"].includes(order.status)) {
    throw new ApiError(409, "Order cannot be assigned in this status");
  }
  const session = await mongoose.startSession();
  const write = async (transactionSession) => {
    order.deliveryBoy = deliveryBoy._id;
    order.status = "ready_for_pickup";
    order.timeline.push({ status: "ready_for_pickup", at: new Date(), note: "Assigned for delivery" });
    await order.save(transactionSession ? { session: transactionSession } : {});
    await Delivery.findOneAndUpdate(
      { order: order._id },
      {
        order: order._id,
        deliveryBoy: deliveryBoy._id,
        assignedAt: new Date(),
        status: "assigned",
        lastUpdate: new Date()
      },
      { upsert: true, new: true, ...(transactionSession ? { session: transactionSession } : {}) }
    );
    await logActivity({
      action: "delivery_assigned",
      module: "delivery",
      description: `Assigned order ${order.orderNo} to ${deliveryBoy.name}`,
      refModel: "Delivery",
      refId: order._id,
      actorRole: "super_admin"
    }, transactionSession ? { session: transactionSession } : {});
    await createNotification({
      recipientType: "delivery",
      recipient: deliveryBoy._id,
      type: "delivery_assigned",
      title: "New delivery assigned",
      message: `Order ${order.orderNo} has been assigned to you`,
      link: `/delivery/deliveries/${order._id}`
    }, transactionSession ? { session: transactionSession } : {});
  };
  if (process.env.NODE_ENV === "test") {
    await write(null);
  } else {
    try {
      await session.withTransaction(() => write(session));
    } finally {
      await session.endSession();
    }
  }
  if (process.env.NODE_ENV === "test") await session.endSession();
  return order;
}

export async function reassignDelivery(deliveryId, deliveryBoyId) {
  const delivery = await Delivery.findById(deliveryId);
  if (!delivery) throw new ApiError(404, "Delivery not found");
  const deliveryBoy = await DeliveryBoy.findById(deliveryBoyId);
  if (!deliveryBoy || deliveryBoy.status !== "active") {
    throw new ApiError(404, "Active delivery employee not found");
  }
  delivery.deliveryBoy = deliveryBoy._id;
  delivery.assignedAt = new Date();
  delivery.status = "assigned";
  delivery.lastUpdate = new Date();
  await delivery.save();
  await Order.updateOne({ _id: delivery.order }, { $set: { deliveryBoy: deliveryBoy._id } });
  await createNotification({
    recipientType: "delivery",
    recipient: deliveryBoy._id,
    type: "delivery_reassigned",
    title: "Delivery reassigned",
    message: "A delivery has been reassigned to you",
    link: `/delivery/deliveries/${delivery.order}`
  });
  return delivery;
}

export async function listDeliveries(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.deliveryBoy) filter.deliveryBoy = query.deliveryBoy;
  const [data, total] = await Promise.all([
    Delivery.find(filter).populate("deliveryBoy", "name employeeId phone")
      .populate("order", "orderNo status paymentMethod total address customer")
      .sort({ lastUpdate: -1 }).skip(skip).limit(limit).lean(),
    Delivery.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function listUnassignedOrders(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {
    status: "ready_for_pickup",
    $or: [{ deliveryBoy: null }, { deliveryBoy: { $exists: false } }]
  };
  const [data, total] = await Promise.all([
    Order.find(filter).populate("customer", "name phone").sort({ createdAt: 1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getDelivery(id) {
  const delivery = await Delivery.findById(id)
    .populate("deliveryBoy", "name employeeId phone")
    .populate("order")
    .lean();
  if (!delivery) throw new ApiError(404, "Delivery not found");
  return delivery;
}

export async function getDeliveryHistory(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { status: { $in: ["delivered", "failed", "cancelled"] } };
  if (query.deliveryBoy) filter.deliveryBoy = query.deliveryBoy;
  if (query.from || query.to) {
    filter.lastUpdate = {};
    if (query.from) filter.lastUpdate.$gte = new Date(query.from);
    if (query.to) filter.lastUpdate.$lte = new Date(query.to);
  }
  const [data, total] = await Promise.all([
    Delivery.find(filter).populate("deliveryBoy", "name employeeId")
      .populate("order", "orderNo status total").sort({ lastUpdate: -1 }).skip(skip).limit(limit).lean(),
    Delivery.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getDeliveryDashboard(deliveryBoy) {
  const [assigned, pickedUp, deliveredToday, codToHandOver] = await Promise.all([
    Delivery.countDocuments({ deliveryBoy: deliveryBoy._id, status: "assigned" }),
    Delivery.countDocuments({ deliveryBoy: deliveryBoy._id, status: "picked_up" }),
    Delivery.countDocuments({
      deliveryBoy: deliveryBoy._id,
      status: "delivered",
      deliveredAt: { $gte: new Date(new Date().setUTCHours(0, 0, 0, 0)) }
    }),
    Delivery.aggregate([
      { $match: { deliveryBoy: deliveryBoy._id, status: { $in: ["assigned", "picked_up"] } } },
      { $lookup: { from: "orders", localField: "order", foreignField: "_id", as: "orderData" } },
      { $unwind: "$orderData" },
      { $match: { "orderData.paymentMethod": "cod", "orderData.paymentStatus": "pending" } },
      { $group: { _id: null, amount: { $sum: "$orderData.total" } } }
    ])
  ]);
  return {
    assigned,
    pickedUp,
    deliveredToday,
    codToHandOver: codToHandOver[0]?.amount || 0
  };
}

export async function listOwnDeliveries(deliveryBoy, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { deliveryBoy: deliveryBoy._id };
  if (query.status) filter.status = query.status;
  const [data, total] = await Promise.all([
    Delivery.find(filter)
      .populate({
        path: "order",
        populate: { path: "customer", select: "name phone" }
      })
      .sort({ lastUpdate: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Delivery.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getOwnDelivery(deliveryBoy, id) {
  const delivery = await Delivery.findOne({ _id: id, deliveryBoy: deliveryBoy._id })
    .populate({
      path: "order",
      populate: { path: "customer", select: "name phone addresses" }
    })
    .lean();
  if (!delivery) throw new ApiError(404, "Delivery not found");
  const order = delivery.order;
  return {
    ...delivery,
    orderSummary: {
      orderNo: order.orderNo,
      customerName: order.customer?.name,
      customerPhone: order.customer?.phone,
      address: order.address,
      items: order.items.map((item) => ({ name: item.name, qty: item.qty })),
      amountToCollect: order.paymentMethod === "cod" ? order.total : 0
    }
  };
}

export async function pickupOwnDelivery(deliveryBoy, id) {
  const delivery = await Delivery.findOne({ _id: id, deliveryBoy: deliveryBoy._id });
  if (!delivery) throw new ApiError(404, "Delivery not found");
  if (delivery.status !== "assigned") throw new ApiError(409, "Delivery cannot be picked up in this status");
  delivery.status = "picked_up";
  delivery.pickedUpAt = new Date();
  delivery.lastUpdate = new Date();
  await delivery.save();
  await Order.updateOne({ _id: delivery.order }, {
    $set: { status: "out_for_delivery" },
    $push: { timeline: { status: "out_for_delivery", at: new Date(), note: "Picked up by delivery employee" } }
  });
  await logActivity({
    action: "delivery_picked_up",
    module: "delivery",
    description: "Delivery marked picked up",
    refModel: "Delivery",
    refId: delivery._id,
    actorRole: "delivery"
  });
  return delivery;
}

export async function deliverOwnDelivery(deliveryBoy, id, collectedAmount) {
  const delivery = await Delivery.findOne({ _id: id, deliveryBoy: deliveryBoy._id });
  if (!delivery) throw new ApiError(404, "Delivery not found");
  if (delivery.status !== "picked_up") throw new ApiError(409, "Delivery must be picked up before delivery");
  const order = await Order.findById(delivery.order);
  if (!order) throw new ApiError(404, "Order not found");
  if (order.status !== "out_for_delivery" && order.status !== "ready_for_pickup") {
    throw new ApiError(409, "Order cannot be delivered in this status");
  }

  if (order.paymentMethod === "cod") {
    if (collectedAmount == null || collectedAmount < order.total) {
      throw new ApiError(400, "Collected COD amount must cover the order total");
    }
  }

  const session = await mongoose.startSession();
  const write = async (transactionSession) => {
    for (const item of order.items) {
      await commitSale(item.allocations || [], transactionSession);
    }
    if (order.paymentMethod === "cod") {
      order.paymentStatus = "paid";
      order.codCollectedAmount = collectedAmount;
    }
    order.status = "delivered";
    order.timeline.push({ status: "delivered", at: new Date(), note: "Delivered by delivery employee" });
    await order.save(transactionSession ? { session: transactionSession } : {});
    delivery.status = "delivered";
    delivery.deliveredAt = new Date();
    delivery.lastUpdate = new Date();
    await delivery.save(transactionSession ? { session: transactionSession } : {});
    await logActivity({
      action: "delivery_delivered",
      module: "delivery",
      description: `Delivered order ${order.orderNo}`,
      refModel: "Delivery",
      refId: delivery._id,
      actorRole: "delivery"
    }, transactionSession ? { session: transactionSession } : {});
  };
  if (process.env.NODE_ENV === "test") {
    await write(null);
  } else {
    try {
      await session.withTransaction(() => write(session));
    } finally {
      await session.endSession();
    }
  }
  if (process.env.NODE_ENV === "test") await session.endSession();
  return delivery;
}

export async function failOwnDelivery(deliveryBoy, id, reason) {
  if (!reason) throw new ApiError(400, "Failure reason is required");
  const delivery = await Delivery.findOne({ _id: id, deliveryBoy: deliveryBoy._id });
  if (!delivery) throw new ApiError(404, "Delivery not found");
  if (!["assigned", "picked_up"].includes(delivery.status)) {
    throw new ApiError(409, "Delivery cannot be failed in this status");
  }
  const order = await Order.findById(delivery.order);
  if (!order) throw new ApiError(404, "Order not found");

  delivery.status = "failed";
  delivery.failureReason = reason;
  delivery.lastUpdate = new Date();
  await delivery.save();
  order.status = "ready_for_pickup";
  order.deliveryBoy = null;
  order.timeline.push({ status: "ready_for_pickup", at: new Date(), note: `Delivery failed: ${reason}` });
  await order.save();
  await logActivity({
    action: "delivery_failed",
    module: "delivery",
    description: `Delivery failed: ${reason}`,
    refModel: "Delivery",
    refId: delivery._id,
    actorRole: "delivery"
  });
  const admin = await User.findOne({ role: ROLES.SUPER_ADMIN }).lean();
  if (admin) {
    await createNotification({
      recipientType: "admin",
      recipient: admin._id,
      type: "delivery_failed",
      title: "Delivery failed",
      message: `A delivery failed: ${reason}`,
      link: "/admin/deliveries/unassigned"
    });
  }
  return delivery;
}

export async function getOwnDeliveryHistory(deliveryBoy, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {
    deliveryBoy: deliveryBoy._id,
    status: { $in: ["delivered", "failed", "cancelled"] }
  };
  if (query.from || query.to) {
    filter.lastUpdate = {};
    if (query.from) filter.lastUpdate.$gte = new Date(query.from);
    if (query.to) filter.lastUpdate.$lte = new Date(query.to);
  }
  const [data, total] = await Promise.all([
    Delivery.find(filter).populate("order", "orderNo status total").sort({ lastUpdate: -1 }).skip(skip).limit(limit).lean(),
    Delivery.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getOwnProfile(deliveryBoy) {
  return DeliveryBoy.findById(deliveryBoy._id).lean();
}

export async function updateOwnProfile(deliveryBoy, input) {
  const profile = await DeliveryBoy.findById(deliveryBoy._id);
  if (!profile) throw new ApiError(404, "Delivery profile not found");
  if (input.phone !== undefined) profile.phone = input.phone;
  if (input.availability !== undefined) profile.availability = input.availability;
  await profile.save();
  return profile;
}

export async function listOwnNotifications(deliveryBoy, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { recipientType: "delivery", recipient: deliveryBoy._id };
  if (query.read === "true") filter.read = true;
  if (query.read === "false") filter.read = false;
  const [data, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function markOwnNotificationRead(deliveryBoy, id) {
  const notification = await Notification.findOneAndUpdate(
    { _id: id, recipientType: "delivery", recipient: deliveryBoy._id },
    { $set: { read: true } },
    { new: true }
  );
  if (!notification) throw new ApiError(404, "Notification not found");
  return notification;
}

export async function markAllOwnNotificationsRead(deliveryBoy) {
  const result = await Notification.updateMany(
    { recipientType: "delivery", recipient: deliveryBoy._id, read: false },
    { $set: { read: true } }
  );
  return { modified: result.modifiedCount };
}
