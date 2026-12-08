import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ versionKey: false, timestamps: true })
export class GoogleAuthTransaction extends Document {
  @Prop({ required: true, unique: true, select: false })
  transactionHash!: string;

  @Prop({ required: true, select: false })
  stateHash!: string;

  @Prop({ required: true, select: false })
  pkceCodeVerifier!: string;

  @Prop({ required: true, select: false })
  nonce!: string;

  @Prop({ required: true, enum: ['login', 'link'] })
  mode!: 'login' | 'link';

  @Prop({ type: Types.ObjectId, ref: 'User', select: false })
  userId?: Types.ObjectId;

  @Prop({ min: 0, select: false })
  tokenVersion?: number;

  @Prop({ required: true })
  expiresAt!: Date;
}

export const GoogleAuthTransactionSchema = SchemaFactory.createForClass(
  GoogleAuthTransaction,
);

GoogleAuthTransactionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
