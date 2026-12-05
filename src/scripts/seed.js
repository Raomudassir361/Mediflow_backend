import mongoose from "mongoose";
import { env } from "../config/env.js";
import { connectDatabase } from "../config/db.js";
import { Settings } from "../models/Settings.js";
import { Category } from "../models/Category.js";
import { Medicine } from "../models/Medicine.js";
import { Batch } from "../models/Batch.js";
import { User } from "../models/User.js";
import { Customer } from "../models/Customer.js";
import { Order } from "../models/Order.js";
import { Return } from "../models/Return.js";
import { DeliveryBoy } from "../models/DeliveryBoy.js";
import { Delivery } from "../models/Delivery.js";
import argon2 from "argon2";
import { logger } from "../utils/logger.js";

await connectDatabase(env.MONGODB_URI);

await Settings.bulkWrite([
  ["general", {}],
  ["payment", { codEnabled: true, onlineEnabled: false }],
  ["delivery", { deliveryCharge: 0, freeDeliveryThreshold: 0, serviceAreas: [] }],
  ["website", { banners: [], contact: {}, storeInfo: {} }]
].map(([section, values]) => ({
  updateOne: {
    filter: { section },
    update: { $set: { section, values } },
    upsert: true
  }
})));

await Promise.all([
  Category.deleteMany({}),
  Medicine.deleteMany({}),
  Batch.deleteMany({})
]);

const categories = await Category.insertMany([
  { name: "Pain Relief", description: "Pain and fever medicines", status: "active" },
  { name: "Antibiotics", description: "Prescription antibiotics", status: "active" },
  { name: "Vitamins", description: "Daily health supplements", status: "active" }
]);

const medicines = await Medicine.insertMany([
  {
    name: "Panadol 500mg",
    genericName: "Paracetamol",
    brand: "GSK",
    sku: "PAN-500",
    barcode: "890000000001",
    category: categories[0]._id,
    manufacturer: "GSK",
    dosageForm: "Tablet",
    strength: "500mg",
    sellingPrice: 150,
    reorderLevel: 20,
    prescriptionRequired: false,
    status: "active",
    featured: true
  },
  {
    name: "Augmentin 625mg",
    genericName: "Amoxicillin + Clavulanate",
    brand: "GSK",
    sku: "AUG-625",
    barcode: "890000000002",
    category: categories[1]._id,
    manufacturer: "GSK",
    dosageForm: "Tablet",
    strength: "625mg",
    sellingPrice: 450,
    reorderLevel: 10,
    prescriptionRequired: true,
    status: "active",
    featured: false
  },
  {
    name: "Cevitan 1000mg",
    genericName: "Vitamin C",
    brand: "MediCare",
    sku: "VIT-C1000",
    barcode: "890000000003",
    category: categories[2]._id,
    manufacturer: "MediCare",
    dosageForm: "Tablet",
    strength: "1000mg",
    sellingPrice: 300,
    reorderLevel: 15,
    prescriptionRequired: false,
    status: "active",
    featured: true
  }
]);

const now = new Date();
await Batch.insertMany([
  {
    batchNo: "PAN-B1",
    medicine: medicines[0]._id,
    purchaseDate: now,
    expiryDate: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
    receivedQty: 100,
    remainingQty: 100,
    reservedQty: 0,
    purchaseCost: 90
  },
  {
    batchNo: "PAN-B2",
    medicine: medicines[0]._id,
    purchaseDate: now,
    expiryDate: new Date(now.getTime() + 240 * 24 * 60 * 60 * 1000),
    receivedQty: 200,
    remainingQty: 200,
    reservedQty: 0,
    purchaseCost: 85
  },
  {
    batchNo: "AUG-B1",
    medicine: medicines[1]._id,
    purchaseDate: now,
    expiryDate: new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000),
    receivedQty: 40,
    remainingQty: 40,
    reservedQty: 0,
    purchaseCost: 300
  },
  {
    batchNo: "VIT-EXP",
    medicine: medicines[2]._id,
    purchaseDate: new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000),
    expiryDate: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
    receivedQty: 50,
    remainingQty: 50,
    reservedQty: 0,
    purchaseCost: 180
  }
]);

await Promise.all([
  Customer.deleteMany({}),
  Order.deleteMany({}),
  Return.deleteMany({})
]);

const customerPassword = await argon2.hash("Customer123", { type: argon2.argon2id });
const customerUser = await User.findOneAndUpdate(
  { email: "customer@example.com" },
  {
    email: "customer@example.com",
    passwordHash: customerPassword,
    role: "customer",
    status: "active",
    emailVerified: true
  },
  { upsert: true, new: true }
);
const customer = await Customer.findOneAndUpdate(
  { user: customerUser._id },
  {
    name: "Seed Customer",
    phone: "03001239999",
    status: "active",
    user: customerUser._id,
    addresses: [{
      label: "Home",
      name: "Seed Customer",
      phone: "03001239999",
      city: "Lahore",
      area: "Gulberg",
      line1: "123 Main Road",
      isDefault: true
    }]
  },
  { upsert: true, new: true }
);
customerUser.profileModel = "Customer";
customerUser.profileId = customer._id;
await customerUser.save();

const statuses = ["new", "under_review", "confirmed", "preparing", "ready_for_pickup", "out_for_delivery", "delivered", "cancelled"];
await Order.insertMany(statuses.map((status, index) => ({
  orderNo: `ORD-SEED-${String(index + 1).padStart(4, "0")}`,
  customer: customer._id,
  source: "online",
  status,
  paymentMethod: "cod",
  paymentStatus: status === "delivered" ? "paid" : "pending",
  subtotal: 150,
  discount: 0,
  deliveryCharge: 0,
  total: 150,
  address: customer.addresses[0],
  items: [{
    medicine: medicines[0]._id,
    name: medicines[0].name,
    qty: 1,
    price: 150,
    allocations: []
  }],
  prescription: {
    required: false,
    status: "not_required",
    files: []
  },
  timeline: [{ status, at: new Date(), note: "Seed order" }]
})));

await Promise.all([
  DeliveryBoy.deleteMany({}),
  Delivery.deleteMany({})
]);
const deliveryPassword = await argon2.hash("Delivery123", { type: argon2.argon2id });
const deliveryUser = await User.findOneAndUpdate(
  { email: "delivery@example.com" },
  {
    email: "delivery@example.com",
    passwordHash: deliveryPassword,
    role: "delivery",
    status: "active",
    emailVerified: true
  },
  { upsert: true, new: true }
);
const deliveryBoy = await DeliveryBoy.findOneAndUpdate(
  { employeeId: "DEL-0001" },
  {
    employeeId: "DEL-0001",
    name: "Seed Delivery Rider",
    phone: "03001239888",
    email: "delivery@example.com",
    availability: "Available",
    status: "active",
    user: deliveryUser._id
  },
  { upsert: true, new: true }
);
deliveryUser.profileModel = "DeliveryBoy";
deliveryUser.profileId = deliveryBoy._id;
await deliveryUser.save();

const readyOrder = await Order.findOne({ status: "ready_for_pickup" });
if (readyOrder) {
  readyOrder.deliveryBoy = deliveryBoy._id;
  await readyOrder.save();
  await Delivery.create({
    order: readyOrder._id,
    deliveryBoy: deliveryBoy._id,
    status: "assigned",
    assignedAt: new Date(),
    lastUpdate: new Date()
  });
}

logger.info("Seed completed");
await mongoose.disconnect();
