import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/requireRole.js";
import { loadProfile } from "../middleware/loadProfile.js";
import { validate } from "../middleware/validate.js";
import { prescriptionUpload } from "../middleware/upload.js";
import { ROLES } from "../constants/roles.js";
import * as schemas from "../validators/store.js";
import * as controller from "../controllers/storeController.js";
import { createPaymentSession } from "../services/paymentService.js";

export const storeRouter = Router();

const publicCache = (req, res, next) => {
  res.setHeader("Cache-Control", "private, max-age=60");
  next();
};

storeRouter.get("/home", publicCache, controller.home);
storeRouter.get("/categories", publicCache, controller.categories);
storeRouter.get("/medicines", publicCache, validate(schemas.publicListSchema), controller.medicines);
storeRouter.get("/medicines/:id", publicCache, validate(schemas.idSchema), controller.medicine);
storeRouter.get("/settings", publicCache, controller.settings);

storeRouter.use(authenticate, requireRole(ROLES.CUSTOMER), loadProfile);

storeRouter.get("/me", controller.me);
storeRouter.put("/me", validate(schemas.profileUpdateSchema), controller.updateMe);
storeRouter.get("/me/addresses", controller.listAddresses);
storeRouter.post("/me/addresses", validate(schemas.addressCreateSchema), controller.addAddress);
storeRouter.put("/me/addresses/:id", validate(schemas.addressUpdateSchema), controller.updateAddress);
storeRouter.delete("/me/addresses/:id", validate(schemas.addressIdSchema), controller.deleteAddress);

storeRouter.post("/orders", validate(schemas.checkoutSchema), controller.checkout);
storeRouter.get("/orders", validate(schemas.orderListSchema), controller.listOrders);
storeRouter.get("/orders/:id", validate(schemas.orderIdSchema), controller.getOrder);
storeRouter.post("/orders/:id/cancel", validate(schemas.cancelOrderSchema), controller.cancelOrder);
storeRouter.get("/orders/:id/invoice", validate(schemas.orderIdSchema), controller.invoice);

storeRouter.post("/returns", validate(schemas.returnCreateSchema), controller.createReturn);
storeRouter.get("/returns", validate(schemas.returnListSchema), controller.listReturns);

storeRouter.post("/uploads/prescription", prescriptionUpload("prescription"), controller.uploadPrescription);
storeRouter.post("/payments/:orderId/session", validate(schemas.paymentSessionSchema), async (req, res) => {
  res.status(201).json({ data: await createPaymentSession(req.customer, req.params.orderId) });
});
