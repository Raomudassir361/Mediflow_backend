import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema({
  recipientType: { type: String, enum: ["admin", "supplier", "delivery", "customer"], required: true },
  recipient: { type: mongoose.Schema.Types.ObjectId, required: true, refPath: "recipientType", index: true },
  type: { type: String, required: true, index: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  read: { type: Boolean, default: false, index: true },
  link: String
}, { timestamps: true });

notificationSchema.index({ recipientType: 1, recipient: 1, read: 1 });

export const Notification = mongoose.model("Notification", notificationSchema);
