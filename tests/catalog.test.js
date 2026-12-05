import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "b".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";

let mongo;
let request;
let adminToken;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-catalog"));
  const appModule = await import("../src/app.js");
  request = supertest(appModule.createApp());

  const { User } = await import("../src/models/User.js");
  const admin = await User.create({
    email: "phase2-admin@example.com",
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

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  const { User } = await import("../src/models/User.js");
  const admin = await User.create({
    email: "phase2-admin@example.com",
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

test("category CRUD, validation and medicine usage guard", async () => {
  const created = await dashboard("/api/v1/admin/categories", "post")
    .send({ name: "Pain Relief", description: "Pain medicines" });
  assert.equal(created.status, 201);

  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const category = await Category.findOne({ name: "Pain Relief" });
  await Medicine.create({
    name: "Panadol",
    sku: "PAN-500",
    category: category._id,
    sellingPrice: 150,
    reorderLevel: 10
  });

  const blocked = await dashboard(`/api/v1/admin/categories/${category._id}`, "delete").send({});
  assert.equal(blocked.status, 409);

  const invalid = await dashboard("/api/v1/admin/categories", "post").send({ name: "" });
  assert.equal(invalid.status, 400);

  const missingToken = await request
    .get("/api/v1/admin/categories")
    .set("Origin", "http://localhost:5174");
  assert.equal(missingToken.status, 401);
});

test("medicine CRUD enforces unique SKU and exposes available stock", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Batch } = await import("../src/models/Batch.js");
  const category = await Category.create({ name: "Pain Relief" });

  const created = await dashboard("/api/v1/admin/medicines", "post").send({
    name: "Panadol",
    genericName: "Paracetamol",
    sku: "PAN-500",
    category: category._id.toString(),
    sellingPrice: 149.995,
    reorderLevel: 10
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.sellingPrice, 150);

  const medicineId = created.body.data._id;
  await Batch.create({
    batchNo: "PAN-B1",
    medicine: medicineId,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    receivedQty: 100,
    remainingQty: 100,
    reservedQty: 0,
    purchaseCost: 90
  });

  const detail = await dashboard(`/api/v1/admin/medicines/${medicineId}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.available, 100);

  const duplicate = await dashboard("/api/v1/admin/medicines", "post").send({
    name: "Different",
    sku: "PAN-500",
    category: category._id.toString(),
    sellingPrice: 100
  });
  assert.equal(duplicate.status, 409);
});

test("stock adjustment transaction updates batch and records adjustment", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { Adjustment } = await import("../src/models/Adjustment.js");
  const category = await Category.create({ name: "Pain Relief" });
  const medicine = await Medicine.create({
    name: "Panadol",
    sku: "PAN-500",
    category: category._id,
    sellingPrice: 150,
    reorderLevel: 10
  });
  const batch = await Batch.create({
    batchNo: "PAN-B1",
    medicine: medicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    receivedQty: 100,
    remainingQty: 100,
    reservedQty: 20,
    purchaseCost: 90
  });

  const blocked = await dashboard("/api/v1/admin/inventory/adjustments", "post").send({
    medicine: medicine._id.toString(),
    batch: batch._id.toString(),
    type: "decrease",
    qty: 90,
    reason: "Damaged packaging"
  });
  assert.equal(blocked.status, 409);

  const adjusted = await dashboard("/api/v1/admin/inventory/adjustments", "post").send({
    medicine: medicine._id.toString(),
    batch: batch._id.toString(),
    type: "decrease",
    qty: 10,
    reason: "Damaged packaging"
  });
  assert.equal(adjusted.status, 201);

  const refreshed = await Batch.findById(batch._id).lean();
  assert.equal(refreshed.remainingQty, 90);
  assert.equal(await Adjustment.countDocuments({ batch: batch._id }), 1);
});

test("inventory alerts exclude expired batches from available stock", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const category = await Category.create({ name: "Pain Relief" });
  const medicine = await Medicine.create({
    name: "Expired Medicine",
    sku: "EXP-1",
    category: category._id,
    sellingPrice: 100,
    reorderLevel: 10
  });
  await Batch.create({
    batchNo: "EXP-B1",
    medicine: medicine._id,
    purchaseDate: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000),
    expiryDate: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    receivedQty: 50,
    remainingQty: 50,
    reservedQty: 0,
    purchaseCost: 50
  });

  const alerts = await dashboard("/api/v1/admin/inventory/alerts");
  assert.equal(alerts.status, 200);
  assert.equal(alerts.body.data.expired.length, 1);
  assert.equal(alerts.body.data.outOfStock.length, 1);
});
