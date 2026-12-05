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

const reportQuery = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
  daily: z.enum(["true", "false"]).optional(),
  weekly: z.enum(["true", "false"]).optional(),
  monthly: z.enum(["true", "false"]).optional(),
  yearly: z.enum(["true", "false"]).optional()
}).strict();

const expenseQuery = z.object({
  page: z.coerce.number().int().positive().max(1000).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().trim().max(100).optional(),
  status: z.enum(["active", "void"]).optional(),
  category: z.enum(["Rent", "Electricity", "Internet", "Salaries", "Packaging", "Delivery", "Maintenance", "Other"]).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  format: z.enum(["csv", "json"]).optional(),
  sort: z.string().optional()
}).strict();

export const expenseListSchema = wrap({}, {}, expenseQuery);
export const expenseCreateSchema = wrap({
  title: z.string().trim().min(1).max(150),
  category: z.enum(["Rent", "Electricity", "Internet", "Salaries", "Packaging", "Delivery", "Maintenance", "Other"]),
  amount: z.number().finite().positive(),
  date: z.string().datetime().optional(),
  method: z.enum(["cash", "bank", "card", "other"]).optional(),
  reference: z.string().trim().max(150).optional(),
  description: z.string().trim().max(2000).optional(),
  receipt: z.string().url().optional()
});
export const expenseIdSchema = wrap({}, { id });
export const expenseUpdateSchema = wrap({
  title: z.string().trim().min(1).max(150).optional(),
  category: z.enum(["Rent", "Electricity", "Internet", "Salaries", "Packaging", "Delivery", "Maintenance", "Other"]).optional(),
  amount: z.number().finite().positive().optional(),
  date: z.string().datetime().optional(),
  method: z.enum(["cash", "bank", "card", "other"]).optional(),
  reference: z.string().trim().max(150).optional(),
  description: z.string().trim().max(2000).optional(),
  receipt: z.string().url().optional()
}, { id });
export const expenseVoidSchema = wrap({
  reason: z.string().trim().min(1).max(500)
}, { id });
export const reportSchema = wrap({}, {}, reportQuery);
