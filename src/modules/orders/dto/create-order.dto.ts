import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsInt,
  IsDefined,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateOrderItemDto {
  @IsInt()
  @Min(1)
  product_id!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;
}

export class CreateOrderCustomerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  location!: string;
}

export class CreateOrderDeliveryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  method!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  warehouse?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  street?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  home_address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  apartment_address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  entrance?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  floor?: string;
}

export class CreateOrderDto {
  @IsDefined()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  items!: CreateOrderItemDto[];

  @IsDefined()
  @ValidateNested()
  @Type(() => CreateOrderCustomerDto)
  customer!: CreateOrderCustomerDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => CreateOrderDeliveryDto)
  delivery!: CreateOrderDeliveryDto;

  @IsDefined()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  payment_method!: string;

  @IsDefined()
  @IsString()
  @MaxLength(1000)
  comment!: string;
}
