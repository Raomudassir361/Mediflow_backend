import * as catalog from "../services/catalogService.js";
import * as stock from "../services/stockService.js";
import { uploadImage as uploadImageFile } from "../services/uploadService.js";

export async function listCategories(req, res) {
  res.json(await catalog.listCategories(req.query));
}
export async function createCategory(req, res) {
  res.status(201).json({ data: await catalog.createCategory(req.body, req.user.id) });
}
export async function updateCategory(req, res) {
  res.json({ data: await catalog.updateCategory(req.params.id, req.body) });
}
export async function archiveCategory(req, res) {
  res.json({ data: await catalog.archiveCategory(req.params.id) });
}
export async function restoreCategory(req, res) {
  res.json({ data: await catalog.restoreCategory(req.params.id) });
}
export async function setCategoryStatus(req, res) {
  res.json({ data: await catalog.setCategoryStatus(req.params.id, req.body.status) });
}

export async function listMedicines(req, res) {
  res.json(await catalog.listMedicines(req.query));
}
export async function createMedicine(req, res) {
  res.status(201).json({ data: await catalog.createMedicine(req.body) });
}
export async function getMedicine(req, res) {
  res.json({ data: await catalog.getMedicine(req.params.id) });
}
export async function updateMedicine(req, res) {
  res.json({ data: await catalog.updateMedicine(req.params.id, req.body) });
}
export async function setMedicineStatus(req, res) {
  res.json({ data: await catalog.setMedicineStatus(req.params.id, req.body.status) });
}
export async function archiveMedicine(req, res) {
  res.json({ data: await catalog.archiveMedicine(req.params.id) });
}
export async function restoreMedicine(req, res) {
  res.json({ data: await catalog.restoreMedicine(req.params.id) });
}

export async function inventoryOverview(req, res) {
  res.json({ data: await stock.getInventoryOverview() });
}
export async function inventoryStock(req, res) {
  res.json(await stock.listStock(req.query));
}
export async function inventoryBatches(req, res) {
  res.json({ data: await stock.listBatches(req.query) });
}
export async function inventoryAlerts(req, res) {
  res.json({ data: await stock.getStockAlerts() });
}
export async function createAdjustment(req, res) {
  res.status(201).json({ data: await stock.adjustStock(req.body, req.user.id) });
}
export async function listAdjustments(req, res) {
  res.json(await stock.listAdjustments(req.query));
}
export async function uploadImage(req, res) {
  res.status(201).json({ data: await uploadImageFile(req.file) });
}
