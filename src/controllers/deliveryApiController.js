import * as deliveryService from "../services/deliveryService.js";

export async function dashboard(req, res) {
  res.json({ data: await deliveryService.getDeliveryDashboard(req.deliveryBoy) });
}
export async function list(req, res) {
  res.json(await deliveryService.listOwnDeliveries(req.deliveryBoy, req.query));
}
export async function get(req, res) {
  res.json({ data: await deliveryService.getOwnDelivery(req.deliveryBoy, req.params.id) });
}
export async function pickup(req, res) {
  res.json({ data: await deliveryService.pickupOwnDelivery(req.deliveryBoy, req.params.id) });
}
export async function deliver(req, res) {
  res.json({ data: await deliveryService.deliverOwnDelivery(
    req.deliveryBoy,
    req.params.id,
    req.body.collectedAmount
  ) });
}
export async function fail(req, res) {
  res.json({ data: await deliveryService.failOwnDelivery(
    req.deliveryBoy,
    req.params.id,
    req.body.reason
  ) });
}
export async function history(req, res) {
  res.json(await deliveryService.getOwnDeliveryHistory(req.deliveryBoy, req.query));
}
export async function getProfile(req, res) {
  res.json({ data: await deliveryService.getOwnProfile(req.deliveryBoy) });
}
export async function updateProfile(req, res) {
  res.json({ data: await deliveryService.updateOwnProfile(req.deliveryBoy, req.body) });
}
export async function notifications(req, res) {
  res.json(await deliveryService.listOwnNotifications(req.deliveryBoy, req.query));
}
export async function markNotificationRead(req, res) {
  res.json({ data: await deliveryService.markOwnNotificationRead(req.deliveryBoy, req.params.id) });
}
export async function markAllNotificationsRead(req, res) {
  res.json({ data: await deliveryService.markAllOwnNotificationsRead(req.deliveryBoy) });
}
