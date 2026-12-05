import { z } from "zod";

const id = z.string().regex(/^[a-f\d]{24}$/i);
const wrap = (body = {}, params = {}, query = {}) => z.object({
  body: body instanceof z.ZodObject ? body.optional() : z.object(body).strict().optional(),
  params: params instanceof z.ZodObject ? params.optional() : z.object(params).strict().optional(),
  query: query instanceof z.ZodObject ? query.optional() : z.object(query).strict().optional()
}).strict();

const listQuery = z.object({
  page: z.coerce.number().int().positive().max(1000).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  category: id.optional(),
  prescription: z.enum(["true", "false"]).optional(),
  sort: z.string().optional(),
  status: z.string().optional()
}).strict();

export const publicListSchema = wrap({}, {}, listQuery);
export const idSchema = wrap({}, { id });
export const profileUpdateSchema = wrap({
  name: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().max(30).optional()
});
export const addressCreateSchema = wrap({
  label: z.string().trim().max(50).optional(),
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(1).max(30),
  city: z.string().trim().min(1).max(100),
  area: z.string().trim().min(1).max(100),
  line1: z.string().trim().min(1).max(300),
  isDefault: z.boolean().optional()
});
export const addressUpdateSchema = wrap({
  label: z.string().trim().max(50).optional(),
  name: z.string().trim().min(1).max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  city: z.string().trim().max(100).optional(),
  area: z.string().trim().max(100).optional(),
  line1: z.string().trim().max(300).optional(),
  isDefault: z.boolean().optional()
}, { id });
export const addressIdSchema = wrap({}, { id });
export const checkoutSchema = wrap({
  address: id,
  paymentMethod: z.enum(["cod", "online"]),
  prescriptionFiles: z.array(z.string().trim().min(1)).optional(),
  items: z.array(z.object({
    medicine: id,
    qty: z.number().int().positive()
  }).strict()).min(1)
});
export const orderIdSchema = wrap({}, { id });
export const cancelOrderSchema = wrap({
  reason: z.string().trim().max(500).optional()
}, { id });
export const orderListSchema = wrap({}, {}, listQuery);
export const returnCreateSchema = wrap({
  order: id,
  medicine: id,
  qty: z.number().int().positive(),
  reason: z.string().trim().min(1).max(1000)
});
export const returnListSchema = wrap({}, {}, listQuery);
export const paymentSessionSchema = wrap({}, { orderId: id });
