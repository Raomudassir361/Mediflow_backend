import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "d".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.SMTP_HOST = "";

let mongo;
let request;
let adminToken;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-delivery"));
  const appModule = await import("../src/app.js");
  request = supertest(appModule.createApp());
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  const { User } = await import("../src/models/User.js");
  const admin = await User.create({
    email: "phase5-admin@example.com",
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

test("delivery employee CRUD and invitation lifecycle", async () => {
  const created = await dashboard("/api/v1/admin/delivery-boys", "post").send({
    name: "Hamza Driver",
    phone: "03001234567",
    email: "delivery@example.com",
    availability: "Available"
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, "active");

  const id = created.body.data._id;
  const updated = await dashboard(`/api/v1/admin/delivery-boys/${id}`, "put").send({
    name: "Hamza Rider",
    availability: "Busy"
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.name, "Hamza Rider");

  const resend = await dashboard(`/api/v1/admin/delivery-boys/${id}/invitation`, "post").send({});
  assert.equal(resend.status, 200);
  const cancel = await dashboard(`/api/v1/admin/delivery-boys/${id}/invitation`, "delete").send({});
  assert.equal(cancel.status, 200);

  const inactive = await dashboard(`/api/v1/admin/delivery-boys/${id}/status`, "patch").send({
    status: "inactive"
  });
  assert.equal(inactive.status, 200);
});

test("admin assigns and reassigns a ready order", async () => {
  const { DeliveryBoy } = await import("../src/models/DeliveryBoy.js");
  const { Order } = await import("../src/models/Order.js");
  const { Delivery } = await import("../src/models/Delivery.js");
  const first = await DeliveryBoy.create({
    employeeId: "DEL-0001",
    name: "Hamza",
    email: "hamza@example.com",
    status: "active"
  });
  const second = await DeliveryBoy.create({
    employeeId: "DEL-0002",
    name: "Ali",
    email: "ali@example.com",
    status: "active"
  });
  const order = await Order.create({
    orderNo: "ORD-DLV-001",
    source: "online",
    status: "ready_for_pickup",
    paymentMethod: "cod",
    subtotal: 300,
    total: 300,
    items: [],
    timeline: [{ status: "ready_for_pickup", at: new Date() }]
  });

  const assigned = await dashboard(`/api/v1/admin/orders/${order._id}/assign`, "post").send({
    deliveryBoy: first._id.toString()
  });
  assert.equal(assigned.status, 200);

  const delivery = await Delivery.findOne({ order: order._id });
  assert.ok(delivery);
  assert.equal(delivery.status, "assigned");

  const reassigned = await dashboard(`/api/v1/admin/deliveries/${delivery._id}/reassign`, "post").send({
    deliveryBoy: second._id.toString()
  });
  assert.equal(reassigned.status, 200);
  assert.equal(reassigned.body.data.deliveryBoy.toString(), second._id.toString());
});

test("unassigned list and tracking filters contain only matching orders", async () => {
  const { DeliveryBoy } = await import("../src/models/DeliveryBoy.js");
  const { Order } = await import("../src/models/Order.js");
  const { Delivery } = await import("../src/models/Delivery.js");
  const boy = await DeliveryBoy.create({
    employeeId: "DEL-0001",
    name: "Hamza",
    email: "hamza@example.com",
    status: "active"
  });
  const unassigned = await Order.create({
    orderNo: "ORD-UNASSIGNED",
    source: "online",
    status: "ready_for_pickup",
    paymentMethod: "cod",
    subtotal: 100,
    total: 100,
    items: [],
    timeline: []
  });
  const assignedOrder = await Order.create({
    orderNo: "ORD-ASSIGNED",
    source: "online",
    status: "ready_for_pickup",
    paymentMethod: "cod",
    subtotal: 200,
    total: 200,
    deliveryBoy: boy._id,
    items: [],
    timeline: []
  });
  await Delivery.create({
    order: assignedOrder._id,
    deliveryBoy: boy._id,
    status: "assigned"
  });

  const unassignedResponse = await dashboard("/api/v1/admin/deliveries/unassigned");
  assert.equal(unassignedResponse.status, 200, JSON.stringify(unassignedResponse.body));
  assert.equal(unassignedResponse.body.data.length, 1);
  assert.equal(unassignedResponse.body.data[0]._id, unassigned._id.toString());

  const tracking = await dashboard("/api/v1/admin/deliveries");
  assert.equal(tracking.status, 200);
  assert.equal(tracking.body.data.length, 1);

  const history = await dashboard("/api/v1/admin/deliveries/history");
  assert.equal(history.status, 200);
  assert.equal(history.body.data.length, 0);
});
