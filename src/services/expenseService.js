import mongoose from "mongoose";
import { Expense } from "../models/Expense.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { roundMoney } from "../utils/roundMoney.js";
import { logActivity } from "./activityLogService.js";

export async function listExpenses(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.category) filter.category = query.category;
  if (query.search) {
    filter.$or = [
      { title: { $regex: query.search, $options: "i" } },
      { reference: { $regex: query.search, $options: "i" } }
    ];
  }
  if (query.from || query.to) {
    filter.date = {};
    if (query.from) filter.date.$gte = new Date(query.from);
    if (query.to) filter.date.$lte = new Date(query.to);
  }
  const [data, total] = await Promise.all([
    Expense.find(filter).sort({ date: -1 }).skip(skip).limit(limit).lean(),
    Expense.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function createExpense(input, adminId) {
  const expense = await Expense.create({
    ...input,
    amount: roundMoney(input.amount),
    status: "active"
  });
  await logActivity({
    action: "expense_created",
    module: "expenses",
    description: `Created expense ${expense.title}`,
    refModel: "Expense",
    refId: expense._id,
    actorRole: "super_admin",
    actorName: adminId
  });
  return expense;
}

export async function updateExpense(id, input) {
  const expense = await Expense.findById(id);
  if (!expense) throw new ApiError(404, "Expense not found");
  if (expense.status === "void") throw new ApiError(409, "Voided expenses cannot be updated");
  if (input.amount != null) input.amount = roundMoney(input.amount);
  Object.assign(expense, input);
  await expense.save();
  return expense;
}

export async function voidExpense(id, reason, adminId) {
  if (!reason) throw new ApiError(400, "Void reason is required");
  const expense = await Expense.findById(id);
  if (!expense) throw new ApiError(404, "Expense not found");
  if (expense.status === "void") throw new ApiError(409, "Expense is already void");

  const session = await mongoose.startSession();
  const write = async (transactionSession) => {
    expense.status = "void";
    expense.voidReason = reason;
    expense.voidedAt = new Date();
    await expense.save(transactionSession ? { session: transactionSession } : {});
    await logActivity({
      action: "expense_voided",
      module: "expenses",
      description: `Voided expense ${expense.title}: ${reason}`,
      refModel: "Expense",
      refId: expense._id,
      actorRole: "super_admin",
      actorName: adminId
    }, transactionSession ? { session: transactionSession } : {});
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
  return expense;
}
