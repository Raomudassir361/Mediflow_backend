import { z } from "zod";

const id = z.string().regex(/^[a-f\d]{24}$/i);
const optionalObject = (shape) => shape instanceof z.ZodObject
  ? shape.optional()
  : z.object(shape).strict().optional();
const wrap = (body = {}, params = {}, query = {}) => z.object({
  body: optionalObject(body),
  params: optionalObject(params),
  query: optionalObject(query)
}).strict();

const listQuery = z.object({
  page: z.coerce.number().int().positive().max(1000).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.literal("").optional(),
  status: z.string().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  read: z.enum(["true", "false"]).optional(),
  format: z.enum(["csv", "json"]).optional()
}).strict();

export const supplierDashboardSchema = wrap();
export const supplierPurchaseListSchema = wrap({}, {}, listQuery);
export const supplierIdSchema = wrap({}, { id });
export const supplierRejectSchema = wrap({
  reason: z.string().trim().min(1).max(500)
}, { id });
export const supplierDispatchSchema = wrap({
  dispatchNote: z.string().trim().min(1).max(1000),
  expectedDeliveryDate: z.string().datetime().optional()
}, { id });
export const supplierLedgerSchema = wrap({}, {}, listQuery);
export const supplierPaymentsSchema = wrap({}, {}, listQuery);
export const supplierProfileSchema = wrap();
export const supplierProfileUpdateSchema = wrap({
  companyName: z.string().trim().max(150).optional(),
  contactPerson: z.string().trim().max(150).optional(),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(500).optional()
});
export const supplierNotificationListSchema = wrap({}, {}, listQuery);
export const supplierNotificationIdSchema = wrap({}, { id });
