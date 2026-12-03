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

export const DEMO_IMAGE_NAMES: ReadonlySet<string> = new Set(
  Object.values(DEMO_GALLERIES).flat(),
);
