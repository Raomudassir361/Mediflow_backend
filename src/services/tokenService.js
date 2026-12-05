import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { sha256, randomToken } from "../utils/hash.js";

export function createAccessToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, tv: user.tokenVersion },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.ACCESS_TOKEN_TTL }
  );
}

export async function createRefreshSession(user, client, request) {
  const token = randomToken(32);
  const family = randomToken(16);
  const now = new Date();
  await RefreshToken.create({
    user: user._id,
    tokenHash: sha256(token),
    family,
    client,
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    sessionStartedAt: now,
    lastUsedAt: now,
    userAgent: request.get("user-agent") || "",
    ip: request.ip
  });
  return { token, family };
}

export async function rotateRefreshToken(record, user, client, request) {
  const token = randomToken(32);
  const now = new Date();
  await RefreshToken.create({
    user: user._id,
    tokenHash: sha256(token),
    family: record.family,
    client,
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    sessionStartedAt: record.sessionStartedAt || record.createdAt || now,
    lastUsedAt: now,
    userAgent: request.get("user-agent") || "",
    ip: request.ip
  });
  record.lastUsedAt = now;
  record.revokedAt = new Date();
  await record.save();
  return token;
}
