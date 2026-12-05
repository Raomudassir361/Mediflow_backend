import mongoose from "mongoose";

const deliveryBoySchema = new mongoose.Schema({
  employeeId: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  phone: String,
  email: { type: String, lowercase: true, trim: true, index: true },
  availability: { type: String, enum: ["Available", "Busy", "Off Duty"], default: "Available", index: true },
  status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true }
}, { timestamps: true });

export const DeliveryBoy = mongoose.model("DeliveryBoy", deliveryBoySchema);
