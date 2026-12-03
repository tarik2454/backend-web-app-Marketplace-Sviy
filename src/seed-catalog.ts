import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { hash } from 'bcrypt';
import { createConnection, Types } from 'mongoose';
import { CatalogIdsService } from './modules/products/catalog-ids.service';
import { DEMO_GALLERIES } from './modules/products/constants/demo-images';
import {
  CatalogCounter,
  CatalogCounterSchema,
} from './modules/products/schemas/catalog-counter.schema';
import {
  CatalogSeller,
  CatalogSellerSchema,
} from './modules/products/schemas/catalog-seller.schema';
import {
  Product,
  ProductImage,
  ProductSchema,
} from './modules/products/schemas/product.schema';
import { User, UserSchema } from './modules/users/schemas/user.schema';

// Fixed Mongo IDs identify only these fixtures. Public IDs come from the API counters.
const sellerId = 'c0bf378ad134cfb7d7309f01';
const listings = [
  {
    _id: 'c0bf378ad134cfb7d7309f02',
    name: 'Вареники з картоплею',
    descr: 'Домашні вареники з картопляною начинкою. Ціна за кілограм.',
    category: 2002,
    price: 150,
    unit: 'kg',
    photos: DEMO_GALLERIES.varenyky,
  },
  {
    _id: 'c0bf378ad134cfb7d7309f03',
    name: 'Джем з винограду з червоним вином',
    descr:
      'Джем із винограду сорту «Молдова» з десертним мускатним вином, пектином і цукром. Маса нетто 130 г.',
    category: 1102,
    price: 200,
    unit: 'pcs',
    photos: DEMO_GALLERIES.jam,
  },
  {
    _id: 'c0bf378ad134cfb7d7309f04',
    name: 'Сальце',
    descr: 'Домашнє сало від Баби Галі зі Львова.',
    category: 502,
    price: 200,
    unit: 'pcs',
    photos: DEMO_GALLERIES.saltse,
  },
] as const;

async function seedCatalog() {
  const uri = process.env.DB_HOST;
  if (!uri) throw new Error('DB_HOST is required');
  const db = await createConnection(uri, {
    serverSelectionTimeoutMS: 10000,
  }).asPromise();
  try {
    const users = db.model(User.name, UserSchema);
    const products = db.model(Product.name, ProductSchema);
    const counters = db.model(CatalogCounter.name, CatalogCounterSchema);
    const sellers = db.model(CatalogSeller.name, CatalogSellerSchema);
    await Promise.all([
      users.init(),
      products.init(),
      counters.init(),
      sellers.init(),
    ]);
    const ids = new CatalogIdsService(counters, sellers);
    const seller = {
      _id: new Types.ObjectId(sellerId),
      email: 'baba-halia@sviy.example.invalid',
    };
    const now = new Date();
    await users.updateOne(
      seller,
      {
        $setOnInsert: {
          name: 'Баба Галя',
          password: await hash(randomBytes(32).toString('hex'), 10),
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, timestamps: false },
    );
    const owner = await ids.getOrCreateSellerId(sellerId);

    for (const { _id, photos, ...listing } of listings) {
      const fixture = { _id: new Types.ObjectId(_id), ownerUserId: sellerId };
      const existing = await products
        .findOne(fixture)
        .select('status images')
        .lean();
      if (existing && (existing.status !== 'active' || existing.images?.length))
        continue;
      const images: ProductImage[] = [];
      for (const storageName of photos) {
        images.push({
          id: await ids.nextImageId(),
          url: `/media/${storageName}`,
          storageName,
          contentType: 'image/jpeg',
        });
      }
      if (existing) {
        await products.updateOne(
          { ...fixture, status: 'active', 'images.0': { $exists: false } },
          { $set: { images } },
        );
        continue;
      }
      const product = new products({
        ...fixture,
        ...listing,
        id: await ids.nextProductId(),
        owner,
        location: 'м. Львів, Залізничний р-н',
        availability: 'available',
        delivery_methods: ['pickup', 'nova_post'],
        payment_methods: ['cash'],
        images,
        createdAt: now,
        updatedAt: now,
      });
      await product.validate();
      await products.updateOne(
        fixture,
        { $setOnInsert: product.toObject() },
        {
          upsert: true,
          timestamps: false,
        },
      );
    }
    console.log(`Catalog fixtures present: ${listings.length}`);
  } finally {
    await db.close();
  }
}

void seedCatalog().catch((error: unknown) => {
  // Connection errors can contain credentials. Report only the error type and code.
  console.error(
    'Catalog import failed',
    error instanceof Error ? error.name : '',
    typeof error === 'object' && error && 'code' in error ? error.code : '',
  );
  process.exitCode = 1;
});
