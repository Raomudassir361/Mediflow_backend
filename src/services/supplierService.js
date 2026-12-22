import argon2 from "argon2";
import mongoose from "mongoose";
import { Supplier } from "../models/Supplier.js";
import { User } from "../models/User.js";
import { OneTimeToken } from "../models/OneTimeToken.js";
import { LedgerEntry } from "../models/LedgerEntry.js";
import { SupplierPayment } from "../models/SupplierPayment.js";
import { ROLES } from "../constants/roles.js";
import { USER_STATUS } from "../constants/statuses.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { sha256 } from "../utils/hash.js";
import { issueOneTimeToken } from "./authService.js";
import { sendInvitationEmail } from "./emailService.js";
import { logActivity } from "./activityLogService.js";
import { notifyAdmin } from "./notificationService.js";

export async function listSuppliers(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.search) filter.$or = [
    { name: { $regex: query.search, $options: "i" } },
    { companyName: { $regex: query.search, $options: "i" } },
    { email: { $regex: query.search, $options: "i" } }
  ];
  const [data, total] = await Promise.all([
    Supplier.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    Supplier.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function createSupplier(input) {
  const existing = await User.findOne({ email: input.email.toLowerCase() }).lean();
  if (existing) throw new ApiError(409, "A record with this value already exists");

  const passwordHash = await argon2.hash(randomPlaceholder(), { type: argon2.argon2id });
  const user = await User.create({
    email: input.email,
    passwordHash,
    role: ROLES.SUPPLIER,
    status: USER_STATUS.INVITED,
    emailVerified: false,
    name: input.contactPerson || input.name,
    phone: input.phone || null
  });
  const supplier = await Supplier.create({ ...input, email: input.email.toLowerCase(), user: user._id });
  user.profileModel = "Supplier";
  user.profileId = supplier._id;
  await user.save();
  await issueOneTimeToken(user, "invite", 48 * 60 * 60 * 1000, sendInvitationEmail);
  await logActivity({
    action: "supplier_invited",
    module: "suppliers",
    description: `Created supplier ${supplier.name} and sent an invitation`,
    refModel: "Supplier",
    refId: supplier._id,
    actorRole: "super_admin"
  });
  await notifyAdmin({
    type: "supplier_invited",
    title: "Supplier invited",
    message: `${supplier.name} was added as a supplier`,
    link: `/admin/suppliers/${supplier._id}`
  });
  return supplier;
}

function randomPlaceholder() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function getSupplier(id) {
  const supplier = await Supplier.findById(id).lean();
  if (!supplier) throw new ApiError(404, "Supplier not found");
  return supplier;
}

export async function updateSupplier(id, input) {
  const supplier = await Supplier.findByIdAndUpdate(id, input, { new: true, runValidators: true });
  if (!supplier) throw new ApiError(404, "Supplier not found");
  return supplier;
}

export async function setSupplierStatus(id, status) {
  const supplier = await Supplier.findById(id);
  if (!supplier) throw new ApiError(404, "Supplier not found");
  supplier.status = status;
  await supplier.save();
  if (supplier.user && status === "inactive") {
    await User.updateOne({ _id: supplier.user }, { $set: { status: "inactive" } });
  }
  return supplier;
}

export async function resendSupplierInvitation(id) {
  const supplier = await Supplier.findById(id);
  if (!supplier) throw new ApiError(404, "Supplier not found");
  if (!supplier.user) throw new ApiError(409, "Supplier has no invitation account");
  const user = await User.findById(supplier.user);
  if (!user) throw new ApiError(409, "Supplier invitation account no longer exists");
  const token = await issueOneTimeToken(user, "invite", 48 * 60 * 60 * 1000, sendInvitationEmail);
  await OneTimeToken.updateMany(
    { user: user._id, type: "invite", usedAt: null, tokenHash: { $ne: sha256(token) } },
    { $set: { usedAt: new Date() } }
  );
  return supplier;
}

export async function cancelSupplierInvitation(id) {
  const supplier = await Supplier.findById(id);
  if (!supplier) throw new ApiError(404, "Supplier not found");
  if (supplier.user) {
    await OneTimeToken.updateMany(
      { user: supplier.user, type: "invite", usedAt: null },
      { $set: { usedAt: new Date() } }
    );
  }
  return supplier;
}

export async function getSupplierLedger(id, query) {
  await getSupplier(id);
  const { page, limit, skip } = getPagination(query);
  const filter = { supplier: id };
  if (query.from || query.to) {
    filter.date = {};
    if (query.from) filter.date.$gte = new Date(query.from);
    if (query.to) filter.date.$lte = new Date(query.to);
  }
  const [data, total] = await Promise.all([
    LedgerEntry.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    LedgerEntry.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}
