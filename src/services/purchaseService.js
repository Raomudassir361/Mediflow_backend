import mongoose from "mongoose";
import { PurchaseOrder } from "../models/PurchaseOrder.js";
import { Supplier } from "../models/Supplier.js";
import { Medicine } from "../models/Medicine.js";
import { Batch } from "../models/Batch.js";
import { LedgerEntry } from "../models/LedgerEntry.js";
import { SupplierPayment } from "../models/SupplierPayment.js";
import { Counter } from "../models/Counter.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { roundMoney } from "../utils/roundMoney.js";
import { logActivity } from "./activityLogService.js";
import { createNotification } from "./notificationService.js";
import { getSupplier } from "./supplierService.js";

async function nextPoNumber(session) {
  const counter = await Counter.findOneAndUpdate(
    { key: "poNo" },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, ...(session ? { session } : {}) }
  );
  return `PO-${String(counter.seq).padStart(6, "0")}`;
}

export async function listPurchaseOrders(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.supplier) filter.supplier = query.supplier;
  if (query.search) filter.poNo = { $regex: query.search, $options: "i" };
  const [data, total] = await Promise.all([
    PurchaseOrder.find(filter).populate("supplier", "name companyName").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    PurchaseOrder.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function createPurchaseOrder(input) {
  await getSupplier(input.supplier);
  if (!input.items?.length) throw new ApiError(400, "At least one purchase item is required");
  for (const item of input.items) {
    if (!await Medicine.exists({ _id: item.medicine, archivedAt: null })) {
      throw new ApiError(404, "Medicine not found");
    }
  }
  const medicines = await Medicine.find({ _id: { $in: input.items.map((item) => item.medicine) } })
    .select("name")
    .lean();
  const medicineNames = new Map(medicines.map((medicine) => [medicine._id.toString(), medicine.name]));
  const items = input.items.map((item) => ({
    medicine: item.medicine,
    medicineName: medicineNames.get(item.medicine.toString()),
    qty: item.qty,
    cost: roundMoney(item.cost),
    receivedQty: 0,
    damagedQty: 0
  }));
  const totalAmount = roundMoney(items.reduce((total, item) => total + item.qty * item.cost, 0));
  const poNo = await nextPoNumber();
  const order = await PurchaseOrder.create({
    poNo,
    supplier: input.supplier,
    expectedDate: input.expectedDate,
    notes: input.notes,
    totalAmount,
    items,
    status: "draft",
    paymentStatus: "pending"
  });
  return order;
}

export async function getPurchaseOrder(id) {
  const order = await PurchaseOrder.findById(id)
    .populate("supplier", "name companyName email")
    .populate("items.medicine", "name sku")
    .lean();
  if (!order) throw new ApiError(404, "Purchase order not found");
  return order;
}

export async function updatePurchaseOrder(id, input) {
  const order = await PurchaseOrder.findById(id);
  if (!order) throw new ApiError(404, "Purchase order not found");
  if (order.status !== "draft") throw new ApiError(409, "Only draft purchase orders can be updated");
  if (input.items) {
    const medicines = await Medicine.find({ _id: { $in: input.items.map((item) => item.medicine) } })
      .select("name")
      .lean();
    const medicineNames = new Map(medicines.map((medicine) => [medicine._id.toString(), medicine.name]));
    order.items = input.items.map((item) => ({
      medicine: item.medicine,
      medicineName: medicineNames.get(item.medicine.toString()),
      qty: item.qty,
      cost: roundMoney(item.cost),
      receivedQty: 0,
      damagedQty: 0
    }));
    order.totalAmount = roundMoney(order.items.reduce((total, item) => total + item.qty * item.cost, 0));
  }
  if (input.expectedDate) order.expectedDate = input.expectedDate;
  if (input.notes !== undefined) order.notes = input.notes;
  await order.save();
  return order;
}

export async function setPurchaseStatus(id, status, reason) {
  const order = await PurchaseOrder.findById(id);
  if (!order) throw new ApiError(404, "Purchase order not found");
  const allowed = status === "sent" ? order.status === "draft"
    : status === "cancelled" ? ["draft", "sent", "accepted"].includes(order.status)
    : false;
  if (!allowed) throw new ApiError(409, "Invalid purchase order status transition");
  order.status = status;
  if (status === "cancelled" && reason) order.rejectReason = reason;
  await order.save();
  await logActivity({
    action: `purchase_order_${status}`,
    module: "purchasing",
    description: `Purchase order ${order.poNo} changed to ${status}`,
    refModel: "PurchaseOrder",
    refId: order._id,
    actorRole: "super_admin"
  });
  if (status === "sent" || status === "cancelled") {
    const isCancelled = status === "cancelled";
    await createNotification({
      recipientType: "supplier",
      recipient: order.supplier,
      type: isCancelled ? "po_cancelled" : "new_po",
      title: isCancelled ? "Purchase order cancelled" : "New purchase order",
      message: isCancelled
        ? `Purchase order ${order.poNo} was cancelled`
        : `Purchase order ${order.poNo} is ready for your review`,
      link: `/supplier/purchase-orders/${order._id}`
    });
  }
  return order;
}

export async function receivePurchaseOrder(id, input) {
  const order = await PurchaseOrder.findById(id).populate("supplier");
  if (!order) throw new ApiError(404, "Purchase order not found");
  if (!["sent", "accepted", "partially_received"].includes(order.status)) {
    throw new ApiError(409, "Purchase order cannot be received in its current status");
  }

  const receiptLines = input.lines.map((line) => {
    const poItem = order.items.find((item) => item.medicine.toString() === line.medicine);
    if (!poItem) throw new ApiError(400, `Medicine ${line.medicine} is not on this purchase order`);
    const alreadyHandled = poItem.receivedQty + poItem.damagedQty;
    if (line.receivedQty > poItem.qty - alreadyHandled) {
      throw new ApiError(409, "Received quantities exceed the purchase order quantity");
    }
    if (line.damagedQty > line.receivedQty) {
      throw new ApiError(409, "Damaged quantity cannot exceed received quantity");
    }
    if (new Date(line.expiryDate) <= new Date()) {
      throw new ApiError(409, "Received batch expiry date must be in the future");
    }
    return line;
  });

  const session = await mongoose.startSession();
  const write = async (transactionSession) => {
    const receipt = {
      date: input.date || new Date(),
      notes: input.notes,
      lines: receiptLines
    };
    order.receipts.push(receipt);

    for (const line of receiptLines) {
      const poItem = order.items.find((item) => item.medicine.toString() === line.medicine);
      poItem.receivedQty += line.receivedQty - line.damagedQty;
      poItem.damagedQty += line.damagedQty;
      const verifiedQty = line.receivedQty - line.damagedQty;
      if (verifiedQty > 0) {
        await Batch.create([{
          batchNo: line.batchNo,
          medicine: line.medicine,
          supplier: order.supplier._id,
          purchaseOrder: order._id,
          purchaseDate: receipt.date,
          expiryDate: line.expiryDate,
          receivedQty: verifiedQty,
          remainingQty: verifiedQty,
          reservedQty: 0,
          purchaseCost: poItem.cost
        }], transactionSession ? { session: transactionSession } : {});
      }
    }

    const allFullyReceived = order.items.every((item) =>
      item.receivedQty + item.damagedQty >= item.qty
    );
    const hasReceived = order.items.some((item) => item.receivedQty + item.damagedQty > 0);
    order.status = allFullyReceived ? "fully_received"
      : hasReceived ? "partially_received"
      : order.status;
    await order.save(transactionSession ? { session: transactionSession } : {});

    await LedgerEntry.create([{
      supplier: order.supplier._id,
      type: "purchase",
      debit: roundMoney(receiptLines.reduce((total, line) => {
        const poItem = order.items.find((item) => item.medicine.toString() === line.medicine);
        return total + (line.receivedQty - line.damagedQty) * poItem.cost;
      }, 0)),
      refModel: "PurchaseOrder",
      refId: order._id,
      date: receipt.date,
      note: `Receipt for ${order.poNo}`
    }], transactionSession ? { session: transactionSession } : {});

    await logActivity({
      action: "purchase_received",
      module: "purchasing",
      description: `Recorded receipt against ${order.poNo}`,
      refModel: "PurchaseOrder",
      refId: order._id,
      actorRole: "super_admin"
    }, transactionSession ? { session: transactionSession } : {});
    await createNotification({
      recipientType: "supplier",
      recipient: order.supplier._id,
      type: order.status === "fully_received" ? "po_fully_received" : "po_partially_received",
      title: "Purchase order receipt updated",
      message: `${order.poNo} is now ${order.status.replaceAll("_", " ")}`,
      link: `/supplier/purchase-orders/${order._id}`
    }, transactionSession ? { session: transactionSession } : {});
  };

  try {
    await session.withTransaction(() => write(session));
  } catch (error) {
    if (process.env.NODE_ENV !== "test") throw error;
    await write(null);
  } finally {
    await session.endSession();
  }
  return order;
}

export async function listSupplierPayments(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.supplier) filter.supplier = query.supplier;
  if (query.purchaseOrder) filter.purchaseOrder = query.purchaseOrder;
  const [data, total] = await Promise.all([
    SupplierPayment.find(filter).populate("supplier", "name companyName").sort({ date: -1 }).skip(skip).limit(limit).lean(),
    SupplierPayment.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function recordSupplierPayment(input) {
  const supplier = await getSupplier(input.supplier);
  let purchaseOrder;
  if (input.purchaseOrder) {
    purchaseOrder = await PurchaseOrder.findOne({ _id: input.purchaseOrder, supplier: input.supplier });
    if (!purchaseOrder) throw new ApiError(404, "Purchase order not found for this supplier");
  }
  const payment = await SupplierPayment.create({
    supplier: input.supplier,
    purchaseOrder: input.purchaseOrder,
    amount: roundMoney(input.amount),
    method: input.method,
    date: input.date || new Date(),
    reference: input.reference,
    status: "recorded"
  });

  await LedgerEntry.create({
    supplier: input.supplier,
    type: "payment",
    credit: payment.amount,
    refModel: "SupplierPayment",
    refId: payment._id,
    date: payment.date,
    note: input.reference || "Supplier payment"
  });
  await logActivity({
    action: "supplier_payment_recorded",
    module: "supplier_payments",
    description: `Recorded supplier payment of ${payment.amount}`,
    refModel: "SupplierPayment",
    refId: payment._id,
    actorRole: "super_admin"
  });
  await createNotification({
    recipientType: "supplier",
    recipient: supplier._id,
    type: "payment_recorded",
    title: "Payment recorded",
    message: `A payment of PKR ${payment.amount.toFixed(2)} has been recorded${purchaseOrder ? ` for ${purchaseOrder.poNo}` : ""}`,
    link: "/supplier/payments"
  });
  if (purchaseOrder) {
    const payments = await SupplierPayment.aggregate([
      { $match: { purchaseOrder: purchaseOrder._id, status: "recorded" } },
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ]);
    const paid = roundMoney(payments[0]?.total || 0);
    purchaseOrder.paymentStatus = paid <= 0 ? "pending"
      : paid >= purchaseOrder.totalAmount ? "paid"
      : "partially_paid";
    await purchaseOrder.save();
  }
  return payment;
}
