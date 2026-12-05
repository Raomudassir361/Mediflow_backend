import mongoose from "mongoose";

const returnSchema = new mongoose.Schema({
  returnNo: { type: String, required: true, unique: true, index: true },
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: "Medicine", required: true },
  qty: { type: Number, required: true, min: 1 },
  reason: { type: String, required: true },
  refundAmount: { type: Number, default: 0, min: 0 },
  status: {
    type: String,
    enum: ["requested", "approved", "rejected", "received", "inspected", "restocked", "discarded", "refunded"],
    default: "requested",
    index: true
  },
  history: [{
    status: { type: String, required: true },
    at: { type: Date, default: Date.now },
    note: String,
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }
  }]
}, { timestamps: true });

export const Return = mongoose.model("Return", returnSchema);
