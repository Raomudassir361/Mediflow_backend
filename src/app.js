import express from "express";
import crypto from "node:crypto";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import { env } from "./config/env.js";
import { connectDatabase } from "./config/db.js";
import { originGuard } from "./middleware/originGuard.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { apiRouter } from "./routes/index.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use((req, res, next) => {
    req.id = crypto.randomUUID();
    res.setHeader("X-Request-ID", req.id);
    next();
  });
  app.use(cors({
    origin(origin, callback) {
      if (!origin || origin === env.WEBSITE_URL || origin === env.DASHBOARD_URL) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true
  }));
  app.use(express.json({
    limit: "100kb",
    verify: (req, res, buffer) => {
      req.rawBody = buffer;
    }
  }));
  app.use(cookieParser());
  app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev", {
    skip: (req) => req.originalUrl.startsWith("/api/v1/auth")
  }));
  app.use((req, res, next) => {
    if (req.path === "/api/v1" || req.path.startsWith("/api/v1/")) {
      return next();
    }
    return notFound(req, res);
  });
  app.use(originGuard);
  app.use(async (req, res, next) => {
    if (req.method === "OPTIONS" || req.path === "/api/v1/health") {
      return next();
    }
    await connectDatabase(env.MONGODB_URI);
    return next();
  });
  app.use("/api/v1", apiRouter);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

export default createApp();
