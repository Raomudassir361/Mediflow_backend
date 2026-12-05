import mongoose from "mongoose";

const allocationSchema = new mongoose.Schema({
  batch: { type: mongoose.Schema.Types.ObjectId, ref: "Batch", required: true },
  qty: { type: Number, required: true, min: 1 },
  costSnapshot: { type: Number, required: true, min: 0 }
}, { _id: false });

const orderItemSchema = new mongoose.Schema({
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: "Medicine", required: true },
  name: { type: String, required: true },
  qty: { type: Number, required: true, min: 1 },
  price: { type: Number, required: true, min: 0 },
  allocations: [allocationSchema]
}, { _id: true });

const orderSchema = new mongoose.Schema({
  orderNo: { type: String, required: true, unique: true, index: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: "Customer" },
  source: { type: String, enum: ["online", "pos"], required: true, index: true },
  status: {
    type: String,
    enum: ["new", "under_review", "confirmed", "preparing", "ready_for_pickup", "out_for_delivery", "delivered", "cancelled", "rejected"],
    default: "new",
    index: true
  },
  paymentMethod: { type: String, enum: ["cod", "online", "cash"], required: true },
  paymentStatus: { type: String, enum: ["pending", "paid", "failed", "refunded"], default: "pending", index: true },
  subtotal: { type: Number, required: true, min: 0 },
  discount: { type: Number, default: 0, min: 0 },
  deliveryCharge: { type: Number, default: 0, min: 0 },
  total: { type: Number, required: true, min: 0 },
  address: { type: mongoose.Schema.Types.Mixed, default: null },
  deliveryBoy: { type: mongoose.Schema.Types.ObjectId, ref: "DeliveryBoy", default: null },
  codCollectedAmount: { type: Number, default: 0, min: 0 },
  prescription: {
    required: { type: Boolean, default: false },
    status: { type: String, enum: ["not_required", "pending", "approved", "rejected"], default: "not_required" },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    note: String,
    files: [String]
  },
  items: { type: [orderItemSchema], required: true },
  timeline: [{
    status: { type: String, required: true },
    at: { type: Date, default: Date.now },
    note: String
  }],
  rejectReason: String
}, { timestamps: true });

orderSchema.index({ createdAt: -1 });

export const Order = mongoose.model("Order", orderSchema);
