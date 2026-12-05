import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/requireRole.js";
import { loadProfile } from "../middleware/loadProfile.js";
import { validate } from "../middleware/validate.js";
import { ROLES } from "../constants/roles.js";
import * as schemas from "../validators/deliveryApi.js";
import * as controller from "../controllers/deliveryApiController.js";

export const deliveryRouter = Router();

deliveryRouter.use(authenticate, requireRole(ROLES.DELIVERY), loadProfile);

deliveryRouter.get("/dashboard", validate(schemas.deliveryDashboardSchema), controller.dashboard);
deliveryRouter.get("/deliveries", validate(schemas.deliveryListSchema), controller.list);
deliveryRouter.get("/deliveries/:id", validate(schemas.deliveryIdSchema), controller.get);
deliveryRouter.post("/deliveries/:id/pickup", validate(schemas.deliveryIdSchema), controller.pickup);
deliveryRouter.post("/deliveries/:id/deliver", validate(schemas.deliveryDeliverSchema), controller.deliver);
deliveryRouter.post("/deliveries/:id/fail", validate(schemas.deliveryFailSchema), controller.fail);
deliveryRouter.get("/history", validate(schemas.deliveryHistorySchema), controller.history);
deliveryRouter.get("/profile", validate(schemas.deliveryProfileSchema), controller.getProfile);
deliveryRouter.put("/profile", validate(schemas.deliveryProfileUpdateSchema), controller.updateProfile);
deliveryRouter.get("/notifications", validate(schemas.deliveryNotificationListSchema), controller.notifications);
deliveryRouter.patch("/notifications/:id/read", validate(schemas.deliveryNotificationIdSchema), controller.markNotificationRead);
deliveryRouter.post("/notifications/read-all", validate(schemas.deliveryProfileSchema), controller.markAllNotificationsRead);
