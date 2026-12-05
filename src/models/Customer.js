import mongoose from "mongoose";

const addressSchema = new mongoose.Schema({
  label: String,
  name: String,
  phone: String,
  city: String,
  area: String,
  line1: String,
  isDefault: { type: Boolean, default: false }
}, { _id: true });

const customerSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: { type: String, default: "" },
  status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
  addresses: [addressSchema]
}, { timestamps: true });

export const Customer = mongoose.model("Customer", customerSchema);
