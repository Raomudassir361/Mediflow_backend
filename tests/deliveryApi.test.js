import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "v".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.SMTP_HOST = "";

let mongo;
let request;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-delivery-api"));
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

async function createEmployee(email, name) {
  const { User } = await import("../src/models/User.js");
  const { DeliveryBoy } = await import("../src/models/DeliveryBoy.js");
  const user = await User.create({
    email,
    passwordHash: "$argon2id$test",
    role: "delivery",
    status: "active",
    emailVerified: true,
    tokenVersion: 0
  });
  const profile = await DeliveryBoy.create({
    employeeId: `DEL-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    name,
    phone: "03001234567",
    email,
    availability: "Available",
    status: "active",
    user: user._id
  });
  user.profileModel = "DeliveryBoy";
  user.profileId = profile._id;
  await user.save();
  const token = jwt.sign(
    { sub: user._id.toString(), role: "delivery", tv: 0 },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );
  return { user, profile, token };
}

function deliveryRequest(path, method = "get", token) {
  return request[method](path)
    .set("Origin", "http://localhost:5174")
    .set("Authorization", `Bearer ${token}`);
}

test("delivery employee can access only own deliveries", async () => {
  const { Delivery } = await import("../src/models/Delivery.js");
  const { Order } = await import("../src/models/Order.js");
  const first = await createEmployee("first-delivery@example.com", "First Rider");
  const second = await createEmployee("second-delivery@example.com", "Second Rider");
  const firstOrder = await Order.create({
    orderNo: "ORD-DLV-OWN-1",
    source: "online",
    status: "out_for_delivery",
    paymentMethod: "cod",
    subtotal: 300,
    total: 300,
    items: [],
    timeline: []
  });
  const secondOrder = await Order.create({
    orderNo: "ORD-DLV-OWN-2",
    source: "online",
    status: "out_for_delivery",
    paymentMethod: "cod",
    subtotal: 400,
    total: 400,
    items: [],
    timeline: []
  });
  const firstDelivery = await Delivery.create({
    order: firstOrder._id,
    deliveryBoy: first.profile._id,
    status: "assigned"
  });
  await Delivery.create({
    order: secondOrder._id,
    deliveryBoy: second.profile._id,
    status: "assigned"
  });

  const list = await deliveryRequest("/api/v1/delivery/deliveries", "get", first.token);
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);

  const own = await deliveryRequest(`/api/v1/delivery/deliveries/${firstDelivery._id}`, "get", first.token);
  assert.equal(own.status, 200);

  const other = await deliveryRequest(`/api/v1/delivery/deliveries/${firstDelivery._id}`, "get", second.token);
  assert.equal(other.status, 404);

  const dashboard = await deliveryRequest("/api/v1/delivery/dashboard", "get", first.token);
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.data.assigned, 1);
});

test("pickup and COD deliver commit stock and mark order paid", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { Order } = await import("../src/models/Order.js");
  const { Delivery } = await import("../src/models/Delivery.js");
  const employee = await createEmployee("cod-delivery@example.com", "COD Rider");
  const category = await Category.create({ name: "Pain Relief" });
  const medicine = await Medicine.create({
    name: "Panadol",
    sku: "PAN-DLV",
    category: category._id,
    sellingPrice: 150,
    reorderLevel: 10
  });
  await Batch.create({
    batchNo: "PAN-DLV-B1",
    medicine: medicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 180 * 86400000),
    receivedQty: 20,
    remainingQty: 20,
    reservedQty: 1,
    purchaseCost: 90
  });
  const order = await Order.create({
    orderNo: "ORD-COD-001",
    source: "online",
    status: "out_for_delivery",
    paymentMethod: "cod",
    subtotal: 150,
    total: 150,
    items: [{
      medicine: medicine._id,
      name: medicine.name,
      qty: 1,
      price: 150,
      allocations: []
    }],
    timeline: []
  });
  order.items[0].allocations = [{
    batch: (await (await import("../src/models/Batch.js")).Batch.findOne({ batchNo: "PAN-DLV-B1" }))._id,
    qty: 1,
    costSnapshot: 90
  }];
  await order.save();
  const delivery = await Delivery.create({
    order: order._id,
    deliveryBoy: employee.profile._id,
    status: "assigned"
  });

  const pickup = await deliveryRequest(`/api/v1/delivery/deliveries/${delivery._id}/pickup`, "post", employee.token).send({});
  assert.equal(pickup.status, 200);
  assert.equal(pickup.body.data.status, "picked_up");

  const missingAmount = await deliveryRequest(`/api/v1/delivery/deliveries/${delivery._id}/deliver`, "post", employee.token).send({});
  assert.equal(missingAmount.status, 400);

  const delivered = await deliveryRequest(`/api/v1/delivery/deliveries/${delivery._id}/deliver`, "post", employee.token).send({
    collectedAmount: 150
  });
  assert.equal(delivered.status, 200);
  assert.equal(delivered.body.data.status, "delivered");

  const refreshedOrder = await Order.findById(order._id).lean();
  assert.equal(refreshedOrder.status, "delivered");
  assert.equal(refreshedOrder.paymentStatus, "paid");
  assert.equal(refreshedOrder.codCollectedAmount, 150);

  const batch = await (await import("../src/models/Batch.js")).Batch.findOne({ batchNo: "PAN-DLV-B1" }).lean();
  assert.equal(batch.remainingQty, 19);
  assert.equal(batch.reservedQty, 0);
});

test("failed delivery returns order unassigned and ready for pickup", async () => {
  const { Delivery } = await import("../src/models/Delivery.js");
  const { Order } = await import("../src/models/Order.js");
  const employee = await createEmployee("failed-delivery@example.com", "Failed Rider");
  const order = await Order.create({
    orderNo: "ORD-FAIL-001",
    source: "online",
    status: "out_for_delivery",
    paymentMethod: "cod",
    subtotal: 200,
    total: 200,
    deliveryBoy: employee.profile._id,
    items: [],
    timeline: []
  });
  const delivery = await Delivery.create({
    order: order._id,
    deliveryBoy: employee.profile._id,
    status: "picked_up",
    pickedUpAt: new Date()
  });

  const failed = await deliveryRequest(`/api/v1/delivery/deliveries/${delivery._id}/fail`, "post", employee.token).send({
    reason: "Customer unavailable"
  });
  assert.equal(failed.status, 200);
  assert.equal(failed.body.data.status, "failed");

  const refreshed = await Order.findById(order._id).lean();
  assert.equal(refreshed.status, "ready_for_pickup");
  assert.equal(refreshed.deliveryBoy, null);
});

test("delivery profile history and notifications are owner scoped", async () => {
  const { Delivery } = await import("../src/models/Delivery.js");
  const { Order } = await import("../src/models/Order.js");
  const { Notification } = await import("../src/models/Notification.js");
  const employee = await createEmployee("profile-delivery@example.com", "Profile Rider");
  const order = await Order.create({
    orderNo: "ORD-HISTORY-001",
    source: "online",
    status: "delivered",
    paymentMethod: "cash",
    subtotal: 100,
    total: 100,
    items: [],
    timeline: []
  });
  await Delivery.create({
    order: order._id,
    deliveryBoy: employee.profile._id,
    status: "delivered",
    deliveredAt: new Date(),
    lastUpdate: new Date()
  });
  const notification = await Notification.create({
    recipientType: "delivery",
    recipient: employee.profile._id,
    type: "delivery_assigned",
    title: "Assigned",
    message: "New delivery"
  });

  const profile = await deliveryRequest("/api/v1/delivery/profile", "get", employee.token);
  assert.equal(profile.status, 200);

  const updated = await deliveryRequest("/api/v1/delivery/profile", "put", employee.token).send({
    phone: "03009999999",
    availability: "Busy"
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.availability, "Busy");

  const history = await deliveryRequest("/api/v1/delivery/history", "get", employee.token);
  assert.equal(history.status, 200);
  assert.equal(history.body.data.length, 1);

  const notifications = await deliveryRequest(
    "/api/v1/delivery/notifications?page=1&limit=15&sort=&search=",
    "get",
    employee.token
  );
  assert.equal(notifications.status, 200);
  assert.equal(notifications.body.data.length, 1);

  const marked = await deliveryRequest(`/api/v1/delivery/notifications/${notification._id}/read`, "patch", employee.token).send({});
  assert.equal(marked.status, 200);
  assert.equal(marked.body.data.read, true);
});
