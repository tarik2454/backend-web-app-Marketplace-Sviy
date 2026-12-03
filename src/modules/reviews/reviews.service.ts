import { escapeRegExp } from '../../common/escape-regexp';
import { isDuplicateKeyError } from '../../database/is-duplicate-key-error';
import { requireAuthenticatedObjectId } from '../auth/authenticated-object-id';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  createAccountRecordsPage,
  getAccountRecordsPageWindow,
} from '../orders/account-record-pagination';
import { Order } from '../orders/schemas/order.schema';
import { CreateReviewDto } from './dto/create-review.dto';
import { ListReviewsDto } from './dto/list-reviews.dto';
import {
  REVIEW_DIRECTION,
  REVIEW_STATUS,
  type ReviewDirection,
} from './constants/review.constants';
import { Review } from './schemas/review.schema';

type ReviewRecord = {
  id: string;
  direction: ReviewDirection;
  rating: number;
  comment: string;
  status: string;
  can_delete: boolean;
  created_at: string;
  product: { id: number; name: string; image_url?: string };
  author: { name: string; location?: string };
};

@Injectable()
export class ReviewsService {
  constructor(
    @InjectModel(Review.name) private readonly reviewModel: Model<Review>,
    @InjectModel(Order.name) private readonly orderModel: Model<Order>,
  ) {}

  async create(userId: string, dto: CreateReviewDto): Promise<ReviewRecord> {
    const buyerId = requireAuthenticatedObjectId(userId);
    const orderId = this.parseId(dto.order_id, 'order');
    const itemId = this.parseId(dto.item_id, 'order item');
    const order = await this.orderModel
      .findOne({ _id: orderId, buyerId })
      .exec();
    if (!order) throw new NotFoundException('Purchased order not found');

    const item = order.items.find(
      (candidate) => candidate._id.toString() === itemId.toString(),
    );
    if (!item)
      throw new BadRequestException('Item does not belong to this order');
    const sellerOrder = order.sellerOrders.find(
      (entry) => entry.sellerId === item.sellerId,
    );
    if (!sellerOrder)
      throw new BadRequestException('Order item has no seller record');

    const comment = dto.comment.trim();
    if (!comment) throw new BadRequestException('Review comment is required');
    const existing = await this.reviewModel
      .findOne({ orderId, itemId, buyerId })
      .exec();
    if (existing)
      return this.createResponseIfSame(existing, dto.rating, comment);

    const review = new this.reviewModel({
      orderId,
      itemId,
      buyerId,
      sellerId: item.sellerId,
      productId: item.productId,
      productName: item.name,
      imageUrl: item.imageUrl,
      rating: dto.rating,
      comment,
      status: REVIEW_STATUS.PUBLISHED,
      authorName: order.customer.name,
      authorLocation: order.customer.location,
    });

    try {
      const saved = await review.save();
      return this.createResponseIfSame(saved, dto.rating, comment);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const raced = await this.reviewModel
        .findOne({ orderId, itemId, buyerId })
        .exec();
      if (!raced) throw new ConflictException('Review could not be saved');
      return this.createResponseIfSame(raced, dto.rating, comment);
    }
  }

  async findMine(userId: string, query: ListReviewsDto) {
    const currentUserId = requireAuthenticatedObjectId(userId).toString();
    const conditions: Record<string, unknown>[] = [];
    if (query.direction === REVIEW_DIRECTION.WRITTEN)
      conditions.push({ buyerId: currentUserId });
    else if (query.direction === REVIEW_DIRECTION.RECEIVED) {
      conditions.push({ sellerId: currentUserId });
    } else {
      conditions.push({
        $or: [{ buyerId: currentUserId }, { sellerId: currentUserId }],
      });
    }
    if (query.status && query.status !== 'all') {
      conditions.push({ status: query.status });
    }
    const search = query.search?.trim();
    if (search) {
      const expression = new RegExp(escapeRegExp(search), 'i');
      conditions.push({
        $or: [
          { productName: expression },
          { comment: expression },
          { authorName: expression },
        ],
      });
    }
    const filter =
      conditions.length === 1 ? conditions[0] : { $and: conditions };
    const page = getAccountRecordsPageWindow(query);
    const count = await this.reviewModel.countDocuments(filter).exec();
    const ordering = query.ordering ?? '-created_at';
    const sortDirection: 1 | -1 = ordering.startsWith('-') ? -1 : 1;
    const reviews = await this.reviewModel
      .find(filter)
      .sort({ createdAt: sortDirection, _id: sortDirection })
      .skip(page.skip)
      .limit(page.pageSize)
      .exec();
    const records = reviews.map((review) => {
      const direction =
        query.direction === REVIEW_DIRECTION.RECEIVED
          ? REVIEW_DIRECTION.RECEIVED
          : String(review.buyerId) === currentUserId
            ? REVIEW_DIRECTION.WRITTEN
            : REVIEW_DIRECTION.RECEIVED;
      return this.toRecord(review, direction);
    });
    return createAccountRecordsPage(
      records,
      count,
      page.page,
      page.pageSize,
      query,
    );
  }

  async remove(userId: string, reviewId: string): Promise<void> {
    const buyerId = requireAuthenticatedObjectId(userId);
    const id = this.parseId(reviewId, 'review');
    const deleted = await this.reviewModel
      .findOneAndDelete({ _id: id, buyerId })
      .exec();
    if (!deleted) throw new NotFoundException('Review not found');
  }

  private createResponseIfSame(
    review: Review,
    rating: number,
    comment: string,
  ): ReviewRecord {
    if (review.rating !== rating || review.comment !== comment) {
      throw new ConflictException(
        'A review already exists for this order item with different content',
      );
    }
    return this.toRecord(review, REVIEW_DIRECTION.WRITTEN, true);
  }

  private toRecord(
    review: Review,
    direction: ReviewDirection,
    canDelete = direction === REVIEW_DIRECTION.WRITTEN,
  ): ReviewRecord {
    const createdAt = (review as Review & { createdAt?: Date }).createdAt;
    return {
      id: String(review._id),
      direction,
      rating: review.rating,
      comment: review.comment,
      status: review.status,
      can_delete: canDelete,
      created_at: createdAt?.toISOString() ?? '',
      product: {
        id: review.productId,
        name: review.productName,
        ...(review.imageUrl ? { image_url: review.imageUrl } : {}),
      },
      author: {
        name: review.authorName,
        ...(review.authorLocation ? { location: review.authorLocation } : {}),
      },
    };
  }

  private parseId(value: string, label: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value)) {
      throw new BadRequestException(`Invalid ${label} ID`);
    }
    return new Types.ObjectId(value);
  }
}
