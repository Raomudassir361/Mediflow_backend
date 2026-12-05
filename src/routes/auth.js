import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { authRateLimit, loginIpRateLimit, loginEmailRateLimit, uploadRateLimit } from "../middleware/rateLimit.js";
import { requireRole } from "../middleware/requireRole.js";
import { imageUpload } from "../middleware/upload.js";
import { ROLES } from "../constants/roles.js";
import * as schemas from "../validators/auth.js";
import * as controller from "../controllers/authController.js";

export const authRouter = Router();

authRouter.post("/register", authRateLimit, validate(schemas.registerSchema), controller.register);
authRouter.post("/login", loginIpRateLimit, loginEmailRateLimit, validate(schemas.loginSchema), controller.login);
authRouter.post("/refresh", validate(schemas.refreshSchema), controller.refresh);
authRouter.post("/logout", validate(schemas.logoutSchema), controller.logout);
authRouter.get("/me", authenticate, controller.me);
authRouter.put(
  "/me",
  authenticate,
  requireRole(ROLES.SUPER_ADMIN, ROLES.SUPPLIER, ROLES.DELIVERY),
  validate(schemas.updateMeSchema),
  controller.updateMe
);
authRouter.post(
  "/me/avatar",
  authenticate,
  requireRole(ROLES.SUPER_ADMIN, ROLES.SUPPLIER, ROLES.DELIVERY),
  uploadRateLimit,
  imageUpload("avatar"),
  validate(schemas.avatarSchema),
  controller.uploadAvatar
);
authRouter.get("/sessions", authenticate, validate(schemas.sessionsSchema), controller.sessions);
authRouter.delete("/sessions/:id", authenticate, validate(schemas.sessionIdSchema), controller.revokeSession);
authRouter.post("/logout-all", authenticate, validate(schemas.sessionsSchema), controller.logoutAll);
authRouter.post("/change-password", authenticate, validate(schemas.changePasswordSchema), controller.changePassword);
authRouter.post("/forgot-password", authRateLimit, validate(schemas.forgotPasswordSchema), controller.forgotPassword);
authRouter.post("/reset-password", authRateLimit, validate(schemas.resetPasswordSchema), controller.resetPassword);
authRouter.post("/verify-email", validate(schemas.verifyEmailSchema), controller.verifyEmail);
authRouter.post("/resend-verification", authenticate, validate(schemas.resendVerificationSchema), controller.resendVerification);
authRouter.post("/accept-invite", authRateLimit, validate(schemas.acceptInviteSchema), controller.acceptInvite);
