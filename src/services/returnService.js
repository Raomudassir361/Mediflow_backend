import mongoose from "mongoose";
import { Return } from "../models/Return.js";
import { Order } from "../models/Order.js";
import { Batch } from "../models/Batch.js";
import { Counter } from "../models/Counter.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { roundMoney } from "../utils/roundMoney.js";
import { logActivity } from "./activityLogService.js";

async function nextReturnNumber(session) {
  const counter = await Counter.findOneAndUpdate(
    { key: "returnNo" },
    { $inc: { seq: 1 } },
    { new: true, upsert: true,
      ...(session ? { session } : {}) }
  );
  return `RET-${String(counter.seq).padStart(6, "0")}`;
}

export async function listReturns(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.search) filter.returnNo = { $regex: query.search, $options: "i" };
  const [data, total] = await Promise.all([
    Return.find(filter).populate("customer", "name").populate("medicine", "name sku").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Return.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getReturn(id) {
  const item = await Return.findById(id).populate("customer", "name phone").populate("medicine", "name sku").lean();
  if (!item) throw new ApiError(404, "Return not found");
  return item;
}

export async function addReturnHistory(item, status, note, actorId, session) {
  item.status = status;
  item.history.push({ status, at: new Date(), note, by: actorId });
  await item.save(session ? { session } : {});
}

export async function approveReturn(id, actorId) {
  const item = await Return.findById(id);
  if (!item) throw new ApiError(404, "Return not found");
  if (item.status !== "requested") throw new ApiError(409, "Only requested returns can be approved");
  await addReturnHistory(item, "approved", "Return approved", actorId);
  return item;
}

export async function rejectReturn(id, reason, actorId) {
  if (!reason) throw new ApiError(400, "Reject reason is required");
  const item = await Return.findById(id);
  if (!item) throw new ApiError(404, "Return not found");
  if (item.status !== "requested") throw new ApiError(409, "Only requested returns can be rejected");
  await addReturnHistory(item, "rejected", reason, actorId);
  return item;
}

export async function receiveReturn(id, actorId) {
  const item = await Return.findById(id);
  if (!item) throw new ApiError(404, "Return not found");
  if (item.status !== "approved") throw new ApiError(409, "Return must be approved before receiving");
  await addReturnHistory(item, "received", "Return received", actorId);
  return item;
}

export async function inspectReturn(id, disposition, batchId, note, actorId) {
  if (!["restock", "discard"].includes(disposition)) throw new ApiError(400, "Invalid return disposition");
  const item = await Return.findById(id);
  if (!item) throw new ApiError(404, "Return not found");
  if (item.status !== "received") throw new ApiError(409, "Return must be received before inspection");

  const session = await mongoose.startSession();
  const write = async (transactionSession) => {
    if (disposition === "restock") {
      if (!batchId) throw new ApiError(400, "Batch is required to restock");
      const batch = await Batch.findById(batchId);
      if (!batch) throw new ApiError(404, "Batch not found");
      if (batch.medicine.toString() !== item.medicine.toString()) {
        throw new ApiError(409, "Batch does not belong to the returned medicine");
      }
      if (batch.expiryDate <= new Date()) throw new ApiError(409, "Expired batches cannot be restocked");
      batch.remainingQty += item.qty;
      await batch.save(transactionSession ? { session: transactionSession } : {});
      await addReturnHistory(item, "restocked", note || "Returned items restocked", actorId, transactionSession);
    } else {
      await addReturnHistory(item, "discarded", note || "Returned items discarded", actorId, transactionSession);
    }
    await logActivity({
      action: `return_${item.status}`,
      module: "returns",
      description: `Inspected return ${item.returnNo}`,
      refModel: "Return",
      refId: item._id,
      actorRole: "super_admin",
      actorName: actorId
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
  return item;
}

export async function refundReturn(id, amount, actorId) {
  const item = await Return.findById(id);
  if (!item) throw new ApiError(404, "Return not found");
  if (!["restocked", "discarded"].includes(item.status)) {
    throw new ApiError(409, "Return must be inspected before refund");
  }
  const order = await Order.findById(item.order).lean();
  if (!order) throw new ApiError(404, "Order not found");
  const refundAmount = roundMoney(amount == null ? order.total : amount);
  if (refundAmount <= 0 || refundAmount > order.total) {
    throw new ApiError(409, "Refund amount is invalid");
  }
  await addReturnHistory(item, "refunded", `Refunded ${refundAmount}`, actorId);
  item.refundAmount = refundAmount;
  await item.save();
  return item;
}
