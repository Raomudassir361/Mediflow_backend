import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/requireRole.js";
import { loadProfile } from "../middleware/loadProfile.js";
import { validate } from "../middleware/validate.js";
import { ROLES } from "../constants/roles.js";
import * as schemas from "../validators/supplier.js";
import * as controller from "../controllers/supplierController.js";

export const supplierRouter = Router();

supplierRouter.use(authenticate, requireRole(ROLES.SUPPLIER), loadProfile);

supplierRouter.get("/dashboard", validate(schemas.supplierDashboardSchema), controller.dashboard);
supplierRouter.get("/purchase-orders", validate(schemas.supplierPurchaseListSchema), controller.listPurchaseOrders);
supplierRouter.get("/purchase-orders/:id", validate(schemas.supplierIdSchema), controller.getPurchaseOrder);
supplierRouter.post("/purchase-orders/:id/accept", validate(schemas.supplierIdSchema), controller.acceptPurchaseOrder);
supplierRouter.post("/purchase-orders/:id/reject", validate(schemas.supplierRejectSchema), controller.rejectPurchaseOrder);
supplierRouter.patch("/purchase-orders/:id/dispatch", validate(schemas.supplierDispatchSchema), controller.dispatchPurchaseOrder);

supplierRouter.get("/ledger", validate(schemas.supplierLedgerSchema), controller.ledger);
supplierRouter.get("/payments", validate(schemas.supplierPaymentsSchema), controller.payments);
supplierRouter.get("/profile", validate(schemas.supplierProfileSchema), controller.getProfile);
supplierRouter.put("/profile", validate(schemas.supplierProfileUpdateSchema), controller.updateProfile);

supplierRouter.get("/notifications", validate(schemas.supplierNotificationListSchema), controller.notifications);
supplierRouter.patch("/notifications/:id/read", validate(schemas.supplierNotificationIdSchema), controller.markNotificationRead);
supplierRouter.post("/notifications/read-all", validate(schemas.supplierProfileSchema), controller.markAllNotificationsRead);
