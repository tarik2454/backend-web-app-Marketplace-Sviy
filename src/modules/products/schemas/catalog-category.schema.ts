import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ collection: 'catalog_categories', id: false, versionKey: false })
export class CatalogCategory {
  @Prop({ required: true, unique: true, min: 1 })
  id!: number;

  @Prop({ required: true, trim: true, maxlength: 100 })
  name!: string;

  @Prop({ type: Number, default: null, index: true })
  parentId!: number | null;

  @Prop({ required: true, min: 0 })
  sortOrder!: number;
}

export const CatalogCategorySchema =
  SchemaFactory.createForClass(CatalogCategory);
