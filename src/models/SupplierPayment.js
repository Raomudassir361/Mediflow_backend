import mongoose from "mongoose";

const supplierPaymentSchema = new mongoose.Schema({
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Supplier", required: true, index: true },
  purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: "PurchaseOrder", index: true },
  amount: { type: Number, required: true, min: 0.01 },
  method: { type: String, enum: ["cash", "bank", "card", "other"], required: true },
  date: { type: Date, required: true, default: Date.now, index: true },
  reference: String,
  status: { type: String, enum: ["recorded", "void"], default: "recorded", index: true }
}, { timestamps: true });

export const SupplierPayment = mongoose.model("SupplierPayment", supplierPaymentSchema);
