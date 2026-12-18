import { ORDER_STATUS, TERMINAL_ORDER_STATUSES } from './constants/order-status.constants';
import type { Order } from './schemas/order.schema';

export const SALE_RECORD_SEPARATOR = '~';

export function aggregateOrderStatus(order: Pick<Order, 'sellerOrders' | 'status'>): string {
  const statuses = order.sellerOrders.map((entry) => entry.status);
  if (statuses.length === 0) return order.status;
  if (statuses.every((status) => status === ORDER_STATUS.CANCELED)) {
    return ORDER_STATUS.CANCELED;
  }
  if (statuses.every((status) => status === ORDER_STATUS.FULFILLED)) {
    return ORDER_STATUS.FULFILLED;
  }
  if (statuses.some((status) => status === ORDER_STATUS.IN_PROGRESS)) {
    return ORDER_STATUS.IN_PROGRESS;
  }
  if (statuses.some((status) => TERMINAL_ORDER_STATUSES.some((terminal) => terminal === status))) {
    return ORDER_STATUS.IN_PROGRESS;
  }
  if (statuses.some((status) => status === ORDER_STATUS.NEW)) {
    return ORDER_STATUS.NEW;
  }
  return statuses[0];
}
