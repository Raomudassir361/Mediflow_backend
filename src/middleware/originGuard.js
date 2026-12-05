import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

export function originGuard(req, res, next) {
  const path = req.originalUrl.split("?")[0];
  if (path.endsWith("/health") || path.includes("/webhooks")) return next();

  const origin = req.get("Origin");
  if (origin !== env.WEBSITE_URL && origin !== env.DASHBOARD_URL) {
    throw new ApiError(403, "Origin is not allowed");
  }

  req.client = origin === env.WEBSITE_URL ? "website" : "dashboard";
  if (path.includes("/store") && req.client !== "website") {
    throw new ApiError(403, "This area is only available from the website");
  }
  if (["/admin", "/supplier", "/delivery"].some((prefix) => path.includes(prefix)) &&
      req.client !== "dashboard") {
    throw new ApiError(403, "This area is only available from the dashboard");
  }
  return next();
}
