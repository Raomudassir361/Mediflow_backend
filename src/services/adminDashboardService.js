import { Order } from "../models/Order.js";
import { Medicine } from "../models/Medicine.js";
import { Customer } from "../models/Customer.js";
import { Supplier } from "../models/Supplier.js";
import { Batch } from "../models/Batch.js";
import { Delivery } from "../models/Delivery.js";
import { ActivityLog } from "../models/ActivityLog.js";
import { ApiError } from "../utils/ApiError.js";
import { roundMoney } from "../utils/roundMoney.js";

function rangeFromQuery(query) {
  let from;
  const now = new Date();
  if (query.range === "today") {
    from = new Date(now);
    from.setUTCHours(0, 0, 0, 0);
  } else if (query.range === "7d" || query.range === "7D" || query.range === "7 days") {
    from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (query.range === "30d" || query.range === "30 days") {
    from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  } else if (query.range === "custom" || query.from || query.to) {
    from = query.from ? new Date(query.from) : new Date(0);
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
        throw new ApiError(400, "Invalid dashboard date range");
      }
      return { from, to };
    }
  } else {
    from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  }
  return { from, to: now };
}

export async function getDashboardSummary(query) {
  const { from, to } = rangeFromQuery(query);
  const [sales, orders, medicines, customers, suppliers, batches, pendingDeliveries, recentOrders, recentActivities] = await Promise.all([
    Order.aggregate([
      { $match: { status: "delivered", createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: null, totalSales: { $sum: "$total" } } }
    ]),
    Order.countDocuments({ createdAt: { $gte: from, $lte: to } }),
    Medicine.countDocuments({ status: "active", archivedAt: null }),
    Customer.countDocuments({ status: "active" }),
    Supplier.countDocuments({ status: "active" }),
    Batch.find({}).lean(),
    Delivery.countDocuments({ status: { $in: ["assigned", "picked_up"] } }),
    Order.find({}).populate("customer", "name").sort({ createdAt: -1 }).limit(5).lean(),
    ActivityLog.find({}).sort({ createdAt: -1 }).limit(10).lean()
  ]);

  const now = new Date();
  const within90 = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
  const lowStock = await Medicine.aggregate([
    { $match: { status: "active" } },
    { $lookup: {
      from: "batches",
      localField: "_id",
      foreignField: "medicine",
      as: "batches"
    } },
    { $set: {
      available: {
        $sum: {
          $map: {
            input: { $filter: { input: "$batches", as: "batch", cond: { $gt: ["$$batch.expiryDate", now] } } },
            as: "batch",
            in: { $subtract: ["$$batch.remainingQty", "$$batch.reservedQty"] }
          }
        }
      }
    } },
    { $match: { $expr: { $lte: ["$available", "$reorderLevel"] } } },
    { $count: "count" }
  ]);
  const expiredBatches = batches.filter((batch) => batch.expiryDate <= now).length;
  const expiringBatches = batches.filter((batch) => batch.expiryDate > now && batch.expiryDate <= within90).length;

  return {
    totalSales: roundMoney(sales[0]?.totalSales || 0),
    orders,
    medicines,
    customers,
    suppliers,
    lowStock: lowStock[0]?.count || 0,
    expiringMedicines: expiringBatches,
    expiredMedicines: expiredBatches,
    pendingDeliveries,
    recentOrders,
    recentActivities
  };
}

export async function getSalesChart(query) {
  const { from, to } = rangeFromQuery(query);
  const mode = query.interval || query.mode;
  const interval = mode === "monthly" ? "%Y-%m"
    : mode === "weekly" ? "%Y-%U"
    : "%Y-%m-%d";
  const data = await Order.aggregate([
    { $match: { status: "delivered", createdAt: { $gte: from, $lte: to } } },
    { $group: {
      _id: { $dateToString: { format: interval, date: "$createdAt" } },
      sales: { $sum: "$total" },
      orders: { $sum: 1 }
    } },
    { $sort: { _id: 1 } }
  ]);
  return data.map((row) => ({
    period: row._id,
    sales: roundMoney(row.sales),
    orders: row.orders
  }));
}
