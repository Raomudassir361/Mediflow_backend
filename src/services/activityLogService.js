import { ActivityLog } from "../models/ActivityLog.js";

export async function logActivity(activity, options = {}) {
  const payload = { ...activity };
  if (options.session) return ActivityLog.create([payload], { session: options.session });
  return ActivityLog.create(payload);
}
