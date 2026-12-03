import { ConflictException, NotFoundException } from '@nestjs/common';
import { Model, Types } from 'mongoose';
import { ProductsService } from '../products/products.service';
import { User } from '../users/schemas/user.schema';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersDto } from './dto/list-orders.dto';
import { Order } from './schemas/order.schema';
import { OrdersService } from './orders.service';

const query = <T>(value: T) => ({ exec: jest.fn().mockResolvedValue(value) });

function makeOrder(overrides: Record<string, unknown> = {}) {
  const sellerA = new Types.ObjectId().toString();
  const sellerB = new Types.ObjectId().toString();
  return {
    _id: new Types.ObjectId(),
    buyerId: new Types.ObjectId(),
    customer: { name: 'Buyer', location: 'Lviv' },
    delivery: { method: 'Самовивіз' },
    paymentMethod: 'Оплата під час отримання',
    comment: '',
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    status: 'created',
    currency: '₴',
    total: 115,
    sellerOrders: [
      { sellerId: sellerA, sellerName: 'Seller A', status: 'new', total: 50 },
      {
        sellerId: sellerB,
        sellerName: 'Seller B',
        status: 'inprogress',
        total: 65,
      },
    ],
    items: [
      {
        _id: new Types.ObjectId(),
        productId: 11,
        name: 'Seller A product',
        unitPrice: 25,
        quantity: 2,
        total: 50,
        sellerId: sellerA,
      },
      {
        _id: new Types.ObjectId(),
        productId: 22,
        name: 'Seller B private product',
        unitPrice: 65,
        quantity: 1,
        total: 65,
        sellerId: sellerB,
      },
    ],
    ...overrides,
  };
}

describe('OrdersService account records and checkout', () => {
  it('returns only the current seller’s lines and subtotal for a multi-seller order', async () => {
    const order = makeOrder();
    const sellerA = order.sellerOrders[0].sellerId;
    const findQuery = {
      sort: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([order]),
    };
    const find = jest.fn().mockReturnValue(findQuery);
    const orderModel = {
      countDocuments: jest.fn().mockReturnValue(query(1)),
      find,
    } as unknown as Model<Order>;
    const service = new OrdersService(
      orderModel,
      {} as Model<User>,
      {} as ProductsService,
    );

    const result = await service.findSales(sellerA, {
      page: 1,
      page_size: 20,
      ordering: '-created_at',
    } as ListOrdersDto);

    expect(result.count).toBe(1);
    expect(result.results).toHaveLength(1);
    expect(result.results[0].id).toBe(`${order._id.toString()}~${sellerA}`);
    expect(result.results[0].total).toBe(50);
    expect(result.results[0].items.map((item) => item.name)).toEqual([
      'Seller A product',
    ]);
    expect(JSON.stringify(result.results[0])).not.toContain(
      'Seller B private product',
    );
    expect(find).toHaveBeenCalledWith({
      'sellerOrders.sellerId': sellerA,
    });
  });

  it('cancels every seller group only for the authenticated buyer', async () => {
    const order = makeOrder();
    const canceledOrder = {
      ...order,
      status: 'canceled',
      sellerOrders: order.sellerOrders.map((entry) => ({
        ...entry,
        status: 'canceled',
      })),
    };
    const findOne = jest.fn().mockReturnValue(query(order));
    const findOneAndUpdate = jest.fn().mockReturnValue(query(canceledOrder));
    const orderModel = {
      findOne,
      findOneAndUpdate,
    } as unknown as Model<Order>;
    const service = new OrdersService(
      orderModel,
      {} as Model<User>,
      {} as ProductsService,
    );

    const result = await service.cancelPurchase(
      order.buyerId.toString(),
      order._id.toString(),
    );

    expect(result).toEqual({ id: order._id.toString(), status: 'canceled' });
    const [filter, update] = findOneAndUpdate.mock.calls[0] as [
      Record<string, unknown>,
      { $set: Record<string, unknown> },
    ];
    expect((filter.buyerId as Types.ObjectId).toString()).toBe(
      order.buyerId.toString(),
    );
    expect(update.$set['sellerOrders.$[].status']).toBe('canceled');
  });

  it('updates one seller group and rejects another seller using that record ID', async () => {
    const order = makeOrder();
    const sellerA = order.sellerOrders[0].sellerId;
    const saleRecordId = `${order._id.toString()}~${sellerA}`;
    const findOne = jest.fn().mockReturnValue(query(order));
    const findOneAndUpdate = jest.fn().mockReturnValue(query(order));
    const orderModel = {
      findOne,
      findOneAndUpdate,
    } as unknown as Model<Order>;
    const service = new OrdersService(
      orderModel,
      {} as Model<User>,
      {} as ProductsService,
    );

    await expect(
      service.updateSaleStatus(sellerA, saleRecordId, 'inprogress'),
    ).resolves.toEqual({ id: saleRecordId, status: 'inprogress' });
    const [filter, update] = findOneAndUpdate.mock.calls[0] as [
      Record<string, unknown>,
      { $set: Record<string, unknown> },
    ];
    expect(filter.sellerOrders).toEqual({
      $elemMatch: { sellerId: sellerA, status: 'new' },
    });
    expect(update.$set['sellerOrders.$.status']).toBe('inprogress');

    await expect(
      service.updateSaleStatus(
        order.sellerOrders[1].sellerId,
        saleRecordId,
        'fulfilled',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findOne).toHaveBeenCalledTimes(1);
  });

  it('does not expose an order to a different buyer during cancellation', async () => {
    const findOneAndUpdate = jest.fn();
    const orderModel = {
      findOne: jest.fn().mockReturnValue(query(null)),
      findOneAndUpdate,
    } as unknown as Model<Order>;
    const service = new OrdersService(
      orderModel,
      {} as Model<User>,
      {} as ProductsService,
    );

    await expect(
      service.cancelPurchase(
        new Types.ObjectId().toString(),
        new Types.ObjectId().toString(),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('uses the catalog price and replays the same idempotent order', async () => {
    const sellerId = new Types.ObjectId().toString();
    class FakeOrderModel {
      static existing: FakeOrderModel | null = null;
      static findOne = jest.fn(() => query(FakeOrderModel.existing));

      _id = new Types.ObjectId();
      [key: string]: unknown;

      constructor(data: Record<string, unknown>) {
        Object.assign(this, data);
      }

      save() {
        FakeOrderModel.existing = this;
        return Promise.resolve(this);
      }
    }
    const userQuery = {
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockReturnThis(),
      exec: jest
        .fn()
        .mockResolvedValue([
          { _id: new Types.ObjectId(sellerId), name: 'Seller' },
        ]),
    };
    const userModel = {
      find: jest.fn().mockReturnValue(userQuery),
    } as unknown as Model<User>;
    const findOrderableByIds = jest.fn().mockResolvedValue([
      {
        id: 11,
        name: 'Authoritative product',
        price: 42,
        sellerId,
        availability: 'available',
      },
    ]);
    const productsService = {
      findOrderableByIds,
    } as unknown as ProductsService;
    const service = new OrdersService(
      FakeOrderModel as unknown as Model<Order>,
      userModel,
      productsService,
    );
    const dto = {
      items: [{ product_id: 11, quantity: 2 }],
      customer: { name: 'Buyer', location: 'Lviv' },
      delivery: { method: 'Самовивіз' },
      payment_method: 'Оплата під час отримання',
      comment: '',
    } as CreateOrderDto;

    const first = await service.create(dto, 'retry-key-001');
    const retry = await service.create(dto, 'retry-key-001');

    expect(first).toEqual(retry);
    expect(first.total).toBe(84);
    expect(findOrderableByIds).toHaveBeenCalledTimes(1);
    expect(
      (
        FakeOrderModel.existing as unknown as {
          items: Array<{ unitPrice: number }>;
        }
      ).items[0].unitPrice,
    ).toBe(42);
    await expect(
      service.create({ ...dto, comment: 'changed' }, 'retry-key-001'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
