import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "f".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.SMTP_HOST = "";

let mongo;
let request;
let adminToken;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-finance"));
  const appModule = await import("../src/app.js");
  request = supertest(appModule.createApp());
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  const { User } = await import("../src/models/User.js");
  const admin = await User.create({
    email: "phase6-admin@example.com",
    passwordHash: "$argon2id$test",
    role: "super_admin",
    status: "active",
    emailVerified: true,
    tokenVersion: 0
  });
  adminToken = jwt.sign(
    { sub: admin._id.toString(), role: "super_admin", tv: 0 },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

function dashboard(path, method = "get") {
  return request[method](path)
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${adminToken}`);
}

test("expense create update void and CSV export", async () => {
  const created = await dashboard("/api/v1/admin/expenses", "post").send({
    title: "Monthly rent",
    category: "Rent",
    amount: 50000,
    date: new Date().toISOString(),
    method: "bank",
    reference: "RENT-001"
  });
  assert.equal(created.status, 201);
  const id = created.body.data._id;

  const updated = await dashboard(`/api/v1/admin/expenses/${id}`, "put").send({
    amount: 48000,
    description: "January rent"
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.amount, 48000);

  const missingReason = await dashboard(`/api/v1/admin/expenses/${id}/void`, "post").send({});
  assert.equal(missingReason.status, 400);

  const voided = await dashboard(`/api/v1/admin/expenses/${id}/void`, "post").send({
    reason: "Invoice duplicated"
  });
  assert.equal(voided.status, 200, JSON.stringify(voided.body));
  assert.equal(voided.body.data.status, "void");
  assert.equal(voided.body.data.voidReason, "Invoice duplicated");

  const csv = await dashboard("/api/v1/admin/expenses?format=csv");
  assert.equal(csv.status, 200);
  assert.match(csv.headers["content-type"], /text\/csv/);
  assert.match(csv.text, /Monthly rent/);
});

test("sales report aggregates delivered orders and payment methods", async () => {
  const { Order } = await import("../src/models/Order.js");
  const now = new Date();
  await Order.create([
    {
      orderNo: "ORD-RPT-001",
      source: "online",
      status: "delivered",
      paymentMethod: "cod",
      subtotal: 1000,
      discount: 100,
      deliveryCharge: 50,
      total: 950,
      items: [{ name: "Panadol", medicine: new mongoose.Types.ObjectId(), qty: 2, price: 500, allocations: [] }]
    },
    {
      orderNo: "ORD-RPT-002",
      source: "pos",
      status: "delivered",
      paymentMethod: "cash",
      subtotal: 500,
      discount: 0,
      deliveryCharge: 0,
      total: 500,
      items: [{ name: "Vitamin C", medicine: new mongoose.Types.ObjectId(), qty: 1, price: 500, allocations: [] }]
    }
  ]);
  const from = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const report = await dashboard(`/api/v1/admin/reports/sales?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  assert.equal(report.status, 200);
  assert.equal(report.body.data.totalOrders, 2);
  assert.equal(report.body.data.revenue, 1500);
  assert.equal(report.body.data.averageOrderValue, 750);
  assert.equal(report.body.data.paymentMethods.length, 2);
});

test("profit report uses COGS snapshots, refunds and active expenses", async () => {
  const { Order } = await import("../src/models/Order.js");
  const { Return } = await import("../src/models/Return.js");
  const { Expense } = await import("../src/models/Expense.js");
  const now = new Date();
  await Order.create({
    orderNo: "ORD-PROFIT-001",
    source: "online",
    status: "delivered",
    paymentMethod: "cod",
    subtotal: 1000,
    discount: 100,
    total: 900,
    items: [{
      name: "Panadol",
      medicine: new mongoose.Types.ObjectId(),
      qty: 2,
      price: 500,
      allocations: [{ batch: new mongoose.Types.ObjectId(), qty: 2, costSnapshot: 300 }]
    }]
  });
  await Return.create({
    returnNo: "RET-RPT-001",
    order: new mongoose.Types.ObjectId(),
    customer: new mongoose.Types.ObjectId(),
    medicine: new mongoose.Types.ObjectId(),
    qty: 1,
    reason: "Damage",
    refundAmount: 50,
    status: "refunded"
  });
  await Expense.create({
    title: "Electricity",
    category: "Electricity",
    amount: 200,
    date: now,
    status: "active"
  });
  const from = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const report = await dashboard(`/api/v1/admin/reports/profit?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  assert.equal(report.status, 200);
  assert.equal(report.body.data.costOfGoodsSold, 600);
  assert.equal(report.body.data.returns, 50);
  assert.equal(report.body.data.expenses, 200);
  assert.equal(report.body.data.netProfit, 50);
  assert.equal(report.body.data.netLoss, 0);
});

test("profit report exposes net loss when expenses exceed gross profit", async () => {
  const { Expense } = await import("../src/models/Expense.js");
  const now = new Date();
  await Expense.create({
    title: "Operating costs",
    category: "Other",
    amount: 250,
    date: now,
    status: "active"
  });

  const from = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const report = await dashboard(`/api/v1/admin/reports/profit?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);

  assert.equal(report.status, 200);
  assert.equal(report.body.data.netProfit, -250);
  assert.equal(report.body.data.netLoss, 250);
});

test("purchase and payment reports validate ranges", async () => {
  const invalid = await dashboard("/api/v1/admin/reports/purchases");
  assert.equal(invalid.status, 400);

  const now = new Date();
  const from = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const to = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const purchases = await dashboard(`/api/v1/admin/reports/purchases?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  assert.equal(purchases.status, 200);
  assert.equal(purchases.body.data.total, 0);

  const payments = await dashboard(`/api/v1/admin/reports/payments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  assert.equal(payments.status, 200);
});
