export const REVIEW_STATUS = {
  PUBLISHED: 'published',
  PENDING: 'pending',
} as const;

export const REVIEW_STATUSES = Object.values(REVIEW_STATUS);

export const REVIEW_DIRECTION = {
  WRITTEN: 'written',
  RECEIVED: 'received',
} as const;

export const REVIEW_DIRECTIONS = [
  REVIEW_DIRECTION.WRITTEN,
  REVIEW_DIRECTION.RECEIVED,
] as const;
export type ReviewDirection = (typeof REVIEW_DIRECTIONS)[number];
