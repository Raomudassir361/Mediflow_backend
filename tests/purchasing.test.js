import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "p".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.SMTP_HOST = "";

let mongo;
let request;
let adminToken;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-purchasing"));
  const appModule = await import("../src/app.js");
  request = supertest(appModule.createApp());
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  const { User } = await import("../src/models/User.js");
  const admin = await User.create({
    email: "phase3-admin@example.com",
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

test("supplier CRUD and invitation lifecycle", async () => {
  const { Notification } = await import("../src/models/Notification.js");
  const { User } = await import("../src/models/User.js");
  const admin = await User.findOne({ role: "super_admin" }).lean();
  const created = await dashboard("/api/v1/admin/suppliers", "post").send({
    name: "Medi Supply",
    companyName: "Medi Supply Pvt Ltd",
    contactPerson: "Saad",
    phone: "03001234567",
    email: "supplier@example.com",
    address: "Lahore"
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, "active");
  assert.ok(await Notification.findOne({
    recipientType: "admin",
    recipient: admin._id,
    type: "supplier_invited"
  }));

  const supplierId = created.body.data._id;
  const resend = await dashboard(`/api/v1/admin/suppliers/${supplierId}/invitation`, "post").send({});
  assert.equal(resend.status, 200);

  const cancel = await dashboard(`/api/v1/admin/suppliers/${supplierId}/invitation`, "delete").send({});
  assert.equal(cancel.status, 200);

  const { OneTimeToken } = await import("../src/models/OneTimeToken.js");
  assert.ok(await OneTimeToken.findOne({ type: "invite", usedAt: { $ne: null } }));

  const deactivated = await dashboard(`/api/v1/admin/suppliers/${supplierId}/status`, "patch")
    .send({ status: "inactive" });
  assert.equal(deactivated.status, 200);
});

test("supplier resend rejects an orphaned invitation account", async () => {
  const { Supplier } = await import("../src/models/Supplier.js");
  const supplier = await Supplier.create({
    name: "Orphaned Supplier",
    email: "orphan@example.com",
    user: new mongoose.Types.ObjectId()
  });

  const resend = await dashboard(`/api/v1/admin/suppliers/${supplier._id}/invitation`, "post").send({});
  assert.equal(resend.status, 409);
  assert.equal(resend.body.message, "Supplier invitation account no longer exists");
});

test("purchase order lifecycle and received-minus-damaged stock", async () => {
  const { Supplier } = await import("../src/models/Supplier.js");
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { Notification } = await import("../src/models/Notification.js");
  const supplier = await Supplier.create({ name: "Medi Supply", email: "supplier@example.com" });
  const category = await Category.create({ name: "Pain Relief" });
  const medicine = await Medicine.create({
    name: "Panadol",
    sku: "PAN-500",
    category: category._id,
    sellingPrice: 150,
    reorderLevel: 10
  });

  const created = await dashboard("/api/v1/admin/purchase-orders", "post").send({
    supplier: supplier._id.toString(),
    expectedDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    items: [{ medicine: medicine._id.toString(), qty: 100, cost: 90 }]
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, "draft");
  assert.equal(created.body.data.totalAmount, 9000);
  assert.equal(created.body.data.items[0].medicineName, "Panadol");

  const details = await dashboard(`/api/v1/admin/purchase-orders/${created.body.data._id}`);
  assert.equal(details.status, 200);
  assert.equal(details.body.data.supplier.name, "Medi Supply");
  assert.equal(details.body.data.items[0].medicine.name, "Panadol");
  assert.equal(details.body.data.items[0].medicine.sku, "PAN-500");

  const sent = await dashboard(`/api/v1/admin/purchase-orders/${created.body.data._id}/send`, "post").send({});
  assert.equal(sent.status, 200);
  assert.equal(sent.body.data.status, "sent");
  assert.ok(await Notification.findOne({
    recipientType: "supplier",
    recipient: supplier._id,
    type: "new_po"
  }));

  const received = await dashboard(`/api/v1/admin/purchase-orders/${created.body.data._id}/receive`, "post").send({
    date: new Date().toISOString(),
    lines: [{
      medicine: medicine._id.toString(),
      batchNo: "PAN-B1",
      expiryDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(),
      receivedQty: 100,
      damagedQty: 10
    }]
  });
  assert.equal(received.status, 200);
  assert.equal(received.body.data.status, "fully_received");
  assert.ok(await Notification.findOne({
    recipientType: "supplier",
    recipient: supplier._id,
    type: "po_fully_received"
  }));

  const batch = await Batch.findOne({ batchNo: "PAN-B1" }).lean();
  assert.equal(batch.remainingQty, 90);
  assert.equal(batch.purchaseCost, 90);
});

test("cancelling a purchase order notifies its supplier", async () => {
  const { Supplier } = await import("../src/models/Supplier.js");
  const { PurchaseOrder } = await import("../src/models/PurchaseOrder.js");
  const { Notification } = await import("../src/models/Notification.js");
  const supplier = await Supplier.create({ name: "Medi Supply", email: "supplier@example.com" });
  const order = await PurchaseOrder.create({
    poNo: "PO-CANCEL-001",
    supplier: supplier._id,
    totalAmount: 1000,
    items: [],
    status: "draft"
  });

  const cancelled = await dashboard(`/api/v1/admin/purchase-orders/${order._id}/cancel`, "post")
    .send({ reason: "Order no longer needed" });

  assert.equal(cancelled.status, 200);
  assert.ok(await Notification.findOne({
    recipientType: "supplier",
    recipient: supplier._id,
    type: "po_cancelled"
  }));
});

test("supplier payment creates ledger entry and updates PO payment state", async () => {
  const { Supplier } = await import("../src/models/Supplier.js");
  const { LedgerEntry } = await import("../src/models/LedgerEntry.js");
  const { PurchaseOrder } = await import("../src/models/PurchaseOrder.js");
  const { Notification } = await import("../src/models/Notification.js");
  const supplier = await Supplier.create({ name: "Medi Supply", email: "supplier@example.com" });
  const order = await PurchaseOrder.create({
    poNo: "PO-000001",
    supplier: supplier._id,
    totalAmount: 1000,
    items: [],
    status: "sent",
    paymentStatus: "pending"
  });

  const payment = await dashboard("/api/v1/admin/supplier-payments", "post").send({
    supplier: supplier._id.toString(),
    purchaseOrder: order._id.toString(),
    amount: 400,
    method: "bank",
    date: new Date().toISOString(),
    reference: "BANK-123"
  });
  assert.equal(payment.status, 201);
  assert.equal(await LedgerEntry.countDocuments({ supplier: supplier._id, type: "payment" }), 1);
  assert.ok(await Notification.findOne({
    recipientType: "supplier",
    recipient: supplier._id,
    type: "payment_recorded"
  }));

  const refreshed = await PurchaseOrder.findById(order._id).lean();
  assert.equal(refreshed.paymentStatus, "partially_paid");
});

test("ledger CSV and expired receive rejection", async () => {
  const { Supplier } = await import("../src/models/Supplier.js");
  const { LedgerEntry } = await import("../src/models/LedgerEntry.js");
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { PurchaseOrder } = await import("../src/models/PurchaseOrder.js");
  const supplier = await Supplier.create({ name: "Medi Supply", email: "supplier@example.com" });
  await LedgerEntry.create({
    supplier: supplier._id,
    type: "purchase",
    debit: 500,
    date: new Date(),
    note: "Receipt"
  });

  const csv = await dashboard(`/api/v1/admin/suppliers/${supplier._id}/ledger?format=csv`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers["content-type"], /text\/csv/);
  assert.match(csv.text, /Debit/);

  const category = await Category.create({ name: "Pain Relief" });
  const medicine = await Medicine.create({
    name: "Panadol",
    sku: "PAN-500",
    category: category._id,
    sellingPrice: 150
  });
  const order = await PurchaseOrder.create({
    poNo: "PO-000002",
    supplier: supplier._id,
    totalAmount: 900,
    items: [{ medicine: medicine._id, qty: 10, cost: 90, receivedQty: 0, damagedQty: 0 }],
    status: "sent"
  });
  const expired = await dashboard(`/api/v1/admin/purchase-orders/${order._id}/receive`, "post").send({
    lines: [{
      medicine: medicine._id.toString(),
      batchNo: "EXP-B1",
      expiryDate: new Date(Date.now() - 1000).toISOString(),
      receivedQty: 10,
      damagedQty: 0
    }]
  });
  assert.equal(expired.status, 409);
});
