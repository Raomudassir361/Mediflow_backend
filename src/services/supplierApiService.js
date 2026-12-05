import { PurchaseOrder } from "../models/PurchaseOrder.js";
import { LedgerEntry } from "../models/LedgerEntry.js";
import { SupplierPayment } from "../models/SupplierPayment.js";
import { Supplier } from "../models/Supplier.js";
import { Notification } from "../models/Notification.js";
import { ActivityLog } from "../models/ActivityLog.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { logActivity } from "./activityLogService.js";
import { notifyAdmin } from "./notificationService.js";

async function notifyAdminOfPurchaseOrderUpdate(order, type, title, message) {
  await notifyAdmin({
    type,
    title,
    message,
    link: `/admin/purchase-orders/${order._id}`
  });
}

export async function getDashboard(supplier) {
  const [openOrders, awaitingResponse, outstandingLedger, recentActivity] = await Promise.all([
    PurchaseOrder.countDocuments({
      supplier: supplier._id,
      status: { $in: ["sent", "accepted", "partially_received"] }
    }),
    PurchaseOrder.countDocuments({ supplier: supplier._id, status: "sent" }),
    LedgerEntry.aggregate([
      { $match: { supplier: supplier._id } },
      { $group: { _id: null, debit: { $sum: "$debit" }, credit: { $sum: "$credit" } } }
    ]),
    ActivityLog.find({ refModel: "PurchaseOrder" }).sort({ createdAt: -1 }).limit(10).lean()
  ]);
  const ledger = outstandingLedger[0] || { debit: 0, credit: 0 };
  return {
    openPurchaseOrders: openOrders,
    ordersAwaitingResponse: awaitingResponse,
    outstandingBalance: ledger.debit - ledger.credit,
    recentActivity
  };
}

export async function listOwnPurchaseOrders(supplier, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { supplier: supplier._id };
  if (query.status) filter.status = query.status;
  if (query.search) filter.poNo = { $regex: query.search, $options: "i" };
  const [data, total] = await Promise.all([
    PurchaseOrder.find(filter).populate("items.medicine", "name sku").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    PurchaseOrder.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getOwnPurchaseOrder(supplier, id) {
  const order = await PurchaseOrder.findOne({ _id: id, supplier: supplier._id })
    .populate("items.medicine", "name sku")
    .lean();
  if (!order) throw new ApiError(404, "Purchase order not found");
  return order;
}

export async function acceptPurchaseOrder(supplier, id) {
  const order = await PurchaseOrder.findOne({ _id: id, supplier: supplier._id });
  if (!order) throw new ApiError(404, "Purchase order not found");
  if (order.status !== "sent") throw new ApiError(409, "Purchase order cannot be accepted in this status");
  order.status = "accepted";
  await order.save();
  await logActivity({
    action: "purchase_order_accepted",
    module: "purchasing",
    description: `Supplier accepted ${order.poNo}`,
    refModel: "PurchaseOrder",
    refId: order._id,
    actorRole: "supplier"
  });
  await notifyAdminOfPurchaseOrderUpdate(
    order,
    "purchase_order_accepted",
    "Purchase order accepted",
    `${order.poNo} was accepted by the supplier`
  );
  return order;
}

export async function rejectPurchaseOrder(supplier, id, reason) {
  if (!reason) throw new ApiError(400, "Reject reason is required");
  const order = await PurchaseOrder.findOne({ _id: id, supplier: supplier._id });
  if (!order) throw new ApiError(404, "Purchase order not found");
  if (order.status !== "sent") throw new ApiError(409, "Purchase order cannot be rejected in this status");
  order.status = "rejected";
  order.rejectReason = reason;
  await order.save();
  await logActivity({
    action: "purchase_order_rejected",
    module: "purchasing",
    description: `Supplier rejected ${order.poNo}: ${reason}`,
    refModel: "PurchaseOrder",
    refId: order._id,
    actorRole: "supplier"
  });
  await notifyAdminOfPurchaseOrderUpdate(
    order,
    "purchase_order_rejected",
    "Purchase order rejected",
    `${order.poNo} was rejected by the supplier`
  );
  return order;
}

export async function dispatchPurchaseOrder(supplier, id, input) {
  const order = await PurchaseOrder.findOne({ _id: id, supplier: supplier._id });
  if (!order) throw new ApiError(404, "Purchase order not found");
  if (!["accepted", "partially_received"].includes(order.status)) {
    throw new ApiError(409, "Purchase order cannot be dispatched in this status");
  }
  order.dispatchNote = input.dispatchNote;
  order.expectedDate = input.expectedDeliveryDate ? new Date(input.expectedDeliveryDate) : order.expectedDate;
  await order.save();
  await logActivity({
    action: "purchase_order_dispatched",
    module: "purchasing",
    description: `Supplier dispatched ${order.poNo}`,
    refModel: "PurchaseOrder",
    refId: order._id,
    actorRole: "supplier"
  });
  await notifyAdminOfPurchaseOrderUpdate(
    order,
    "purchase_order_dispatched",
    "Purchase order dispatched",
    `${order.poNo} was dispatched by the supplier`
  );
  return order;
}

export async function getOwnLedger(supplier, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { supplier: supplier._id };
  if (query.from || query.to) {
    filter.date = {};
    if (query.from) filter.date.$gte = new Date(query.from);
    if (query.to) filter.date.$lte = new Date(query.to);
  }
  const [data, total] = await Promise.all([
    LedgerEntry.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    LedgerEntry.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function listOwnPayments(supplier, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { supplier: supplier._id };
  const [data, total] = await Promise.all([
    SupplierPayment.find(filter).populate("purchaseOrder", "poNo totalAmount").sort({ date: -1 }).skip(skip).limit(limit).lean(),
    SupplierPayment.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getOwnProfile(supplier) {
  return Supplier.findById(supplier._id).lean();
}

export async function updateOwnProfile(supplier, input) {
  const profile = await Supplier.findById(supplier._id);
  if (!profile) throw new ApiError(404, "Supplier profile not found");
  for (const field of ["companyName", "contactPerson", "phone", "address"]) {
    if (input[field] !== undefined) profile[field] = input[field];
  }
  await profile.save();
  return profile;
}

export async function listOwnNotifications(supplier, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { recipientType: "supplier", recipient: supplier._id };
  if (query.read === "true") filter.read = true;
  if (query.read === "false") filter.read = false;
  const [data, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function markOwnNotificationRead(supplier, id) {
  const notification = await Notification.findOneAndUpdate(
    { _id: id, recipientType: "supplier", recipient: supplier._id },
    { $set: { read: true } },
    { new: true }
  );
  if (!notification) throw new ApiError(404, "Notification not found");
  return notification;
}

export async function markAllOwnNotificationsRead(supplier) {
  const result = await Notification.updateMany(
    { recipientType: "supplier", recipient: supplier._id, read: false },
    { $set: { read: true } }
  );
  return { modified: result.modifiedCount };
}
