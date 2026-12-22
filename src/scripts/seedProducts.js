import mongoose from "mongoose";
import { Category } from "../models/Category.js";
import { Medicine } from "../models/Medicine.js";
import { Batch } from "../models/Batch.js";
import { connectDatabase } from "../config/db.js";
import { pathToFileURL } from "node:url";
import { MOCK_PRODUCTS } from "./productSeedData.js";

export const PRODUCT_CATEGORIES = [
  { name: "Medicines", description: "Prescription and over-the-counter medicines" },
  { name: "Vitamins & Supplements", description: "Vitamins and dietary supplements" },
  { name: "Personal Care", description: "Everyday personal care products" },
  { name: "Baby Care", description: "Care products for babies and young children" },
  { name: "Medical Devices", description: "Devices used for health monitoring and care" },
  { name: "Skin Care", description: "Skin care products" },
  { name: "Hair Care", description: "Hair care products" },
  { name: "First Aid", description: "First-aid and wound-care supplies" },
  { name: "Healthcare Products", description: "General healthcare products" },
  { name: "Nutrition & Wellness", description: "Nutrition and wellness products" }
];

const SAMPLE_PRODUCTS = [
  {
    name: "Paracetamol 500 mg",
    sku: "SEED-MED-500",
    category: "Medicines",
    genericName: "Paracetamol",
    dosageForm: "Tablet",
    strength: "500 mg",
    prescriptionRequired: false,
    sellingPrice: 120,
    reorderLevel: 10,
    manufacturer: "Demo Manufacturer",
    description: "Sample medicine record for catalog testing."
  },
  {
    name: "Vitamin C 500 mg",
    sku: "SEED-SUP-C500",
    category: "Vitamins & Supplements",
    sellingPrice: 250,
    reorderLevel: 10,
    manufacturer: "Demo Manufacturer",
    description: "Sample vitamin supplement."
  },
  {
    name: "Hand Sanitizer 100 ml",
    sku: "SEED-PCARE-100",
    category: "Personal Care",
    sellingPrice: 180,
    reorderLevel: 8,
    manufacturer: "Demo Manufacturer",
    description: "Sample personal care product."
  },
  {
    name: "Baby Lotion 200 ml",
    sku: "SEED-BABY-200",
    category: "Baby Care",
    sellingPrice: 420,
    reorderLevel: 6,
    manufacturer: "Demo Manufacturer",
    description: "Sample baby care product."
  },
  {
    name: "Digital Thermometer",
    sku: "SEED-DEVICE-001",
    category: "Medical Devices",
    sellingPrice: 750,
    reorderLevel: 4,
    manufacturer: "Demo Manufacturer",
    description: "Sample medical device."
  },
  {
    name: "Moisturizing Cream 100 ml",
    sku: "SEED-SKIN-100",
    category: "Skin Care",
    sellingPrice: 360,
    reorderLevel: 6,
    manufacturer: "Demo Manufacturer",
    description: "Sample skin care product."
  },
  {
    name: "Daily Shampoo 200 ml",
    sku: "SEED-HAIR-200",
    category: "Hair Care",
    sellingPrice: 330,
    reorderLevel: 6,
    manufacturer: "Demo Manufacturer",
    description: "Sample hair care product."
  },
  {
    name: "Adhesive Bandages 10 pack",
    sku: "SEED-FIRSTAID-010",
    category: "First Aid",
    sellingPrice: 90,
    reorderLevel: 12,
    manufacturer: "Demo Manufacturer",
    description: "Sample first-aid supply."
  },
  {
    name: "Reusable Hot Water Bottle",
    sku: "SEED-HEALTH-001",
    category: "Healthcare Products",
    sellingPrice: 650,
    reorderLevel: 4,
    manufacturer: "Demo Manufacturer",
    description: "Sample healthcare product."
  },
  {
    name: "Whey Protein 500 g",
    sku: "SEED-WELLNESS-500",
    category: "Nutrition & Wellness",
    sellingPrice: 1850,
    reorderLevel: 3,
    manufacturer: "Demo Manufacturer",
    description: "Sample nutrition product."
  }
];

export async function seedProductCatalog() {
  const categories = await Promise.all(PRODUCT_CATEGORIES.map(({ name, description }) =>
    Category.findOneAndUpdate(
      { name },
      { $setOnInsert: { name, description, status: "active" } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
  ));
  const categoriesByName = new Map(categories.map((category) => [category.name, category]));
  const medicinesCategory = categoriesByName.get("Medicines");
  const canonicalCategoryIds = categories.map((category) => category._id);
  const sampleSkus = SAMPLE_PRODUCTS.map((product) => product.sku);
  const migration = await Medicine.updateMany(
    { category: { $nin: canonicalCategoryIds }, sku: { $nin: sampleSkus } },
    { $set: { category: medicinesCategory._id } }
  );

  const products = await Promise.all(SAMPLE_PRODUCTS.map(async ({ category, ...product }) => {
    const saved = await Medicine.findOneAndUpdate(
      { sku: product.sku },
      {
        $set: { category: categoriesByName.get(category)._id },
        $setOnInsert: product
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return { product: saved, category };
  }));

  const purchaseDate = new Date();
  const expiryDate = new Date(purchaseDate.getTime() + 365 * 24 * 60 * 60 * 1000);
  await Batch.bulkWrite(products.map(({ product }) => ({
    updateOne: {
      filter: { medicine: product._id, batchNo: `${product.sku}-B1` },
      update: {
        $setOnInsert: {
          batchNo: `${product.sku}-B1`,
          medicine: product._id,
          purchaseDate,
          expiryDate,
          receivedQty: 25,
          remainingQty: 25,
          reservedQty: 0,
          purchaseCost: Math.round(product.sellingPrice * 0.6 * 100) / 100
        }
      },
      upsert: true
    }
  })));

  return {
    categories: categories.length,
    products: products.length,
    migratedProducts: migration.modifiedCount
  };
}

function getMockStockCount(product, index) {
  return Number.isInteger(product.stockCount) && product.stockCount >= 0
    ? product.stockCount
    : 15 + (index * 7) % 46;
}

function getMockProductFields(product, categoryId, index, stockCount) {
  const sellingPrice = Number.isFinite(product.price)
    ? product.price
    : Math.max(100, 500 + index * 75);
  const strength = product.genericName.match(/\b\d+(?:\.\d+)?\s?(?:mg|mcg|g|IU|%|ml|CFU)(?:\/[a-z]+)?/i)?.[0];

  return {
    name: product.name,
    genericName: product.genericName,
    activeIngredients: product.activeIngredients,
    brand: product.brand,
    category: categoryId,
    manufacturer: product.brand,
    description: product.description,
    image: product.image,
    dosageForm: product.dosageForm,
    ...(strength ? { strength } : {}),
    packSize: product.packSize,
    sellingPrice,
    ...(product.originalPrice != null ? { originalPrice: product.originalPrice } : {}),
    reorderLevel: Math.max(3, Math.ceil(stockCount * 0.1)),
    prescriptionRequired: product.prescriptionRequired,
    storageInfo: product.storageInfo,
    status: "active",
    featured: product.featured
  };
}

async function getMockSku(productId) {
  const baseSku = productId.toUpperCase();
  let sku = baseSku;
  let suffix = 2;
  while (await Medicine.exists({ sku })) {
    sku = `${baseSku}-${suffix}`;
    suffix += 1;
  }
  return sku;
}

export async function seedMockProductCatalog() {
  const categories = await Promise.all(PRODUCT_CATEGORIES.map(({ name, description }) =>
    Category.findOneAndUpdate(
      { name },
      { $setOnInsert: { name, description, status: "active" } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )
  ));
  const categoriesByName = new Map(categories.map((category) => [category.name, category]));
  const summary = { categories: categories.length, inserted: 0, updated: 0, skipped: 0 };

  for (const [index, product] of MOCK_PRODUCTS.entries()) {
    const category = categoriesByName.get(product.category);
    if (!category) throw new Error(`Unknown category "${product.category}" for "${product.name}"`);

    const filter = { name: product.name, category: category._id };
    const stockCount = getMockStockCount(product, index);
    const fields = getMockProductFields(product, category._id, index, stockCount);
    const existing = await Medicine.findOne(filter);
    const changed = !existing || Object.entries(fields).some(([field, value]) => {
      if (field === "category") return String(existing.category) !== String(value);
      return existing[field] !== value;
    });
    const sku = existing?.sku || await getMockSku(product.id);
    const medicine = await Medicine.findOneAndUpdate(
      filter,
      {
        $set: fields,
        ...(!existing ? { $setOnInsert: { sku } } : {})
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    );

    if (!existing) summary.inserted += 1;
    else if (changed) summary.updated += 1;
    else summary.skipped += 1;

    if (!await Batch.exists({ medicine: medicine._id })) {
      const purchaseDate = new Date();
      const shelfLifeYears = product.category === "Medical Devices" || product.category === "Healthcare Products"
        ? 5
        : 2;
      const expiryDate = new Date(purchaseDate);
      expiryDate.setFullYear(expiryDate.getFullYear() + shelfLifeYears);
      await Batch.findOneAndUpdate(
        { medicine: medicine._id, batchNo: `${sku}-B1` },
        {
          $setOnInsert: {
            batchNo: `${sku}-B1`,
            medicine: medicine._id,
            purchaseDate,
            expiryDate,
            receivedQty: stockCount,
            remainingQty: stockCount,
            reservedQty: 0,
            purchaseCost: Math.round(fields.sellingPrice * 0.6 * 100) / 100
          }
        },
        { upsert: true, setDefaultsOnInsert: true }
      );
    }
  }

  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { env } = await import("../config/env.js");
  await connectDatabase(env.MONGODB_URI);
  try {
    const result = await seedMockProductCatalog();
    console.info(
      `Product seed completed: inserted ${result.inserted}, updated ${result.updated}, skipped ${result.skipped}`
    );
  } finally {
    await mongoose.disconnect();
  }
}
