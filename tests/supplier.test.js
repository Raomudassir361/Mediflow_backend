import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "u".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.SMTP_HOST = "";

let mongo;
let request;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-supplier-api"));
  const appModule = await import("../src/app.js");
  request = supertest(appModule.createApp());
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

async function createSupplier(email, name) {
  const { User } = await import("../src/models/User.js");
  const { Supplier } = await import("../src/models/Supplier.js");
  const user = await User.create({
    email,
    passwordHash: "$argon2id$test",
    role: "supplier",
    status: "active",
    emailVerified: true,
    tokenVersion: 0
  });
  const supplier = await Supplier.create({
    name,
    companyName: name,
    contactPerson: name,
    phone: "03001234567",
    email,
    address: "Lahore",
    status: "active",
    user: user._id
  });
  user.profileModel = "Supplier";
  user.profileId = supplier._id;
  await user.save();
  const token = jwt.sign(
    { sub: user._id.toString(), role: "supplier", tv: 0 },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );
  return { user, supplier, token };
}

function dashboard(path, method = "get", token) {
  return request[method](path)
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${token}`);
}

test("supplier dashboard and own purchase orders are isolated", async () => {
  const { PurchaseOrder } = await import("../src/models/PurchaseOrder.js");
  const first = await createSupplier("first-supplier@example.com", "First Supplier");
  const second = await createSupplier("second-supplier@example.com", "Second Supplier");
  const firstOrder = await PurchaseOrder.create({
    poNo: "PO-SUP-001",
    supplier: first.supplier._id,
    totalAmount: 1000,
    items: [],
    status: "sent"
  });
  await PurchaseOrder.create({
    poNo: "PO-SUP-002",
    supplier: second.supplier._id,
    totalAmount: 2000,
    items: [],
    status: "sent"
  });

  const dashboardResponse = await dashboard("/api/v1/supplier/dashboard", "get", first.token);
  assert.equal(dashboardResponse.status, 200);
  assert.equal(dashboardResponse.body.data.ordersAwaitingResponse, 1);

  const list = await dashboard("/api/v1/supplier/purchase-orders", "get", first.token);
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.data[0].poNo, "PO-SUP-001");

  const other = await dashboard(`/api/v1/supplier/purchase-orders/${firstOrder._id}`, "get", second.token);
  assert.equal(other.status, 404);
});

test("supplier list endpoints accept empty sort and search query values", async () => {
  const supplier = await createSupplier("query-supplier@example.com", "Query Supplier");
  const query = "?page=1&limit=10&sort=&search=";

  const purchaseOrders = await dashboard(`/api/v1/supplier/purchase-orders${query}`, "get", supplier.token);
  const payments = await dashboard(`/api/v1/supplier/payments${query}`, "get", supplier.token);
  const notifications = await dashboard(`/api/v1/supplier/notifications${query}`, "get", supplier.token);

  assert.equal(purchaseOrders.status, 200);
  assert.equal(payments.status, 200);
  assert.equal(notifications.status, 200);
});

test("failed invitation email preserves an existing token and removes the unusable token", async () => {
  const { OneTimeToken } = await import("../src/models/OneTimeToken.js");
  const { issueOneTimeToken } = await import("../src/services/authService.js");
  const supplier = await createSupplier("failed-invite@example.com", "Failed Invite");
  await OneTimeToken.create({
    user: supplier.user._id,
    type: "invite",
    tokenHash: "existing-invite-token-hash",
    expiresAt: new Date(Date.now() + 60_000)
  });

  await assert.rejects(
    issueOneTimeToken(supplier.user, "invite", 60_000, async () => {
      throw new Error("SMTP authentication failed");
    }),
    /SMTP authentication failed/
  );
  const remaining = await OneTimeToken.find({ user: supplier.user._id, type: "invite" }).lean();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].tokenHash, "existing-invite-token-hash");
  assert.equal(remaining[0].usedAt, null);
});

test("supplier can accept reject and dispatch only own sent or accepted orders", async () => {
  const { User } = await import("../src/models/User.js");
  const { Notification } = await import("../src/models/Notification.js");
  const admin = await User.create({
    email: "supplier-events-admin@example.com",
    passwordHash: "$argon2id$test",
    role: "super_admin",
    status: "active",
    emailVerified: true
  });
  const { PurchaseOrder } = await import("../src/models/PurchaseOrder.js");
  const supplier = await createSupplier("actions-supplier@example.com", "Actions Supplier");
  const sent = await PurchaseOrder.create({
    poNo: "PO-ACTION-001",
    supplier: supplier.supplier._id,
    totalAmount: 500,
    items: [],
    status: "sent"
  });

  const accepted = await dashboard(`/api/v1/supplier/purchase-orders/${sent._id}/accept`, "post", supplier.token).send({});
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.data.status, "accepted");
  assert.ok(await Notification.findOne({
    recipientType: "admin",
    recipient: admin._id,
    type: "purchase_order_accepted"
  }));

  const dispatched = await dashboard(`/api/v1/supplier/purchase-orders/${sent._id}/dispatch`, "patch", supplier.token).send({
    dispatchNote: "Dispatched through courier",
    expectedDeliveryDate: new Date(Date.now() + 86400000).toISOString()
  });
  assert.equal(dispatched.status, 200);
  assert.equal(dispatched.body.data.dispatchNote, "Dispatched through courier");

  const rejectedOrder = await PurchaseOrder.create({
    poNo: "PO-ACTION-002",
    supplier: supplier.supplier._id,
    totalAmount: 400,
    items: [],
    status: "sent"
  });
  const rejected = await dashboard(`/api/v1/supplier/purchase-orders/${rejectedOrder._id}/reject`, "post", supplier.token).send({
    reason: "Medicine unavailable"
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.data.status, "rejected");
  assert.ok(await Notification.findOne({
    recipientType: "admin",
    recipient: admin._id,
    type: "purchase_order_rejected"
  }));
});

test("supplier ledger payments profile and notifications are owner scoped", async () => {
  const { LedgerEntry } = await import("../src/models/LedgerEntry.js");
  const { SupplierPayment } = await import("../src/models/SupplierPayment.js");
  const { Notification } = await import("../src/models/Notification.js");
  const first = await createSupplier("first-finance@example.com", "First Finance");
  const second = await createSupplier("second-finance@example.com", "Second Finance");
  await LedgerEntry.create({
    supplier: first.supplier._id,
    type: "purchase",
    debit: 1000,
    date: new Date(),
    note: "Purchase"
  });
  await LedgerEntry.create({
    supplier: second.supplier._id,
    type: "purchase",
    debit: 5000,
    date: new Date(),
    note: "Other purchase"
  });
  await SupplierPayment.create({
    supplier: first.supplier._id,
    amount: 200,
    method: "bank",
    date: new Date()
  });
  await SupplierPayment.create({
    supplier: second.supplier._id,
    amount: 900,
    method: "bank",
    date: new Date()
  });
  const notification = await Notification.create({
    recipientType: "supplier",
    recipient: first.supplier._id,
    type: "new_po",
    title: "New purchase order",
    message: "A purchase order was sent"
  });

  const ledger = await dashboard("/api/v1/supplier/ledger", "get", first.token);
  assert.equal(ledger.status, 200);
  assert.equal(ledger.body.data.length, 1);
  assert.equal(ledger.body.data[0].debit, 1000);

  const payments = await dashboard("/api/v1/supplier/payments", "get", first.token);
  assert.equal(payments.status, 200);
  assert.equal(payments.body.data.length, 1);
  assert.equal(payments.body.data[0].amount, 200);

  const profile = await dashboard("/api/v1/supplier/profile", "get", first.token);
  assert.equal(profile.status, 200);
  assert.equal(profile.body.data.companyName, "First Finance");

  const updated = await dashboard("/api/v1/supplier/profile", "put", first.token).send({
    contactPerson: "Updated Contact",
    phone: "03009999999"
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.contactPerson, "Updated Contact");

  const notifications = await dashboard("/api/v1/supplier/notifications", "get", first.token);
  assert.equal(notifications.status, 200);
  assert.equal(notifications.body.data.length, 1);

  const marked = await dashboard(`/api/v1/supplier/notifications/${notification._id}/read`, "patch", first.token).send({});
  assert.equal(marked.status, 200);
  assert.equal(marked.body.data.read, true);

  const csv = await dashboard("/api/v1/supplier/ledger?format=csv", "get", first.token);
  assert.equal(csv.status, 200);
  assert.match(csv.headers["content-type"], /text\/csv/);
});
