import * as expenseService from "../services/expenseService.js";
import * as reportService from "../services/reportService.js";
import { toCsv } from "../utils/csv.js";

export async function listExpenses(req, res) {
  const result = await expenseService.listExpenses(req.query);
  if (req.query.format === "csv") {
    res.setHeader("Content-Type", "text/csv");
    return res.send(toCsv(result.data, [
      { label: "Date", value: (row) => row.date },
      { label: "Title", value: "title" },
      { label: "Category", value: "category" },
      { label: "Amount", value: "amount" },
      { label: "Status", value: "status" },
      { label: "Reference", value: "reference" }
    ]));
  }
  res.json(result);
}
export async function createExpense(req, res) {
  res.status(201).json({ data: await expenseService.createExpense(req.body, req.user.id) });
}
export async function updateExpense(req, res) {
  res.json({ data: await expenseService.updateExpense(req.params.id, req.body) });
}
export async function voidExpense(req, res) {
  res.json({ data: await expenseService.voidExpense(req.params.id, req.body.reason, req.user.id) });
}
export async function salesReport(req, res) {
  res.json({ data: await reportService.salesReport(req.query) });
}
export async function purchaseReport(req, res) {
  res.json({ data: await reportService.purchaseReport(req.query) });
}
export async function profitReport(req, res) {
  res.json({ data: await reportService.profitReport(req.query) });
}
export async function paymentReport(req, res) {
  res.json({ data: await reportService.paymentReport(req.query) });
}
