import { IsString, MaxLength, MinLength } from 'class-validator';

export class GoogleLinkStartDto {
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  password!: string;
}
