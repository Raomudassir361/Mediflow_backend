import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "g".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.SMTP_HOST = "";

let mongo;
let request;
let adminToken;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-admin7"));
  const appModule = await import("../src/app.js");
  request = supertest(appModule.createApp());
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  const { User } = await import("../src/models/User.js");
  const admin = await User.create({
    email: "phase7-admin@example.com",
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

test("dashboard summary and sales chart aggregate live data", async () => {
  const { Order } = await import("../src/models/Order.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Customer } = await import("../src/models/Customer.js");
  const { Supplier } = await import("../src/models/Supplier.js");
  await Order.create({
    orderNo: "ORD-DASH-001",
    source: "online",
    status: "delivered",
    paymentMethod: "cod",
    subtotal: 1000,
    total: 1000,
    items: []
  });
  await Medicine.create({
    name: "Panadol",
    sku: "PAN-DASH",
    category: new mongoose.Types.ObjectId(),
    sellingPrice: 100,
    reorderLevel: 10
  });
  await Customer.create({
    name: "Dashboard Customer",
    user: new mongoose.Types.ObjectId()
  });
  await Supplier.create({ name: "Dashboard Supplier" });

  const summary = await dashboard("/api/v1/admin/dashboard/summary?range=30 days");
  assert.equal(summary.status, 200);
  assert.equal(summary.body.data.totalSales, 1000);
  assert.equal(summary.body.data.orders, 1);
  assert.equal(summary.body.data.medicines, 1);

  const chart = await dashboard("/api/v1/admin/dashboard/sales-chart?range=30 days&interval=daily");
  assert.equal(chart.status, 200);
  assert.equal(chart.body.data.length, 1);
  assert.equal(chart.body.data[0].sales, 1000);

  const chartAlias = await dashboard("/api/v1/admin/dashboard/sales-chart?range=7D&mode=daily");
  assert.equal(chartAlias.status, 200);
  assert.equal(chartAlias.body.data.length, 1);
  assert.equal(chartAlias.body.data[0].sales, 1000);
});

test("admin notifications support list mark read mark all and delete", async () => {
  const { Notification } = await import("../src/models/Notification.js");
  const adminId = new mongoose.Types.ObjectId();
  const first = await Notification.create({
    recipientType: "admin",
    recipient: adminId,
    type: "new_order",
    title: "New order",
    message: "A new order arrived"
  });
  await Notification.create({
    recipientType: "admin",
    recipient: adminId,
    type: "low_stock",
    title: "Low stock",
    message: "A medicine is low"
  });

  const list = await dashboard("/api/v1/admin/notifications");
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.data.length, 2);

  const marked = await dashboard(`/api/v1/admin/notifications/${first._id}/read`, "patch").send({});
  assert.equal(marked.status, 200);
  assert.equal(marked.body.data.read, true);

  const filteredUnread = await dashboard(
    "/api/v1/admin/notifications?page=1&limit=15&sort=&search=&read=false"
  );
  assert.equal(filteredUnread.status, 200, JSON.stringify(filteredUnread.body));
  assert.equal(filteredUnread.body.data.length, 1);

  const filteredRead = await dashboard(
    "/api/v1/admin/notifications?page=1&limit=15&sort=&search=&read=true"
  );
  assert.equal(filteredRead.status, 200, JSON.stringify(filteredRead.body));
  assert.equal(filteredRead.body.data.length, 1);

  const markedAll = await dashboard("/api/v1/admin/notifications/read-all", "post").send({});
  assert.equal(markedAll.status, 200);
  assert.equal(markedAll.body.data.modified, 1);

  const deleted = await dashboard(`/api/v1/admin/notifications/${first._id}`, "delete").send({});
  assert.equal(deleted.status, 200);
});

test("activity logs are readable and CSV export is available", async () => {
  const { ActivityLog } = await import("../src/models/ActivityLog.js");
  await ActivityLog.create({
    action: "expense_created",
    module: "expenses",
    description: "Created monthly rent",
    actorRole: "super_admin",
    actorName: "Admin"
  });

  const list = await dashboard("/api/v1/admin/activity-logs?page=1&limit=20&sort=&search=");
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.data.length, 1);

  const csv = await dashboard("/api/v1/admin/activity-logs/export?format=csv");
  assert.equal(csv.status, 200);
  assert.match(csv.headers["content-type"], /text\/csv/);
  assert.match(csv.text, /expense_created/);
});

test("settings sections are created and updated", async () => {
  const { Settings } = await import("../src/models/Settings.js");
  const getDefault = await dashboard("/api/v1/admin/settings/payment");
  assert.equal(getDefault.status, 200);

  await Settings.collection.insertOne({
    section: "delivery",
    createdAt: new Date(),
    updatedAt: new Date()
  });
  const repaired = await dashboard("/api/v1/admin/settings/delivery");
  assert.equal(repaired.status, 200);
  assert.deepEqual(repaired.body.data.values, {});
  assert.deepEqual((await Settings.findOne({ section: "delivery" }).lean()).values, {});

  const updated = await dashboard("/api/v1/admin/settings/payment", "put").send({
    values: {
      codEnabled: true,
      onlineEnabled: false,
      provider: ""
    }
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.values.codEnabled, true);

  const invalid = await dashboard("/api/v1/admin/settings/unknown");
  assert.equal(invalid.status, 400);
});
