import { escapeRegExp } from '../../common/escape-regexp';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import {
  DELIVERY_METHODS,
  PAYMENT_METHODS,
  PRODUCT_AVAILABILITIES,
  PRODUCT_ORDERINGS,
} from './constants/catalog.constants';
import { CatalogCategoriesService } from './catalog-categories.service';
import { CatalogIdsService } from './catalog-ids.service';
import { CreateProductDto } from './dto/create-product.dto';
import { ProductsQueryDto } from './dto/products-query.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import type { ProductApiImage } from './product-images.service';
import { Product } from './schemas/product.schema';
import { readPositiveNumericId } from './utils/persisted-numeric-id';

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 9;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 10_000;

type ProductOrdering = (typeof PRODUCT_ORDERINGS)[number];

const ORDERING_FIELDS: Record<
  ProductOrdering,
  { createdAt?: 1 | -1; price?: 1 | -1 }
> = {
  '-created_at': { createdAt: -1 },
  created_at: { createdAt: 1 },
  price: { price: 1 },
  '-price': { price: -1 },
} as const;

interface AdvertFields {
  category: number;
  name: string;
  descr: string;
  price: string;
  unit?: string;
  availability: string;
  location: string;
  delivery_methods: string[];
  delivery_comment?: string;
  payment_methods: string[];
  payment_card?: string;
  payment_comment?: string;
}

interface NormalizedAdvertFields {
  category: number;
  name: string;
  descr: string;
  price: number;
  unit: string;
  availability: (typeof PRODUCT_AVAILABILITIES)[number];
  location: string;
  delivery_methods: string[];
  delivery_comment: string;
  payment_methods: string[];
  payment_card: string;
  payment_comment: string;
}

export interface ProductApiRecord {
  id: number;
  name: string;
  images: ProductApiImage[];
  descr: string;
  price: number;
  unit: string;
  availability: string;
  location: string;
  owner: number;
  category: number;
  created_at: string;
}

export interface ProductPageResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: ProductApiRecord[];
}

interface ParsedProductQuery {
  page: number;
  pageSize: number;
  search?: string;
  categoryId?: number;
  ownerId?: number;
  location?: string;
  availability?: (typeof PRODUCT_AVAILABILITIES)[number];
  minPrice?: number;
  maxPrice?: number;
  ordering: ProductOrdering;
}

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<Product>,
    private readonly categoriesService: CatalogCategoriesService,
    private readonly idsService: CatalogIdsService,
  ) {}

  async create(
    createProductDto: CreateProductDto,
    ownerUserId: string,
  ): Promise<ProductApiRecord> {
    const data = this.normalizeAdvertFields(createProductDto);
    await this.categoriesService.assertCategoryExists(data.category);
    const owner = await this.idsService.getOrCreateSellerId(ownerUserId);
    const id = await this.idsService.nextProductId();
    const product = await this.productModel.create({
      ...data,
      id,
      owner,
      ownerUserId,
      images: [],
      status: 'active',
    });
    return this.toApiProduct(product);
  }

  async findAll(
    query: ProductsQueryDto,
    requestUrl: string,
  ): Promise<ProductPageResponse> {
    return this.listProducts(query, requestUrl);
  }

  async findMine(
    query: ProductsQueryDto,
    requestUrl: string,
    ownerUserId: string,
  ): Promise<ProductPageResponse> {
    return this.listProducts(query, requestUrl, ownerUserId);
  }

  async findOne(id: number): Promise<ProductApiRecord> {
    this.assertPositiveId(id, 'advert');
    const product = await this.productModel
      .findOne({ id, status: 'active' })
      .exec();
    if (!product) throw new NotFoundException('Оголошення не знайдено.');
    return this.toApiProduct(product);
  }

  async update(
    id: number,
    updateProductDto: UpdateProductDto,
    ownerUserId: string,
  ): Promise<ProductApiRecord> {
    this.assertPositiveId(id, 'advert');
    const existing = await this.findOwnedProduct(id, ownerUserId);
    const mergedFields: AdvertFields = {
      category: updateProductDto.category ?? existing.category,
      name: updateProductDto.name ?? existing.name,
      descr: updateProductDto.descr ?? existing.descr,
      price: updateProductDto.price ?? String(existing.price),
      unit: updateProductDto.unit ?? existing.unit,
      availability: updateProductDto.availability ?? existing.availability,
      location: updateProductDto.location ?? existing.location,
      delivery_methods:
        updateProductDto.delivery_methods ?? existing.delivery_methods,
      delivery_comment:
        updateProductDto.delivery_comment ?? existing.delivery_comment,
      payment_methods:
        updateProductDto.payment_methods ?? existing.payment_methods,
      payment_card:
        updateProductDto.payment_card ?? existing.payment_card ?? '',
      payment_comment:
        updateProductDto.payment_comment ?? existing.payment_comment,
    };
    const data = this.normalizeAdvertFields(mergedFields);
    await this.categoriesService.assertCategoryExists(data.category);

    const updated = await this.productModel
      .findOneAndUpdate(
        { id, ownerUserId, status: { $ne: 'deleted' } },
        { $set: data },
        { new: true, runValidators: true },
      )
      .exec();
    if (!updated) throw new NotFoundException('Оголошення не знайдено.');
    return this.toApiProduct(updated);
  }

  async remove(
    id: number,
    ownerUserId: string,
  ): Promise<{ id: number; deleted: true }> {
    this.assertPositiveId(id, 'advert');
    const product = await this.productModel
      .findOneAndUpdate(
        { id, ownerUserId, status: { $ne: 'deleted' } },
        { $set: { status: 'deleted' } },
        { new: true },
      )
      .select('id')
      .exec();
    if (!product) throw new NotFoundException('Оголошення не знайдено.');
    return { id: readPositiveNumericId(product.id), deleted: true };
  }

  findOrderableByIds(ids: number[]): Promise<
    Array<{
      id: number;
      name: string;
      price: number;
      imageUrl?: string;
      sellerId: string;
      availability: string;
    }>
  > {
    const validIds = [
      ...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0)),
    ];
    if (validIds.length === 0) return Promise.resolve([]);
    return this.productModel
      .find({
        id: { $in: validIds },
        status: 'active',
        availability: { $in: PRODUCT_AVAILABILITIES },
      })
      .exec()
      .then((products) => {
        const productsById = new Map(
          products.map((product) => [
            readPositiveNumericId(product.id),
            product,
          ]),
        );
        return validIds.flatMap((id) => {
          const product = productsById.get(id);
          if (!product) return [];
          const imageUrl = product.images[0]?.url;
          return [
            {
              id: readPositiveNumericId(product.id),
              name: product.name,
              price: product.price,
              ...(imageUrl ? { imageUrl } : {}),
              sellerId: product.ownerUserId,
              availability: product.availability,
            },
          ];
        });
      });
  }

  private async listProducts(
    query: ProductsQueryDto,
    requestUrl: string,
    ownerUserId?: string,
  ): Promise<ProductPageResponse> {
    const parsed = this.parseProductQuery(query);
    const conditions: FilterQuery<Product>[] = [{ status: 'active' }];
    if (ownerUserId) conditions.push({ ownerUserId });
    if (parsed.ownerId !== undefined)
      conditions.push({ owner: parsed.ownerId });
    if (parsed.availability)
      conditions.push({ availability: parsed.availability });
    if (parsed.location) {
      conditions.push({
        location: new RegExp(`^${escapeRegExp(parsed.location)}$`, 'i'),
      });
    }
    if (parsed.search) {
      const searchPattern = new RegExp(escapeRegExp(parsed.search), 'i');
      conditions.push({
        $or: [{ name: searchPattern }, { descr: searchPattern }],
      });
    }
    if (parsed.categoryId !== undefined) {
      const categoryIds = await this.categoriesService.getDescendantCategoryIds(
        parsed.categoryId,
      );
      conditions.push({ category: { $in: categoryIds } });
    }
    if (parsed.minPrice !== undefined || parsed.maxPrice !== undefined) {
      const price: { $gte?: number; $lte?: number } = {};
      if (parsed.minPrice !== undefined) price.$gte = parsed.minPrice;
      if (parsed.maxPrice !== undefined) price.$lte = parsed.maxPrice;
      conditions.push({ price });
    }

    const filter: FilterQuery<Product> = { $and: conditions };
    const skip = (parsed.page - 1) * parsed.pageSize;
    const [products, count] = await Promise.all([
      this.productModel
        .find(filter)
        .sort(ORDERING_FIELDS[parsed.ordering])
        .skip(skip)
        .limit(parsed.pageSize)
        .exec(),
      this.productModel.countDocuments(filter).exec(),
    ]);

    return {
      count,
      next:
        parsed.page * parsed.pageSize < count
          ? this.pageUrl(requestUrl, parsed.page + 1)
          : null,
      previous:
        parsed.page > 1 && count > 0
          ? this.pageUrl(requestUrl, parsed.page - 1)
          : null,
      results: products.map((product) => this.toApiProduct(product)),
    };
  }

  private parseProductQuery(query: ProductsQueryDto): ParsedProductQuery {
    const page = this.parsePositiveInteger(query.page, DEFAULT_PAGE, 'page');
    const pageSize = this.parsePositiveInteger(
      query.page_size,
      DEFAULT_PAGE_SIZE,
      'page_size',
    );
    if (page > MAX_PAGE) {
      throw new BadRequestException(
        `page must not be greater than ${MAX_PAGE}.`,
      );
    }
    if (pageSize > MAX_PAGE_SIZE) {
      throw new BadRequestException(
        `page_size must not be greater than ${MAX_PAGE_SIZE}.`,
      );
    }

    const minPrice = this.parsePriceFilter(query.min_price, 'min_price');
    const maxPrice = this.parsePriceFilter(query.max_price, 'max_price');
    if (
      minPrice !== undefined &&
      maxPrice !== undefined &&
      minPrice > maxPrice
    ) {
      throw new BadRequestException('min_price must not exceed max_price.');
    }

    const availability = query.availability;
    if (
      availability !== undefined &&
      !PRODUCT_AVAILABILITIES.includes(
        availability as (typeof PRODUCT_AVAILABILITIES)[number],
      )
    ) {
      throw new BadRequestException('availability must be available or order.');
    }

    const ordering = query.ordering ?? '-created_at';
    if (!(ordering in ORDERING_FIELDS)) {
      throw new BadRequestException('Unsupported product ordering.');
    }

    return {
      page,
      pageSize,
      search: query.search?.trim() || undefined,
      categoryId:
        query.category === undefined
          ? undefined
          : this.parsePositiveInteger(query.category, 0, 'category'),
      ownerId:
        query.owner === undefined
          ? undefined
          : this.parsePositiveInteger(query.owner, 0, 'owner'),
      location: query.location?.trim() || undefined,
      availability: availability as ParsedProductQuery['availability'],
      minPrice,
      maxPrice,
      ordering: ordering as ParsedProductQuery['ordering'],
    };
  }

  private parsePositiveInteger(
    raw: string | undefined,
    fallback: number,
    fieldName: string,
  ): number {
    if (raw === undefined) return fallback;
    if (!/^[1-9]\d*$/.test(raw)) {
      throw new BadRequestException(`${fieldName} must be a positive integer.`);
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) {
      throw new BadRequestException(
        `${fieldName} is outside the supported range.`,
      );
    }
    return value;
  }

  private parsePriceFilter(
    raw: string | undefined,
    fieldName: string,
  ): number | undefined {
    if (raw === undefined) return undefined;
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(raw)) {
      throw new BadRequestException(
        `${fieldName} must be a non-negative price.`,
      );
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      throw new BadRequestException(`${fieldName} must be a finite price.`);
    }
    return value;
  }

  private pageUrl(requestUrl: string, page: number): string {
    const url = new URL(requestUrl, 'http://localhost');
    url.searchParams.set('page', String(page));
    return `${url.pathname}${url.search}`;
  }

  private toApiProduct(product: Product): ProductApiRecord {
    return {
      id: readPositiveNumericId(product.id),
      name: product.name,
      images: (product.images ?? []).map((image) => ({
        id: readPositiveNumericId(image.id),
        url: image.url,
      })),
      descr: product.descr,
      price: product.price,
      unit: product.unit,
      availability: product.availability,
      location: product.location,
      owner: product.owner,
      category: product.category,
      created_at: product.createdAt.toISOString(),
    };
  }

  private normalizeAdvertFields(fields: AdvertFields): NormalizedAdvertFields {
    const category = Number(fields.category);
    if (!Number.isSafeInteger(category) || category < 1) {
      throw new BadRequestException('Оберіть категорію товару.');
    }

    const name = typeof fields.name === 'string' ? fields.name.trim() : '';
    if (name.length < 2 || name.length > 70) {
      throw new BadRequestException('Назва має містити від 2 до 70 символів.');
    }
    const descr = typeof fields.descr === 'string' ? fields.descr.trim() : '';
    if (descr.length < 2 || descr.length > 1024) {
      throw new BadRequestException('Опис має містити від 2 до 1024 символів.');
    }
    const priceText = String(fields.price).trim().replace(',', '.');
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(priceText)) {
      throw new BadRequestException(
        'Введіть коректну ціну з точністю до копійок.',
      );
    }
    const rawPrice = Number(priceText);
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
      throw new BadRequestException('Вартість має бути більшою за 0.');
    }

    const availability = fields.availability;
    if (
      !PRODUCT_AVAILABILITIES.includes(
        availability as (typeof PRODUCT_AVAILABILITIES)[number],
      )
    ) {
      throw new BadRequestException('Оберіть наявність товару.');
    }
    const location =
      typeof fields.location === 'string' ? fields.location.trim() : '';
    if (!location || location.length > 100) {
      throw new BadRequestException(
        'Оберіть коректне місце розташування товару.',
      );
    }

    const deliveryMethods = this.normalizeMethods(
      fields.delivery_methods,
      DELIVERY_METHODS,
      'Оберіть коректний спосіб доставки.',
    );
    if (deliveryMethods.length === 0) {
      throw new BadRequestException('Оберіть хоча б один спосіб доставки.');
    }
    const paymentMethods = this.normalizeMethods(
      fields.payment_methods,
      PAYMENT_METHODS,
      'Оберіть коректний спосіб оплати.',
    );
    const paymentCard = fields.payment_card ?? '';
    if (paymentMethods.includes('card') && !/^\d{16}$/.test(paymentCard)) {
      throw new BadRequestException('Номер картки має містити 16 цифр.');
    }

    return {
      category,
      name,
      descr,
      price: Math.round((rawPrice + Number.EPSILON) * 100) / 100,
      unit: typeof fields.unit === 'string' ? fields.unit.trim() : '',
      availability: availability as NormalizedAdvertFields['availability'],
      location,
      delivery_methods: deliveryMethods,
      delivery_comment: this.normalizeComment(fields.delivery_comment),
      payment_methods: paymentMethods,
      payment_card: paymentCard,
      payment_comment: this.normalizeComment(fields.payment_comment),
    };
  }

  private normalizeMethods(
    values: string[],
    allowed: readonly string[],
    errorMessage: string,
  ): string[] {
    if (!Array.isArray(values)) throw new BadRequestException(errorMessage);
    const normalized = [...new Set(values)];
    if (normalized.some((value) => !allowed.includes(value))) {
      throw new BadRequestException(errorMessage);
    }
    return normalized;
  }

  private normalizeComment(value: string | undefined): string {
    const normalized = value?.trim() ?? '';
    if (normalized.length > 256) {
      throw new BadRequestException(
        'Коментар не повинен перевищувати 256 символів.',
      );
    }
    return normalized;
  }

  private async findOwnedProduct(
    id: number,
    ownerUserId: string,
  ): Promise<Product> {
    const product = await this.productModel
      .findOne({ id, ownerUserId, status: { $ne: 'deleted' } })
      .select('+payment_card')
      .exec();
    if (!product) throw new NotFoundException('Оголошення не знайдено.');
    return product;
  }

  private assertPositiveId(id: number, fieldName: string): void {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new BadRequestException(`${fieldName} must be a positive integer.`);
    }
  }
}
