import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { UsersModule } from '../users/users.module';
import { AccountUserController } from './account-user.controller';
import { AuthController } from './auth.controller';
import { PasswordResetMailer } from './password-reset-mailer';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google-auth.service';
import { GoogleOidcClient } from './google-oidc.client';
import { MongooseModule } from '@nestjs/mongoose';
import { RefreshToken, RefreshTokenSchema } from './schemas/refresh-token.schema';
import { PasswordResetToken, PasswordResetTokenSchema } from './schemas/password-reset-token.schema';
import { AuthGuard, OptionalAuthGuard } from './guards/auth.guard';
import { GoogleAuthTransaction, GoogleAuthTransactionSchema } from './schemas/google-auth-transaction.schema';

@Module({
  imports: [
    UsersModule,
    ConfigModule,
    MongooseModule.forFeature([
      { name: RefreshToken.name, schema: RefreshTokenSchema },
      { name: PasswordResetToken.name, schema: PasswordResetTokenSchema },
      {
        name: GoogleAuthTransaction.name,
        schema: GoogleAuthTransactionSchema,
      },
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get('jwt.secret'),
      }),
      global: true,
    }),
  ],
  controllers: [AuthController, AccountUserController],
  providers: [AuthService, PasswordResetMailer, GoogleAuthService, GoogleOidcClient, AuthGuard, OptionalAuthGuard],
  exports: [AuthService, AuthGuard, OptionalAuthGuard],
})
export class AuthModule {}
