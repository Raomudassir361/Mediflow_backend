import { z } from "zod";

const id = z.string().regex(/^[a-f\d]{24}$/i);
const list = z.object({
  page: z.coerce.number().int().positive().max(1000).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.string().optional(),
  paymentStatus: z.string().optional(),
  sort: z.string().optional()
}).strict();
const wrap = (body = {}, params = {}, query = {}) => z.object({
  body: body instanceof z.ZodObject ? body.optional() : z.object(body).strict().optional(),
  params: params instanceof z.ZodObject ? params.optional() : z.object(params).strict().optional(),
  query: query instanceof z.ZodObject ? query.optional() : z.object(query).strict().optional()
}).strict();

export const orderListSchema = wrap({}, {}, list);
export const orderIdSchema = wrap({}, { id });
export const rejectSchema = wrap({ reason: z.string().trim().min(1).max(500) }, { id });
export const prescriptionSchema = wrap({
  status: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(1000).optional()
}, { id });
export const statusSchema = wrap({
  status: z.enum(["confirmed", "preparing", "ready_for_pickup", "out_for_delivery", "delivered", "cancelled"]),
  note: z.string().trim().max(1000).optional()
}, { id });
export const assignSchema = wrap({
  deliveryBoy: id
}, { id });
export const customerListSchema = wrap({}, {}, list);
export const customerIdSchema = wrap({}, { id });
export const customerStatusSchema = wrap({ status: z.enum(["active", "inactive"]) }, { id });
export const posSchema = wrap({
  items: z.array(z.object({
    medicine: id,
    qty: z.number().int().positive()
  }).strict()).min(1),
  discount: z.number().finite().min(0).optional(),
  paymentMethod: z.enum(["cash", "card"]),
  prescriptionConfirmed: z.boolean().optional()
});
export const returnListSchema = wrap({}, {}, z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.string().optional(),
  sort: z.string().optional()
}).strict());
export const returnIdSchema = wrap({}, { id });
export const returnRejectSchema = wrap({ reason: z.string().trim().min(1).max(500) }, { id });
export const returnInspectSchema = wrap({
  disposition: z.enum(["restock", "discard"]),
  batch: id.optional(),
  note: z.string().trim().max(1000).optional()
}, { id });
export const returnRefundSchema = wrap({
  amount: z.number().finite().positive().optional()
}, { id });
