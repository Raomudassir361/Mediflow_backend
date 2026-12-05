import { z } from "zod";

const id = z.string().regex(/^[a-f\d]{24}$/i);
const listQuery = z.object({
  page: z.coerce.number().int().positive().max(1000).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.string().optional(),
  status: z.string().optional(),
  supplier: id.optional(),
  purchaseOrder: id.optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional()
}).strict();

const wrap = (body, params = {}, query = {}) => z.object({
  body: body instanceof z.ZodObject ? body.optional() : z.object(body).strict().optional(),
  params: params instanceof z.ZodObject ? params.optional() : z.object(params).strict().optional(),
  query: query instanceof z.ZodObject ? query.optional() : z.object(query).strict().optional()
}).strict();

export const supplierListSchema = wrap({}, {}, listQuery);
export const supplierCreateSchema = wrap({
  name: z.string().trim().min(1).max(150),
  companyName: z.string().trim().max(150).optional(),
  contactPerson: z.string().trim().max(150).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().email().max(254),
  address: z.string().trim().max(500).optional(),
  registration: z.string().trim().max(150).optional()
});
export const supplierIdSchema = wrap({}, { id });
export const supplierLedgerSchema = wrap({}, { id }, {
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  format: z.enum(["csv", "json"]).optional()
});
export const supplierUpdateSchema = wrap({
  name: z.string().trim().min(1).max(150).optional(),
  companyName: z.string().trim().max(150).optional(),
  contactPerson: z.string().trim().max(150).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().email().max(254).optional(),
  address: z.string().trim().max(500).optional(),
  registration: z.string().trim().max(150).optional()
}, { id });
export const supplierStatusSchema = wrap({ status: z.enum(["active", "inactive"]) }, { id });

export const poListSchema = wrap({}, {}, listQuery);
export const poCreateSchema = wrap({
  supplier: id,
  expectedDate: z.string().datetime().optional(),
  notes: z.string().trim().max(2000).optional(),
  items: z.array(z.object({
    medicine: id,
    qty: z.number().int().positive(),
    cost: z.number().finite().min(0)
  }).strict()).min(1)
});
export const poIdSchema = wrap({}, { id });
export const poUpdateSchema = wrap({
  expectedDate: z.string().datetime().optional(),
  notes: z.string().trim().max(2000).optional(),
  items: z.array(z.object({
    medicine: id,
    qty: z.number().int().positive(),
    cost: z.number().finite().min(0)
  }).strict()).min(1).optional()
}, { id });
export const poActionSchema = wrap({}, { id });
export const poCancelSchema = wrap({ reason: z.string().trim().min(1).max(500).optional() }, { id });

export const receiveSchema = wrap({
  date: z.string().datetime().optional(),
  notes: z.string().trim().max(2000).optional(),
  lines: z.array(z.object({
    medicine: id,
    batchNo: z.string().trim().min(1).max(100),
    expiryDate: z.string().datetime(),
    receivedQty: z.number().int().min(0),
    damagedQty: z.number().int().min(0)
  }).strict()).min(1)
}, { id });

export const paymentListSchema = wrap({}, {}, listQuery);
export const paymentCreateSchema = wrap({
  supplier: id,
  purchaseOrder: id.optional(),
  amount: z.number().finite().positive(),
  method: z.enum(["cash", "bank", "card", "other"]),
  date: z.string().datetime().optional(),
  reference: z.string().trim().max(150).optional()
});
