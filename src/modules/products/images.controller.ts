import { requireRequestUserId } from '../auth/request-user-id';
import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes } from '@nestjs/swagger';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import {
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_IMAGE_SIZE_BYTES,
  PRODUCT_IMAGE_CONTENT_TYPES,
} from './constants/catalog.constants';
import { UploadProductImagesDto } from './dto/upload-product-images.dto';

import { ProductImagesService } from './product-images.service';
import type { UploadedProductImage } from './product-images.service';

@ApiBearerAuth()
@Controller('catalog/images')
export class ProductImagesController {
  constructor(private readonly productsService: ProductImagesService) {}

  @Post('multiple_create')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['advert', 'files'],
      properties: {
        advert: { type: 'string' },
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
          minItems: 1,
          maxItems: MAX_PRODUCT_IMAGES,
        },
      },
    },
  })
  @UseInterceptors(
    FilesInterceptor('files', MAX_PRODUCT_IMAGES, {
      limits: {
        fileSize: MAX_PRODUCT_IMAGE_SIZE_BYTES,
        files: MAX_PRODUCT_IMAGES,
        fields: 1,
        parts: MAX_PRODUCT_IMAGES + 1,
      },
      fileFilter: (_request, file, callback) => {
        if (
          !PRODUCT_IMAGE_CONTENT_TYPES.includes(
            file.mimetype as (typeof PRODUCT_IMAGE_CONTENT_TYPES)[number],
          )
        ) {
          callback(
            new BadRequestException('Завантажте фото у форматі JPG або PNG.'),
            false,
          );
          return;
        }
        callback(null, true);
      },
    }),
  )
  createMultiple(
    @UploadedFiles() files: UploadedProductImage[] | undefined,
    @Body() body: UploadProductImagesDto,
    @Req() request: Request,
  ) {
    return this.productsService.addImages(
      Number(body.advert),
      requireRequestUserId(request),
      files ?? [],
    );
  }
}
