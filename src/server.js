import fs from "node:fs";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { env } from "./config/env.js";
import { connectDatabase } from "./config/db.js";
import { createApp } from "./app.js";
import { logger } from "./utils/logger.js";

const app = createApp();
let server;

const isDirectExecution = !process.env.VERCEL &&
  Boolean(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  try {
    await connectDatabase(env.MONGODB_URI);
    server = app.listen(env.PORT, () => {
      logger.info("MediFlow API started", { port: env.PORT });
    });
  } catch (error) {
    logger.error("Failed to start MediFlow API", { message: error.message });
    process.exit(1);
  }

  async function shutdown(signal) {
    logger.info("Shutting down", { signal });
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.disconnect();
    process.exit(0);
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

export default app;
