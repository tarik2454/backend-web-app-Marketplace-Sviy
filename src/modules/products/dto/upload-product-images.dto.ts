import { IsString, Matches } from 'class-validator';

export class UploadProductImagesDto {
  @IsString()
  @Matches(/^[1-9]\d{0,7}$/)
  advert!: string;
}
