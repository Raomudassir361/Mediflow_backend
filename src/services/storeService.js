import crypto from "node:crypto";
import mongoose from "mongoose";
import { Category } from "../models/Category.js";
import { Medicine } from "../models/Medicine.js";
import { Settings } from "../models/Settings.js";
import { Order } from "../models/Order.js";
import { Return } from "../models/Return.js";
import { User } from "../models/User.js";
import { Counter } from "../models/Counter.js";
import { Customer } from "../models/Customer.js";
import { ApiError } from "../utils/ApiError.js";
import { getPagination } from "../utils/pagination.js";
import { roundMoney } from "../utils/roundMoney.js";
import { getAvailable, allocateFefo, reserve, release } from "./stockService.js";
import { logActivity } from "./activityLogService.js";

function publicMedicine(medicine, available) {
  const stockLabel = available <= 0 ? "out" : available <= medicine.reorderLevel ? "low" : "in_stock";
  return {
    id: medicine._id,
    name: medicine.name,
    genericName: medicine.genericName,
    activeIngredients: medicine.activeIngredients || medicine.genericName || "",
    brand: medicine.brand,
    manufacturer: medicine.manufacturer,
    image: medicine.image,
    dosageForm: medicine.dosageForm,
    strength: medicine.strength,
    packSize: medicine.packSize,
    sellingPrice: roundMoney(medicine.sellingPrice),
    originalPrice: medicine.originalPrice,
    onOffer: medicine.onOffer,
    description: medicine.description,
    prescriptionRequired: medicine.prescriptionRequired,
    storageInfo: medicine.storageInfo,
    stockLabel,
    category: medicine.category
  };
}

export async function getHome() {
  const [bannersSettings, categories, featured] = await Promise.all([
    Settings.findOne({ section: "website" }).lean(),
    Category.find({ status: "active", archivedAt: null }).sort({ name: 1 }).lean(),
    Medicine.find({ status: "active", archivedAt: null, featured: true }).populate("category", "name").lean()
  ]);
  const items = await Promise.all(featured.map(async (medicine) =>
    publicMedicine(medicine, await getAvailable(medicine._id))
  ));
  return {
    banners: bannersSettings?.values?.banners || [],
    categories,
    featuredMedicines: items
  };
}

export async function listStoreCategories() {
  return Category.find({ status: "active", archivedAt: null }).sort({ name: 1 }).lean();
}

export async function listStoreMedicines(query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { status: "active", archivedAt: null };
  if (query.category) filter.category = query.category;
  if (query.prescription === "true") filter.prescriptionRequired = true;
  if (query.prescription === "false") filter.prescriptionRequired = false;
  if (query.search) filter.$text = { $search: query.search };
  const sort = query.sort === "name:desc" ? { name: -1 }
    : query.sort === "price:asc" ? { sellingPrice: 1 }
    : query.sort === "price:desc" ? { sellingPrice: -1 }
    : { name: 1 };
  const [medicines, total] = await Promise.all([
    Medicine.find(filter).populate("category", "name").sort(sort).skip(skip).limit(limit).lean(),
    Medicine.countDocuments(filter)
  ]);
  const data = await Promise.all(medicines.map(async (medicine) =>
    publicMedicine(medicine, await getAvailable(medicine._id))
  ));
  return { data, meta: { page, limit, total } };
}

export async function getStoreMedicine(id) {
  const medicine = await Medicine.findOne({ _id: id, status: "active", archivedAt: null }).populate("category", "name").lean();
  if (!medicine) throw new ApiError(404, "Medicine not found");
  return publicMedicine(medicine, await getAvailable(id));
}

export async function getPublicSettings() {
  const sections = await Settings.find({
    section: { $in: ["general", "payment", "delivery", "website"] }
  }).lean();
  const settings = Object.fromEntries(sections.map((item) => [item.section, item.values]));
  return {
    storeInfo: settings.general || {},
    deliveryCharge: settings.delivery?.deliveryCharge || 0,
    freeDeliveryThreshold: settings.delivery?.freeDeliveryThreshold || 0,
    serviceAreas: settings.delivery?.serviceAreas || [],
    paymentOptions: {
      cod: settings.payment?.codEnabled !== false,
      online: settings.payment?.onlineEnabled === true
    },
    banners: settings.website?.banners || [],
    contact: settings.website?.contact || {}
  };
}

export async function updateProfile(customer, input) {
  customer = await Customer.findById(customer._id);
  if (input.name !== undefined) customer.name = input.name;
  if (input.phone !== undefined) customer.phone = input.phone;
  await customer.save();
  return customer;
}

export async function addAddress(customer, input) {
  customer = await Customer.findById(customer._id);
  if (input.isDefault) {
    customer.addresses.forEach((address) => { address.isDefault = false; });
  }
  customer.addresses.push(input);
  if (!customer.addresses.some((address) => address.isDefault) && customer.addresses.length === 1) {
    customer.addresses[0].isDefault = true;
  }
  await customer.save();
  return customer.addresses.at(-1);
}

export async function updateAddress(customer, addressId, input) {
  customer = await Customer.findById(customer._id);
  const address = customer.addresses.id(addressId);
  if (!address) throw new ApiError(404, "Address not found");
  if (input.isDefault) customer.addresses.forEach((item) => { item.isDefault = false; });
  Object.assign(address, input);
  await customer.save();
  return address;
}

export async function deleteAddress(customer, addressId) {
  customer = await Customer.findById(customer._id);
  const address = customer.addresses.id(addressId);
  if (!address) throw new ApiError(404, "Address not found");
  customer.addresses.pull(addressId);
  await customer.save();
  return { deleted: true };
}

async function nextOrderNumber(session) {
  const counter = await Counter.findOneAndUpdate(
    { key: "orderNo" },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, ...(session ? { session } : {}) }
  );
  return `ORD-${String(counter.seq).padStart(6, "0")}`;
}

export async function checkout(customer, user, input) {
  customer = await Customer.findById(customer._id);
  const userRecord = await User.findById(user.id).lean();
  if (!userRecord?.emailVerified) throw new ApiError(403, "Email verification is required");
  const address = customer.addresses.id(input.address);
  if (!address) throw new ApiError(404, "Address not found");
  const deliverySettings = await Settings.findOne({ section: "delivery" }).lean();
  const paymentSettings = await Settings.findOne({ section: "payment" }).lean();
  const serviceAreas = deliverySettings?.values?.serviceAreas || [];
  if (serviceAreas.length && !serviceAreas.some((area) =>
    area.toLowerCase() === address.area?.toLowerCase()
  )) throw new ApiError(409, "Address is outside the service area");
  if (input.paymentMethod === "online" && paymentSettings?.values?.onlineEnabled !== true) {
    throw new ApiError(409, "Online payment is not enabled");
  }

  let subtotal = 0;
  const items = [];
  let prescriptionRequired = false;
  for (const line of input.items) {
    const medicine = await Medicine.findOne({ _id: line.medicine, status: "active", archivedAt: null }).lean();
    if (!medicine) throw new ApiError(404, "Medicine not found");
    const allocations = await allocateFefo(medicine._id, line.qty);
    const lineTotal = roundMoney(medicine.sellingPrice * line.qty);
    subtotal += lineTotal;
    if (medicine.prescriptionRequired) prescriptionRequired = true;
    items.push({
      medicine: medicine._id,
      name: medicine.name,
      qty: line.qty,
      price: roundMoney(medicine.sellingPrice),
      allocations
    });
  }
  if (prescriptionRequired && (!input.prescriptionFiles || !input.prescriptionFiles.length)) {
    throw new ApiError(400, "Prescription file is required");
  }

  const deliveryCharge = deliverySettings?.values?.deliveryCharge || 0;
  const freeThreshold = deliverySettings?.values?.freeDeliveryThreshold || 0;
  const finalDeliveryCharge = subtotal >= freeThreshold ? 0 : roundMoney(deliveryCharge);
  const total = roundMoney(subtotal + finalDeliveryCharge);
  const session = await mongoose.startSession();
  let order;
  const write = async (transactionSession) => {
    for (const item of items) await reserve(item.allocations, transactionSession);
    order = await Order.create([{
      orderNo: await nextOrderNumber(transactionSession),
      customer: customer._id,
      source: "online",
      status: prescriptionRequired ? "under_review" : "new",
      paymentMethod: input.paymentMethod,
      paymentStatus: "pending",
      subtotal,
      discount: 0,
      deliveryCharge: finalDeliveryCharge,
      total,
      address,
      prescription: {
        required: prescriptionRequired,
        status: prescriptionRequired ? "pending" : "not_required",
        files: input.prescriptionFiles || []
      },
      items,
      timeline: [{
        status: prescriptionRequired ? "under_review" : "new",
        at: new Date()
      }]
    }], transactionSession ? { session: transactionSession } : {});
    order = order[0];
  };
  if (process.env.NODE_ENV === "test") {
    await write(null);
  } else {
    try {
      await session.withTransaction(() => write(session));
    } finally {
      await session.endSession();
    }
  }
  if (process.env.NODE_ENV === "test") await session.endSession();
  await logActivity({
    action: "order_created",
    module: "orders",
    description: `Customer created order ${order.orderNo}`,
    refModel: "Order",
    refId: order._id,
    actorRole: "customer"
  });
  return order;
}

export async function listCustomerOrders(customer, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { customer: customer._id };
  if (query.status) filter.status = query.status;
  const [data, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}

export async function getCustomerOrder(customer, id) {
  const order = await Order.findOne({ _id: id, customer: customer._id }).lean();
  if (!order) throw new ApiError(404, "Order not found");
  return order;
}

export async function cancelCustomerOrder(customer, id) {
  const order = await Order.findOne({ _id: id, customer: customer._id });
  if (!order) throw new ApiError(404, "Order not found");
  if (!["new", "under_review"].includes(order.status)) throw new ApiError(409, "Order cannot be cancelled");
  for (const item of order.items) {
    if (item.allocations?.length) await release(item.allocations);
  }
  order.status = "cancelled";
  order.timeline.push({ status: "cancelled", at: new Date(), note: "Cancelled by customer" });
  await order.save();
  return order;
}

export async function getStoreInvoice(customer, id) {
  const order = await getCustomerOrder(customer, id);
  return {
    orderNo: order.orderNo,
    date: order.createdAt,
    items: order.items.map((item) => ({
      name: item.name,
      qty: item.qty,
      price: item.price
    })),
    subtotal: order.subtotal,
    discount: order.discount,
    deliveryCharge: order.deliveryCharge,
    total: order.total,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus
  };
}

export async function requestReturn(customer, input) {
  if (!["medicine", "qty", "reason", "order"].every((key) => input[key])) {
    throw new ApiError(400, "Return order, medicine, quantity and reason are required");
  }
  const order = await Order.findOne({ _id: input.order, customer: customer._id, status: "delivered" });
  if (!order) throw new ApiError(409, "Only delivered orders can be returned");
  const orderItem = order.items.find((item) => item.medicine.toString() === input.medicine);
  if (!orderItem || input.qty > orderItem.qty) throw new ApiError(409, "Requested quantity exceeds delivered quantity");
  const counter = await Counter.findOneAndUpdate(
    { key: "returnNo" },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  const item = await Return.create({
    returnNo: `RET-${String(counter.seq).padStart(6, "0")}`,
    order: order._id,
    customer: customer._id,
    medicine: input.medicine,
    qty: input.qty,
    reason: input.reason,
    status: "requested",
    history: [{ status: "requested", at: new Date(), note: "Requested by customer" }]
  });
  return item;
}

export async function listCustomerReturns(customer, query) {
  const { page, limit, skip } = getPagination(query);
  const filter = { customer: customer._id };
  const [data, total] = await Promise.all([
    Return.find(filter).populate("medicine", "name").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Return.countDocuments(filter)
  ]);
  return { data, meta: { page, limit, total } };
}
