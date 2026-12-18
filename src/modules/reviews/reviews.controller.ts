import { requireRequestUserId } from '../auth/request-user-id';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { CreateReviewDto } from './dto/create-review.dto';
import { ListReviewsDto } from './dto/list-reviews.dto';
import { ReviewsService } from './reviews.service';

@ApiBearerAuth()
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get('mine')
  findMine(@Req() request: Request, @Query() query: ListReviewsDto) {
    return this.reviewsService.findMine(requireRequestUserId(request), query);
  }

  @Post()
  create(@Req() request: Request, @Body() dto: CreateReviewDto) {
    return this.reviewsService.create(requireRequestUserId(request), dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Req() request: Request,
    @Param('id') id: string,
  ): Promise<void> {
    await this.reviewsService.remove(requireRequestUserId(request), id);
  }
}
