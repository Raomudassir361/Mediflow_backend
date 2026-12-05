import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true },
  name: { type: String, trim: true, default: null },
  phone: { type: String, trim: true, default: null },
  avatar: { type: mongoose.Schema.Types.Mixed, default: null },
  role: { type: String, enum: ["super_admin", "supplier", "delivery", "customer"], required: true },
  status: { type: String, enum: ["invited", "active", "inactive"], required: true, index: true },
  emailVerified: { type: Boolean, default: false },
  tokenVersion: { type: Number, default: 0 },
  failedLoginCount: { type: Number, default: 0 },
  lockUntil: { type: Date, default: null },
  lastLoginAt: { type: Date, default: null },
  profileModel: { type: String, enum: ["Customer", "Supplier", "DeliveryBoy"], default: null },
  profileId: { type: mongoose.Schema.Types.ObjectId, default: null }
}, { timestamps: true });

userSchema.index(
  { role: 1 },
  { unique: true, partialFilterExpression: { role: "super_admin" } }
);

export const User = mongoose.model("User", userSchema);
