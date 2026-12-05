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
  const [data, total] = await Promise.all([
    Category.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Category.countDocuments(filter)
  ]);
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

export async function deleteCategory(id) {
  const used = await Medicine.exists({ category: id });
  if (used) throw new ApiError(409, "Category is in use by medicines");
  const category = await Category.findByIdAndDelete(id);
  if (!category) throw new ApiError(404, "Category not found");
  return category;
}

export async function listMedicines(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.category) filter.category = query.category;
  if (query.search) filter.$text = { $search: query.search };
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
  if (input.sellingPrice != null) input.sellingPrice = roundMoney(input.sellingPrice);
  const duplicate = await Medicine.findOne({
    $or: [
      { sku: input.sku },
      ...(input.barcode ? [{ barcode: input.barcode }] : [])
    ]
  }).lean();
  if (duplicate) throw new ApiError(409, "A record with this value already exists");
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
  if (input.sellingPrice != null) input.sellingPrice = roundMoney(input.sellingPrice);
  if (input.sku || input.barcode) {
    const duplicate = await Medicine.findOne({
      _id: { $ne: id },
      $or: [
        ...(input.sku ? [{ sku: input.sku }] : []),
        ...(input.barcode ? [{ barcode: input.barcode }] : [])
      ]
    }).lean();
    if (duplicate) throw new ApiError(409, "A record with this value already exists");
  }
  const medicine = await Medicine.findByIdAndUpdate(id, input, { new: true, runValidators: true });
  if (!medicine) throw new ApiError(404, "Medicine not found");
  return medicine;
}

export async function setMedicineStatus(id, status) {
  const medicine = await Medicine.findByIdAndUpdate(id, { status }, { new: true, runValidators: true });
  if (!medicine) throw new ApiError(404, "Medicine not found");
  return medicine;
}
