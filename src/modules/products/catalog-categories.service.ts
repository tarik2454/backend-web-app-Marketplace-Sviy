import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CATEGORY_SEEDS } from './constants/catalog.constants';
import { CatalogCategory } from './schemas/catalog-category.schema';
import { readPositiveNumericId } from './utils/persisted-numeric-id';

export interface CategoryNode {
  id: number;
  name: string;
  sub_categories: CategoryNode[];
}

@Injectable()
export class CatalogCategoriesService implements OnModuleInit {
  constructor(
    @InjectModel(CatalogCategory.name)
    private readonly categoryModel: Model<CatalogCategory>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.categoryModel.bulkWrite(
      CATEGORY_SEEDS.map((category) => ({
        updateOne: {
          filter: { id: category.id },
          update: {
            $set: {
              name: category.name,
              parentId: category.parentId,
              sortOrder: category.sortOrder,
            },
          },
          upsert: true,
        },
      })),
    );
  }

  async getCategories(): Promise<{ results: CategoryNode[] }> {
    const categories = await this.findSeededCategories();
    const nodes = new Map<number, CategoryNode>();
    for (const category of categories) {
      const id = readPositiveNumericId(category.id);
      nodes.set(id, {
        id,
        name: category.name,
        sub_categories: [],
      });
    }

    const results: CategoryNode[] = [];
    for (const category of categories) {
      const categoryId = readPositiveNumericId(category.id);
      const node = nodes.get(categoryId);
      if (!node) continue;
      if (category.parentId === null) {
        results.push(node);
        continue;
      }
      nodes.get(category.parentId)?.sub_categories.push(node);
    }

    return { results };
  }

  async assertCategoryExists(categoryId: number): Promise<void> {
    if (!CATEGORY_SEEDS.some((category) => category.id === categoryId)) {
      throw new BadRequestException('Оберіть категорію з каталогу.');
    }
    const categoryExists = await this.categoryModel.exists({ id: categoryId }).exec();
    if (!categoryExists) {
      throw new BadRequestException('Оберіть категорію з каталогу.');
    }
  }

  async getDescendantCategoryIds(categoryId: number): Promise<number[]> {
    const categories = await this.findSeededCategories();
    if (!categories.some((category) => readPositiveNumericId(category.id) === categoryId)) {
      return [];
    }

    const childrenByParent = new Map<number, number[]>();
    for (const category of categories) {
      if (category.parentId === null) continue;
      const children = childrenByParent.get(category.parentId) ?? [];
      children.push(readPositiveNumericId(category.id));
      childrenByParent.set(category.parentId, children);
    }

    const descendants: number[] = [];
    const pending = [categoryId];
    while (pending.length > 0) {
      const current = pending.pop();
      if (current === undefined) continue;
      descendants.push(current);
      pending.push(...(childrenByParent.get(current) ?? []));
    }
    return descendants;
  }

  private findSeededCategories() {
    const categoryIds = CATEGORY_SEEDS.map((category) => category.id);
    return this.categoryModel
      .find({ id: { $in: categoryIds } })
      .select('id name parentId sortOrder -_id')
      .sort({ sortOrder: 1, id: 1 })
      .lean()
      .exec();
  }
}
