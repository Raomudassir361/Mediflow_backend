import { Router } from "express";
import { verifyPaymentSignature, handlePaymentWebhook } from "../services/paymentService.js";
import { ApiError } from "../utils/ApiError.js";

export const webhookRouter = Router();

webhookRouter.post("/payment", async (req, res) => {
  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body));
  if (!verifyPaymentSignature(rawBody, req.get("X-MediFlow-Signature"))) {
    throw new ApiError(401, "Invalid webhook signature");
  }
  res.json({ data: await handlePaymentWebhook(req.body) });
});
