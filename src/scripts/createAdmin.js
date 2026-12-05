import argon2 from "argon2";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { connectDatabase } from "../config/db.js";
import { User } from "../models/User.js";
import { ROLES } from "../constants/roles.js";
import { USER_STATUS } from "../constants/statuses.js";
import { logger } from "../utils/logger.js";

if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
  throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required");
}
if (!/[A-Za-z]/.test(env.ADMIN_PASSWORD) || !/[0-9]/.test(env.ADMIN_PASSWORD)) {
  throw new Error("ADMIN_PASSWORD must contain at least one letter and one number");
}

await connectDatabase(env.MONGODB_URI);
const existing = await User.findOne({ role: ROLES.SUPER_ADMIN }).lean();
if (existing) {
  await mongoose.disconnect();
  throw new Error("A super admin already exists");
}

const passwordHash = await argon2.hash(env.ADMIN_PASSWORD, { type: argon2.argon2id });
await User.create({
  email: env.ADMIN_EMAIL,
  passwordHash,
  name: env.ADMIN_NAME || "MediFlow Admin",
  role: ROLES.SUPER_ADMIN,
  status: USER_STATUS.ACTIVE,
  emailVerified: true
});
logger.info("Super admin created");
await mongoose.disconnect();
