import { Type } from 'class-transformer';
import {
  IsDefined,
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateReviewDto {
  @IsDefined()
  @IsMongoId()
  order_id!: string;

  @IsDefined()
  @IsMongoId()
  item_id!: string;

  @IsDefined()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsDefined()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  comment!: string;
}
