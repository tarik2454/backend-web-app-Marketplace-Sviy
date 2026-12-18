import { Controller, Get } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { CatalogCategoriesService } from './catalog-categories.service';

@Public()
@Controller('catalog/category')
export class CategoriesController {
  constructor(private readonly categoriesService: CatalogCategoriesService) {}

  @Get()
  findAll() {
    return this.categoriesService.getCategories();
  }
}
