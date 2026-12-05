import mongoose from "mongoose";

const deliverySchema = new mongoose.Schema({
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, unique: true, index: true },
  deliveryBoy: { type: mongoose.Schema.Types.ObjectId, ref: "DeliveryBoy", required: true, index: true },
  assignedAt: { type: Date, default: Date.now },
  pickedUpAt: Date,
  deliveredAt: Date,
  status: {
    type: String,
    enum: ["assigned", "picked_up", "delivered", "failed", "cancelled"],
    default: "assigned",
    index: true
  },
  lastUpdate: { type: Date, default: Date.now, index: true },
  failureReason: String
}, { timestamps: true });

deliverySchema.index({ deliveryBoy: 1, status: 1, lastUpdate: -1 });

export const Delivery = mongoose.model("Delivery", deliverySchema);
