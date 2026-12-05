import mongoose from "mongoose";

const activityLogSchema = new mongoose.Schema({
  action: { type: String, required: true, index: true },
  module: { type: String, required: true, index: true },
  description: { type: String, required: true },
  refModel: String,
  refId: mongoose.Schema.Types.ObjectId,
  actorRole: String,
  actorName: String
}, { timestamps: true });

export const ActivityLog = mongoose.model("ActivityLog", activityLogSchema);
