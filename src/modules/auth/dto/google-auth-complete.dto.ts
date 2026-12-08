import { IsString, MaxLength, MinLength } from 'class-validator';

export class GoogleAuthCompleteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  code!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  state!: string;

  @IsString()
  @MinLength(32)
  @MaxLength(256)
  transaction!: string;
}
