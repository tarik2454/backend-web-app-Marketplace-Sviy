import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { hash } from 'bcrypt';
import { createConnection, Types, type Model } from 'mongoose';
import { generateDemoListings } from './demo-catalog-listings';
import { CatalogIdsService } from './modules/products/catalog-ids.service';
import {
  DEMO_GALLERIES,
  getDemoPhotoUrl,
} from './modules/products/constants/demo-images';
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
const featuredListings = [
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

const additionalListings = generateDemoListings(
  featuredListings.map(({ category }) => category),
);
const seedBatchSize = 25;

async function createDemoImages(
  ids: CatalogIdsService,
  storageNames: readonly string[],
): Promise<ProductImage[]> {
  const images: ProductImage[] = [];
  for (const storageName of storageNames) {
    images.push({
      id: await ids.nextImageId(),
      url: `/media/${storageName}`,
      cloudinaryUrl: requireDemoPhotoUrl(storageName),
      storageName,
      contentType: 'image/jpeg',
    });
  }
  return images;
}

function requireDemoPhotoUrl(storageName: string): string {
  const url = getDemoPhotoUrl(storageName);
  if (!url) throw new Error('Unknown demo photo');
  return url;
}

async function seedAdditionalListings(
  products: Model<Product>,
  ids: CatalogIdsService,
  owner: number,
  now: Date,
) {
  const existing = await products
    .find({
      _id: { $in: additionalListings.map(({ _id }) => _id) },
      ownerUserId: sellerId,
    })
    .select('name status images')
    .lean();
  const existingById = new Map(
    existing.map((listing) => [listing._id.toString(), listing]),
  );
  const pending = additionalListings.filter(({ _id, name, legacyCover }) => {
    const listing = existingById.get(_id);
    if (!listing) return true;
    if (listing.status !== 'active' || listing.name !== name) return false;
    const cover = listing.images?.[0];
    return !cover || cover.storageName === legacyCover;
  });

  for (let offset = 0; offset < pending.length; offset += seedBatchSize) {
    const batch = pending.slice(offset, offset + seedBatchSize);
    const prepared = await Promise.allSettled(
      batch.map(async ({ _id, cover, legacyCover, ...listing }) => {
        const fixtureId = new Types.ObjectId(_id);
        const existingListing = existingById.get(_id);
        const currentCover = existingListing?.images?.[0];
        const activeFixture = {
          _id: fixtureId,
          name: listing.name,
          ownerUserId: sellerId,
          status: 'active',
        };

        if (currentCover) {
          return {
            updateOne: {
              filter: {
                ...activeFixture,
                'images.0.id': currentCover.id,
                'images.0.storageName': legacyCover,
              },
              update: {
                $set: {
                  'images.0.url': `/media/${cover}`,
                  'images.0.cloudinaryUrl': requireDemoPhotoUrl(cover),
                  'images.0.storageName': cover,
                },
              },
              timestamps: false,
            },
          };
        }

        const images = await createDemoImages(ids, [cover]);
        if (existingListing) {
          return {
            updateOne: {
              filter: {
                ...activeFixture,
                'images.0': { $exists: false },
              },
              update: { $set: { images } },
              timestamps: false,
            },
          };
        }

        const product = new products({
          ...listing,
          _id: fixtureId,
          id: await ids.nextProductId(),
          owner,
          ownerUserId: sellerId,
          delivery_methods: ['pickup'],
          payment_methods: ['cash'],
          images,
          createdAt: now,
          updatedAt: now,
        });
        await product.validate();

        return {
          updateOne: {
            filter: { _id: fixtureId },
            update: { $setOnInsert: product.toObject() },
            upsert: true,
            timestamps: false,
          },
        };
      }),
    );

    await products.bulkWrite(
      prepared.map((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value;
      }),
    );
  }
}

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

    for (const { _id, photos, ...listing } of featuredListings) {
      const fixture = { _id: new Types.ObjectId(_id), ownerUserId: sellerId };
      const existing = await products
        .findOne(fixture)
        .select('status images')
        .lean();
      if (existing && (existing.status !== 'active' || existing.images?.length))
        continue;
      const images = await createDemoImages(ids, photos);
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
    await seedAdditionalListings(products, ids, owner, now);
    console.log(
      `Catalog fixtures present: ${featuredListings.length + additionalListings.length}`,
    );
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
