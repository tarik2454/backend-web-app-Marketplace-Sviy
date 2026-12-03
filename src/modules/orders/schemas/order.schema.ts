import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { ORDER_STATUS } from '../constants/order-status.constants';

@Schema({ _id: true, id: false })
export class OrderItem {
  _id!: Types.ObjectId;

  @Prop({ required: true, type: Number })
  productId!: number;

  @Prop({ required: true })
  name!: string;

  @Prop({ required: true, type: Number, min: 0 })
  unitPrice!: number;

  @Prop({ required: true, type: Number, min: 1 })
  quantity!: number;

  @Prop({ required: true, type: Number, min: 0 })
  total!: number;

  @Prop()
  imageUrl?: string;

  @Prop({ required: true, type: String })
  sellerId!: string;
}

export const OrderItemSchema = SchemaFactory.createForClass(OrderItem);

@Schema({ _id: false })
export class SellerOrder {
  @Prop({ required: true, type: String })
  sellerId!: string;

  @Prop({ required: true, default: ORDER_STATUS.NEW })
  status!: string;

  @Prop()
  sellerName?: string;

  @Prop({ required: true, type: Number, min: 0, default: 0 })
  total!: number;
}

export const SellerOrderSchema = SchemaFactory.createForClass(SellerOrder);

@Schema({ _id: false })
export class CustomerSnapshot {
  @Prop({ required: true })
  name!: string;

  @Prop({ required: true })
  location!: string;

  @Prop()
  email?: string;

  @Prop()
  phone?: string;
}

export const CustomerSnapshotSchema =
  SchemaFactory.createForClass(CustomerSnapshot);

@Schema({ _id: false })
export class DeliverySnapshot {
  @Prop({ required: true })
  method!: string;

  @Prop()
  city?: string;

  @Prop()
  warehouse?: string;

  @Prop()
  street?: string;

  @Prop()
  homeAddress?: string;

  @Prop()
  apartmentAddress?: string;

  @Prop()
  entrance?: string;

  @Prop()
  floor?: string;
}

export const DeliverySnapshotSchema =
  SchemaFactory.createForClass(DeliverySnapshot);

@Schema({ collection: 'orders', versionKey: false, timestamps: true })
export class Order {
  @Prop({ type: SchemaTypes.ObjectId, index: true })
  buyerId?: Types.ObjectId;

  @Prop({ required: true })
  idempotencyScope!: string;

  @Prop({ required: true })
  idempotencyKey!: string;

  @Prop({ required: true })
  payloadFingerprint!: string;

  @Prop({ required: true, type: CustomerSnapshotSchema })
  customer!: CustomerSnapshot;

  @Prop({ required: true, type: DeliverySnapshotSchema })
  delivery!: DeliverySnapshot;

  @Prop({ required: true })
  paymentMethod!: string;

  @Prop({ default: '' })
  comment!: string;

  @Prop({ required: true, type: [OrderItemSchema] })
  items!: OrderItem[];

  @Prop({ required: true, type: [SellerOrderSchema] })
  sellerOrders!: SellerOrder[];

  @Prop({ required: true, default: ORDER_STATUS.CREATED })
  status!: string;

  @Prop({ required: true, type: Number, min: 0 })
  total!: number;

  @Prop({ required: true, default: '₴' })
  currency!: string;
}

export type OrderDocument = HydratedDocument<Order>;

export const OrderSchema = SchemaFactory.createForClass(Order);

OrderSchema.index({ idempotencyScope: 1, idempotencyKey: 1 }, { unique: true });
OrderSchema.index({ buyerId: 1, createdAt: -1 });
OrderSchema.index({ 'sellerOrders.sellerId': 1, createdAt: -1 });
