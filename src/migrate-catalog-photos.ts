import 'reflect-metadata';
import { access, readFile } from 'node:fs/promises';
import { createConnection } from 'mongoose';
import { uploadCloudinaryProductPhoto } from './modules/products/cloudinary-product-photos';
import { getDemoPhotoUrl } from './modules/products/constants/demo-images';
import { getLocalProductPhoto } from './modules/products/local-product-photos';
import {
  Product,
  ProductSchema,
} from './modules/products/schemas/product.schema';

const BATCH_SIZE = 8;

async function migrateCatalogPhotos() {
  const uri = process.env.DB_HOST;
  if (!uri || !process.env.CLOUDINARY_URL) {
    throw new Error('DB_HOST and CLOUDINARY_URL are required');
  }

  const db = await createConnection(uri, {
    serverSelectionTimeoutMS: 10000,
  }).asPromise();
  try {
    const products = db.model(Product.name, ProductSchema);
    const catalog = await products
      .find({
        images: {
          $elemMatch: { url: /^\/media\//, cloudinaryUrl: { $exists: false } },
        },
      })
      .select('images')
      .lean();
    const files = new Map<string, { url: string } | { path: string }>();
    for (const product of catalog) {
      for (const photo of product.images ?? []) {
        if (photo.cloudinaryUrl || !photo.url.startsWith('/media/')) continue;
        if (photo.url !== `/media/${photo.storageName}`) {
          throw new Error('Invalid local product photo reference');
        }
        const demoUrl = getDemoPhotoUrl(photo.storageName);
        if (demoUrl) {
          files.set(photo.storageName, { url: demoUrl });
          continue;
        }
        const file = getLocalProductPhoto(photo.storageName);
        if (!file) throw new Error('Unknown local product photo');
        files.set(photo.storageName, { path: file.path });
      }
    }
    await Promise.all(
      Array.from(files.values()).flatMap((file) =>
        'path' in file ? [access(file.path)] : [],
      ),
    );

    const pending = Array.from(files.entries());
    let updatedProducts = 0;
    for (let offset = 0; offset < pending.length; offset += BATCH_SIZE) {
      const batch = pending.slice(offset, offset + BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map(async ([storageName, file]) => {
          const localUrl = `/media/${storageName}`;
          const url =
            'url' in file
              ? file.url
              : (
                  await uploadCloudinaryProductPhoto(
                    storageName,
                    await readFile(file.path),
                  )
                ).url;
          // Keep the relative URL available to deployed versions that predate this migration.
          const result = await products.updateMany(
            {
              images: {
                $elemMatch: {
                  storageName,
                  url: localUrl,
                  cloudinaryUrl: { $exists: false },
                },
              },
            },
            { $set: { 'images.$[photo].cloudinaryUrl': url } },
            {
              arrayFilters: [
                {
                  'photo.storageName': storageName,
                  'photo.url': localUrl,
                  'photo.cloudinaryUrl': { $exists: false },
                },
              ],
              timestamps: false,
            },
          );
          return result.modifiedCount;
        }),
      );
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
        updatedProducts += result.value;
      }
      console.log(
        `Migrated ${Math.min(offset + BATCH_SIZE, pending.length)}/${pending.length} photo files`,
      );
    }
    console.log(
      `Cloudinary migration completed: ${pending.length} files, ${updatedProducts} product updates`,
    );
  } finally {
    await db.close();
  }
}

void migrateCatalogPhotos().catch((error: unknown) => {
  // Connection and provider errors can contain credentials.
  console.error(
    'Catalog photo migration failed',
    error instanceof Error ? error.name : '',
    typeof error === 'object' && error && 'code' in error ? error.code : '',
    typeof error === 'object' && error && 'http_code' in error
      ? error.http_code
      : '',
  );
  process.exitCode = 1;
});
