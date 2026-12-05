import crypto from "node:crypto";
import { env } from "../config/env.js";
import { Settings } from "../models/Settings.js";
import { Order } from "../models/Order.js";
import { Payment } from "../models/Payment.js";
import { ApiError } from "../utils/ApiError.js";

export async function createPaymentSession(customer, orderId) {
  const settings = await Settings.findOne({ section: "payment" }).lean();
  if (settings?.values?.onlineEnabled !== true) throw new ApiError(409, "Online payment is not enabled");
  const order = await Order.findOne({ _id: orderId, customer: customer._id, paymentMethod: "online" }).lean();
  if (!order) throw new ApiError(404, "Online payment order not found");
  if (order.paymentStatus === "paid") throw new ApiError(409, "Order is already paid");
  const reference = `mf_${order.orderNo}_${Date.now()}`;
  await Payment.create({
    order: order._id,
    provider: settings.values.provider || "configured",
    providerRef: reference,
    amount: order.total,
    status: "pending"
  });
  return {
    enabled: true,
    orderId: order._id,
    amount: order.total,
    providerReference: reference
  };
}

export function verifyPaymentSignature(rawBody, signature) {
  if (!env.PAYMENT_WEBHOOK_SECRET) return false;
  const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody || "");
  const expected = crypto.createHmac("sha256", env.PAYMENT_WEBHOOK_SECRET)
    .update(payload)
    .digest("hex");
  if (!signature || signature.length !== expected.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(expected, "utf8"),
    Buffer.from(signature, "utf8")
  );
}

export async function handlePaymentWebhook(body) {
  const settings = await Settings.findOne({ section: "payment" }).lean();
  if (settings?.values?.onlineEnabled !== true) throw new ApiError(409, "Online payment is disabled");
  const payment = await Payment.findOne({ providerRef: body.providerRef });
  if (!payment) throw new ApiError(404, "Payment not found");
  if (!["paid", "failed", "refunded"].includes(body.status)) throw new ApiError(400, "Invalid payment status");
  payment.status = body.status;
  if (body.status === "paid") payment.verifiedAt = new Date();
  await payment.save();
  await Order.updateOne({ _id: payment.order }, {
    $set: { paymentStatus: body.status }
  });
  return payment;
}
