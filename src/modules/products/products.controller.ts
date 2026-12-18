import { requireRequestUserId } from '../auth/request-user-id';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../auth/public.decorator';
import { CreateProductDto } from './dto/create-product.dto';
import { ProductsQueryDto } from './dto/products-query.dto';
import { UpdateProductDto } from './dto/update-product.dto';

import { ProductsService } from './products.service';

@Controller('catalog/adverts')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @Public()
  findAll(@Query() query: ProductsQueryDto, @Req() request: Request) {
    return this.productsService.findAll(query, request.originalUrl);
  }

  @ApiBearerAuth()
  @Get('mine')
  findMine(@Query() query: ProductsQueryDto, @Req() request: Request) {
    return this.productsService.findMine(
      query,
      request.originalUrl,
      requireRequestUserId(request),
    );
  }

  @Get(':id')
  @Public()
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.findOne(id);
  }

  @ApiBearerAuth()
  @Post()
  create(@Body() createProductDto: CreateProductDto, @Req() request: Request) {
    return this.productsService.create(
      createProductDto,
      requireRequestUserId(request),
    );
  }

  @ApiBearerAuth()
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateProductDto: UpdateProductDto,
    @Req() request: Request,
  ) {
    return this.productsService.update(
      id,
      updateProductDto,
      requireRequestUserId(request),
    );
  }

  @ApiBearerAuth()
  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number, @Req() request: Request) {
    return this.productsService.remove(id, requireRequestUserId(request));
  }
}
