import argon2 from "argon2";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { Customer } from "../models/Customer.js";
import { Supplier } from "../models/Supplier.js";
import { DeliveryBoy } from "../models/DeliveryBoy.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { OneTimeToken } from "../models/OneTimeToken.js";
import { ROLES } from "../constants/roles.js";
import { USER_STATUS } from "../constants/statuses.js";
import { ApiError } from "../utils/ApiError.js";
import { sha256, randomToken } from "../utils/hash.js";
import { createAccessToken, createRefreshSession, rotateRefreshToken } from "./tokenService.js";
import { sendVerificationEmail, sendResetEmail, sendInvitationEmail } from "./emailService.js";
import { logActivity } from "./activityLogService.js";

const DUMMY_HASH = "$argon2id$v=19$m=65536,t=3,p=4$TUVkaUZsb3c$QjQqNnQ0Y2gk";

function passwordErrors(password) {
  const errors = {};
  if (!password || password.length < 8 || password.length > 128) {
    errors.password = "Password must be 8 to 128 characters";
  } else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    errors.password = "Password must contain at least one letter and one number";
  }
  return errors;
}

export async function register(body, verificationSender = sendVerificationEmail) {
  const existing = await User.findOne({ email: body.email.toLowerCase() }).lean();
  if (existing) throw new ApiError(409, "A record with this value already exists");

  const passwordErrorsFound = passwordErrors(body.password);
  if (Object.keys(passwordErrorsFound).length) {
    throw new ApiError(400, "Validation failed", passwordErrorsFound);
  }

  const passwordHash = await argon2.hash(body.password, { type: argon2.argon2id });
  const user = await User.create({
    email: body.email,
    passwordHash,
    role: ROLES.CUSTOMER,
    status: USER_STATUS.ACTIVE,
    emailVerified: false
  });
  let customer;
  try {
    customer = await Customer.create({
      name: body.name,
      phone: body.phone || "",
      status: "active",
      user: user._id
    });
    user.profileModel = "Customer";
    user.profileId = customer._id;
    await user.save();

    await issueOneTimeToken(user, "verify_email", 24 * 60 * 60 * 1000, verificationSender);
  } catch (error) {
    if (customer) await Customer.deleteOne({ _id: customer._id });
    await User.deleteOne({ _id: user._id });
    throw error;
  }
  return { id: user._id.toString(), email: user.email, role: user.role };
}

export async function issueOneTimeToken(user, type, ttl, sender) {
  const token = randomToken(32);
  const record = await OneTimeToken.create({
    user: user._id,
    type,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + ttl)
  });
  try {
    await sender(user.email, token);
  } catch (error) {
    await OneTimeToken.deleteOne({ _id: record._id });
    throw error;
  }
  return token;
}

export async function login(body, client, request) {
  const user = await User.findOne({ email: body.email.toLowerCase() });
  console.log(JSON.stringify({
    diagnostic: "login",
    email: body.email.toLowerCase(),
    userFound: Boolean(user),
    role: user?.role,
    status: user?.status,
  }));
  if (!user) await argon2.verify(DUMMY_HASH, body.password).catch(() => {});
  const genericError = () => new ApiError(401, "Invalid email or password");
  if (!user) throw genericError();

  const allowedClient = client === "website"
    ? user.role === ROLES.CUSTOMER
    : [ROLES.SUPER_ADMIN, ROLES.SUPPLIER, ROLES.DELIVERY].includes(user.role);
  if (!allowedClient || user.status !== USER_STATUS.ACTIVE) throw genericError();

  if (user.lockUntil && user.lockUntil > new Date()) throw new ApiError(423, "Account is temporarily locked");
  if (user.lockUntil && user.lockUntil <= new Date()) {
    user.lockUntil = null;
    user.failedLoginCount = 0;
  }
  if (!(await argon2.verify(user.passwordHash, body.password))) {
    user.failedLoginCount += 1;
    if (user.failedLoginCount >= 5) {
      user.lockUntil = new Date(Date.now() + 15 * 60 * 1000);
    }
    await user.save();
    throw genericError();
  }

  user.failedLoginCount = 0;
  user.lockUntil = null;
  user.lastLoginAt = new Date();
  await user.save();
  const { token } = await createRefreshSession(user, client, request);
  return {
    accessToken: createAccessToken(user),
    refreshToken: token,
    user: { id: user._id.toString(), email: user.email, role: user.role }
  };
}

export async function refresh(refreshToken, client, request) {
  if (!refreshToken) throw new ApiError(401, "Refresh session is invalid");
  const record = await RefreshToken.findOne({ tokenHash: sha256(refreshToken), client });
  if (!record) throw new ApiError(401, "Refresh session is invalid");
  if (record.revokedAt) {
    await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { revokedAt: new Date() });
    throw new ApiError(401, "Refresh session reuse detected");
  }
  if (record.expiresAt <= new Date()) throw new ApiError(401, "Refresh session is invalid");

  const user = await User.findById(record.user).lean();
  if (!user || user.status !== USER_STATUS.ACTIVE) throw new ApiError(401, "Refresh session is invalid");
  const token = await rotateRefreshToken(record, user, client, request);
  return { accessToken: createAccessToken(user), refreshToken: token };
}

export async function logout(refreshToken, client) {
  if (refreshToken) {
    await RefreshToken.updateOne(
      { tokenHash: sha256(refreshToken), client },
      { $set: { revokedAt: new Date() } }
    );
  }
}

export async function getMe(userId) {
  const user = await User.findById(userId).lean();
  if (!user) throw new ApiError(401, "Authentication required");

  let profile = null;
  if (user.profileId) {
    if (user.profileModel === "Customer") profile = await Customer.findById(user.profileId).lean();
    if (user.profileModel === "Supplier") profile = await Supplier.findById(user.profileId).lean();
    if (user.profileModel === "DeliveryBoy") profile = await DeliveryBoy.findById(user.profileId).lean();
  }
  return {
    id: user._id.toString(),
    email: user.email,
    role: user.role,
    name: user.name || profile?.name || profile?.contactPerson || null,
    phone: user.phone || profile?.phone || null,
    avatar: user.avatar || null
  };
}

export async function updateMe(userId, input) {
  const user = await User.findById(userId);
  if (!user || ![ROLES.SUPER_ADMIN, ROLES.SUPPLIER, ROLES.DELIVERY].includes(user.role)) {
    throw new ApiError(403, "Only staff accounts can update this profile");
  }

  const session = await mongoose.startSession();
  const write = async (transactionSession) => {
    user.name = input.name;
    if (Object.prototype.hasOwnProperty.call(input, "phone")) user.phone = input.phone;
    await user.save(transactionSession ? { session: transactionSession } : {});

    if (user.profileModel === "Supplier" && user.profileId) {
      await Supplier.updateOne(
        { _id: user.profileId, user: user._id },
        { $set: { contactPerson: input.name, ...(Object.prototype.hasOwnProperty.call(input, "phone") ? { phone: input.phone } : {}) } },
        transactionSession ? { session: transactionSession } : {}
      );
    }
    if (user.profileModel === "DeliveryBoy" && user.profileId) {
      await DeliveryBoy.updateOne(
        { _id: user.profileId, user: user._id },
        { $set: { name: input.name, ...(Object.prototype.hasOwnProperty.call(input, "phone") ? { phone: input.phone } : {}) } },
        transactionSession ? { session: transactionSession } : {}
      );
    }
    await logActivity({
      action: "staff_profile_updated",
      module: "auth",
      description: "Updated staff profile",
      refModel: "User",
      refId: user._id,
      actorRole: user.role,
      actorName: input.name
    }, { session: transactionSession });
  };
  if (process.env.NODE_ENV === "test") {
    await write(null);
  } else {
    try {
      await session.withTransaction(() => write(session));
    } finally {
      await session.endSession();
    }
  }
  if (process.env.NODE_ENV === "test") await session.endSession();
  return getMe(userId);
}

export async function updateAvatar(userId, avatar) {
  const user = await User.findById(userId);
  if (!user || ![ROLES.SUPER_ADMIN, ROLES.SUPPLIER, ROLES.DELIVERY].includes(user.role)) {
    throw new ApiError(403, "Only staff accounts can update an avatar");
  }
  user.avatar = avatar;
  await user.save();
  await logActivity({
    action: "staff_avatar_updated",
    module: "auth",
    description: "Updated staff avatar",
    refModel: "User",
    refId: user._id,
    actorRole: user.role,
    actorName: user.name || null
  });
  return getMe(userId);
}

function sessionDevice(userAgent) {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "iPhone/iPad";
  if (/Android/i.test(userAgent)) return "Android";
  if (/Edg\//i.test(userAgent)) return "Edge";
  if (/Firefox/i.test(userAgent)) return "Firefox";
  if (/Chrome|Chromium/i.test(userAgent)) return "Chrome";
  if (/Safari/i.test(userAgent)) return "Safari";
  return "Browser";
}

export async function listSessions(userId, client, refreshToken) {
  const now = new Date();
  const records = await RefreshToken.find({
    user: userId,
    revokedAt: null,
    expiresAt: { $gt: now }
  }).sort({ sessionStartedAt: 1, createdAt: 1 }).lean();

  let currentFamily = null;
  if (refreshToken) {
    const current = await RefreshToken.findOne({ tokenHash: sha256(refreshToken), client }).lean();
    currentFamily = current?.family || null;
  }

  const families = new Map();
  for (const record of records) {
    const existing = families.get(record.family);
    if (!existing) {
      families.set(record.family, record);
    } else if ((record.lastUsedAt || record.updatedAt) > (existing.lastUsedAt || existing.updatedAt)) {
      families.set(record.family, record);
    }
  }

  return [...families.entries()].map(([family, record]) => ({
    id: family,
    device: sessionDevice(record.userAgent || ""),
    ip: record.ip || null,
    sessionStartedAt: record.sessionStartedAt || record.createdAt,
    lastUsedAt: record.lastUsedAt || record.updatedAt || record.createdAt,
    current: family === currentFamily
  }));
}

export async function revokeSession(userId, client, refreshToken, family) {
  const record = await RefreshToken.findOne({
    user: userId,
    family,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  });
  if (!record) throw new ApiError(404, "Session not found");

  let current = false;
  if (refreshToken) {
    const currentRecord = await RefreshToken.findOne({ tokenHash: sha256(refreshToken), client, family }).lean();
    current = Boolean(currentRecord);
  }
  await RefreshToken.updateMany({ user: userId, family, revokedAt: null }, { $set: { revokedAt: new Date() } });
  return { current };
}

export async function logoutAll(userId) {
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}

export async function changePassword(userId, oldPassword, newPassword) {
  const errors = passwordErrors(newPassword);
  if (Object.keys(errors).length) throw new ApiError(400, "Validation failed", errors);
  const user = await User.findById(userId);
  if (!user || !(await argon2.verify(user.passwordHash, oldPassword))) {
    throw new ApiError(401, "Current password is incorrect");
  }
  user.passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
  user.tokenVersion += 1;
  await user.save();
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
}

export async function forgotPassword(email) {
  const user = await User.findOne({ email: email.toLowerCase() }).lean();
  if (user) await issueOneTimeToken(user, "reset_password", 60 * 60 * 1000, sendResetEmail);
}

export async function resetPassword(token, password) {
  const errors = passwordErrors(password);
  if (Object.keys(errors).length) throw new ApiError(400, "Validation failed", errors);
  const record = await OneTimeToken.findOne({
    tokenHash: sha256(token),
    type: "reset_password",
    usedAt: null,
    expiresAt: { $gt: new Date() }
  });
  if (!record) throw new ApiError(400, "Reset link is invalid or expired");
  const user = await User.findById(record.user);
  if (!user) throw new ApiError(400, "Reset link is invalid or expired");
  user.passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  user.tokenVersion += 1;
  await user.save();
  record.usedAt = new Date();
  await record.save();
  await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { revokedAt: new Date() });
}

export async function verifyEmail(token) {
  const record = await OneTimeToken.findOne({
    tokenHash: sha256(token),
    type: "verify_email",
    usedAt: null,
    expiresAt: { $gt: new Date() }
  });
  if (!record) throw new ApiError(400, "Verification link is invalid or expired");
  await User.updateOne({ _id: record.user }, { $set: { emailVerified: true } });
  record.usedAt = new Date();
  await record.save();
}

export async function resendVerification(userId) {
  const user = await User.findById(userId);
  if (!user) throw new ApiError(401, "Authentication required");
  if (user.emailVerified) return;
  await issueOneTimeToken(user, "verify_email", 24 * 60 * 60 * 1000, sendVerificationEmail);
}

export async function acceptInvitation(token, password) {
  const errors = passwordErrors(password);
  if (Object.keys(errors).length) throw new ApiError(400, "Validation failed", errors);
  const record = await OneTimeToken.findOne({
    tokenHash: sha256(token),
    type: "invite",
    usedAt: null,
    expiresAt: { $gt: new Date() }
  });
  if (!record) throw new ApiError(400, "Invitation is invalid or expired");
  const user = await User.findById(record.user);
  if (!user || user.status !== USER_STATUS.INVITED) throw new ApiError(400, "Invitation is invalid or expired");
  user.passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  user.status = USER_STATUS.ACTIVE;
  user.emailVerified = true;
  await user.save();
  record.usedAt = new Date();
  await record.save();
}
