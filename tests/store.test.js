import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import supertest from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.WEBSITE_URL = "http://localhost:5173";
process.env.DASHBOARD_URL = "http://localhost:5174";
process.env.JWT_ACCESS_SECRET = "s".repeat(48);
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mediflow-test";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.SMTP_HOST = "";
process.env.PAYMENT_WEBHOOK_SECRET = "test-secret";

let mongo;
let request;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("mediflow-store"));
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

function website(path, method = "get", token) {
  const call = request[method](path).set("Origin", "http://localhost:5173");
  return token ? call.set("Authorization", `Bearer ${token}`) : call;
}

async function createCustomer(email = "store@example.com") {
  const { User } = await import("../src/models/User.js");
  const { Customer } = await import("../src/models/Customer.js");
  const user = await User.create({
    email,
    passwordHash: "$argon2id$test",
    role: "customer",
    status: "active",
    emailVerified: true,
    tokenVersion: 0
  });
  const customer = await Customer.create({
    name: "Store Customer",
    phone: "03001234567",
    status: "active",
    user: user._id,
    addresses: [{
      label: "Home",
      name: "Store Customer",
      phone: "03001234567",
      city: "Lahore",
      area: "Gulberg",
      line1: "123 Main Road",
      isDefault: true
    }]
  });
  user.profileModel = "Customer";
  user.profileId = customer._id;
  await user.save();
  const token = jwt.sign(
    { sub: user._id.toString(), role: "customer", tv: 0 },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "15m" }
  );
  return { user, customer, token };
}

test("public catalog never exposes batch or cost data", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const category = await Category.create({ name: "Pain Relief", status: "active" });
  const medicine = await Medicine.create({
    name: "Panadol Extra",
    genericName: "Paracetamol 500mg + Caffeine 65mg",
    activeIngredients: "Paracetamol 500mg, Caffeine 65mg per tablet.",
    brand: "Haleon",
    sku: "PAN-STORE",
    barcode: "PAN-STORE-BARCODE",
    category: category._id,
    manufacturer: "Haleon",
    strength: "500mg",
    dosageForm: "Tablet",
    packSize: "24 Film-Coated Tablets",
    sellingPrice: 450,
    originalPrice: 520,
    reorderLevel: 10,
    description: "Analgesic and antipyretic tablets.",
    storageInfo: "Store below 25°C in a dry place.",
    status: "active",
    featured: true
  });
  await Batch.create({
    batchNo: "PAN-STORE-B1",
    medicine: medicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    receivedQty: 20,
    remainingQty: 20,
    reservedQty: 0,
    purchaseCost: 90
  });

  const home = await website("/api/v1/store/home");
  assert.equal(home.status, 200);
  assert.equal(home.body.data.featuredMedicines[0].stockLabel, "in_stock");
  assert.equal(home.body.data.featuredMedicines[0].batch, undefined);
  assert.equal(home.body.data.featuredMedicines[0].purchaseCost, undefined);

  const detail = await website(`/api/v1/store/medicines/${medicine._id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.stockLabel, "in_stock");
  assert.equal(detail.body.data.remainingQty, undefined);
  assert.equal(detail.body.data.genericName, "Paracetamol 500mg + Caffeine 65mg");
  assert.equal(detail.body.data.activeIngredients, "Paracetamol 500mg, Caffeine 65mg per tablet.");
  assert.equal(detail.body.data.strength, "500mg");
  assert.equal(detail.body.data.dosageForm, "Tablet");
  assert.equal(detail.body.data.packSize, "24 Film-Coated Tablets");
  assert.equal(detail.body.data.sellingPrice, 450);
  assert.equal(detail.body.data.originalPrice, 520);
  assert.equal(detail.body.data.storageInfo, "Store below 25°C in a dry place.");

  const list = await website("/api/v1/store/medicines");
  assert.equal(list.status, 200);
  const listedMedicine = list.body.data.find(({ id }) => id === medicine._id.toString());
  assert.equal(listedMedicine.genericName, detail.body.data.genericName);
  assert.equal(listedMedicine.strength, detail.body.data.strength);
  assert.equal(listedMedicine.dosageForm, detail.body.data.dosageForm);
  assert.equal(listedMedicine.sellingPrice, detail.body.data.sellingPrice);
  assert.equal(listedMedicine.originalPrice, detail.body.data.originalPrice);
});

test("customer profile and addresses are isolated to signed-in customer", async () => {
  const first = await createCustomer("first-store@example.com");
  const second = await createCustomer("second-store@example.com");

  const me = await website("/api/v1/store/me", "get", first.token);
  assert.equal(me.status, 200);
  assert.equal(me.body.data.name, "Store Customer");

  const updated = await website("/api/v1/store/me", "put", first.token)
    .send({ name: "Updated Customer", phone: "03001111111" });
  assert.equal(updated.status, 200);

  const secondAddress = await website("/api/v1/store/me/addresses", "post", second.token).send({
    name: "Second Customer",
    phone: "03002222222",
    city: "Lahore",
    area: "DHA",
    line1: "456 Other Road",
    isDefault: true
  });
  assert.equal(secondAddress.status, 201);

  const firstAddresses = await website("/api/v1/store/me/addresses", "get", first.token);
  assert.equal(firstAddresses.status, 200);
  assert.equal(firstAddresses.body.data.length, 1);
  assert.notEqual(firstAddresses.body.data[0]._id, secondAddress.body.data._id);
});

test("checkout re-prices server medicine and enforces service area", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { Settings } = await import("../src/models/Settings.js");
  const customer = await createCustomer("checkout@example.com");
  const category = await Category.create({ name: "Pain Relief", status: "active" });
  const medicine = await Medicine.create({
    name: "Panadol",
    sku: "PAN-CHECKOUT",
    category: category._id,
    sellingPrice: 150,
    reorderLevel: 10,
    status: "active"
  });
  await Batch.create({
    batchNo: "PAN-CHECKOUT-B1",
    medicine: medicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    receivedQty: 20,
    remainingQty: 20,
    reservedQty: 0,
    purchaseCost: 90
  });
  await Settings.create({ section: "delivery", values: {
    deliveryCharge: 100,
    freeDeliveryThreshold: 500,
    serviceAreas: ["Gulberg"]
  } });
  await Settings.create({ section: "payment", values: {
    codEnabled: true,
    onlineEnabled: false
  } });

  const checkout = await website("/api/v1/store/orders", "post", customer.token).send({
    address: customer.customer.addresses[0]._id.toString(),
    paymentMethod: "cod",
    items: [{ medicine: medicine._id.toString(), qty: 2 }]
  });
  assert.equal(checkout.status, 201);
  assert.equal(checkout.body.data.subtotal, 300);
  assert.equal(checkout.body.data.deliveryCharge, 100);
  assert.equal(checkout.body.data.total, 400);
  assert.equal(checkout.body.data.status, "new");

  const list = await website("/api/v1/store/orders", "get", customer.token);
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);

  await Settings.findOneAndUpdate(
    { section: "delivery" },
    { $set: { "values.serviceAreas": ["DHA"] } }
  );
  const outside = await website("/api/v1/store/orders", "post", customer.token).send({
    address: customer.customer.addresses[0]._id.toString(),
    paymentMethod: "cod",
    items: [{ medicine: medicine._id.toString(), qty: 1 }]
  });
  assert.equal(outside.status, 409);
});

test("prescription checkout goes under review and requires file", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { Settings } = await import("../src/models/Settings.js");
  const customer = await createCustomer("prescription@example.com");
  const category = await Category.create({ name: "Antibiotics", status: "active" });
  const medicine = await Medicine.create({
    name: "Augmentin",
    sku: "AUG-STORE",
    category: category._id,
    sellingPrice: 450,
    reorderLevel: 10,
    prescriptionRequired: true,
    status: "active"
  });
  await Batch.create({
    batchNo: "AUG-STORE-B1",
    medicine: medicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    receivedQty: 10,
    remainingQty: 10,
    reservedQty: 0,
    purchaseCost: 300
  });
  await Settings.create({ section: "delivery", values: {
    deliveryCharge: 100,
    freeDeliveryThreshold: 500,
    serviceAreas: ["Gulberg"]
  } });

  const missing = await website("/api/v1/store/orders", "post", customer.token).send({
    address: customer.customer.addresses[0]._id.toString(),
    paymentMethod: "cod",
    items: [{ medicine: medicine._id.toString(), qty: 1 }]
  });
  assert.equal(missing.status, 400);

  const checkedOut = await website("/api/v1/store/orders", "post", customer.token).send({
    address: customer.customer.addresses[0]._id.toString(),
    paymentMethod: "cod",
    prescriptionFiles: ["https://private.example/prescription.pdf"],
    items: [{ medicine: medicine._id.toString(), qty: 1 }]
  });
  assert.equal(checkedOut.status, 201);
  assert.equal(checkedOut.body.data.status, "under_review");
  assert.equal(checkedOut.body.data.prescription.status, "pending");
});
