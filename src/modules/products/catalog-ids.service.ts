import { isDuplicateKeyError } from '../../database/is-duplicate-key-error';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CatalogCounter } from './schemas/catalog-counter.schema';
import { CatalogSeller } from './schemas/catalog-seller.schema';

@Injectable()
export class CatalogIdsService {
  constructor(
    @InjectModel(CatalogCounter.name)
    private readonly counterModel: Model<CatalogCounter>,
    @InjectModel(CatalogSeller.name)
    private readonly sellerModel: Model<CatalogSeller>,
  ) {}

  nextProductId(): Promise<number> {
    return this.nextSequence('products');
  }

  nextImageId(): Promise<number> {
    return this.nextSequence('images');
  }

  async getOrCreateSellerId(ownerUserId: string): Promise<number> {
    if (typeof ownerUserId !== 'string' || ownerUserId.trim().length === 0) {
      throw new BadRequestException('Не вдалося визначити продавця.');
    }
    const existing = await this.sellerModel.findOne({ ownerUserId }).exec();
    if (existing) return existing.ownerId;

    const ownerId = await this.nextSequence('sellers');
    try {
      const seller = await this.sellerModel.create({ ownerUserId, ownerId });
      return seller.ownerId;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const seller = await this.sellerModel.findOne({ ownerUserId }).exec();
        if (seller) return seller.ownerId;
      }
      throw error;
    }
  }

  private async nextSequence(name: string): Promise<number> {
    try {
      const counter = await this.counterModel
        .findOneAndUpdate(
          { name },
          { $inc: { value: 1 } },
          { upsert: true, new: true, setDefaultsOnInsert: true },
        )
        .exec();
      if (
        !counter ||
        !Number.isSafeInteger(counter.value) ||
        counter.value < 1
      ) {
        throw new InternalServerErrorException(
          'Не вдалося створити номер запису.',
        );
      }
      return counter.value;
    } catch (error) {
      if (isDuplicateKeyError(error)) return this.nextSequence(name);
      throw error;
    }
  }
}
