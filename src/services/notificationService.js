import { Notification } from "../models/Notification.js";
import { User } from "../models/User.js";

export async function createNotification(notification, options = {}) {
  if (options.session) return Notification.create([notification], { session: options.session });
  return Notification.create(notification);
}

export async function notifyAdmin(notification) {
  const admin = await User.findOne({ role: "super_admin" }).select("_id").lean();
  if (!admin) return null;
  return createNotification({
    ...notification,
    recipientType: "admin",
    recipient: admin._id
  });
}
