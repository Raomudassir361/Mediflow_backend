import mongoose from "mongoose";

const settingsSchema = new mongoose.Schema({
  section: { type: String, enum: ["general", "payment", "delivery", "website"], required: true, unique: true },
  values: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });

export const Settings = mongoose.model("Settings", settingsSchema);
