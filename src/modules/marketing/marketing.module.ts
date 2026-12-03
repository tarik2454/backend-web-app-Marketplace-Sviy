import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MarketingController } from './marketing.controller';
import { MarketingInquiry, MarketingInquirySchema } from './marketing.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MarketingInquiry.name, schema: MarketingInquirySchema },
    ]),
  ],
  controllers: [MarketingController],
})
export class MarketingModule {}
