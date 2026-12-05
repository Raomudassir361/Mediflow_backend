import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "o".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.SMTP_HOST = "";

let mongo;
let request;
let adminToken;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-orders"));
  const appModule = await import("../src/app.js");
  request = supertest(appModule.createApp());
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  const { User } = await import("../src/models/User.js");
  const admin = await User.create({
    email: "phase4-admin@example.com",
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

test("FEFO allocation uses earliest expiry and rejects expired or insufficient stock", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { allocateFefo, getAvailable } = await import("../src/services/stockService.js");
  const category = await Category.create({ name: "Pain Relief" });
  const medicine = await Medicine.create({
    name: "Panadol",
    sku: "PAN-500",
    category: category._id,
    sellingPrice: 150,
    reorderLevel: 10
  });
  await Batch.create([
    {
      batchNo: "LATE",
      medicine: medicine._id,
      purchaseDate: new Date(),
      expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      receivedQty: 100,
      remainingQty: 100,
      reservedQty: 0,
      purchaseCost: 80
    },
    {
      batchNo: "EARLY",
      medicine: medicine._id,
      purchaseDate: new Date(),
      expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      receivedQty: 60,
      remainingQty: 60,
      reservedQty: 0,
      purchaseCost: 90
    },
    {
      batchNo: "EXPIRED",
      medicine: medicine._id,
      purchaseDate: new Date(),
      expiryDate: new Date(Date.now() - 1000),
      receivedQty: 500,
      remainingQty: 500,
      reservedQty: 0,
      purchaseCost: 70
    }
  ]);
  const allocations = await allocateFefo(medicine._id, 80);
  assert.equal(allocations.length, 2);
  assert.equal(allocations[0].qty, 60);
  assert.equal(allocations[0].costSnapshot, 90);
  assert.equal(await getAvailable(medicine._id), 160);

  await assert.rejects(
    () => allocateFefo(medicine._id, 161),
    (error) => error.statusCode === 409
  );
});

test("prescription order cannot confirm until approved", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { Customer } = await import("../src/models/Customer.js");
  const { User } = await import("../src/models/User.js");
  const { Order } = await import("../src/models/Order.js");
  const category = await Category.create({ name: "Antibiotics" });
  const medicine = await Medicine.create({
    name: "Augmentin",
    sku: "AUG-625",
    category: category._id,
    sellingPrice: 450,
    prescriptionRequired: true
  });
  await Batch.create({
    batchNo: "AUG-B1",
    medicine: medicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    receivedQty: 20,
    remainingQty: 20,
    reservedQty: 0,
    purchaseCost: 300
  });
  const user = await User.create({
    email: "customer-order@example.com",
    passwordHash: "$argon2id$test",
    role: "customer",
    status: "active",
    emailVerified: true
  });
  const customer = await Customer.create({ name: "Test Customer", user: user._id });
  const order = await Order.create({
    orderNo: "ORD-TEST-001",
    customer: customer._id,
    source: "online",
    status: "under_review",
    paymentMethod: "cod",
    subtotal: 450,
    total: 450,
    prescription: { required: true, status: "pending", files: ["private/prescription.pdf"] },
    items: [{ medicine: medicine._id, name: medicine.name, qty: 1, price: 450, allocations: [] }],
    timeline: [{ status: "under_review", at: new Date() }]
  });

  const blocked = await dashboard(`/api/v1/admin/orders/${order._id}/confirm`, "post").send({});
  assert.equal(blocked.status, 409);

  const approved = await dashboard(`/api/v1/admin/orders/${order._id}/prescription-review`, "post").send({
    status: "approved",
    note: "Prescription valid"
  });
  assert.equal(approved.status, 200);

  const confirmed = await dashboard(`/api/v1/admin/orders/${order._id}/confirm`, "post").send({});
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.data.status, "confirmed");

  const refreshed = await (await import("../src/models/Batch.js")).Batch.findOne({ batchNo: "AUG-B1" }).lean();
  assert.equal(refreshed.reservedQty, 1, JSON.stringify(confirmed.body));
});

test("POS sale uses FEFO, commits stock and creates invoice data", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const category = await Category.create({ name: "Pain Relief" });
  const medicine = await Medicine.create({
    name: "Panadol",
    sku: "PAN-500",
    category: category._id,
    sellingPrice: 150,
    reorderLevel: 10
  });
  await Batch.create({
    batchNo: "POS-B1",
    medicine: medicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    receivedQty: 50,
    remainingQty: 50,
    reservedQty: 0,
    purchaseCost: 90
  });

  const sale = await dashboard("/api/v1/admin/pos/sales", "post").send({
    items: [{ medicine: medicine._id.toString(), qty: 3 }],
    discount: 50,
    paymentMethod: "cash"
  });
  assert.equal(sale.status, 201);
  assert.equal(sale.body.data.total, 400);
  assert.equal(sale.body.data.status, "delivered");

  const batch = await Batch.findOne({ batchNo: "POS-B1" }).lean();
  assert.equal(batch.remainingQty, 47);
  assert.equal(batch.reservedQty, 0);
});

test("return restock only works on a non-expired batch after inspection", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { Customer } = await import("../src/models/Customer.js");
  const { User } = await import("../src/models/User.js");
  const { Order } = await import("../src/models/Order.js");
  const { Return } = await import("../src/models/Return.js");
  const category = await Category.create({ name: "Pain Relief" });
  const medicine = await Medicine.create({
    name: "Panadol",
    sku: "PAN-500",
    category: category._id,
    sellingPrice: 150
  });
  const batch = await Batch.create({
    batchNo: "RET-B1",
    medicine: medicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    receivedQty: 20,
    remainingQty: 20,
    reservedQty: 0,
    purchaseCost: 90
  });
  const user = await User.create({
    email: "return-customer@example.com",
    passwordHash: "$argon2id$test",
    role: "customer",
    status: "active"
  });
  const customer = await Customer.create({ name: "Return Customer", user: user._id });
  const order = await Order.create({
    orderNo: "ORD-RET-001",
    customer: customer._id,
    source: "online",
    status: "delivered",
    paymentMethod: "cod",
    subtotal: 150,
    total: 150,
    items: [{ medicine: medicine._id, name: medicine.name, qty: 1, price: 150, allocations: [] }]
  });
  const returned = await Return.create({
    returnNo: "RET-TEST-001",
    order: order._id,
    customer: customer._id,
    medicine: medicine._id,
    qty: 2,
    reason: "Damaged",
    status: "requested"
  });

  assert.equal((await dashboard(`/api/v1/admin/returns/${returned._id}/approve`, "post").send({})).status, 200);
  assert.equal((await dashboard(`/api/v1/admin/returns/${returned._id}/receive`, "post").send({})).status, 200);
  const inspected = await dashboard(`/api/v1/admin/returns/${returned._id}/inspect`, "post").send({
    disposition: "restock",
    batch: batch._id.toString(),
    note: "Sealed"
  });
  assert.equal(inspected.status, 200);
  assert.equal(inspected.body.data.status, "restocked");
  assert.equal((await Batch.findById(batch._id).lean()).remainingQty, 22);
});
