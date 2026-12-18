import { IsIn, IsOptional, IsString } from 'class-validator';
import { ORDER_STATUSES } from '../constants/order-status.constants';
import { AccountRecordsQueryDto } from '../../../common/account-records/account-records-query.dto';

export class ListOrdersDto extends AccountRecordsQueryDto {
  @IsOptional()
  @IsIn(['created_at', '-created_at', 'number', '-number', 'total', '-total'])
  ordering?: string;

  @IsOptional()
  @IsString()
  @IsIn(['all', ...ORDER_STATUSES])
  status?: string;
}
