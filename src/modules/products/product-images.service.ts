import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { FilterQuery, Model } from 'mongoose';
import {
  getProductUploadDirectory,
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_IMAGE_SIZE_BYTES,
} from './constants/catalog.constants';
import { CatalogIdsService } from './catalog-ids.service';
import { DEMO_IMAGE_NAMES } from './constants/demo-images';
import { Product, ProductImage } from './schemas/product.schema';

export interface UploadedProductImage {
  buffer?: Buffer;
  mimetype: string;
  size: number;
}

export interface ProductApiImage {
  id: number;
  url: string;
}

export interface StoredMediaFile {
  path: string;
  contentType: 'image/jpeg' | 'image/png';
}

interface PreparedImage {
  buffer: Buffer;
  contentType: 'image/jpeg' | 'image/png';
}

function detectImageType(buffer: Buffer): PreparedImage['contentType'] | null {
  const isPng =
    buffer.length >= 8 &&
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (isPng) return 'image/png';
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  return null;
}

@Injectable()
export class ProductImagesService {
  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<Product>,
    private readonly idsService: CatalogIdsService,
  ) {}

  async addImages(
    advertId: number,
    ownerUserId: string,
    files: UploadedProductImage[],
  ): Promise<{ data: ProductApiImage[] }> {
    if (!Number.isSafeInteger(advertId) || advertId < 1) {
      throw new BadRequestException('advert must be a positive integer.');
    }
    if (files.length === 0 || files.length > MAX_PRODUCT_IMAGES) {
      throw new BadRequestException('Додайте від 1 до 6 фото оголошення.');
    }

    const product = await this.productModel
      .findOne({ id: advertId, ownerUserId, status: 'active' })
      .exec();
    if (!product) throw new NotFoundException('Оголошення не знайдено.');
    const existingImages = product.images ?? [];
    if (existingImages.length + files.length > MAX_PRODUCT_IMAGES) {
      throw new BadRequestException(
        'Для оголошення можна додати не більше 6 фото.',
      );
    }

    const preparedFiles = files.map((file) => this.validateUploadedImage(file));
    const uploadDirectory = getProductUploadDirectory();
    const storedPaths: string[] = [];
    const images: ProductImage[] = [];

    try {
      await mkdir(uploadDirectory, { recursive: true, mode: 0o750 });
      for (const file of preparedFiles) {
        const imageId = await this.idsService.nextImageId();
        const extension = file.contentType === 'image/png' ? '.png' : '.jpg';
        const storageName = `${randomUUID()}${extension}`;
        const filePath = resolve(uploadDirectory, storageName);
        await writeFile(filePath, file.buffer, { flag: 'wx', mode: 0o640 });
        storedPaths.push(filePath);
        images.push({
          id: imageId,
          url: `/media/${storageName}`,
          storageName,
          contentType: file.contentType,
        });
      }

      const updatedProduct = await this.productModel
        .findOneAndUpdate(
          {
            id: advertId,
            ownerUserId,
            status: 'active',
            $expr: {
              $lte: [
                {
                  $add: [
                    { $size: { $ifNull: ['$images', []] } },
                    images.length,
                  ],
                },
                MAX_PRODUCT_IMAGES,
              ],
            },
          } as FilterQuery<Product>,
          { $push: { images: { $each: images } } },
          { new: true, runValidators: true },
        )
        .exec();

      if (!updatedProduct) {
        const stillOwned = await this.productModel.exists({
          id: advertId,
          ownerUserId,
          status: 'active',
        });
        if (!stillOwned) throw new NotFoundException('Оголошення не знайдено.');
        throw new BadRequestException(
          'Для оголошення можна додати не більше 6 фото.',
        );
      }

      return { data: images.map(({ id, url }) => ({ id, url })) };
    } catch (error) {
      await Promise.all(
        storedPaths.map((filePath) => unlink(filePath).catch(() => undefined)),
      );
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }
      throw new InternalServerErrorException(
        'Не вдалося зберегти фото оголошення.',
      );
    }
  }

  getStoredMediaFile(fileName: string): StoredMediaFile {
    if (DEMO_IMAGE_NAMES.has(fileName)) {
      return {
        path: resolve(process.cwd(), 'public', 'media', fileName),
        contentType: 'image/jpeg',
      };
    }
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png)$/.test(
        fileName,
      )
    ) {
      throw new NotFoundException('Фото не знайдено.');
    }

    const uploadDirectory = getProductUploadDirectory();
    const filePath = resolve(uploadDirectory, fileName);
    if (dirname(filePath) !== uploadDirectory) {
      throw new NotFoundException('Фото не знайдено.');
    }

    return {
      path: filePath,
      contentType: fileName.endsWith('.png') ? 'image/png' : 'image/jpeg',
    };
  }

  private validateUploadedImage(file: UploadedProductImage): PreparedImage {
    const buffer = file.buffer;
    if (
      !buffer ||
      buffer.length === 0 ||
      buffer.length > MAX_PRODUCT_IMAGE_SIZE_BYTES
    ) {
      throw new BadRequestException(
        'Фото має бути непорожнім і важити не більше 2 МБ.',
      );
    }
    const detectedType = detectImageType(buffer);
    if (
      !detectedType ||
      file.mimetype !== detectedType ||
      !Number.isSafeInteger(file.size) ||
      file.size !== buffer.length
    ) {
      throw new BadRequestException(
        'Завантажте коректне фото у форматі JPG або PNG.',
      );
    }
    return { buffer, contentType: detectedType };
  }
}
