import { IsIn, IsOptional, IsString } from 'class-validator';
import { AccountRecordsQueryDto } from '../../orders/dto/account-records-query.dto';
import {
  REVIEW_DIRECTIONS,
  REVIEW_STATUSES,
  type ReviewDirection,
} from '../constants/review.constants';

export class ListReviewsDto extends AccountRecordsQueryDto {
  @IsOptional()
  @IsString()
  @IsIn(['all', ...REVIEW_STATUSES])
  status?: string;

  @IsOptional()
  @IsString()
  @IsIn(['all', ...REVIEW_DIRECTIONS])
  direction?: 'all' | ReviewDirection;
}
