import * as storeService from "../services/storeService.js";
import { uploadPrescription as uploadPrivatePrescription } from "../services/uploadService.js";
import { Customer } from "../models/Customer.js";

export async function home(req, res) {
  res.json({ data: await storeService.getHome() });
}
export async function categories(req, res) {
  res.json({ data: await storeService.listStoreCategories() });
}
export async function medicines(req, res) {
  res.json(await storeService.listStoreMedicines(req.query));
}
export async function medicine(req, res) {
  res.json({ data: await storeService.getStoreMedicine(req.params.id) });
}
export async function settings(req, res) {
  res.json({ data: await storeService.getPublicSettings() });
}

export async function me(req, res) {
  res.json({ data: req.customer });
}
export async function updateMe(req, res) {
  const customer = await Customer.findById(req.customer._id);
  res.json({ data: await storeService.updateProfile(customer, req.body) });
}
export async function listAddresses(req, res) {
  res.json({ data: req.customer.addresses });
}
export async function addAddress(req, res) {
  res.status(201).json({ data: await storeService.addAddress(req.customer, req.body) });
}
export async function updateAddress(req, res) {
  res.json({ data: await storeService.updateAddress(req.customer, req.params.id, req.body) });
}
export async function deleteAddress(req, res) {
  res.json({ data: await storeService.deleteAddress(req.customer, req.params.id) });
}
export async function checkout(req, res) {
  res.status(201).json({ data: await storeService.checkout(req.customer, req.user, req.body) });
}
export async function listOrders(req, res) {
  res.json(await storeService.listCustomerOrders(req.customer, req.query));
}
export async function getOrder(req, res) {
  res.json({ data: await storeService.getCustomerOrder(req.customer, req.params.id) });
}
export async function cancelOrder(req, res) {
  res.json({ data: await storeService.cancelCustomerOrder(req.customer, req.params.id) });
}
export async function invoice(req, res) {
  res.json({ data: await storeService.getStoreInvoice(req.customer, req.params.id) });
}
export async function createReturn(req, res) {
  res.status(201).json({ data: await storeService.requestReturn(req.customer, req.body) });
}
export async function listReturns(req, res) {
  res.json(await storeService.listCustomerReturns(req.customer, req.query));
}
export async function uploadPrescription(req, res) {
  res.status(201).json({ data: await uploadPrivatePrescription(req.file) });
}
