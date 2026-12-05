import { Order } from "../models/Order.js";
import { Return } from "../models/Return.js";
import { PurchaseOrder } from "../models/PurchaseOrder.js";
import { SupplierPayment } from "../models/SupplierPayment.js";
import { Payment } from "../models/Payment.js";
import { Expense } from "../models/Expense.js";
import { ApiError } from "../utils/ApiError.js";
import { roundMoney } from "../utils/roundMoney.js";

function dateRange(query) {
  if (!query.from || !query.to) throw new ApiError(400, "from and to are required");
  const from = new Date(query.from);
  const to = new Date(query.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    throw new ApiError(400, "Invalid report date range");
  }
  return { from, to };
}

export async function salesReport(query) {
  const { from, to } = dateRange(query);
  const [summary, daily, topMedicines, paymentMethods] = await Promise.all([
    Order.aggregate([
      { $match: { status: "delivered", createdAt: { $gte: from, $lte: to } } },
      { $group: {
        _id: null,
        revenue: { $sum: "$subtotal" },
        totalOrders: { $sum: 1 },
        discounts: { $sum: "$discount" }
      } }
    ]),
    Order.aggregate([
      { $match: { status: "delivered", createdAt: { $gte: from, $lte: to } } },
      { $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
        revenue: { $sum: "$subtotal" },
        orders: { $sum: 1 }
      } },
      { $sort: { _id: 1 } }
    ]),
    Order.aggregate([
      { $match: { status: "delivered", createdAt: { $gte: from, $lte: to } } },
      { $unwind: "$items" },
      { $group: {
        _id: "$items.medicine",
        name: { $first: "$items.name" },
        quantity: { $sum: "$items.qty" },
        revenue: { $sum: { $multiply: ["$items.price", "$items.qty"] } }
      } },
      { $sort: { quantity: -1 } },
      { $limit: 10 }
    ]),
    Order.aggregate([
      { $match: { status: "delivered", createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: "$paymentMethod", orders: { $sum: 1 }, amount: { $sum: "$total" } } }
    ])
  ]);
  const first = summary[0] || { revenue: 0, totalOrders: 0, discounts: 0 };
  return {
    ...first,
    revenue: roundMoney(first.revenue),
    discounts: roundMoney(first.discounts),
    averageOrderValue: roundMoney(first.totalOrders ? first.revenue / first.totalOrders : 0),
    daily,
    topMedicines,
    paymentMethods
  };
}

export async function purchaseReport(query) {
  const { from, to } = dateRange(query);
  const [summary, bySupplier, byMedicine, pending] = await Promise.all([
    PurchaseOrder.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: null, total: { $sum: "$totalAmount" }, orders: { $sum: 1 } } }
    ]),
    PurchaseOrder.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: "$supplier", total: { $sum: "$totalAmount" }, orders: { $sum: 1 } } },
      { $sort: { total: -1 } }
    ]),
    PurchaseOrder.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $unwind: "$items" },
      { $group: {
        _id: "$items.medicine",
        quantity: { $sum: "$items.qty" },
        total: { $sum: { $multiply: ["$items.qty", "$items.cost"] } }
      } },
      { $sort: { total: -1 } }
    ]),
    PurchaseOrder.aggregate([
      { $match: { status: { $in: ["draft", "sent", "accepted", "partially_received"] }, createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: null, pending: { $sum: 1 }, amount: { $sum: "$totalAmount" } } }
    ])
  ]);
  const first = summary[0] || { total: 0, orders: 0 };
  const outstanding = pending[0] || { pending: 0, amount: 0 };
  return {
    total: roundMoney(first.total),
    orders: first.orders,
    bySupplier,
    byMedicine,
    pendingPurchaseOrders: outstanding.pending,
    outstandingPayables: roundMoney(outstanding.amount)
  };
}

export async function profitReport(query) {
  const { from, to } = dateRange(query);
  const [sales, cogs, returns, expenses] = await Promise.all([
    Order.aggregate([
      { $match: { status: "delivered", createdAt: { $gte: from, $lte: to } } },
      { $group: {
        _id: null,
        revenue: { $sum: "$subtotal" },
        netSales: { $sum: "$total" },
        discounts: { $sum: "$discount" }
      } }
    ]),
    Order.aggregate([
      { $match: { status: "delivered", createdAt: { $gte: from, $lte: to } } },
      { $unwind: "$items" },
      { $unwind: "$items.allocations" },
      { $group: {
        _id: null,
        cogs: { $sum: { $multiply: ["$items.allocations.qty", "$items.allocations.costSnapshot"] } }
      } }
    ]),
    Return.aggregate([
      { $match: { status: "refunded", createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: null, refunds: { $sum: "$refundAmount" } } }
    ]),
    Expense.aggregate([
      { $match: { status: "active", date: { $gte: from, $lte: to } } },
      { $group: { _id: null, expenses: { $sum: "$amount" } } }
    ])
  ]);
  const sale = sales[0] || { revenue: 0, netSales: 0, discounts: 0 };
  const cost = cogs[0]?.cogs || 0;
  const refunded = returns[0]?.refunds || 0;
  const expenseTotal = expenses[0]?.expenses || 0;
  const netSales = sale.netSales - refunded;
  const grossProfit = netSales - cost;
  const netProfit = grossProfit - expenseTotal;
  return {
    revenue: roundMoney(sale.revenue),
    netSales: roundMoney(netSales),
    costOfGoodsSold: roundMoney(cost),
    grossProfit: roundMoney(grossProfit),
    discounts: roundMoney(sale.discounts),
    returns: roundMoney(refunded),
    expenses: roundMoney(expenseTotal),
    netProfit: roundMoney(netProfit),
    netLoss: roundMoney(Math.max(0, -netProfit))
  };
}

export async function paymentReport(query) {
  const { from, to } = dateRange(query);
  const [online, cod, supplierPayments, allPayments] = await Promise.all([
    Payment.aggregate([
      { $match: { createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: "$status", total: { $sum: "$amount" }, count: { $sum: 1 } } }
    ]),
    Order.aggregate([
      { $match: { paymentMethod: "cod", createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: "$paymentStatus", total: { $sum: "$codCollectedAmount" }, count: { $sum: 1 } } }
    ]),
    SupplierPayment.aggregate([
      { $match: { date: { $gte: from, $lte: to }, status: "recorded" } },
      { $group: { _id: null, paid: { $sum: "$amount" }, count: { $sum: 1 } } }
    ]),
    Return.aggregate([
      { $match: { status: "refunded", createdAt: { $gte: from, $lte: to } } },
      { $group: { _id: null, refunded: { $sum: "$refundAmount" } } }
    ])
  ]);
  return {
    onlinePayments: online,
    codCollections: cod,
    supplierPayments: supplierPayments[0] || { paid: 0, count: 0 },
    refunds: roundMoney(allPayments[0]?.refunded || 0)
  };
}
