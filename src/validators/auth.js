import { z } from "zod";

const body = (shape) => z.object({ body: z.object(shape).strict(), params: z.object({}).strict().optional(), query: z.object({}).strict().optional() }).strict();
const emptyRequest = () => z.object({
  body: z.object({}).strict().optional(),
  params: z.object({}).strict().optional(),
  query: z.object({}).strict().optional()
}).strict();
const name = z.string().trim().min(1).max(100);
const email = z.string().trim().email().max(254);
const password = z.string().min(8).max(128);

export const registerSchema = body({
  name,
  email,
  password,
  phone: z.string().trim().regex(/^03\d{9}$/i, "Phone must be exactly 11 digits and start with 03").optional()
});
export const loginSchema = body({ email, password });
export const refreshSchema = emptyRequest();
export const logoutSchema = emptyRequest();
export const changePasswordSchema = body({ oldPassword: password, newPassword: password });
export const forgotPasswordSchema = body({ email });
export const resetPasswordSchema = body({ token: z.string().min(16), password });
export const verifyEmailSchema = body({ token: z.string().min(16) });
export const resendVerificationSchema = body({});
export const acceptInviteSchema = body({ token: z.string().min(16), password });

const pakistanPhone = z.string().trim().regex(
  /^(\+92|0092|0)?3\d{9}$/,
  "Phone must be a valid Pakistan mobile number"
);

export const updateMeSchema = body({
  name: z.string().trim().min(2).max(80),
  phone: pakistanPhone.optional()
});
export const avatarSchema = body({});
export const sessionsSchema = emptyRequest();
export const sessionIdSchema = z.object({
  body: z.object({}).strict().optional(),
  params: z.object({ id: z.string().regex(/^[a-f\d]{32}$/i) }).strict(),
  query: z.object({}).strict().optional()
}).strict();
