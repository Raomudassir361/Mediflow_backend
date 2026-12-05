import * as dashboardService from "../services/adminDashboardService.js";
import * as utilityService from "../services/adminUtilityService.js";
import { toCsv } from "../utils/csv.js";
import { uploadImage } from "../services/uploadService.js";

export async function dashboardSummary(req, res) {
  res.json({ data: await dashboardService.getDashboardSummary(req.query) });
}
export async function salesChart(req, res) {
  res.json({ data: await dashboardService.getSalesChart(req.query) });
}
export async function listNotifications(req, res) {
  res.json(await utilityService.listAdminNotifications(req.query));
}
export async function markNotificationRead(req, res) {
  res.json({ data: await utilityService.markNotificationRead(req.params.id) });
}
export async function markAllNotificationsRead(req, res) {
  res.json({ data: await utilityService.markAllNotificationsRead() });
}
export async function deleteNotification(req, res) {
  res.json({ data: await utilityService.deleteNotification(req.params.id) });
}
export async function listActivityLogs(req, res) {
  const result = await utilityService.listActivityLogs(req.query);
  if (req.query.format === "csv") {
    res.setHeader("Content-Type", "text/csv");
    return res.send(toCsv(result.data, [
      { label: "Date", value: (row) => row.createdAt },
      { label: "Action", value: "action" },
      { label: "Module", value: "module" },
      { label: "Description", value: "description" },
      { label: "Actor", value: "actorName" }
    ]));
  }
  res.json(result);
}
export async function getSettings(req, res) {
  res.json({ data: await utilityService.getSettings(req.params.section) });
}
export async function updateSettings(req, res) {
  res.json({ data: await utilityService.updateSettings(req.params.section, req.body.values) });
}
export async function uploadReceipt(req, res) {
  res.status(201).json({ data: await uploadImage(req.file) });
}
