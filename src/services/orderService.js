import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import { Payment } from "../models/Payment.js";
import { Medicine } from "../models/Medicine.js";
import { Counter } from "../models/Counter.js";
import { Customer } from "../models/Customer.js";
import { User } from "../models/User.js";
import { DeliveryBoy } from "../models/DeliveryBoy.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { roundMoney } from "../utils/roundMoney.js";
import { ORDER_TRANSITIONS } from "../constants/transitions.js";
import { allocateFefo, reserve, release, commitSale } from "./stockService.js";
import { logActivity } from "./activityLogService.js";

async function nextNumber(key, prefix) {
  const counter = await Counter.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `${prefix}-${String(counter.seq).padStart(6, "0")}`;
}

export async function listOrders(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
  if (query.search) filter.orderNo = { $regex: query.search, $options: "i" };
  const [data, total] = await Promise.all([
    Order.find(filter).populate("customer", "name phone").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter)
  ]);
  const sanitized = data.map((order) => ({
    ...order,
    prescription: order.prescription
      ? { ...order.prescription, files: [] }
      : order.prescription
  }));
  return { data: sanitized, meta: { page, limit, total } };
}

export async function getOrder(id) {
  const order = await Order.findById(id).populate("customer", "name phone status").lean();
  if (!order) throw new ApiError(404, "Order not found");
  return order;
}

export async function confirmOrder(id, adminId) {
  const order = await Order.findById(id);
  if (!order) throw new ApiError(404, "Order not found");
  if (!["new", "under_review"].includes(order.status)) throw new ApiError(409, "Invalid order status transition");
  if (order.prescription.required && order.prescription.status !== "approved") {
    throw new ApiError(409, "Prescription must be approved before confirmation");
  }
  const session = await mongoose.startSession();
  const write = async (transactionSession) => {
    for (const item of order.items) {
      if (!item.allocations?.length) {
        item.allocations = await allocateFefo(item.medicine, item.qty);
        await reserve(item.allocations, transactionSession);
      }
    }
    order.status = "confirmed";
    order.timeline.push({ status: "confirmed", at: new Date(), note: "Order confirmed by admin" });
    await order.save(transactionSession ? { session: transactionSession } : {});
    await logActivity({
      action: "order_confirmed",
      module: "orders",
      description: `Confirmed order ${order.orderNo}`,
      refModel: "Order",
      refId: order._id,
      actorRole: "super_admin",
      actorName: adminId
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
  if (process.env.NODE_ENV === "test") {
    await session.endSession();
  }
  return order;
}

export async function rejectOrder(id, reason, adminId) {
  if (!reason) throw new ApiError(400, "Reject reason is required");
  const order = await Order.findById(id);
  if (!order) throw new ApiError(404, "Order not found");
  if (!["new", "under_review"].includes(order.status)) throw new ApiError(409, "Invalid order status transition");
  await releaseOrderReservations(order);
  order.status = "cancelled";
  order.rejectReason = reason;
  order.timeline.push({ status: "cancelled", at: new Date(), note: reason });
  await order.save();
  await logActivity({
    action: "order_rejected",
    module: "orders",
    description: `Rejected order ${order.orderNo}`,
    refModel: "Order",
    refId: order._id,
    actorRole: "super_admin",
    actorName: adminId
  });
  return order;
}

async function releaseOrderReservations(order) {
  for (const item of order.items) {
    if (item.allocations?.length) await release(item.allocations);
  }
}

export async function reviewPrescription(id, status, note, adminId) {
  if (!["approved", "rejected"].includes(status)) throw new ApiError(400, "Invalid prescription status");
  const order = await Order.findById(id);
  if (!order) throw new ApiError(404, "Order not found");
  if (!order.prescription.required) throw new ApiError(409, "Order does not require a prescription");
  order.prescription.status = status;
  order.prescription.note = note;
  order.prescription.reviewedBy = adminId;
  if (status === "rejected") {
    order.status = "cancelled";
    order.rejectReason = note || "Prescription rejected";
  }
  await order.save();
  return order;
}

export async function updateOrderStatus(id, status, note) {
  const order = await Order.findById(id);
  if (!order) throw new ApiError(404, "Order not found");
  if (!ORDER_TRANSITIONS[order.status]?.includes(status)) {
    throw new ApiError(409, "Invalid order status transition");
  }
  if (status === "cancelled") await releaseOrderReservations(order);
  if (status === "delivered") {
    for (const item of order.items) await commitSale(item.allocations || []);
    order.paymentStatus = order.paymentMethod === "cash" ? "paid" : order.paymentStatus;
  }
  order.status = status;
  order.timeline.push({ status, at: new Date(), note });
  await order.save();
  await logActivity({
    action: `order_${status}`,
    module: "orders",
    description: `Changed order ${order.orderNo} to ${status}`,
    refModel: "Order",
    refId: order._id,
    actorRole: "super_admin"
  });
  return order;
}

export async function cancelOrder(id, reason) {
  const order = await Order.findById(id);
  if (!order) throw new ApiError(404, "Order not found");
  if (!["new", "under_review", "confirmed", "preparing", "ready_for_pickup"].includes(order.status)) {
    throw new ApiError(409, "Order cannot be cancelled in this status");
  }
  await releaseOrderReservations(order);
  order.status = "cancelled";
  order.timeline.push({ status: "cancelled", at: new Date(), note: reason || "Cancelled" });
  await order.save();
  return order;
}

export async function posSale(input) {
  if (!input.items?.length) throw new ApiError(400, "At least one item is required");
  const session = await mongoose.startSession();
  let order;
  const write = async (transactionSession) => {
    let subtotal = 0;
    const items = [];
    for (const line of input.items) {
      const medicine = await Medicine.findById(line.medicine);
      if (!medicine || medicine.status !== "active" || medicine.archivedAt) throw new ApiError(404, "Medicine not found");
      if (medicine.prescriptionRequired && !input.prescriptionConfirmed) {
        throw new ApiError(409, "Prescription confirmation is required for this medicine");
      }
      const allocations = await allocateFefo(medicine._id, line.qty);
      await reserve(allocations, transactionSession);
      await commitSale(allocations, transactionSession);
      const linePrice = roundMoney(medicine.sellingPrice * line.qty);
      subtotal += linePrice;
      items.push({
        medicine: medicine._id,
        name: medicine.name,
        qty: line.qty,
        price: roundMoney(medicine.sellingPrice),
        allocations
      });
    }
    const discount = roundMoney(input.discount || 0);
    if (discount > subtotal) throw new ApiError(409, "Discount cannot exceed subtotal");
    const total = roundMoney(subtotal - discount);
    order = await Order.create([{
      orderNo: await nextNumber("orderNo", "ORD"),
      source: "pos",
      status: "delivered",
      paymentMethod: input.paymentMethod,
      paymentStatus: "paid",
      subtotal: roundMoney(subtotal),
      discount,
      deliveryCharge: 0,
      total,
      items,
      prescription: {
        required: input.items.some((line) => line.prescriptionRequired),
        status: input.prescriptionConfirmed ? "approved" : "not_required"
      },
      timeline: [{ status: "delivered", at: new Date(), note: "POS sale" }]
    }], transactionSession ? { session: transactionSession } : {});
    order = order[0];
  };
  try {
    await session.withTransaction(() => write(session));
  } catch (error) {
    if (process.env.NODE_ENV !== "test") throw error;
    await write(null);
  } finally {
    await session.endSession();
  }
  await Payment.create({
    order: order._id,
    provider: "pos",
    amount: order.total,
    status: "paid",
    verifiedAt: new Date()
  });
  return order;
}

export async function getInvoice(id) {
  const order = await getOrder(id);
  return {
    orderNo: order.orderNo,
    date: order.createdAt,
    source: order.source,
    customer: order.customer,
    items: order.items,
    subtotal: order.subtotal,
    discount: order.discount,
    deliveryCharge: order.deliveryCharge,
    total: order.total,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus
  };
}

export async function assignDeliveryBoy(id, deliveryBoyId) {
  const order = await Order.findById(id);
  if (!order) throw new ApiError(404, "Order not found");
  const deliveryBoy = await DeliveryBoy.findById(deliveryBoyId);
  if (!deliveryBoy || deliveryBoy.status !== "active") {
    throw new ApiError(404, "Delivery employee not found");
  }
  if (!["confirmed", "preparing", "ready_for_pickup"].includes(order.status)) {
    throw new ApiError(409, "Order cannot be assigned in this status");
  }
  order.deliveryBoy = deliveryBoy._id;
  await order.save();
  return order;
}

export async function listCustomers(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.search) filter.name = { $regex: query.search, $options: "i" };
  const [data, total] = await Promise.all([
    Customer.find(filter).populate("user", "email emailVerified lastLoginAt").sort({ name: 1 }).skip(skip).limit(limit).lean(),
    Customer.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getCustomer(id) {
  const customer = await Customer.findById(id).populate("user", "email emailVerified status").lean();
  if (!customer) throw new ApiError(404, "Customer not found");
  const orders = await Order.find({ customer: id }).sort({ createdAt: -1 }).lean();
  return { customer, orders, addresses: customer.addresses };
}

export async function setCustomerStatus(id, status) {
  if (!["active", "inactive"].includes(status)) throw new ApiError(400, "Invalid customer status");
  const customer = await Customer.findById(id);
  if (!customer) throw new ApiError(404, "Customer not found");
  customer.status = status;
  await customer.save();
  await User.updateOne({ _id: customer.user }, {
    $set: { status: status === "active" ? "active" : "inactive" }
  });
  return customer;
}
