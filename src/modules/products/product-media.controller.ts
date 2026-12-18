import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { getDemoPhotoUrl } from './constants/demo-images';
import { ProductImagesService } from './product-images.service';

@Public()
@Controller('media')
export class ProductMediaController {
  constructor(private readonly productImagesService: ProductImagesService) {}

  @Get(':fileName')
  async serve(@Param('fileName') fileName: string, @Res() response: Response): Promise<void> {
    const demoUrl = getDemoPhotoUrl(fileName);
    if (demoUrl) {
      response.redirect(302, demoUrl);
      return;
    }

    const file = await this.productImagesService.getStoredMediaFile(fileName);
    if (file instanceof URL) {
      response.redirect(302, file.href);
      return;
    }

    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    response.type(file.contentType);
    response.sendFile(file.path, { dotfiles: 'deny' }, (error) => {
      if (error && !response.headersSent) response.status(404).end();
    });
  }
}
