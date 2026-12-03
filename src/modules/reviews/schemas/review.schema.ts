import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { REVIEW_STATUS } from '../constants/review.constants';

@Schema({ collection: 'reviews', versionKey: false, timestamps: true })
export class Review {
  _id!: Types.ObjectId;

  @Prop({ required: true, type: SchemaTypes.ObjectId, index: true })
  orderId!: Types.ObjectId;

  @Prop({ required: true, type: SchemaTypes.ObjectId })
  itemId!: Types.ObjectId;

  @Prop({ required: true, type: SchemaTypes.ObjectId, index: true })
  buyerId!: Types.ObjectId;

  @Prop({ required: true, type: String, index: true })
  sellerId!: string;

  @Prop({ required: true, type: Number })
  productId!: number;

  @Prop({ required: true })
  productName!: string;

  @Prop()
  imageUrl?: string;

  @Prop({ required: true, min: 1, max: 5 })
  rating!: number;

  @Prop({ required: true, maxlength: 2000 })
  comment!: string;

  @Prop({ required: true, default: REVIEW_STATUS.PUBLISHED })
  status!: string;

  @Prop({ required: true })
  authorName!: string;

  @Prop()
  authorLocation?: string;
}

export type ReviewDocument = HydratedDocument<Review>;

export const ReviewSchema = SchemaFactory.createForClass(Review);

ReviewSchema.index({ orderId: 1, itemId: 1, buyerId: 1 }, { unique: true });
ReviewSchema.index({ buyerId: 1, createdAt: -1 });
ReviewSchema.index({ sellerId: 1, createdAt: -1 });
