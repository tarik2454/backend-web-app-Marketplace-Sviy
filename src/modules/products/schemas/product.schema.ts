import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import {
  DELIVERY_METHODS,
  PAYMENT_METHODS,
  PRODUCT_AVAILABILITIES,
  PRODUCT_STATUSES,
} from '../constants/catalog.constants';

@Schema({ _id: false, id: false, versionKey: false })
export class ProductImage {
  @Prop({ required: true, min: 1 })
  id!: number;

  @Prop({ required: true })
  url!: string;

  @Prop({ type: String })
  cloudinaryUrl?: string;

  @Prop({ required: true })
  storageName!: string;

  @Prop({ type: String, required: true, enum: ['image/jpeg', 'image/png'] })
  contentType!: string;
}

export const ProductImageSchema = SchemaFactory.createForClass(ProductImage);

@Schema({
  collection: 'products',
  id: false,
  timestamps: true,
  versionKey: false,
})
export class Product {
  @Prop({ required: true, unique: true, min: 1, index: true })
  id!: number;

  /** Stable numeric seller identifier returned to catalogue clients. */
  @Prop({ required: true, min: 1, index: true })
  owner!: number;

  /** Authenticated Mongo user ID; never returned in public catalogue responses. */
  @Prop({ required: true, index: true })
  ownerUserId!: string;

  @Prop({ required: true, min: 1, index: true })
  category!: number;

  @Prop({ required: true, trim: true, minlength: 2, maxlength: 70 })
  name!: string;

  @Prop({ required: true, trim: true, minlength: 2, maxlength: 1024 })
  descr!: string;

  @Prop({ required: true, min: 0.01 })
  price!: number;

  @Prop({ default: '', trim: true, maxlength: 20 })
  unit!: string;

  @Prop({
    type: String,
    required: true,
    enum: PRODUCT_AVAILABILITIES,
    index: true,
  })
  availability!: (typeof PRODUCT_AVAILABILITIES)[number];

  @Prop({ required: true, trim: true, maxlength: 100, index: true })
  location!: string;

  @Prop({ type: [String], enum: DELIVERY_METHODS, default: [] })
  delivery_methods!: string[];

  @Prop({ default: '', trim: true, maxlength: 256 })
  delivery_comment!: string;

  @Prop({ type: [String], enum: PAYMENT_METHODS, default: [] })
  payment_methods!: string[];

  @Prop({ default: '', select: false })
  payment_card!: string;

  @Prop({ default: '', trim: true, maxlength: 256 })
  payment_comment!: string;

  @Prop({ type: [ProductImageSchema], default: [] })
  images!: ProductImage[];

  @Prop({
    type: String,
    required: true,
    enum: PRODUCT_STATUSES,
    default: 'active',
    index: true,
  })
  status!: (typeof PRODUCT_STATUSES)[number];

  createdAt!: Date;
  updatedAt!: Date;
}

export const ProductSchema = SchemaFactory.createForClass(Product);

ProductSchema.index({ status: 1, createdAt: -1 });
ProductSchema.index({ owner: 1, status: 1, createdAt: -1 });
ProductSchema.index({ ownerUserId: 1, status: 1, createdAt: -1 });
