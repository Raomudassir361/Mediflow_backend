import mongoose from "mongoose";

const ledgerEntrySchema = new mongoose.Schema({
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Supplier", required: true, index: true },
  type: { type: String, enum: ["purchase", "payment", "adjustment"], required: true },
  debit: { type: Number, default: 0, min: 0 },
  credit: { type: Number, default: 0, min: 0 },
  refModel: String,
  refId: mongoose.Schema.Types.ObjectId,
  date: { type: Date, required: true, default: Date.now, index: true },
  note: String
}, { timestamps: true });

ledgerEntrySchema.index({ supplier: 1, date: 1 });

export const LedgerEntry = mongoose.model("LedgerEntry", ledgerEntrySchema);
