import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ collection: 'catalog_sellers', timestamps: true, versionKey: false })
export class CatalogSeller {
  @Prop({ required: true, unique: true, trim: true })
  ownerUserId!: string;

  @Prop({ required: true, unique: true, min: 1 })
  ownerId!: number;
}

export const CatalogSellerSchema = SchemaFactory.createForClass(CatalogSeller);
