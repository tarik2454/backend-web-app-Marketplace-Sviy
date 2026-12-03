import { IsIn, IsOptional, IsString } from 'class-validator';
import { ORDER_STATUSES } from '../constants/order-status.constants';
import { AccountRecordsQueryDto } from './account-records-query.dto';

export class ListOrdersDto extends AccountRecordsQueryDto {
  @IsOptional()
  @IsString()
  @IsIn(['all', ...ORDER_STATUSES])
  status?: string;
}
