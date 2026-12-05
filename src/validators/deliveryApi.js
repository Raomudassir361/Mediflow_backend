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
  read: z.enum(["true", "false"]).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional()
}).strict();

export const deliveryDashboardSchema = wrap();
export const deliveryListSchema = wrap({}, {}, listQuery);
export const deliveryIdSchema = wrap({}, { id });
export const deliveryDeliverSchema = wrap({
  collectedAmount: z.number().finite().nonnegative().optional()
}, { id });
export const deliveryFailSchema = wrap({
  reason: z.string().trim().min(1).max(500)
}, { id });
export const deliveryHistorySchema = wrap({}, {}, listQuery);
export const deliveryProfileSchema = wrap();
export const deliveryProfileUpdateSchema = wrap({
  phone: z.string().trim().max(30).optional(),
  availability: z.enum(["Available", "Busy", "Off Duty"]).optional()
});
export const deliveryNotificationListSchema = wrap({}, {}, listQuery);
export const deliveryNotificationIdSchema = wrap({}, { id });
