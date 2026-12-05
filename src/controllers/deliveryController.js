import * as deliveryService from "../services/deliveryService.js";

export async function listDeliveryBoys(req, res) {
  res.json(await deliveryService.listDeliveryBoys(req.query));
}
export async function createDeliveryBoy(req, res) {
  res.status(201).json({ data: await deliveryService.createDeliveryBoy(req.body) });
}
export async function updateDeliveryBoy(req, res) {
  res.json({ data: await deliveryService.updateDeliveryBoy(req.params.id, req.body) });
}
export async function setDeliveryBoyStatus(req, res) {
  res.json({ data: await deliveryService.setDeliveryBoyStatus(req.params.id, req.body.status) });
}
export async function resendInvitation(req, res) {
  res.json({ data: await deliveryService.resendDeliveryInvitation(req.params.id) });
}
export async function cancelInvitation(req, res) {
  res.json({ data: await deliveryService.cancelDeliveryInvitation(req.params.id) });
}
export async function assign(req, res) {
  res.json({ data: await deliveryService.assignDelivery(req.body.order, req.body.deliveryBoy) });
}
export async function reassign(req, res) {
  res.json({ data: await deliveryService.reassignDelivery(req.params.id, req.body.deliveryBoy) });
}
export async function listDeliveries(req, res) {
  res.json(await deliveryService.listDeliveries(req.query));
}
export async function unassigned(req, res) {
  res.json(await deliveryService.listUnassignedOrders(req.query));
}
export async function getDelivery(req, res) {
  res.json({ data: await deliveryService.getDelivery(req.params.id) });
}
export async function history(req, res) {
  res.json(await deliveryService.getDeliveryHistory(req.query));
}
