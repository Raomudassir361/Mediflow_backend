import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const listShape = {
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.string().optional(),
  status: z.enum(["active", "inactive"]).optional(),
  category: objectId.optional(),
  medicine: objectId.optional(),
  batch: objectId.optional(),
  expired: z.enum(["true", "false"]).optional()
};

const wrapper = (bodyShape, queryShape = listShape, paramsShape = {}) => z.object({
  body: z.object(bodyShape).strict().optional(),
  params: z.object(paramsShape).strict().optional(),
  query: z.object(queryShape).strict().optional()
}).strict();

export const categoryListSchema = wrapper({}, {
  ...listShape,
  archived: z.enum(["true", "false"]).optional(),
  includeArchived: z.enum(["true", "false"]).optional()
}, {});
export const categoryCreateSchema = wrapper({
  name: z.string().trim().min(1).max(100),
  image: z.string().url().optional(),
  description: z.string().trim().max(1000).optional()
});
export const categoryIdSchema = wrapper({}, {}, { id: objectId });
export const categoryUpdateSchema = wrapper({
  name: z.string().trim().min(1).max(100).optional(),
  image: z.string().url().optional(),
  description: z.string().trim().max(1000).optional()
}, {}, { id: objectId });
export const categoryStatusSchema = wrapper({ status: z.enum(["active", "inactive"]) }, {}, { id: objectId });

export const medicineListSchema = wrapper({}, {
  ...listShape,
  prescription: z.enum(["true", "false"]).optional(),
  archived: z.enum(["true", "false"]).optional()
}, {});
export const medicineCreateSchema = wrapper({
  name: z.string().trim().min(1).max(150),
  genericName: z.string().trim().max(150).optional(),
  brand: z.string().trim().max(150).optional(),
  sku: z.string().trim().min(1).max(100),
  barcode: z.string().trim().max(100).optional(),
  category: objectId,
  manufacturer: z.string().trim().max(150).optional(),
  description: z.string().trim().max(3000).optional(),
  image: z.string().url().optional(),
  dosageForm: z.string().trim().max(100).optional(),
  strength: z.string().trim().max(100).optional(),
  sellingPrice: z.number().finite().min(0),
  reorderLevel: z.number().finite().min(0).default(0),
  prescriptionRequired: z.boolean().default(false),
  storageInfo: z.string().trim().max(500).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  featured: z.boolean().optional()
});
export const medicineIdSchema = wrapper({}, {}, { id: objectId });
export const medicineUpdateSchema = wrapper({
  name: z.string().trim().min(1).max(150).optional(),
  genericName: z.string().trim().max(150).optional(),
  brand: z.string().trim().max(150).optional(),
  sku: z.string().trim().min(1).max(100).optional(),
  barcode: z.string().trim().max(100).optional(),
  category: objectId.optional(),
  manufacturer: z.string().trim().max(150).optional(),
  description: z.string().trim().max(3000).optional(),
  image: z.string().url().optional(),
  dosageForm: z.string().trim().max(100).optional(),
  strength: z.string().trim().max(100).optional(),
  sellingPrice: z.number().finite().min(0).optional(),
  reorderLevel: z.number().finite().min(0).optional(),
  prescriptionRequired: z.boolean().optional(),
  storageInfo: z.string().trim().max(500).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  featured: z.boolean().optional()
}, {}, { id: objectId });
export const medicineStatusSchema = wrapper({ status: z.enum(["active", "inactive"]) }, {}, { id: objectId });

export const inventoryListSchema = wrapper({}, listShape, {});
export const adjustmentCreateSchema = wrapper({
  medicine: objectId,
  batch: objectId,
  type: z.enum(["increase", "decrease"]),
  qty: z.number().finite().int().positive(),
  reason: z.string().trim().min(1).max(500),
  notes: z.string().trim().max(1000).optional()
});
export const adjustmentListSchema = wrapper({}, listShape, {});
