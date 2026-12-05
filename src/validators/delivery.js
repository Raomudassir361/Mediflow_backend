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
  status: z.string().optional(),
  availability: z.enum(["Available", "Busy", "Off Duty"]).optional(),
  deliveryBoy: id.optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  sort: z.string().optional()
}).strict();

export const deliveryBoyListSchema = wrap({}, {}, listQuery);
export const deliveryBoyCreateSchema = wrap({
  employeeId: z.string().trim().max(100).optional(),
  name: z.string().trim().min(1).max(150),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().email().max(254),
  availability: z.enum(["Available", "Busy", "Off Duty"]).optional()
});
export const deliveryBoyIdSchema = wrap({}, { id });
export const deliveryBoyUpdateSchema = wrap({
  employeeId: z.string().trim().min(1).max(100).optional(),
  name: z.string().trim().min(1).max(150).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().email().max(254).optional(),
  availability: z.enum(["Available", "Busy", "Off Duty"]).optional()
}, { id });
export const deliveryBoyStatusSchema = wrap({
  status: z.enum(["active", "inactive"])
}, { id });
export const assignSchema = wrap({
  order: id,
  deliveryBoy: id
});
export const reassignSchema = wrap({
  deliveryBoy: id
}, { id });
export const deliveryListSchema = wrap({}, {}, listQuery);
export const deliveryHistorySchema = wrap({}, {}, listQuery);
export const unassignedSchema = wrap({}, {}, listQuery);
