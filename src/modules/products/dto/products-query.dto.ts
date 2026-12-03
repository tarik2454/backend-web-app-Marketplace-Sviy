import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  PRODUCT_AVAILABILITIES,
  PRODUCT_ORDERINGS,
} from '../constants/catalog.constants';

const PRICE_FILTER_PATTERN = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;
const POSITIVE_INTEGER_PATTERN = /^[1-9]\d{0,7}$/;

export class ProductsQueryDto {
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_INTEGER_PATTERN)
  page?: string;

  @IsOptional()
  @IsString()
  @Matches(POSITIVE_INTEGER_PATTERN)
  page_size?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsString()
  @Matches(POSITIVE_INTEGER_PATTERN)
  category?: string;

  @IsOptional()
  @IsString()
  @Matches(POSITIVE_INTEGER_PATTERN)
  owner?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  location?: string;

  @IsOptional()
  @IsString()
  @IsIn(PRODUCT_AVAILABILITIES)
  availability?: string;

  @IsOptional()
  @IsString()
  @Matches(PRICE_FILTER_PATTERN)
  min_price?: string;

  @IsOptional()
  @IsString()
  @Matches(PRICE_FILTER_PATTERN)
  max_price?: string;

  @IsOptional()
  @IsString()
  @IsIn(PRODUCT_ORDERINGS)
  ordering?: string;
}
