import mongoose from "mongoose";

const supplierSchema = new mongoose.Schema({
  name: { type: String, required: true, index: true },
  companyName: String,
  contactPerson: String,
  phone: String,
  email: { type: String, lowercase: true, trim: true, index: true },
  address: String,
  registration: String,
  status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true }
}, { timestamps: true });

export const Supplier = mongoose.model("Supplier", supplierSchema);
