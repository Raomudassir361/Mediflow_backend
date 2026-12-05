import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
  provider: String,
  providerRef: String,
  amount: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ["pending", "paid", "failed", "refunded"], required: true, index: true },
  verifiedAt: Date
}, { timestamps: true });

export const Payment = mongoose.model("Payment", paymentSchema);
