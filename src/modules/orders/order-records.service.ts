import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { escapeRegExp } from '../../common/utils/escape-regexp';
import {
  createAccountRecordsPage,
  getAccountRecordsPageWindow,
  type AccountRecordsPage,
} from '../../common/account-records/account-record-pagination';
import { requireAuthenticatedObjectId } from '../auth/authenticated-object-id';
import { ListOrdersDto } from './dto/list-orders.dto';
import { Order, type OrderDocument } from './schemas/order.schema';
import { aggregateOrderStatus, SALE_RECORD_SEPARATOR } from './order-record';
import { roundCurrency } from './round-currency';
import {
  ORDER_STATUS,
  INITIAL_ORDER_STATUSES,
  NON_INITIAL_ORDER_STATUSES,
  TERMINAL_ORDER_STATUSES,
} from './constants/order-status.constants';

type AccountRecord = {
  id: string;
  number: string;
  status: string;
  created_at: string;
  total: number;
  currency: string;
  payment_method: string;
  delivery: Record<string, string>;
  comment: string;
  buyer?: Record<string, string>;
  seller?: Record<string, string>;
  items: Array<Record<string, string | number>>;
};

type OrderRecordSource = Pick<Order, 'customer' | 'delivery' | 'paymentMethod' | 'comment' | 'currency' | 'items'> & {
  _id: Types.ObjectId;
  createdAt?: Date;
  total: number;
};

type SalesAggregateRow = OrderRecordSource & { sellerOrders: Order['sellerOrders'][number] };

@Injectable()
export class OrderRecordsService {
  constructor(@InjectModel(Order.name) private readonly orderModel: Model<Order>) {}

  async getPurchasedItem(buyerId: Types.ObjectId, orderId: Types.ObjectId, itemId: Types.ObjectId) {
    const order = await this.orderModel
      .findOne({ _id: orderId, buyerId })
      .select('items sellerOrders customer')
      .lean()
      .exec();
    if (!order) throw new NotFoundException('Purchased order not found');
    const item = order.items.find((candidate) => candidate._id.equals(itemId));
    if (!item) throw new BadRequestException('Item does not belong to this order');
    if (!order.sellerOrders.some((entry) => entry.sellerId === item.sellerId))
      throw new BadRequestException('Order item has no seller record');
    return { item, customer: order.customer };
  }

  async findPurchases(userId: string, query: ListOrdersDto): Promise<AccountRecordsPage<AccountRecord>> {
    const filter = this.buildListFilter({ buyerId: requireAuthenticatedObjectId(userId) }, query);
    const page = getAccountRecordsPageWindow(query);
    const [count, orders] = await Promise.all([
      this.orderModel.countDocuments(filter).exec(),
      this.orderModel.find(filter).sort(this.mongoSort(query)).skip(page.skip).limit(page.pageSize).exec(),
    ]);
    const records = orders.map((order) => this.toPurchaseRecord(order));
    return createAccountRecordsPage(records, count, page.page, page.pageSize, query);
  }

  async findSales(userId: string, query: ListOrdersDto): Promise<AccountRecordsPage<AccountRecord>> {
    const sellerId = requireAuthenticatedObjectId(userId).toString();
    const filter = this.buildListFilter({ 'sellerOrders.sellerId': sellerId }, query, sellerId);
    const page = getAccountRecordsPageWindow(query);
    const [count, records] = await Promise.all([
      this.orderModel.countDocuments(filter).exec(),
      this.findSaleRecords(filter, sellerId, query, page),
    ]);
    return createAccountRecordsPage(records, count, page.page, page.pageSize, query);
  }

  private async findSaleRecords(
    filter: Record<string, unknown>,
    sellerId: string,
    query: ListOrdersDto,
    page: ReturnType<typeof getAccountRecordsPageWindow>,
  ): Promise<AccountRecord[]> {
    if (query.ordering === 'total' || query.ordering === '-total') {
      const direction: 1 | -1 = query.ordering === 'total' ? 1 : -1;
      const rows = await this.orderModel
        .aggregate<SalesAggregateRow>([
          { $match: filter },
          { $unwind: '$sellerOrders' },
          { $match: { 'sellerOrders.sellerId': sellerId } },
          {
            $sort: {
              'sellerOrders.total': direction,
              createdAt: direction,
              _id: direction,
            },
          },
          { $skip: page.skip },
          { $limit: page.pageSize },
        ])
        .exec();
      return rows.map((row) => this.toSaleRecord(row, sellerId, row.sellerOrders));
    }

    const orders = await this.orderModel
      .find(filter)
      .sort(this.mongoSort(query))
      .skip(page.skip)
      .limit(page.pageSize)
      .exec();
    return orders.flatMap((order) => {
      const group = order.sellerOrders.find((sellerOrder) => sellerOrder.sellerId === sellerId);
      return group ? [this.toSaleRecord(order, sellerId, group)] : [];
    });
  }

  private buildListFilter(
    base: Record<string, unknown>,
    query: ListOrdersDto,
    sellerId?: string,
  ): Record<string, unknown> {
    const conditions: Record<string, unknown>[] = [base];
    if (query.status && query.status !== 'all') {
      const requestedStatus = query.status.toLowerCase();
      if (sellerId) {
        conditions.push({
          sellerOrders: {
            $elemMatch: {
              sellerId,
              status: requestedStatus === ORDER_STATUS.NEW ? { $in: [...INITIAL_ORDER_STATUSES] } : requestedStatus,
            },
          },
        });
      } else {
        conditions.push(this.purchaseStatusFilter(requestedStatus));
      }
    }

    const search = query.search?.trim();
    if (search) {
      const expression = new RegExp(escapeRegExp(search), 'i');
      const itemNameMatch = sellerId
        ? { items: { $elemMatch: { sellerId, name: expression } } }
        : { 'items.name': expression };
      conditions.push({
        $or: [
          { 'customer.name': expression },
          { 'customer.location': expression },
          { 'customer.email': expression },
          { paymentMethod: expression },
          { comment: expression },
          itemNameMatch,
        ],
      });
    }
    return conditions.length === 1 ? base : { $and: conditions };
  }

  private purchaseStatusFilter(status: string): Record<string, unknown> {
    if (TERMINAL_ORDER_STATUSES.some((terminal) => terminal === status)) {
      return {
        sellerOrders: {
          $not: {
            $elemMatch: {
              status: { $ne: status },
            },
          },
        },
      };
    }
    if (status === ORDER_STATUS.NEW) {
      return {
        $and: [
          {
            sellerOrders: {
              $elemMatch: { status: { $in: [...INITIAL_ORDER_STATUSES] } },
            },
          },
          {
            sellerOrders: {
              $not: {
                $elemMatch: {
                  status: { $in: [...NON_INITIAL_ORDER_STATUSES] },
                },
              },
            },
          },
        ],
      };
    }
    if (status === ORDER_STATUS.IN_PROGRESS) {
      return {
        $or: [
          {
            sellerOrders: {
              $elemMatch: { status: ORDER_STATUS.IN_PROGRESS },
            },
          },
          {
            $and: [
              {
                sellerOrders: {
                  $elemMatch: {
                    status: { $in: [...TERMINAL_ORDER_STATUSES] },
                  },
                },
              },
              {
                sellerOrders: {
                  $elemMatch: { status: { $in: [...INITIAL_ORDER_STATUSES] } },
                },
              },
            ],
          },
          {
            $and: [
              {
                sellerOrders: {
                  $elemMatch: { status: ORDER_STATUS.FULFILLED },
                },
              },
              {
                sellerOrders: {
                  $elemMatch: { status: ORDER_STATUS.CANCELED },
                },
              },
            ],
          },
        ],
      };
    }
    return { sellerOrders: { $elemMatch: { status } } };
  }

  private mongoSort(query: ListOrdersDto): Record<string, 1 | -1> {
    const ordering = query.ordering ?? '-created_at';
    const direction: 1 | -1 = ordering.startsWith('-') ? -1 : 1;
    const field = ordering.replace(/^-/, '');
    if (field === 'total') return { total: direction, _id: direction };
    if (field === 'number') return { _id: direction };
    return { createdAt: direction, _id: direction };
  }

  private toPurchaseRecord(order: OrderDocument): AccountRecord {
    const sellers = order.sellerOrders;
    const seller = sellers.length === 1 && sellers[0].sellerName ? { name: sellers[0].sellerName } : undefined;
    return this.toAccountRecord(
      order,
      order._id.toString(),
      aggregateOrderStatus(order),
      order.items,
      order.total,
      seller,
    );
  }

  private toSaleRecord(
    order: OrderRecordSource,
    sellerId: string,
    sellerOrder: Order['sellerOrders'][number],
  ): AccountRecord {
    const items = order.items.filter((item) => item.sellerId === sellerId);
    const total = roundCurrency(items.reduce((sum, item) => sum + item.total, 0));
    return this.toAccountRecord(
      order,
      `${order._id.toString()}${SALE_RECORD_SEPARATOR}${encodeURIComponent(sellerId)}`,
      sellerOrder.status,
      items,
      total,
      sellerOrder.sellerName ? { name: sellerOrder.sellerName } : undefined,
    );
  }

  private toAccountRecord(
    order: OrderRecordSource,
    id: string,
    status: string,
    items: Order['items'],
    total: number,
    seller?: Record<string, string>,
  ): AccountRecord {
    const createdAt = order.createdAt;
    const delivery = order.delivery;
    const buyer = {
      name: order.customer.name,
      location: order.customer.location,
      ...(order.customer.email ? { email: order.customer.email } : {}),
      ...(order.customer.phone ? { phone: order.customer.phone } : {}),
    };
    return {
      id,
      number: order._id.toString(),
      status,
      created_at: createdAt?.toISOString() ?? '',
      total,
      currency: order.currency,
      payment_method: order.paymentMethod,
      delivery: {
        method: delivery.method,
        ...(delivery.city ? { city: delivery.city } : {}),
        ...(delivery.warehouse ? { warehouse: delivery.warehouse } : {}),
        ...(delivery.street ? { street: delivery.street } : {}),
        ...(delivery.homeAddress ? { home_address: delivery.homeAddress } : {}),
        ...(delivery.apartmentAddress ? { apartment_address: delivery.apartmentAddress } : {}),
        ...(delivery.entrance ? { entrance: delivery.entrance } : {}),
        ...(delivery.floor ? { floor: delivery.floor } : {}),
      },
      comment: order.comment,
      buyer,
      ...(seller ? { seller } : {}),
      items: items.map((item) => ({
        id: item._id.toString(),
        advert_id: item.productId,
        name: item.name,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        total: item.total,
        ...(item.imageUrl ? { image_url: item.imageUrl } : {}),
      })),
    };
  }
}
