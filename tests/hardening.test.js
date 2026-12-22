import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "h".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.PAYMENT_WEBHOOK_SECRET = "phase11-secret";
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";
process.env.SMTP_HOST = "";

let mongo;
let request;
let tokens;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-hardening"));
  const appModule = await import("../src/app.js");
  request = supertest(appModule.createApp());
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  const { User } = await import("../src/models/User.js");
  tokens = {};
  for (const role of ["super_admin", "supplier", "delivery", "customer"]) {
    const user = await User.create({
      email: `${role}@example.com`,
      passwordHash: "$argon2id$test",
      role,
      status: "active",
      emailVerified: true,
      tokenVersion: 0
    });
    tokens[role] = jwt.sign(
      { sub: user._id.toString(), role, tv: 0 },
      process.env.JWT_ACCESS_SECRET,
      { expiresIn: "15m" }
    );
  }
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("role matrix rejects wrong roles in protected namespaces", async () => {
  const cases = [
    ["/api/v1/admin/categories", "supplier", 403],
    ["/api/v1/supplier/dashboard", "customer", 403],
    ["/api/v1/delivery/dashboard", "supplier", 403],
    ["/api/v1/store/me", "super_admin", 403]
  ];
  for (const [path, role, expected] of cases) {
    const response = await request
      .get(path)
      .set("Origin", role === "customer" ? "http://localhost:5173" : "http://localhost:5174")
      .set("Authorization", `Bearer ${tokens[role]}`);
    assert.equal(response.status, expected);
  }
});

test("origin matrix rejects wrong client for namespace and accepts health", async () => {
  const health = await request.get("/api/v1/health");
  assert.equal(health.status, 200);

  const unknown = await request
    .get("/api/v1/store/home")
    .set("Origin", "https://unknown.example");
  assert.equal(unknown.status, 403);

  const wrongStore = await request
    .get("/api/v1/store/home")
    .set("Origin", "http://localhost:5174");
  assert.equal(wrongStore.status, 403);

  const wrongAdmin = await request
    .get("/api/v1/admin/categories")
    .set("Origin", "http://localhost:5173")
    .set("Authorization", `Bearer ${tokens.super_admin}`);
  assert.equal(wrongAdmin.status, 403);
});

test("non-API paths return not found without requiring an origin", async () => {
  for (const path of ["/", "/favicon.ico", "/favicon.png"]) {
    const response = await request.get(path);
    assert.equal(response.status, 404);
    assert.equal(response.body.message, "Route not found");
  }
});

test("avatar upload rejects an unexpected multipart field as a client error", async () => {
  const response = await request
    .post("/api/v1/auth/me/avatar")
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${tokens.super_admin}`)
    .attach("image", Buffer.from("not-an-image"), "avatar.png");

  assert.equal(response.status, 400);
  assert.equal(response.body.message, "Unexpected file field");
  assert.deepEqual(response.body.errors, { image: "Unexpected file field" });
});

test("webhook requires signature and is disabled when online payment is disabled", async () => {
  const body = JSON.stringify({ providerRef: "missing", status: "paid" });
  const invalid = await request
    .post("/api/v1/webhooks/payment")
    .set("X-MediFlow-Signature", "00")
    .set("Content-Type", "application/json")
    .send(body);
  assert.equal(invalid.status, 401);

  const validSignature = crypto
    .createHmac("sha256", "phase11-secret")
    .update(body)
    .digest("hex");
  const disabled = await request
    .post("/api/v1/webhooks/payment")
    .set("X-MediFlow-Signature", validSignature)
    .set("Content-Type", "application/json")
    .send(body);
  assert.equal(disabled.status, 409, JSON.stringify(disabled.body));
});

test("admin order detail signs prescriptions while lists and other roles do not expose them", async () => {
  const { User } = await import("../src/models/User.js");
  const { Customer } = await import("../src/models/Customer.js");
  const { Order } = await import("../src/models/Order.js");

  const customerUser = await User.findOne({ role: "customer" });
  let customer = customerUser ? await Customer.findOne({ user: customerUser._id }) : null;
  if (!customer) {
    customer = await Customer.create({
      name: "Prescription Customer",
      phone: "03001234567",
      status: "active",
      user: customerUser?._id || new mongoose.Types.ObjectId()
    });
  }

  const order = await Order.create({
    orderNo: "ORD-PRESCRIPTION-TEST",
    customer: customer._id,
    source: "online",
    status: "under_review",
    paymentMethod: "cod",
    paymentStatus: "pending",
    subtotal: 150,
    discount: 0,
    deliveryCharge: 0,
    total: 150,
    address: { name: "Test", phone: "03001234567", city: "Lahore", area: "Gulberg", line1: "Test Road" },
    prescription: {
      required: true,
      status: "pending",
      files: ["mediflow/private/prescriptions/prescription-test"]
    },
    items: [{
      medicine: new mongoose.Types.ObjectId(),
      name: "Test Medicine",
      qty: 1,
      price: 150,
      allocations: []
    }],
    timeline: [{ status: "under_review", at: new Date(), note: "Test" }]
  });

  const detail = await request
    .get(`/api/v1/admin/orders/${order._id}`)
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${tokens.super_admin}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.headers["cache-control"], "no-store");
  assert.equal(detail.body.data.prescription.files.length, 1);
  assert.equal(detail.body.data.prescription.files[0].type, "image");
  assert.match(detail.body.data.prescription.files[0].url, /^https?:\/\//);
  assert.ok(detail.body.data.prescription.files[0].expiresAt);
  assert.equal(detail.body.data.prescription.files[0].publicId, undefined);

  const list = await request
    .get("/api/v1/admin/orders")
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${tokens.super_admin}`);
  assert.equal(list.status, 200);
  assert.equal(list.body.data[0].prescription.files.length, 0);

  for (const role of ["supplier", "delivery", "customer"]) {
    const origin = role === "customer" ? "http://localhost:5173" : "http://localhost:5174";
    const denied = await request
      .get(`/api/v1/admin/orders/${order._id}`)
      .set("Origin", origin)
      .set("Authorization", `Bearer ${tokens[role]}`);
    assert.equal(denied.status, 403);
  }
});

test("critical models expose filter indexes and seed data can be queried", async () => {
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { Order } = await import("../src/models/Order.js");
  const { PurchaseOrder } = await import("../src/models/PurchaseOrder.js");
  assert.ok(Medicine.schema.indexes().length > 0);
  assert.ok(Batch.schema.indexes().some((entry) => entry[0].medicine === 1 && entry[0].expiryDate === 1));
  assert.ok(Order.schema.indexes().some((entry) => entry[0].status === 1));
  assert.ok(PurchaseOrder.schema.indexes().some((entry) => entry[0].status === 1));

  await Medicine.create({
    name: "Explain Medicine",
    sku: "EXPLAIN-001",
    category: new mongoose.Types.ObjectId(),
    sellingPrice: 100,
    reorderLevel: 10,
    status: "active"
  });
  const explain = await Medicine.find({ status: "active" }).sort({ name: 1 }).explain("executionStats");
  assert.ok(explain);
});

test("CORS preflight and proxied auth requests return expected headers without crashing", async () => {
  const preflight = await request
    .options("/api/v1/auth/login")
    .set("Origin", "http://localhost:5174")
    .set("Access-Control-Request-Method", "POST")
    .set("Access-Control-Request-Headers", "content-type");
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers["access-control-allow-origin"], "http://localhost:5174");
  assert.equal(preflight.headers["access-control-allow-credentials"], "true");

  const blockedPreflight = await request
    .options("/api/v1/auth/login")
    .set("Origin", "https://unknown.example")
    .set("Access-Control-Request-Method", "POST");
  assert.equal(blockedPreflight.headers["access-control-allow-origin"], undefined);

  const proxiedRefresh = await request
    .post("/api/v1/auth/refresh")
    .set("Origin", "http://localhost:5174")
    .set("X-Forwarded-For", "203.0.113.10");
  assert.equal(proxiedRefresh.status, 401);
  assert.equal(proxiedRefresh.headers["access-control-allow-origin"], "http://localhost:5174");
  assert.equal(proxiedRefresh.headers["access-control-allow-credentials"], "true");

  const proxiedLogin = await request
    .post("/api/v1/auth/login")
    .set("Origin", "http://localhost:5174")
    .set("X-Forwarded-For", "203.0.113.10")
    .send({ email: "nonexistent@example.com", password: "wrong-password" });
  assert.equal(proxiedLogin.status, 401);
  assert.equal(proxiedLogin.headers["access-control-allow-origin"], "http://localhost:5174");
  assert.equal(proxiedLogin.headers["access-control-allow-credentials"], "true");

  const serverModule = await import("../src/server.js");
  assert.equal(typeof serverModule.default, "function");
});
