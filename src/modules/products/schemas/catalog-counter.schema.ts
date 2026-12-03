import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ collection: 'catalog_counters', versionKey: false })
export class CatalogCounter {
  @Prop({ required: true, unique: true, trim: true })
  name!: string;

  @Prop({ required: true, min: 0, default: 0 })
  value!: number;
}

export const CatalogCounterSchema =
  SchemaFactory.createForClass(CatalogCounter);
