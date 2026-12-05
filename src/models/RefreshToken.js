import mongoose from "mongoose";

const refreshTokenSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  family: { type: String, required: true, index: true },
  client: { type: String, enum: ["website", "dashboard"], required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
  sessionStartedAt: { type: Date, default: null, index: true },
  lastUsedAt: { type: Date, default: null, index: true },
  userAgent: String,
  ip: String
}, { timestamps: true });

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model("RefreshToken", refreshTokenSchema);
