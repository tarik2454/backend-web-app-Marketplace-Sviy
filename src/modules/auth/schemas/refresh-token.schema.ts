import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ versionKey: false, timestamps: true })
export class RefreshToken extends Document {
  // `token` is retained only so sessions issued by the previous version can
  // rotate once. New refresh credentials are never stored in plaintext.
  @Prop({ select: false })
  token?: string;

  @Prop({ unique: true, sparse: true, select: false })
  tokenHash?: string;

  @Prop({ required: true, type: Types.ObjectId, ref: 'User' })
  userId!: Types.ObjectId;

  @Prop({ required: true })
  expiryDate!: Date;

  @Prop({ required: true })
  issuedAt!: Date;

  @Prop({ required: true, default: 0, min: 0 })
  tokenVersion!: number;
}

export const RefreshTokenSchema = SchemaFactory.createForClass(RefreshToken);

RefreshTokenSchema.index({ expiryDate: 1 }, { expireAfterSeconds: 0 });
