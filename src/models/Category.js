import mongoose from "mongoose";

const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true, index: true },
  image: String,
  description: String,
  status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
  archivedAt: { type: Date, default: null, index: true }
}, { timestamps: true });

export const Category = mongoose.model("Category", categorySchema);
