import { Router } from "express";
import { authRouter } from "./auth.js";
import { adminRouter } from "./admin.js";
import { storeRouter } from "./store.js";
import { webhookRouter } from "./webhooks.js";
import { supplierRouter } from "./supplier.js";
import { deliveryRouter } from "./delivery.js";

export const apiRouter = Router();

apiRouter.get("/health", (req, res) => {
  res.json({ data: { status: "ok" } });
});
apiRouter.use("/auth", authRouter);
apiRouter.use("/admin", adminRouter);
apiRouter.use("/store", storeRouter);
apiRouter.use("/webhooks", webhookRouter);
apiRouter.use("/supplier", supplierRouter);
apiRouter.use("/delivery", deliveryRouter);
