import { z } from "zod";

const emptyToUndefined = (schema) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? undefined : value), schema);

const originUrl = z
  .string()
  .trim()
  .url()
  .refine((value) => {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  }, "Origin URL must use http or https")
  .transform((value) => new URL(value).origin);

const envSchema = z.object({
  NODE_ENV: emptyToUndefined(z.enum(["development", "test", "production"]).default("development")),
  PORT: emptyToUndefined(z.coerce.number().int().positive().default(5000)),
  WEBSITE_URL: originUrl,
  DASHBOARD_URL: originUrl,
  MONGODB_URI: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(10),
  ACCESS_TOKEN_TTL: emptyToUndefined(z.string().default("15m")),
  REFRESH_TOKEN_TTL_DAYS: emptyToUndefined(z.coerce.number().int().positive().default(7)),
  COOKIE_SAMESITE: emptyToUndefined(z.enum(["lax", "none"]).default("lax")),
  ADMIN_NAME: emptyToUndefined(z.string().min(1).optional()),
  ADMIN_EMAIL: emptyToUndefined(z.string().email().optional()),
  ADMIN_PASSWORD: emptyToUndefined(z.string().min(8).optional()),
  SMTP_HOST: emptyToUndefined(z.string().optional()),
  SMTP_PORT: emptyToUndefined(z.coerce.number().int().positive().default(587)),
  SMTP_USER: emptyToUndefined(z.string().optional()),
  SMTP_PASS: emptyToUndefined(z.string().optional()),
  EMAIL_FROM: emptyToUndefined(z.string().min(1).default("MediFlow <no-reply@example.com>")),
  CLOUDINARY_CLOUD_NAME: emptyToUndefined(z.string().optional()),
  CLOUDINARY_API_KEY: emptyToUndefined(z.string().optional()),
  CLOUDINARY_API_SECRET: emptyToUndefined(z.string().optional()),
  PAYMENT_WEBHOOK_SECRET: emptyToUndefined(z.string().optional()),
  SIGNED_URL_TTL_SECONDS: emptyToUndefined(z.coerce.number().int().positive().default(600))
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const fields = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  const message = `Invalid environment configuration:\n${fields.join("\n")}`;
  process.stderr.write(`${message}\n`);
  throw new Error(message);
}

export const env = parsed.data;
