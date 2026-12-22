import mongoose from "mongoose";

const lineSchema = new mongoose.Schema({
  medicine: { type: mongoose.Schema.Types.ObjectId, ref: "Medicine", required: true },
  medicineName: { type: String, trim: true },
  qty: { type: Number, required: true, min: 1 },
  cost: { type: Number, required: true, min: 0 },
  receivedQty: { type: Number, default: 0, min: 0 },
  damagedQty: { type: Number, default: 0, min: 0 }
}, { _id: true });

const receiptSchema = new mongoose.Schema({
  date: { type: Date, required: true },
  notes: String,
  lines: [{
    medicine: { type: mongoose.Schema.Types.ObjectId, ref: "Medicine", required: true },
    batchNo: { type: String, required: true },
    expiryDate: { type: Date, required: true },
    receivedQty: { type: Number, required: true, min: 0 },
    damagedQty: { type: Number, required: true, min: 0 }
  }]
}, { _id: true });

const purchaseOrderSchema = new mongoose.Schema({
  poNo: { type: String, required: true, unique: true, index: true },
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: "Supplier", required: true, index: true },
  orderDate: { type: Date, default: Date.now },
  expectedDate: Date,
  status: {
    type: String,
    enum: ["draft", "sent", "accepted", "rejected", "partially_received", "fully_received", "cancelled"],
    default: "draft",
    index: true
  },
  paymentStatus: {
    type: String,
    enum: ["pending", "partially_paid", "paid"],
    default: "pending",
    index: true
  },
  notes: String,
  rejectReason: String,
  dispatchNote: String,
  totalAmount: { type: Number, required: true, min: 0 },
  items: { type: [lineSchema], required: true },
  receipts: [receiptSchema]
}, { timestamps: true });

export const PurchaseOrder = mongoose.model("PurchaseOrder", purchaseOrderSchema);
