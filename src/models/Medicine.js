import mongoose from "mongoose";

const medicineSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, index: true },
  genericName: { type: String, trim: true, index: true },
  activeIngredients: { type: String, trim: true },
  brand: { type: String, trim: true, index: true },
  sku: { type: String, required: true, unique: true, trim: true },
  barcode: { type: String, unique: true, sparse: true, trim: true },
  category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true, index: true },
  manufacturer: String,
  description: String,
  image: String,
  dosageForm: String,
  strength: String,
  packSize: { type: String, trim: true },
  sellingPrice: { type: Number, required: true, min: 0 },
  originalPrice: { type: Number, min: 0 },
  reorderLevel: { type: Number, required: true, min: 0, default: 0 },
  prescriptionRequired: { type: Boolean, default: false, index: true },
  storageInfo: String,
  status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
  archivedAt: { type: Date, default: null, index: true },
  featured: { type: Boolean, default: false, index: true },
  onOffer: { type: Boolean, index: true }
}, { timestamps: true });

medicineSchema.index({ name: "text", genericName: "text", brand: "text" });

export const Medicine = mongoose.model("Medicine", medicineSchema);
