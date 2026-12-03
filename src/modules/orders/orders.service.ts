import { escapeRegExp } from '../../common/escape-regexp';
import { isDuplicateKeyError } from '../../database/is-duplicate-key-error';
import { requireAuthenticatedObjectId } from '../auth/authenticated-object-id';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { ProductsService } from '../products/products.service';
import { User } from '../users/schemas/user.schema';
import {
  createAccountRecordsPage,
  getAccountRecordsPageWindow,
  type AccountRecordsPage,
} from './account-record-pagination';
import {
  INITIAL_ORDER_STATUSES,
  NON_INITIAL_ORDER_STATUSES,
  ORDER_STATUS,
  TERMINAL_ORDER_STATUSES,
  type OrderStatus,
  type SellerOrderStatus,
} from './constants/order-status.constants';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersDto } from './dto/list-orders.dto';
import { Order, OrderDocument } from './schemas/order.schema';

const CURRENCY = '₴';
const SALE_RECORD_SEPARATOR = '~';

const SELLER_TRANSITIONS: Record<OrderStatus, readonly SellerOrderStatus[]> = {
  [ORDER_STATUS.CREATED]: [
    ORDER_STATUS.NEW,
    ORDER_STATUS.IN_PROGRESS,
    ORDER_STATUS.CANCELED,
  ],
  [ORDER_STATUS.ACCEPTED]: [
    ORDER_STATUS.NEW,
    ORDER_STATUS.IN_PROGRESS,
    ORDER_STATUS.CANCELED,
  ],
  [ORDER_STATUS.NEW]: [ORDER_STATUS.IN_PROGRESS, ORDER_STATUS.CANCELED],
  [ORDER_STATUS.IN_PROGRESS]: [ORDER_STATUS.FULFILLED, ORDER_STATUS.CANCELED],
  [ORDER_STATUS.FULFILLED]: [],
  [ORDER_STATUS.CANCELED]: [],
};

type NormalizedOrder = {
  items: Array<{ productId: number; quantity: number }>;
  customer: { name: string; location: string };
  delivery: {
    method: string;
    city?: string;
    warehouse?: string;
    street?: string;
    homeAddress?: string;
    apartmentAddress?: string;
    entrance?: string;
    floor?: string;
  };
  paymentMethod: string;
  comment: string;
};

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

type SalesAggregateRow = Pick<
  Order,
  'customer' | 'delivery' | 'paymentMethod' | 'comment' | 'currency' | 'items'
> & {
  _id: Types.ObjectId;
  sellerOrders: Order['sellerOrders'][number];
  createdAt?: Date;
  total: number;
};

@Injectable()
export class OrdersService {
  constructor(
    @InjectModel(Order.name) private readonly orderModel: Model<Order>,
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly productsService: ProductsService,
  ) {}

  async create(
    dto: CreateOrderDto,
    idempotencyKey: string | undefined,
    userId?: string,
  ) {
    const key = this.normalizeIdempotencyKey(idempotencyKey);
    const normalized = this.normalizeRequest(dto);
    this.validateDelivery(normalized.delivery);

    const buyerId = userId ? requireAuthenticatedObjectId(userId) : undefined;
    const scope = buyerId ? `user:${buyerId.toString()}` : 'guest';
    const fingerprint = this.fingerprint(normalized);
    const previous = await this.orderModel
      .findOne({ idempotencyScope: scope, idempotencyKey: key })
      .exec();

    if (previous) return this.createResponse(previous, fingerprint);

    const productIds = normalized.items.map((item) => item.productId);
    const products = await this.productsService.findOrderableByIds(productIds);
    const productsById = new Map(
      products.map((product) => [product.id, product] as const),
    );

    if (productsById.size !== productIds.length) {
      throw new BadRequestException(
        'One or more products are unavailable for purchase',
      );
    }

    for (const productId of productIds) {
      if (!productsById.has(productId)) {
        throw new BadRequestException(
          `Product ${productId} is unavailable for purchase`,
        );
      }
    }

    const sellerIds = new Set<string>();
    for (const product of products) {
      if (!product.sellerId || !Types.ObjectId.isValid(product.sellerId)) {
        throw new BadRequestException(
          `Product ${product.id} does not have a valid seller`,
        );
      }
      if (!product.name?.trim()) {
        throw new BadRequestException(`Product ${product.id} has no name`);
      }
      if (!Number.isFinite(product.price) || product.price < 0) {
        throw new BadRequestException(
          `Product ${product.id} has an invalid price`,
        );
      }
      sellerIds.add(new Types.ObjectId(product.sellerId).toString());
    }

    const sellerUsers = await this.userModel
      .find({
        _id: { $in: [...sellerIds].map((id) => new Types.ObjectId(id)) },
        isActive: { $ne: false },
      })
      .select('_id name')
      .lean()
      .exec();
    const sellerNames = new Map(
      sellerUsers.map((seller) => [String(seller._id), seller.name]),
    );
    if (sellerNames.size !== sellerIds.size) {
      throw new BadRequestException(
        'One or more products have an inactive or missing seller',
      );
    }

    let buyerEmail: string | undefined;
    if (buyerId) {
      const buyer = await this.userModel
        .findById(buyerId)
        .select('email')
        .lean()
        .exec();
      if (!buyer)
        throw new UnauthorizedException('Authenticated buyer not found');
      buyerEmail = buyer.email;
    }

    const lines = normalized.items.map((item) => {
      const product = productsById.get(item.productId);
      if (!product) {
        throw new BadRequestException(
          `Product ${item.productId} is unavailable for purchase`,
        );
      }
      const unitPrice = this.roundCurrency(product.price);
      return {
        productId: product.id,
        name: product.name.trim(),
        unitPrice,
        quantity: item.quantity,
        total: this.roundCurrency(unitPrice * item.quantity),
        imageUrl: product.imageUrl?.trim() || undefined,
        sellerId: new Types.ObjectId(product.sellerId).toString(),
      };
    });

    const sellerOrders = [...sellerIds].map((sellerId) => ({
      sellerId,
      sellerName: sellerNames.get(sellerId),
      status: ORDER_STATUS.NEW,
      total: this.roundCurrency(
        lines
          .filter((line) => line.sellerId === sellerId)
          .reduce((sum, line) => sum + line.total, 0),
      ),
    }));

    const order = new this.orderModel({
      ...(buyerId ? { buyerId } : {}),
      idempotencyScope: scope,
      idempotencyKey: key,
      payloadFingerprint: fingerprint,
      customer: {
        ...normalized.customer,
        ...(buyerEmail ? { email: buyerEmail } : {}),
      },
      delivery: normalized.delivery,
      paymentMethod: normalized.paymentMethod,
      comment: normalized.comment,
      items: lines,
      sellerOrders,
      status: ORDER_STATUS.CREATED,
      total: this.roundCurrency(
        lines.reduce((sum, item) => sum + item.total, 0),
      ),
      currency: CURRENCY,
    });

    try {
      const saved = await order.save();
      return this.createResponse(saved, fingerprint);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const raced = await this.orderModel
        .findOne({ idempotencyScope: scope, idempotencyKey: key })
        .exec();
      if (!raced) throw new ConflictException('Order could not be created');
      return this.createResponse(raced, fingerprint);
    }
  }

  async findPurchases(
    userId: string,
    query: ListOrdersDto,
  ): Promise<AccountRecordsPage<AccountRecord>> {
    const filter = this.buildListFilter(
      { buyerId: requireAuthenticatedObjectId(userId) },
      query,
      false,
    );
    const page = getAccountRecordsPageWindow(query);
    const count = await this.orderModel.countDocuments(filter).exec();
    const orders = await this.orderModel
      .find(filter)
      .sort(this.mongoSort(query))
      .skip(page.skip)
      .limit(page.pageSize)
      .exec();
    const records = orders.map((order) => this.toPurchaseRecord(order));
    return createAccountRecordsPage(
      records,
      count,
      page.page,
      page.pageSize,
      query,
    );
  }

  async findSales(
    userId: string,
    query: ListOrdersDto,
  ): Promise<AccountRecordsPage<AccountRecord>> {
    const sellerId = requireAuthenticatedObjectId(userId).toString();
    const filter = this.buildListFilter(
      { 'sellerOrders.sellerId': sellerId },
      query,
      true,
      sellerId,
    );
    const page = getAccountRecordsPageWindow(query);
    const count = await this.orderModel.countDocuments(filter).exec();

    if (query.ordering === 'total' || query.ordering === '-total') {
      const direction: 1 | -1 = query.ordering === 'total' ? 1 : -1;
      const rows = (await this.orderModel
        .aggregate([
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
        .exec()) as unknown as SalesAggregateRow[];
      const records = rows.map((row) =>
        this.toSaleRecord(
          row as unknown as OrderDocument,
          sellerId,
          row.sellerOrders,
        ),
      );
      return createAccountRecordsPage(
        records,
        count,
        page.page,
        page.pageSize,
        query,
      );
    }

    const orders = await this.orderModel
      .find(filter)
      .sort(this.mongoSort(query))
      .skip(page.skip)
      .limit(page.pageSize)
      .exec();
    const records = orders.flatMap((order) => {
      const group = order.sellerOrders.find(
        (sellerOrder) => sellerOrder.sellerId === sellerId,
      );
      return group ? [this.toSaleRecord(order, sellerId, group)] : [];
    });
    return createAccountRecordsPage(
      records,
      count,
      page.page,
      page.pageSize,
      query,
    );
  }

  async cancelPurchase(userId: string, orderId: string) {
    const buyerId = requireAuthenticatedObjectId(userId);
    const id = this.parseOrderId(orderId);
    const order = await this.orderModel.findOne({ _id: id, buyerId }).exec();
    if (!order) throw new NotFoundException('Order not found');

    const currentStatus = this.aggregateStatus(order);
    if (currentStatus === ORDER_STATUS.CANCELED) {
      return {
        id: order._id.toString(),
        status: ORDER_STATUS.CANCELED,
      };
    }
    if (
      order.sellerOrders.some(
        (sellerOrder) => sellerOrder.status === ORDER_STATUS.FULFILLED,
      )
    ) {
      throw new ConflictException('A fulfilled order cannot be canceled');
    }

    const canceled = await this.orderModel
      .findOneAndUpdate(
        {
          _id: id,
          buyerId,
          $and: [
            {
              sellerOrders: {
                $elemMatch: {
                  status: { $nin: [...TERMINAL_ORDER_STATUSES] },
                },
              },
            },
            {
              sellerOrders: {
                $not: {
                  $elemMatch: { status: ORDER_STATUS.FULFILLED },
                },
              },
            },
          ],
        },
        {
          $set: {
            status: ORDER_STATUS.CANCELED,
            'sellerOrders.$[].status': ORDER_STATUS.CANCELED,
          },
        },
        { new: true },
      )
      .exec();

    if (canceled) {
      return {
        id: canceled._id.toString(),
        status: ORDER_STATUS.CANCELED,
      };
    }

    const latest = await this.orderModel.findOne({ _id: id, buyerId }).exec();
    if (latest && this.aggregateStatus(latest) === ORDER_STATUS.CANCELED) {
      return {
        id: latest._id.toString(),
        status: ORDER_STATUS.CANCELED,
      };
    }
    throw new ConflictException('Order status changed; refresh and try again');
  }

  async updateSaleStatus(
    userId: string,
    recordId: string,
    nextStatus: SellerOrderStatus,
  ) {
    const sellerId = requireAuthenticatedObjectId(userId).toString();
    const parsed = this.parseSaleRecordId(recordId, sellerId);
    if (parsed.sellerId !== sellerId)
      throw new NotFoundException('Order not found');

    const order = await this.orderModel
      .findOne({
        _id: parsed.orderId,
        sellerOrders: { $elemMatch: { sellerId } },
      })
      .exec();
    if (!order) throw new NotFoundException('Order not found');

    const sellerOrder = order.sellerOrders.find(
      (entry) => entry.sellerId === sellerId,
    );
    if (!sellerOrder) throw new NotFoundException('Order not found');
    if (sellerOrder.status === nextStatus) {
      return { id: recordId, status: nextStatus };
    }
    const allowed: readonly SellerOrderStatus[] =
      SELLER_TRANSITIONS[sellerOrder.status as OrderStatus] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new ConflictException(
        `Cannot change order status from ${sellerOrder.status} to ${nextStatus}`,
      );
    }

    const updated = await this.orderModel
      .findOneAndUpdate(
        {
          _id: parsed.orderId,
          sellerOrders: {
            $elemMatch: { sellerId, status: sellerOrder.status },
          },
        },
        { $set: { 'sellerOrders.$.status': nextStatus } },
        { new: true },
      )
      .exec();
    if (!updated) {
      const latest = await this.orderModel.findById(parsed.orderId).exec();
      const latestStatus = latest?.sellerOrders.find(
        (entry) => entry.sellerId === sellerId,
      )?.status;
      if (latestStatus === nextStatus)
        return { id: recordId, status: nextStatus };
      throw new ConflictException(
        'Order status changed; refresh and try again',
      );
    }
    return { id: recordId, status: nextStatus };
  }

  private normalizeRequest(dto: CreateOrderDto): NormalizedOrder {
    const items = dto.items.map((item) => ({
      productId: item.product_id,
      quantity: item.quantity,
    }));
    if (new Set(items.map((item) => item.productId)).size !== items.length) {
      throw new BadRequestException(
        'Product IDs must be unique within an order',
      );
    }

    const delivery: NormalizedOrder['delivery'] = {
      method: dto.delivery.method.trim(),
    };
    const deliveryFields = [
      ['city', 'city'],
      ['warehouse', 'warehouse'],
      ['street', 'street'],
      ['homeAddress', 'home_address'],
      ['apartmentAddress', 'apartment_address'],
      ['entrance', 'entrance'],
      ['floor', 'floor'],
    ] as const;
    for (const [targetField, sourceField] of deliveryFields) {
      const value = dto.delivery[sourceField]?.trim();
      if (value) delivery[targetField] = value;
    }

    return {
      items: items.sort((left, right) => left.productId - right.productId),
      customer: {
        name: dto.customer.name.trim(),
        location: dto.customer.location.trim(),
      },
      delivery,
      paymentMethod: dto.payment_method.trim(),
      comment: dto.comment.trim(),
    };
  }

  private validateDelivery(delivery: NormalizedOrder['delivery']) {
    if (delivery.method === 'Доставка на Нову Пошту') {
      if (!delivery.city) {
        throw new BadRequestException(
          'City is required for Nova Poshta delivery',
        );
      }
      const hasWarehouse = Boolean(delivery.warehouse);
      const hasStreet = Boolean(delivery.street);
      const hasHomeAddress = Boolean(delivery.homeAddress);
      if (hasWarehouse === (hasStreet && hasHomeAddress)) {
        throw new BadRequestException(
          'Provide either a warehouse or a complete courier address',
        );
      }
      if (hasStreet !== hasHomeAddress) {
        throw new BadRequestException(
          'Street and home address must be provided together',
        );
      }
      return;
    }

    if (
      delivery.method === 'Самовивіз' &&
      (delivery.city ||
        delivery.warehouse ||
        delivery.street ||
        delivery.homeAddress ||
        delivery.apartmentAddress ||
        delivery.entrance ||
        delivery.floor)
    ) {
      throw new BadRequestException(
        'Pickup orders must not include branch or address fields',
      );
    }
  }

  private normalizeIdempotencyKey(key?: string): string {
    const normalized = key?.trim();
    if (!normalized || normalized.length < 8 || normalized.length > 128) {
      throw new BadRequestException(
        'A valid Idempotency-Key header is required',
      );
    }
    return normalized;
  }

  private fingerprint(order: NormalizedOrder): string {
    return createHash('sha256').update(JSON.stringify(order)).digest('hex');
  }

  private createResponse(order: OrderDocument, fingerprint: string) {
    if (order.payloadFingerprint !== fingerprint) {
      throw new ConflictException(
        'Idempotency-Key was already used with a different order request',
      );
    }
    return {
      id: order._id.toString(),
      status: ORDER_STATUS.CREATED,
      total: order.total,
      currency: order.currency,
    };
  }

  private roundCurrency(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private parseOrderId(value: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value)) {
      throw new BadRequestException('Invalid order ID');
    }
    return new Types.ObjectId(value);
  }

  private parseSaleRecordId(
    recordId: string,
    currentSellerId: string,
  ): { orderId: Types.ObjectId; sellerId: string } {
    const separatorIndex = recordId.indexOf(SALE_RECORD_SEPARATOR);
    const orderPart =
      separatorIndex < 0 ? recordId : recordId.slice(0, separatorIndex);
    let sellerPart = currentSellerId;
    if (separatorIndex >= 0) {
      try {
        sellerPart = decodeURIComponent(recordId.slice(separatorIndex + 1));
      } catch {
        throw new BadRequestException('Invalid sale record ID');
      }
    }
    return { orderId: this.parseOrderId(orderPart), sellerId: sellerPart };
  }

  private aggregateStatus(order: OrderDocument): string {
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
    if (
      statuses.some((status) =>
        TERMINAL_ORDER_STATUSES.some((terminal) => terminal === status),
      )
    ) {
      return ORDER_STATUS.IN_PROGRESS;
    }
    if (statuses.some((status) => status === ORDER_STATUS.NEW)) {
      return ORDER_STATUS.NEW;
    }
    return statuses[0];
  }

  private buildListFilter(
    base: Record<string, unknown>,
    query: ListOrdersDto,
    forSales: boolean,
    sellerId?: string,
  ): Record<string, unknown> {
    const conditions: Record<string, unknown>[] = [base];
    if (query.status && query.status !== 'all') {
      const requestedStatus = query.status.toLowerCase();
      if (forSales && sellerId) {
        conditions.push({
          sellerOrders: {
            $elemMatch: {
              sellerId,
              status:
                requestedStatus === ORDER_STATUS.NEW
                  ? { $in: [...INITIAL_ORDER_STATUSES] }
                  : requestedStatus,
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
      const itemNameMatch =
        forSales && sellerId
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
    const seller =
      sellers.length === 1 && sellers[0].sellerName
        ? { name: sellers[0].sellerName }
        : undefined;
    return this.toAccountRecord(
      order,
      order._id.toString(),
      this.aggregateStatus(order),
      order.items,
      order.total,
      seller,
    );
  }

  private toSaleRecord(
    order: OrderDocument,
    sellerId: string,
    sellerOrder: Order['sellerOrders'][number],
  ): AccountRecord {
    const items = order.items.filter((item) => item.sellerId === sellerId);
    const total = this.roundCurrency(
      items.reduce((sum, item) => sum + item.total, 0),
    );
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
    order: OrderDocument,
    id: string,
    status: string,
    items: Order['items'],
    total: number,
    seller?: Record<string, string>,
  ): AccountRecord {
    const createdAt = (order as OrderDocument & { createdAt?: Date }).createdAt;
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
        ...(delivery.apartmentAddress
          ? { apartment_address: delivery.apartmentAddress }
          : {}),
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
