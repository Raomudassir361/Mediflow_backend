import { Notification } from "../models/Notification.js";
import { ActivityLog } from "../models/ActivityLog.js";
import { Settings } from "../models/Settings.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";

export async function listAdminNotifications(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { recipientType: "admin" };
  if (query.read === "true") filter.read = true;
  if (query.read === "false") filter.read = false;
  if (query.type) filter.type = query.type;
  const [data, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function markNotificationRead(id) {
  const notification = await Notification.findOneAndUpdate(
    { _id: id, recipientType: "admin" },
    { $set: { read: true } },
    { new: true }
  );
  if (!notification) throw new ApiError(404, "Notification not found");
  return notification;
}

export async function markAllNotificationsRead() {
  const result = await Notification.updateMany(
    { recipientType: "admin", read: false },
    { $set: { read: true } }
  );
  return { modified: result.modifiedCount };
}

export async function deleteNotification(id) {
  const notification = await Notification.findOneAndDelete({ _id: id, recipientType: "admin" });
  if (!notification) throw new ApiError(404, "Notification not found");
  return notification;
}

export async function listActivityLogs(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.search) {
    filter.$or = [
      { action: { $regex: query.search, $options: "i" } },
      { description: { $regex: query.search, $options: "i" } }
    ];
  }
  if (query.module) filter.module = query.module;
  if (query.action) filter.action = query.action;
  if (query.actorRole) filter.actorRole = query.actorRole;
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(query.from);
    if (query.to) filter.createdAt.$lte = new Date(query.to);
  }
  const [data, total] = await Promise.all([
    ActivityLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ActivityLog.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getSettings(section) {
  let settings = await Settings.findOne({ section }).lean();
  if (!settings) {
    settings = await Settings.create({ section, values: {} });
    return settings;
  }

  if (settings.values == null) {
    const repairedSettings = await Settings.findOneAndUpdate(
      { _id: settings._id, values: null },
      { $set: { values: {} } },
      { new: true }
    ).lean();
    settings = repairedSettings || await Settings.findById(settings._id).lean();
  }

  if (!settings || !settings.values || typeof settings.values !== "object" || Array.isArray(settings.values)) {
    throw new ApiError(500, "Stored settings values are invalid");
  }

  return settings;
}

export async function updateSettings(section, values) {
  if (!["general", "payment", "delivery", "website"].includes(section)) {
    throw new ApiError(400, "Invalid settings section");
  }
  const settings = await Settings.findOneAndUpdate(
    { section },
    { $set: { section, values } },
    { new: true, upsert: true, runValidators: true }
  );
  return settings;
}
