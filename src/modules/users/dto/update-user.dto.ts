import { OmitType, PartialType } from '@nestjs/mapped-types';
import { IsObject, IsOptional } from 'class-validator';
import { CreateUserDto } from './create-user.dto';

export class UpdateUserDto extends PartialType(
  OmitType(CreateUserDto, ['password'] as const),
) {
  @IsOptional()
  @IsObject()
  address?: Record<string, unknown>;
}
