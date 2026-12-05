import mongoose from "mongoose";

const adjustmentSchema = new mongoose.Schema({
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: "Medicine", required: true, index: true },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: "Batch", required: true, index: true },
  type: { type: String, enum: ["increase", "decrease"], required: true },
  qty: { type: Number, required: true, min: 1 },
  reason: { type: String, required: true },
  notes: String,
  admin: { type: mongoose.Schema.Types.ObjectId, ref: "User" }
}, { timestamps: true });

export const Adjustment = mongoose.model("Adjustment", adjustmentSchema);
