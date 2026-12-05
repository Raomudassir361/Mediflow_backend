import mongoose from "mongoose";

const batchSchema = new mongoose.Schema({
  batchNo: { type: String, required: true, trim: true },
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: "Medicine", required: true, index: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Supplier" },
  purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: "PurchaseOrder" },
  purchaseDate: { type: Date, required: true },
  expiryDate: { type: Date, required: true, index: true },
  receivedQty: { type: Number, required: true, min: 0 },
  remainingQty: { type: Number, required: true, min: 0 },
  reservedQty: { type: Number, required: true, min: 0, default: 0 },
  purchaseCost: { type: Number, required: true, min: 0 }
}, { timestamps: true });

batchSchema.index({ medicine: 1, batchNo: 1 }, { unique: true });
batchSchema.index({ medicine: 1, expiryDate: 1 });

export const Batch = mongoose.model("Batch", batchSchema);
