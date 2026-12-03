export const ORDER_STATUS = {
  CREATED: 'created',
  ACCEPTED: 'accepted',
  NEW: 'new',
  IN_PROGRESS: 'inprogress',
  FULFILLED: 'fulfilled',
  CANCELED: 'canceled',
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

export const ORDER_STATUSES: readonly OrderStatus[] =
  Object.values(ORDER_STATUS);

export const SELLER_ORDER_STATUSES = [
  ORDER_STATUS.NEW,
  ORDER_STATUS.IN_PROGRESS,
  ORDER_STATUS.FULFILLED,
  ORDER_STATUS.CANCELED,
] as const;

export type SellerOrderStatus = (typeof SELLER_ORDER_STATUSES)[number];

export const TERMINAL_ORDER_STATUSES = [
  ORDER_STATUS.FULFILLED,
  ORDER_STATUS.CANCELED,
] as const;

export const INITIAL_ORDER_STATUSES = [
  ORDER_STATUS.NEW,
  ORDER_STATUS.CREATED,
] as const;

export const NON_INITIAL_ORDER_STATUSES = [
  ORDER_STATUS.IN_PROGRESS,
  ORDER_STATUS.FULFILLED,
  ORDER_STATUS.CANCELED,
] as const;
