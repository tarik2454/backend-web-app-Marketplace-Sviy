import { IsOptional, IsString } from 'class-validator';

export class RefreshTokenDto {
  @IsOptional()
  @IsString()
  refresh?: string;

  // Preserve the original /api/auth/refresh payload during migration.
  @IsOptional()
  @IsString()
  refreshToken?: string;
}
