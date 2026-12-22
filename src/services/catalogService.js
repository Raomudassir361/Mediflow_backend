import { Category } from "../models/Category.js";
import { Medicine } from "../models/Medicine.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { roundMoney } from "../utils/roundMoney.js";
import { getAvailable } from "./stockService.js";
import { logActivity } from "./activityLogService.js";

export async function listCategories(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.search) filter.name = { $regex: query.search, $options: "i" };
  if (query.archived === "true") filter.archivedAt = { $ne: null };
  else if (query.includeArchived !== "true") filter.archivedAt = null;
  const [categories, total] = await Promise.all([
    Category.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Category.countDocuments(filter)
  ]);
  const counts = categories.length
    ? await Medicine.aggregate([
      { $match: { category: { $in: categories.map(({ _id }) => _id) } } },
      { $group: { _id: "$category", count: { $sum: 1 } } }
    ])
    : [];
  const productCounts = new Map(counts.map(({ _id, count }) => [_id.toString(), count]));
  const data = categories.map((category) => ({
    ...category,
    productCount: productCounts.get(category._id.toString()) || 0
  }));
  return { data, meta: { page, limit, total } };
}

export async function createCategory(input, adminId) {
  const category = await Category.create(input);
  await logActivity({
    action: "category_created",
    module: "categories",
    description: `Created category ${category.name}`,
    refModel: "Category",
    refId: category._id,
    actorRole: "super_admin",
    actorName: adminId
  });
  return category;
}

export async function updateCategory(id, input) {
  const category = await Category.findByIdAndUpdate(id, input, { new: true, runValidators: true });
  if (!category) throw new ApiError(404, "Category not found");
  return category;
}

export async function setCategoryStatus(id, status) {
  const category = await Category.findByIdAndUpdate(id, { status }, { new: true, runValidators: true });
  if (!category) throw new ApiError(404, "Category not found");
  return category;
}

export async function archiveCategory(id) {
  const category = await Category.findById(id);
  if (!category) throw new ApiError(404, "Category not found");
  if (category.archivedAt) throw new ApiError(409, "Category is already archived");
  category.archivedAt = new Date();
  await category.save();
  return category;
}

export async function restoreCategory(id) {
  const category = await Category.findById(id);
  if (!category) throw new ApiError(404, "Category not found");
  if (!category.archivedAt) throw new ApiError(409, "Category is not archived");
  category.archivedAt = null;
  await category.save();
  return category;
}

async function rejectArchivedCategory(categoryId) {
  if (await Category.exists({ _id: categoryId, archivedAt: { $ne: null } })) {
    throw new ApiError(409, "Archived categories cannot be assigned to products");
  }
}

export async function listMedicines(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { archivedAt: query.archived === "true" ? { $ne: null } : null };
  if (query.status) filter.status = query.status;
  if (query.category) filter.category = query.category;
  if (query.search?.trim()) {
    const search = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = ["name", "genericName", "brand"].map((field) => ({
      [field]: { $regex: search, $options: "i" }
    }));
  }
  const sort = query.sort === "sellingPrice:asc" ? { sellingPrice: 1 }
    : query.sort === "sellingPrice:desc" ? { sellingPrice: -1 }
    : query.sort === "name:desc" ? { name: -1 }
    : { name: 1 };
  const [data, total] = await Promise.all([
    Medicine.find(filter).populate("category", "name status").sort(sort).skip(skip).limit(limit).lean(),
    Medicine.countDocuments(filter)
  ]);
  const withStock = await Promise.all(data.map(async (medicine) => ({
    ...medicine,
    sellingPrice: roundMoney(medicine.sellingPrice),
    available: await getAvailable(medicine._id)
  })));
  return { data: withStock, meta: { page, limit, total } };
}

export async function createMedicine(input) {
  if (typeof input.barcode === "string" && input.barcode.trim() === "") {
    delete input.barcode;
  } else if (typeof input.barcode === "string") {
    input.barcode = input.barcode.trim();
  }
  if (typeof input.sku === "string") input.sku = input.sku.trim();
  if (input.sellingPrice != null) input.sellingPrice = roundMoney(input.sellingPrice);
  if (input.originalPrice != null) input.originalPrice = roundMoney(input.originalPrice);
  if (input.originalPrice != null && input.originalPrice < input.sellingPrice) {
    throw new ApiError(400, "Validation failed", {
      originalPrice: "Compare price must be greater than or equal to selling price"
    });
  }
  await rejectArchivedCategory(input.category);
  const duplicate = await Medicine.findOne({
    $or: [
      { sku: input.sku },
      ...(input.barcode ? [{ barcode: input.barcode }] : [])
    ]
  }).lean();
  if (duplicate) {
    const field = duplicate.sku === input.sku ? "sku" : "barcode";
    throw new ApiError(409, "A record with this value already exists", {
      [field]: `This ${field.toUpperCase()} is already in use`
    });
  }
  const medicine = await Medicine.create(input);
  await logActivity({
    action: "medicine_created",
    module: "medicines",
    description: `Created medicine ${medicine.name}`,
    refModel: "Medicine",
    refId: medicine._id,
    actorRole: "super_admin"
  });
  return medicine;
}

export async function getMedicine(id) {
  const medicine = await Medicine.findById(id).populate("category", "name status").lean();
  if (!medicine) throw new ApiError(404, "Medicine not found");
  return { ...medicine, sellingPrice: roundMoney(medicine.sellingPrice), available: await getAvailable(id) };
}

export async function updateMedicine(id, input) {
  if (typeof input.barcode === "string") input.barcode = input.barcode.trim();
  if (typeof input.sku === "string") input.sku = input.sku.trim();
  if (input.sellingPrice != null) input.sellingPrice = roundMoney(input.sellingPrice);
  if (input.originalPrice != null) input.originalPrice = roundMoney(input.originalPrice);
  const existing = await Medicine.findById(id).select("category sellingPrice originalPrice");
  if (!existing) throw new ApiError(404, "Medicine not found");
  const sellingPrice = input.sellingPrice ?? existing.sellingPrice;
  const originalPrice = input.originalPrice === null ? null : input.originalPrice ?? existing.originalPrice;
  if (originalPrice != null && originalPrice < sellingPrice) {
    throw new ApiError(400, "Validation failed", {
      originalPrice: "Compare price must be greater than or equal to selling price"
    });
  }
  if (input.category && input.category.toString() !== existing.category.toString()) {
    await rejectArchivedCategory(input.category);
  }
  if (input.sku || input.barcode) {
    const duplicate = await Medicine.findOne({
      _id: { $ne: id },
      $or: [
        ...(input.sku ? [{ sku: input.sku }] : []),
        ...(input.barcode ? [{ barcode: input.barcode }] : [])
      ]
    }).lean();
    if (duplicate) {
      const field = input.sku && duplicate.sku === input.sku ? "sku" : "barcode";
      throw new ApiError(409, "A record with this value already exists", {
        [field]: `This ${field.toUpperCase()} is already in use`
      });
    }
  }
  const update = { ...input };
  const operations = {};
  if (update.barcode === "") {
    delete update.barcode;
    operations.$unset = { barcode: 1 };
  }
  if (Object.keys(update).length) operations.$set = update;
  const medicine = await Medicine.findByIdAndUpdate(id, operations, { new: true, runValidators: true });
  if (!medicine) throw new ApiError(404, "Medicine not found");
  return medicine;
}

export async function setMedicineStatus(id, status) {
  const medicine = await Medicine.findByIdAndUpdate(id, { status }, { new: true, runValidators: true });
  if (!medicine) throw new ApiError(404, "Medicine not found");
  return medicine;
}

export async function archiveMedicine(id) {
  const medicine = await Medicine.findById(id);
  if (!medicine) throw new ApiError(404, "Product not found");
  if (medicine.archivedAt) throw new ApiError(409, "Product is already archived");
  medicine.archivedAt = new Date();
  await medicine.save();
  return medicine;
}

export async function restoreMedicine(id) {
  const medicine = await Medicine.findById(id);
  if (!medicine) throw new ApiError(404, "Product not found");
  if (!medicine.archivedAt) throw new ApiError(409, "Product is not archived");
  medicine.archivedAt = null;
  await medicine.save();
  return medicine;
}
