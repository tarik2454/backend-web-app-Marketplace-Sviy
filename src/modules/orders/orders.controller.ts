import { requireRequestUserId } from '../auth/request-user-id';
import { Body, Controller, Get, Headers, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiSecurity } from '@nestjs/swagger';
import type { Request } from 'express';
import { OptionalAuthGuard } from '../auth/guards/auth.guard';
import { Public } from '../../common/decorators/public.decorator';
import { CreateOrderDto } from './dto/create-order.dto';
import { ListOrdersDto } from './dto/list-orders.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { OrderRecordsService } from './order-records.service';
import { OrdersService } from './orders.service';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly orderRecords: OrderRecordsService,
  ) {}

  @Post()
  @Public()
  @ApiSecurity({})
  @ApiBearerAuth()
  @UseGuards(OptionalAuthGuard)
  create(
    @Body() dto: CreateOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: Request,
  ) {
    return this.ordersService.create(dto, idempotencyKey, request.userId);
  }

  @ApiBearerAuth()
  @Get('mine')
  findPurchases(@Req() request: Request, @Query() query: ListOrdersDto) {
    return this.orderRecords.findPurchases(requireRequestUserId(request), query);
  }

  @ApiBearerAuth()
  @Get('selling')
  findSales(@Req() request: Request, @Query() query: ListOrdersDto) {
    return this.orderRecords.findSales(requireRequestUserId(request), query);
  }

  @ApiBearerAuth()
  @Post(':id/cancel')
  cancelPurchase(@Req() request: Request, @Param('id') orderId: string) {
    return this.ordersService.cancelPurchase(requireRequestUserId(request), orderId);
  }

  @ApiBearerAuth()
  @Patch(':id/status')
  updateSaleStatus(@Req() request: Request, @Param('id') recordId: string, @Body() dto: UpdateOrderStatusDto) {
    return this.ordersService.updateSaleStatus(requireRequestUserId(request), recordId, dto.status);
  }
}
