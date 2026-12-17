import { CATEGORY_SEEDS, CLOUDINARY_PRODUCT_FOLDER } from './catalog.constants';

export const DEMO_GALLERIES = {
  varenyky: ['potato-varenyky.jpg'],
  jam: ['grape-jam.jpg'],
  saltse: [
    'saltse-1.jpg',
    'saltse-2.jpg',
    'saltse-3.jpg',
    'saltse-4.jpg',
    'saltse-5.jpg',
  ],
} as const;

const legacyCoversPerCategory: Readonly<Record<number, number>> = {
  1: 3,
  2: 2,
  3: 2,
  4: 2,
  5: 3,
  6: 3,
  7: 3,
  8: 3,
  9: 3,
  10: 3,
  11: 3,
  12: 2,
  101: 3,
  102: 2,
  103: 2,
  201: 2,
  202: 2,
  301: 2,
  302: 2,
  303: 2,
  401: 2,
  402: 2,
  501: 2,
  502: 2,
  601: 2,
  602: 2,
  701: 2,
  702: 2,
  801: 2,
  802: 2,
  901: 2,
  902: 2,
  1001: 2,
  1002: 2,
  1003: 2,
  1004: 2,
  1011: 2,
  1012: 2,
  1013: 2,
  1021: 2,
  1022: 2,
  1023: 2,
  1101: 2,
  1102: 3,
  1201: 2,
  1202: 2,
  2001: 3,
  2002: 3,
  10011: 2,
  10021: 2,
};

const legacyCoversByCategory = new Map(
  Object.entries(legacyCoversPerCategory).map(([id, count]) => [
    Number(id),
    Array.from(
      { length: count },
      (_, index) => `catalog-demo-${id}-${index + 1}.jpg`,
    ),
  ]),
);

export function getLegacyDemoCover(
  category: number,
  productIndex: number,
): string | undefined {
  const covers = legacyCoversByCategory.get(category);
  if (covers) return covers[productIndex % covers.length];
}

export function getDemoCover(category: number, productIndex: number): string {
  return `catalog-product-${category}-${productIndex + 1}.jpg`;
}

const DEMO_PRODUCTS_PER_CATEGORY = 6;
const productCovers = CATEGORY_SEEDS.flatMap(({ id }) =>
  Array.from({ length: DEMO_PRODUCTS_PER_CATEGORY }, (_, index) =>
    getDemoCover(id, index),
  ),
);

const DEMO_IMAGE_NAMES: ReadonlySet<string> = new Set([
  ...Object.values(DEMO_GALLERIES).flat(),
  ...productCovers,
]);

export function getDemoPhotoUrl(fileName: string): string | undefined {
  if (DEMO_IMAGE_NAMES.has(fileName)) {
    return `https://res.cloudinary.com/dfvljrg2z/image/upload/${CLOUDINARY_PRODUCT_FOLDER}/${fileName}`;
  }
}
