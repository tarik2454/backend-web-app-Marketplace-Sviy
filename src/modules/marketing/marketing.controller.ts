import { Body, Controller, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';
import type { Model } from 'mongoose';
import { Public } from '../../common/decorators/public.decorator';
import { MarketingInquiry } from './marketing.schema';

function trimString({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

class CreateInquiryDto {
  @Transform(trimString)
  @IsEmail()
  @ApiProperty({ format: 'email', maxLength: 254 })
  @MaxLength(254)
  email!: string;

  @Transform(trimString)
  @Matches(/^[+\d][\d ()-]{5,30}$/u)
  @ApiProperty()
  phone!: string;

  @Transform(trimString)
  @IsString()
  @Length(1, 4000)
  @ApiProperty({ minLength: 1, maxLength: 4000 })
  text!: string;
}

@Controller('marketing/inquiries')
export class MarketingController {
  constructor(
    @InjectModel(MarketingInquiry.name)
    private readonly inquiries: Model<MarketingInquiry>,
  ) {}

  @Public()
  @Post()
  async create(@Body() inquiry: CreateInquiryDto) {
    const saved = await this.inquiries.create(inquiry);
    return { id: saved._id.toHexString() };
  }
}
