import { Body, Controller, Post } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Transform, type TransformFnParams } from 'class-transformer';
import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';
import type { Model } from 'mongoose';
import { Public } from '../auth/public.decorator';
import { MarketingInquiry } from './marketing.schema';

function trimString({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

class CreateInquiryDto {
  @Transform(trimString)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @Transform(trimString)
  @Matches(/^[+\d][\d ()-]{5,30}$/u)
  phone!: string;

  @Transform(trimString)
  @IsString()
  @Length(1, 4000)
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
