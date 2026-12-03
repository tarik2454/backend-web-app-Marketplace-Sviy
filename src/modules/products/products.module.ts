import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CategoriesController } from './categories.controller';
import { CatalogCategoriesService } from './catalog-categories.service';
import { CatalogIdsService } from './catalog-ids.service';
import {
  CatalogCategory,
  CatalogCategorySchema,
} from './schemas/catalog-category.schema';
import {
  CatalogCounter,
  CatalogCounterSchema,
} from './schemas/catalog-counter.schema';
import {
  CatalogSeller,
  CatalogSellerSchema,
} from './schemas/catalog-seller.schema';
import { Product, ProductSchema } from './schemas/product.schema';
import { ProductImagesController } from './images.controller';
import { ProductMediaController } from './media.controller';
import { ProductImagesService } from './product-images.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: CatalogCategory.name, schema: CatalogCategorySchema },
      { name: CatalogCounter.name, schema: CatalogCounterSchema },
      { name: CatalogSeller.name, schema: CatalogSellerSchema },
    ]),
  ],
  controllers: [
    ProductsController,
    CategoriesController,
    ProductImagesController,
    ProductMediaController,
  ],
  providers: [
    ProductsService,
    CatalogCategoriesService,
    CatalogIdsService,
    ProductImagesService,
  ],
  exports: [ProductsService],
})
export class ProductsModule {}
