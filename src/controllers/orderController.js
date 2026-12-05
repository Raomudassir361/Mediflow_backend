import * as orderService from "../services/orderService.js";
import * as deliveryService from "../services/deliveryService.js";
import { signPrescriptionFile } from "../services/uploadService.js";

export async function listOrders(req, res) {
  res.json(await orderService.listOrders(req.query));
}
export async function getOrder(req, res) {
  const order = await orderService.getOrder(req.params.id);
  const files = (order.prescription?.files || []).map((reference, index) => {
    const signed = signPrescriptionFile(reference);
    return {
      id: `${order._id.toString()}-prescription-${index + 1}`,
      type: signed.type,
      url: signed.url,
      expiresAt: signed.expiresAt
    };
  });
  res.setHeader("Cache-Control", "no-store");
  res.json({
    data: {
      ...order,
      prescription: {
        ...order.prescription,
        files
      }
    }
  });
}
export async function confirmOrder(req, res) {
  res.json({ data: await orderService.confirmOrder(req.params.id, req.user.id) });
}
export async function rejectOrder(req, res) {
  res.json({ data: await orderService.rejectOrder(req.params.id, req.body.reason, req.user.id) });
}
export async function reviewPrescription(req, res) {
  res.json({ data: await orderService.reviewPrescription(req.params.id, req.body.status, req.body.note, req.user.id) });
}
export async function updateStatus(req, res) {
  res.json({ data: await orderService.updateOrderStatus(req.params.id, req.body.status, req.body.note) });
}
export async function assign(req, res) {
  res.json({ data: await deliveryService.assignDelivery(req.params.id, req.body.deliveryBoy) });
}
export async function invoice(req, res) {
  res.json({ data: await orderService.getInvoice(req.params.id) });
}
export async function posSale(req, res) {
  res.status(201).json({ data: await orderService.posSale(req.body) });
}
export async function listCustomers(req, res) {
  res.json(await orderService.listCustomers(req.query));
}
export async function getCustomer(req, res) {
  res.json({ data: await orderService.getCustomer(req.params.id) });
}
export async function customerOrders(req, res) {
  const data = await orderService.getCustomer(req.params.id);
  res.json({ data: data.orders });
}
export async function setCustomerStatus(req, res) {
  res.json({ data: await orderService.setCustomerStatus(req.params.id, req.body.status) });
}
