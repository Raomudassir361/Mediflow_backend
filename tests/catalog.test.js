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

test("category CRUD, archive and restore preserve product references", async () => {
  const created = await dashboard("/api/v1/admin/categories", "post")
    .send({
      name: "Pain Relief",
      description: "Pain medicines",
      status: "active",
      image: "https://example.com/pain-relief.png"
    });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.status, "active");

  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const category = await Category.findOne({ name: "Pain Relief" });
  const product = await Medicine.create({
    name: "Panadol",
    sku: "PAN-500",
    category: category._id,
    sellingPrice: 150,
    reorderLevel: 10
  });

  const updatedCategory = await dashboard(`/api/v1/admin/categories/${category._id}`, "put")
    .send({ status: "inactive", image: "" });
  assert.equal(updatedCategory.status, 200);
  assert.equal(updatedCategory.body.data.status, "inactive");
  assert.equal(updatedCategory.body.data.image, "");

  const unusedCategory = await Category.create({ name: "Unused category" });
  const categories = await dashboard("/api/v1/admin/categories?limit=100&includeArchived=true");
  assert.equal(categories.status, 200);
  assert.equal(categories.body.data.find(({ name }) => name === "Pain Relief").productCount, 1);
  assert.equal(categories.body.data.find(({ name }) => name === "Unused category").productCount, 0);
  const archived = await dashboard(`/api/v1/admin/categories/${category._id}`, "delete");
  assert.equal(archived.status, 200);
  assert.ok(archived.body.data.archivedAt);
  assert.ok(await Category.exists({ _id: category._id }));
  const activeCategories = await dashboard("/api/v1/admin/categories?limit=100");
  assert.equal(activeCategories.body.data.some(({ _id }) => _id === category._id.toString()), false);
  const archivedCategories = await dashboard("/api/v1/admin/categories?limit=100&archived=true");
  assert.equal(archivedCategories.body.data.find(({ name }) => name === "Pain Relief").productCount, 1);

  const assignment = await dashboard("/api/v1/admin/medicines", "post").send({
    name: "New product",
    sku: "ARCHIVED-CATEGORY-1",
    category: category._id.toString(),
    sellingPrice: 100
  });
  assert.equal(assignment.status, 409);
  const existingProductUpdate = await dashboard(`/api/v1/admin/medicines/${product._id}`, "put")
    .send({ name: "Panadol Extra", category: category._id.toString() });
  assert.equal(existingProductUpdate.status, 200);
  assert.equal(existingProductUpdate.body.data.name, "Panadol Extra");

  const restored = await dashboard(`/api/v1/admin/categories/${category._id}/restore`, "patch").send({});
  assert.equal(restored.status, 200);
  assert.equal(restored.body.data.archivedAt, null);
  const restoredCategories = await dashboard("/api/v1/admin/categories?limit=100");
  assert.equal(restoredCategories.body.data.some(({ _id }) => _id === category._id.toString()), true);

  const emptyArchived = await dashboard(`/api/v1/admin/categories/${unusedCategory._id}`, "delete");
  assert.equal(emptyArchived.status, 200);
  const emptyRestored = await dashboard(`/api/v1/admin/categories/${unusedCategory._id}/restore`, "patch").send({});
  assert.equal(emptyRestored.status, 200);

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
  assert.equal(duplicate.body.errors.sku, "This SKU is already in use");

  const blankBarcodeOne = await dashboard("/api/v1/admin/medicines", "post").send({
    name: "Blank Barcode One",
    sku: "BLANK-BARCODE-1",
    barcode: "",
    category: category._id.toString(),
    sellingPrice: 100
  });
  assert.equal(blankBarcodeOne.status, 201);

  const blankBarcodeTwo = await dashboard("/api/v1/admin/medicines", "post").send({
    name: "Blank Barcode Two",
    sku: "BLANK-BARCODE-2",
    barcode: "",
    category: category._id.toString(),
    sellingPrice: 100
  });
  assert.equal(blankBarcodeTwo.status, 201);
});

test("product page medicine fields persist through create, update, and detail reads", async () => {
  const { Category } = await import("../src/models/Category.js");
  const category = await Category.create({ name: "Medicines" });
  const product = {
    name: "Panadol Extra 500mg Tablets",
    brand: "Haleon",
    sku: "PAN-EXTRA-500-DETAIL",
    barcode: "PAN-EXTRA-500-DETAIL-BARCODE",
    category: category._id.toString(),
    manufacturer: "Haleon",
    genericName: "Paracetamol 500mg + Caffeine 65mg",
    activeIngredients: "Paracetamol 500mg, Caffeine 65mg per tablet.",
    strength: "500mg",
    dosageForm: "Tablet",
    packSize: "10 tablets",
    sellingPrice: 450,
    originalPrice: 520,
    reorderLevel: 10,
    description: "Analgesic and antipyretic tablets.",
    image: "https://example.com/panadol-extra.png",
    featured: true,
    onOffer: true,
    prescriptionRequired: false,
    storageInfo: "Store below 25°C in a dry place.",
    status: "active"
  };

  const invalidCreate = await dashboard("/api/v1/admin/medicines", "post")
    .send({ ...product, sku: "PAN-EXTRA-INVALID", originalPrice: 449 });
  assert.equal(invalidCreate.status, 400);
  assert.equal(invalidCreate.body.errors.originalPrice, "Compare price must be greater than or equal to selling price");

  const created = await dashboard("/api/v1/admin/medicines", "post").send(product);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const medicineId = created.body.data._id;

  const updated = await dashboard(`/api/v1/admin/medicines/${medicineId}`, "put").send(product);
  assert.equal(updated.status, 200);

  const invalidUpdate = await dashboard(`/api/v1/admin/medicines/${medicineId}`, "put")
    .send({ originalPrice: 449 });
  assert.equal(invalidUpdate.status, 400);
  assert.equal(invalidUpdate.body.errors.originalPrice, "Compare price must be greater than or equal to selling price");

  const reopened = await dashboard(`/api/v1/admin/medicines/${medicineId}`);
  assert.equal(reopened.status, 200);
  for (const field of [
    "name",
    "brand",
    "sku",
    "barcode",
    "manufacturer",
    "genericName",
    "activeIngredients",
    "strength",
    "dosageForm",
    "packSize",
    "sellingPrice",
    "originalPrice",
    "reorderLevel",
    "description",
    "image",
    "featured",
    "onOffer",
    "prescriptionRequired",
    "storageInfo",
    "status"
  ]) {
    assert.equal(reopened.body.data[field], product[field], `${field} should persist`);
  }
  assert.equal(reopened.body.data.category.name, "Medicines");

  const publicProduct = await request
    .get(`/api/v1/store/medicines/${medicineId}`)
    .set("Origin", "http://localhost:5173");
  assert.equal(publicProduct.status, 200);
  assert.equal(publicProduct.body.data.onOffer, true);

  const removedFromOffers = await dashboard(`/api/v1/admin/medicines/${medicineId}`, "put")
    .send({ onOffer: false });
  assert.equal(removedFromOffers.status, 200);
  const updatedPublicProduct = await request
    .get(`/api/v1/store/medicines/${medicineId}`)
    .set("Origin", "http://localhost:5173");
  assert.equal(updatedPublicProduct.body.data.onOffer, false);
});

test("product list filters by category", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const medicinesCategory = await Category.create({ name: "Medicines" });
  const careCategory = await Category.create({ name: "Personal Care" });
  await Medicine.create({
    name: "Pain relief tablet",
    sku: "FILTER-MED-1",
    category: medicinesCategory._id,
    sellingPrice: 100
  });
  await Medicine.create({
    name: "Hand lotion",
    sku: "FILTER-CARE-1",
    category: careCategory._id,
    sellingPrice: 200
  });

  const response = await dashboard(`/api/v1/admin/medicines?category=${careCategory._id}`);
  assert.equal(response.status, 200);
  assert.equal(response.body.meta.total, 1);
  assert.equal(response.body.data[0].name, "Hand lotion");
  assert.equal(response.body.data[0].category.name, "Personal Care");
});

test("medicine search finds partial name, generic name, and brand matches", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const category = await Category.create({ name: "Medicines" });
  await Medicine.create({
    name: "Amoxil 500mg",
    genericName: "Amoxicillin",
    brand: "Glaxo",
    sku: "AMOXIL-500",
    category: category._id,
    sellingPrice: 100
  });

  const nameMatch = await dashboard("/api/v1/admin/medicines?search=amo&status=active");
  assert.equal(nameMatch.status, 200);
  assert.deepEqual(nameMatch.body.data.map(({ name }) => name), ["Amoxil 500mg"]);

  const genericMatch = await dashboard("/api/v1/admin/medicines?search=oxic");
  assert.equal(genericMatch.body.data[0].name, "Amoxil 500mg");
  const brandMatch = await dashboard("/api/v1/admin/medicines?search=laxo");
  assert.equal(brandMatch.body.data[0].name, "Amoxil 500mg");

  const literalSearch = await dashboard("/api/v1/admin/medicines?search=.*");
  assert.equal(literalSearch.body.meta.total, 0);
});

test("archiving removes products from active catalogs without deleting their stock or history", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const category = await Category.create({ name: "Personal Care" });
  const created = await dashboard("/api/v1/admin/medicines", "post").send({
    name: "Hand lotion",
    sku: "ARCHIVE-CARE-1",
    category: category._id.toString(),
    sellingPrice: 200
  });
  const productId = created.body.data._id;
  const batch = await Batch.create({
    batchNo: "ARCHIVE-CARE-1-B1",
    medicine: productId,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    receivedQty: 20,
    remainingQty: 20,
    reservedQty: 0,
    purchaseCost: 100
  });

  const archived = await dashboard(`/api/v1/admin/medicines/${productId}`, "delete");
  assert.equal(archived.status, 200);
  assert.ok(archived.body.data.archivedAt);
  assert.ok(await Medicine.exists({ _id: productId }));
  assert.ok(await Batch.exists({ _id: batch._id, medicine: productId }));

  const currentProducts = await dashboard("/api/v1/admin/medicines");
  assert.equal(currentProducts.body.meta.total, 0);
  const archivedProducts = await dashboard("/api/v1/admin/medicines?archived=true");
  assert.equal(archivedProducts.body.meta.total, 1);
  assert.equal(archivedProducts.body.data[0]._id, productId);

  const storeProducts = await request
    .get("/api/v1/store/medicines")
    .set("Origin", "http://localhost:5173");
  assert.equal(storeProducts.status, 200);
  assert.equal(storeProducts.body.meta.total, 0);

  const restored = await dashboard(`/api/v1/admin/medicines/${productId}/restore`, "patch").send({});
  assert.equal(restored.status, 200);
  assert.equal(restored.body.data.archivedAt, null);
  const restoredProducts = await dashboard("/api/v1/admin/medicines");
  assert.equal(restoredProducts.body.meta.total, 1);
  assert.ok(await Batch.exists({ _id: batch._id, medicine: productId }));
});

test("product catalog seed preserves existing records and is idempotent", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { seedProductCatalog, PRODUCT_CATEGORIES } = await import("../src/scripts/seedProducts.js");
  const legacyCategory = await Category.create({ name: "Pain Relief" });
  const legacyMedicine = await Medicine.create({
    name: "Existing medicine",
    sku: "EXISTING-MED-1",
    category: legacyCategory._id,
    sellingPrice: 100
  });
  const existingBatch = await Batch.create({
    batchNo: "EXISTING-MED-1-B1",
    medicine: legacyMedicine._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    receivedQty: 15,
    remainingQty: 12,
    reservedQty: 3,
    purchaseCost: 60
  });
  const existingProductCategory = await Category.create({ name: "Healthcare Products" });
  const existingProduct = await Medicine.create({
    name: "Existing healthcare product",
    sku: "EXISTING-HEALTH-1",
    category: existingProductCategory._id,
    sellingPrice: 150
  });

  const firstRun = await seedProductCatalog();

  assert.deepEqual(PRODUCT_CATEGORIES.map(({ name }) => name), [
    "Medicines",
    "Vitamins & Supplements",
    "Personal Care",
    "Baby Care",
    "Medical Devices",
    "Skin Care",
    "Hair Care",
    "First Aid",
    "Healthcare Products",
    "Nutrition & Wellness"
  ]);
  assert.equal(firstRun.categories, 10);
  assert.equal(firstRun.products, 10);
  assert.equal(firstRun.migratedProducts, 1);
  assert.equal((await Category.findById(legacyCategory._id)).name, "Pain Relief");
  assert.equal((await Medicine.findById(legacyMedicine._id).populate("category")).category.name, "Medicines");
  assert.equal((await Medicine.findById(existingProduct._id).populate("category")).category.name, "Healthcare Products");
  assert.ok(await Batch.exists({ _id: existingBatch._id, medicine: legacyMedicine._id }));

  await seedProductCatalog();

  assert.equal(await Category.countDocuments(), 11);
  assert.equal(await Medicine.countDocuments(), 12);
  assert.equal(await Batch.countDocuments(), 11);
});

test("mock product seed maps categories and preserves existing stock on reruns", async () => {
  const { Category } = await import("../src/models/Category.js");
  const { Medicine } = await import("../src/models/Medicine.js");
  const { Batch } = await import("../src/models/Batch.js");
  const { MOCK_PRODUCTS } = await import("../src/scripts/productSeedData.js");
  const { seedMockProductCatalog } = await import("../src/scripts/seedProducts.js");
  assert.equal(MOCK_PRODUCTS.length, 24);
  const seedProduct = MOCK_PRODUCTS[0];
  const category = await Category.create({ name: seedProduct.category });
  const existing = await Medicine.create({
    name: seedProduct.name,
    sku: "EXISTING-MOCK-1",
    category: category._id,
    sellingPrice: 100
  });
  await Batch.create({
    batchNo: "EXISTING-MOCK-1-B1",
    medicine: existing._id,
    purchaseDate: new Date(),
    expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    receivedQty: 10,
    remainingQty: 7,
    reservedQty: 3,
    purchaseCost: 60
  });

  const firstRun = await seedMockProductCatalog();

  assert.deepEqual(
    { inserted: firstRun.inserted, updated: firstRun.updated, skipped: firstRun.skipped },
    { inserted: MOCK_PRODUCTS.length - 1, updated: 1, skipped: 0 }
  );
  const updated = await Medicine.findById(existing._id).populate("category");
  assert.equal(updated.category.name, seedProduct.category);
  assert.equal(updated.sellingPrice, seedProduct.price);
  assert.equal(updated.sku, "EXISTING-MOCK-1");
  assert.equal((await Batch.findOne({ medicine: existing._id })).remainingQty, 7);
  assert.equal(await Medicine.countDocuments(), MOCK_PRODUCTS.length);
  assert.equal(await Batch.countDocuments(), MOCK_PRODUCTS.length);
  const seededProducts = await Medicine.find().populate("category").lean();
  for (const product of MOCK_PRODUCTS) {
    const seeded = seededProducts.find(({ name }) => name === product.name);
    assert.ok(seeded);
    assert.equal(seeded.category.name, product.category);
  }
  const firstSeeded = seededProducts.find(({ name }) => name === seedProduct.name);
  assert.equal(firstSeeded.genericName, seedProduct.genericName);
  assert.equal(firstSeeded.activeIngredients, seedProduct.activeIngredients);
  assert.equal(firstSeeded.packSize, seedProduct.packSize);
  const generated = seededProducts.find(({ name }) => name === MOCK_PRODUCTS[1].name);
  assert.equal(generated.sku, MOCK_PRODUCTS[1].id.toUpperCase());
  const generatedBatch = await Batch.findOne({ medicine: generated._id });
  assert.equal(generatedBatch.remainingQty, MOCK_PRODUCTS[1].stockCount);
  assert.ok(generatedBatch.expiryDate > new Date());

  const secondRun = await seedMockProductCatalog();
  assert.deepEqual(
    { inserted: secondRun.inserted, updated: secondRun.updated, skipped: secondRun.skipped },
    { inserted: 0, updated: 0, skipped: MOCK_PRODUCTS.length }
  );
  assert.equal((await Batch.findOne({ medicine: existing._id })).remainingQty, 7);
  assert.equal(await Batch.countDocuments(), MOCK_PRODUCTS.length);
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
