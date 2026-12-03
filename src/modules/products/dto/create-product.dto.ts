import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  DELIVERY_METHODS,
  PAYMENT_METHODS,
  PRODUCT_AVAILABILITIES,
} from '../constants/catalog.constants';

export class CreateProductDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  category!: number;

  @IsString()
  @Length(2, 70)
  name!: string;

  @IsString()
  @Length(2, 1024)
  descr!: string;

  @IsString()
  @Matches(/^(?:0|[1-9]\d*)(?:[.,]\d{1,2})?$/)
  price!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  unit?: string;

  @IsString()
  @IsIn(PRODUCT_AVAILABILITIES)
  availability!: (typeof PRODUCT_AVAILABILITIES)[number];

  @IsString()
  @Length(1, 100)
  location!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsIn(DELIVERY_METHODS, { each: true })
  delivery_methods!: (typeof DELIVERY_METHODS)[number][];

  @IsOptional()
  @IsString()
  @MaxLength(256)
  delivery_comment?: string;

  @IsArray()
  @IsIn(PAYMENT_METHODS, { each: true })
  payment_methods!: (typeof PAYMENT_METHODS)[number][];

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(/^$|^\d{16}$/)
  payment_card?: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  payment_comment?: string;
}
