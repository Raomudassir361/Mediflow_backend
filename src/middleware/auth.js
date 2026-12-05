import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { ApiError } from "../utils/ApiError.js";

export async function authenticate(req, res, next) {
  const authorization = req.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) throw new ApiError(401, "Authentication required");

  let payload;
  try {
    payload = jwt.verify(authorization.slice(7), env.JWT_ACCESS_SECRET);
  } catch {
    throw new ApiError(401, "Authentication required");
  }

  const user = await User.findById(payload.sub).lean();
  if (!user || user.status !== "active" || user.tokenVersion !== payload.tv) {
    throw new ApiError(401, "Authentication required");
  }

  req.user = { id: user._id.toString(), role: user.role };
  return next();
}
