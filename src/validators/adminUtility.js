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

export const dashboardSchema = wrap({}, {}, z.object({
  range: z.enum(["today", "7 days", "30 days", "custom", "7d", "30d", "7D"]).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  interval: z.enum(["daily", "weekly", "monthly"]).optional(),
  mode: z.enum(["daily", "weekly", "monthly"]).optional()
}).strict());

export const notificationListSchema = wrap({}, {}, z.object({
  page: z.coerce.number().int().positive().max(1000).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  search: z.string().trim().max(100).optional(),
  read: z.enum(["true", "false"]).optional(),
  type: z.string().trim().max(100).optional()
}).strict());

export const idSchema = wrap({}, { id });
export const activityListSchema = wrap({}, {}, z.object({
  page: z.coerce.number().int().positive().max(1000).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  sort: z.string().optional(),
  search: z.string().trim().max(100).optional(),
  module: z.string().trim().max(100).optional(),
  action: z.string().trim().max(100).optional(),
  actorRole: z.string().trim().max(100).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  format: z.enum(["csv", "json"]).optional()
}).strict());

export const settingsSectionSchema = wrap({}, { section: z.enum(["general", "payment", "delivery", "website"]) });
export const settingsUpdateSchema = wrap({
  values: z.record(z.string(), z.any())
}, { section: z.enum(["general", "payment", "delivery", "website"]) });
