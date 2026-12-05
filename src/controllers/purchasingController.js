import * as supplierService from "../services/supplierService.js";
import * as purchaseService from "../services/purchaseService.js";
import { toCsv } from "../utils/csv.js";

export async function listSuppliers(req, res) {
  res.json(await supplierService.listSuppliers(req.query));
}
export async function createSupplier(req, res) {
  res.status(201).json({ data: await supplierService.createSupplier(req.body) });
}
export async function getSupplier(req, res) {
  res.json({ data: await supplierService.getSupplier(req.params.id) });
}
export async function updateSupplier(req, res) {
  res.json({ data: await supplierService.updateSupplier(req.params.id, req.body) });
}
export async function setSupplierStatus(req, res) {
  res.json({ data: await supplierService.setSupplierStatus(req.params.id, req.body.status) });
}
export async function resendSupplierInvitation(req, res) {
  res.json({ data: await supplierService.resendSupplierInvitation(req.params.id) });
}
export async function cancelSupplierInvitation(req, res) {
  res.json({ data: await supplierService.cancelSupplierInvitation(req.params.id) });
}
export async function supplierLedger(req, res) {
  const result = await supplierService.getSupplierLedger(req.params.id, req.query);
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

export async function listPurchaseOrders(req, res) {
  res.json(await purchaseService.listPurchaseOrders(req.query));
}
export async function createPurchaseOrder(req, res) {
  res.status(201).json({ data: await purchaseService.createPurchaseOrder(req.body) });
}
export async function getPurchaseOrder(req, res) {
  res.json({ data: await purchaseService.getPurchaseOrder(req.params.id) });
}
export async function updatePurchaseOrder(req, res) {
  res.json({ data: await purchaseService.updatePurchaseOrder(req.params.id, req.body) });
}
export async function sendPurchaseOrder(req, res) {
  res.json({ data: await purchaseService.setPurchaseStatus(req.params.id, "sent") });
}
export async function cancelPurchaseOrder(req, res) {
  res.json({ data: await purchaseService.setPurchaseStatus(req.params.id, "cancelled", req.body.reason) });
}
export async function receivePurchaseOrder(req, res) {
  res.json({ data: await purchaseService.receivePurchaseOrder(req.params.id, req.body) });
}

export async function listSupplierPayments(req, res) {
  res.json(await purchaseService.listSupplierPayments(req.query));
}
export async function recordSupplierPayment(req, res) {
  res.status(201).json({ data: await purchaseService.recordSupplierPayment(req.body) });
}
