import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({
  collection: 'marketing_inquiries',
  timestamps: true,
  versionKey: false,
})
export class MarketingInquiry {
  @Prop({ required: true }) email!: string;
  @Prop({ required: true }) phone!: string;
  @Prop({ required: true }) text!: string;
}

export const MarketingInquirySchema =
  SchemaFactory.createForClass(MarketingInquiry);
