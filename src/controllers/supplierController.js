import * as supplierService from "../services/supplierApiService.js";
import { toCsv } from "../utils/csv.js";

export async function dashboard(req, res) {
  res.json({ data: await supplierService.getDashboard(req.supplier) });
}
export async function listPurchaseOrders(req, res) {
  res.json(await supplierService.listOwnPurchaseOrders(req.supplier, req.query));
}
export async function getPurchaseOrder(req, res) {
  res.json({ data: await supplierService.getOwnPurchaseOrder(req.supplier, req.params.id) });
}
export async function acceptPurchaseOrder(req, res) {
  res.json({ data: await supplierService.acceptPurchaseOrder(req.supplier, req.params.id) });
}
export async function rejectPurchaseOrder(req, res) {
  res.json({ data: await supplierService.rejectPurchaseOrder(req.supplier, req.params.id, req.body.reason) });
}
export async function dispatchPurchaseOrder(req, res) {
  res.json({ data: await supplierService.dispatchPurchaseOrder(req.supplier, req.params.id, req.body) });
}
export async function ledger(req, res) {
  const result = await supplierService.getOwnLedger(req.supplier, req.query);
  if (req.query.format === "csv") {
    res.setHeader("Content-Type", "text/csv");
    return res.send(toCsv(result.data, [
      { label: "Date", value: (row) => row.date },
      { label: "Type", value: "type" },
      { label: "Debit", value: "debit" },
      { label: "Credit", value: "credit" },
      { label: "Note", value: "note" }
    ]));
  }
  res.json(result);
}
export async function payments(req, res) {
  res.json(await supplierService.listOwnPayments(req.supplier, req.query));
}
export async function getProfile(req, res) {
  res.json({ data: await supplierService.getOwnProfile(req.supplier) });
}
export async function updateProfile(req, res) {
  res.json({ data: await supplierService.updateOwnProfile(req.supplier, req.body) });
}
export async function notifications(req, res) {
  res.json(await supplierService.listOwnNotifications(req.supplier, req.query));
}
export async function markNotificationRead(req, res) {
  res.json({ data: await supplierService.markOwnNotificationRead(req.supplier, req.params.id) });
}
export async function markAllNotificationsRead(req, res) {
  res.json({ data: await supplierService.markAllOwnNotificationsRead(req.supplier) });
}
