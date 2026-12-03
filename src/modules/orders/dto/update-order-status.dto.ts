import { IsDefined, IsIn, IsString } from 'class-validator';
import {
  SELLER_ORDER_STATUSES,
  type SellerOrderStatus,
} from '../constants/order-status.constants';

export class UpdateOrderStatusDto {
  @IsDefined()
  @IsString()
  @IsIn(SELLER_ORDER_STATUSES)
  status!: SellerOrderStatus;
}
