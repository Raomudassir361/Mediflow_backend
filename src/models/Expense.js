import mongoose from "mongoose";

const expenseSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  category: {
    type: String,
    enum: ["Rent", "Electricity", "Internet", "Salaries", "Packaging", "Delivery", "Maintenance", "Other"],
    required: true,
    index: true
  },
  amount: { type: Number, required: true, min: 0.01 },
  date: { type: Date, required: true, default: Date.now, index: true },
  method: { type: String, enum: ["cash", "bank", "card", "other"], default: "cash" },
  reference: String,
  description: String,
  receipt: String,
  status: { type: String, enum: ["active", "void"], default: "active", index: true },
  voidReason: String,
  voidedAt: Date
}, { timestamps: true });

export const Expense = mongoose.model("Expense", expenseSchema);
