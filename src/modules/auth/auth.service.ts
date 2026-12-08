import { isDuplicateKeyError } from '../../database/is-duplicate-key-error';
import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import * as bcrypt from 'bcrypt';
import { Model, Types } from 'mongoose';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { UpdateUserDto } from '../users/dto/update-user.dto';
import { User } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { assertPasswordPolicy } from '../users/password-policy';
import { ConfirmPasswordResetDto } from './dto/confirm-password-reset.dto';
import { LoginDto } from './dto/login.dto';
import { PasswordResetToken } from './schemas/password-reset-token.schema';
import { RefreshToken } from './schemas/refresh-token.schema';

const REFRESH_TOKEN_EXPIRATION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSION_TIME_MS = 30 * 24 * 60 * 60 * 1000;
const ACCESS_TOKEN_EXPIRATION = '15m';
const PASSWORD_RESET_EXPIRATION_MS = 15 * 60 * 1000;
const PASSWORD_RESET_RESEND_DELAY_MS = 60 * 1000;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;
const PASSWORD_RESET_EMAIL_TIMEOUT_MS = 10_000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(RefreshToken.name)
    private readonly refreshTokenModel: Model<RefreshToken>,
    @InjectModel(PasswordResetToken.name)
    private readonly passwordResetTokenModel: Model<PasswordResetToken>,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
  ) {}

  async register(registerData: CreateUserDto) {
    return this.usersService.create(registerData);
  }

  async login(loginData: LoginDto) {
    const email = loginData.email.trim().toLowerCase();
    const user = await this.userModel
      .findOne({ email, isActive: { $ne: false } })
      .exec();
    if (!user || !(await bcrypt.compare(loginData.password, user.password))) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.createTokenPair(user);
  }

  async verifyCurrentPasswordForLink(
    userId: string,
    currentPassword: string,
  ): Promise<{ userId: string; tokenVersion: number }> {
    const user = await this.userModel
      .findOne({ _id: userId, isActive: { $ne: false } })
      .exec();
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    return {
      userId: user._id.toString(),
      tokenVersion: user.tokenVersion ?? 0,
    };
  }

  async createGoogleLoginSession(userId: string) {
    const user = await this.userModel
      .findOne({ _id: userId, isActive: { $ne: false } })
      .exec();
    if (!user) throw new UnauthorizedException('Invalid Google account');
    return this.createTokenPair(user);
  }

  async getCurrentUser(userId: string) {
    return this.usersService.findOne(userId);
  }

  async updateCurrentUser(userId: string, values: UpdateUserDto) {
    return this.usersService.update(userId, values);
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<{ ok: true }> {
    assertPasswordPolicy(newPassword);
    const user = await this.userModel
      .findOne({ _id: userId, isActive: { $ne: false } })
      .exec();
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      throw new UnauthorizedException('Current password is incorrect');
    }

    const updated = await this.userModel
      .updateOne(
        { _id: user._id, password: user.password, isActive: { $ne: false } },
        {
          $set: { password: await bcrypt.hash(newPassword, 12) },
          $inc: { tokenVersion: 1 },
        },
      )
      .exec();
    if (!updated.matchedCount) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    await this.revokeUserCredentials(user._id.toString());
    return { ok: true };
  }

  async disableCurrentUser(userId: string): Promise<{ ok: true }> {
    await this.usersService.disable(userId);
    await this.revokeUserCredentials(userId);
    return { ok: true };
  }

  async logout(userId: string): Promise<{ ok: true }> {
    await this.revokeUserCredentials(userId);
    return { ok: true };
  }

  async logoutRefreshToken(refreshToken?: string): Promise<{ ok: true }> {
    if (!refreshToken) return { ok: true };

    await this.refreshTokenModel
      .deleteOne({ tokenHash: this.hashRefreshToken(refreshToken) })
      .exec();
    // Consume a token stored in plaintext by the previous implementation if it
    // has not yet been rotated.
    await this.refreshTokenModel.deleteOne({ token: refreshToken }).exec();
    return { ok: true };
  }

  async refreshToken(oldRefreshToken: string) {
    const now = new Date();
    let existing = await this.refreshTokenModel
      .findOneAndDelete({
        tokenHash: this.hashRefreshToken(oldRefreshToken),
        expiryDate: { $gt: now },
      })
      .exec();

    if (!existing) {
      // One-time compatibility path for a still-live token issued before
      // refresh values were hashed at rest.
      existing = await this.refreshTokenModel
        .findOneAndDelete({ token: oldRefreshToken, expiryDate: { $gt: now } })
        .exec();
    }

    if (!existing) throw new UnauthorizedException('Invalid refresh token');

    const sessionStartedAt = new Date(existing.issuedAt);
    if (now.getTime() >= sessionStartedAt.getTime() + MAX_SESSION_TIME_MS) {
      throw new UnauthorizedException('Session expired. Please login again.');
    }

    const user = await this.userModel
      .findOne({ _id: existing.userId, isActive: { $ne: false } })
      .exec();
    if (!user || (existing.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    return this.createTokenPair(user, sessionStartedAt);
  }

  async requestPasswordReset(emailValue: string): Promise<{ ok: true }> {
    const email = emailValue.trim().toLowerCase();
    const emailConfig = this.getPasswordResetEmailConfig();
    const resetSecret = this.getPasswordResetSecret();
    const user = await this.userModel
      .findOne({ email, isActive: { $ne: false } })
      .exec();

    // Avoid account enumeration: all valid email submissions receive the same
    // response. Unknown accounts never receive a usable reset credential.
    if (!user) return { ok: true };

    const code = randomInt(10_000_000, 100_000_000).toString();
    const tokenHash = this.hashResetCode(code, resetSecret);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_EXPIRATION_MS);
    const resendCutoff = new Date(
      now.getTime() - PASSWORD_RESET_RESEND_DELAY_MS,
    );
    const previous = await this.passwordResetTokenModel
      .findOneAndUpdate(
        {
          userId: user._id,
          $or: [
            { lastSentAt: { $lte: resendCutoff } },
            {
              lastSentAt: { $exists: false },
              createdAt: { $lte: resendCutoff },
            },
          ],
        },
        {
          $set: {
            tokenHash,
            expiresAt,
            attemptsRemaining: PASSWORD_RESET_MAX_ATTEMPTS,
            lastSentAt: now,
          },
        },
        { new: false, runValidators: true },
      )
      .select('+tokenHash')
      .exec();

    let createdRecordId: Types.ObjectId | undefined;
    if (!previous) {
      const current = await this.passwordResetTokenModel
        .findOne({ userId: user._id })
        .exec();
      if (current) return { ok: true };

      try {
        const created = await this.passwordResetTokenModel.create({
          userId: user._id,
          tokenHash,
          expiresAt,
          attemptsRemaining: PASSWORD_RESET_MAX_ATTEMPTS,
          lastSentAt: now,
        });
        createdRecordId = created._id;
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          // Another request created the per-user token first. Its code remains
          // valid; this request neither replaces it nor sends another email.
          return { ok: true };
        }
        throw error;
      }
    }

    try {
      await this.sendPasswordResetEmail(emailConfig, email, code);
    } catch {
      if (previous) {
        await this.passwordResetTokenModel
          .updateOne(
            { _id: previous._id, tokenHash },
            {
              $set: {
                tokenHash: previous.tokenHash,
                expiresAt: previous.expiresAt,
                attemptsRemaining: previous.attemptsRemaining,
                lastSentAt: now,
              },
            },
          )
          .exec();
      } else if (createdRecordId) {
        // Keep the cooldown even if the provider is down, but make the
        // undelivered code unusable.
        await this.passwordResetTokenModel
          .updateOne(
            { _id: createdRecordId, tokenHash },
            { $set: { attemptsRemaining: 0 } },
          )
          .exec();
      }
      // Keep the response opaque when delivery fails, so a provider outage
      // does not expose whether this address has an account.
      this.logger.error('Password reset email delivery failed');
    }

    return { ok: true };
  }

  async confirmPasswordReset({
    email: emailValue,
    code,
    password,
  }: ConfirmPasswordResetDto): Promise<{ ok: true }> {
    assertPasswordPolicy(password);
    const resetSecret = this.getPasswordResetSecret();
    const email = emailValue.trim().toLowerCase();
    const user = await this.userModel
      .findOne({ email, isActive: { $ne: false } })
      .select('_id')
      .exec();
    if (!user) throw new BadRequestException('Invalid or expired reset code');

    const resetRecord = await this.passwordResetTokenModel
      .findOne({ userId: user._id, expiresAt: { $gt: new Date() } })
      .select('+tokenHash')
      .exec();
    if (!resetRecord || resetRecord.attemptsRemaining <= 0) {
      throw new BadRequestException('Invalid or expired reset code');
    }

    const suppliedHash = this.hashResetCode(code, resetSecret);
    const matches = timingSafeEqual(
      Buffer.from(resetRecord.tokenHash, 'hex'),
      Buffer.from(suppliedHash, 'hex'),
    );

    if (!matches) {
      await this.passwordResetTokenModel
        .updateOne(
          {
            _id: resetRecord._id,
            tokenHash: resetRecord.tokenHash,
            attemptsRemaining: { $gt: 0 },
          },
          { $inc: { attemptsRemaining: -1 } },
        )
        .exec();
      throw new BadRequestException('Invalid or expired reset code');
    }

    const consumed = await this.passwordResetTokenModel
      .findOneAndDelete({
        _id: resetRecord._id,
        tokenHash: suppliedHash,
        expiresAt: { $gt: new Date() },
        attemptsRemaining: { $gt: 0 },
      })
      .exec();
    if (!consumed)
      throw new BadRequestException('Invalid or expired reset code');

    const result = await this.userModel
      .findOneAndUpdate(
        { _id: user._id, isActive: { $ne: false } },
        {
          $set: { password: await bcrypt.hash(password, 12) },
          $inc: { tokenVersion: 1 },
        },
        { new: true },
      )
      .select('_id')
      .exec();
    if (!result) throw new BadRequestException('Invalid or expired reset code');

    await this.revokeUserCredentials(user._id.toString());
    return { ok: true };
  }

  async storeRefreshToken(
    token: string,
    userId: string,
    issuedAt?: Date,
    tokenVersion = 0,
  ): Promise<void> {
    const now = new Date();
    const sessionStartedAt = issuedAt ?? now;
    const expiryDate = new Date(
      Math.min(
        now.getTime() + REFRESH_TOKEN_EXPIRATION_MS,
        sessionStartedAt.getTime() + MAX_SESSION_TIME_MS,
      ),
    );

    await this.refreshTokenModel.create({
      tokenHash: this.hashRefreshToken(token),
      userId: new Types.ObjectId(userId),
      expiryDate,
      issuedAt: sessionStartedAt,
      tokenVersion,
    });
  }

  private async createTokenPair(user: User, issuedAt?: Date) {
    const userId = user._id.toString();
    const access = await this.jwtService.signAsync(
      { userId, tokenVersion: user.tokenVersion ?? 0 },
      { expiresIn: ACCESS_TOKEN_EXPIRATION },
    );
    const refresh = randomBytes(48).toString('base64url');
    await this.storeRefreshToken(
      refresh,
      userId,
      issuedAt,
      user.tokenVersion ?? 0,
    );

    const activeUser = await this.userModel
      .findOne({ _id: user._id, isActive: { $ne: false } })
      .select('tokenVersion')
      .exec();
    if (
      !activeUser ||
      (activeUser.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)
    ) {
      await this.refreshTokenModel
        .deleteOne({ tokenHash: this.hashRefreshToken(refresh) })
        .exec();
      throw new UnauthorizedException('Session is no longer active');
    }

    return {
      access,
      refresh,
      // Keep the old response keys for existing /api/auth consumers.
      accessToken: access,
      refreshToken: refresh,
      userId,
      user: await this.usersService.findOne(userId),
    };
  }

  private hashRefreshToken(token: string): string {
    return createHmac('sha256', this.getHmacSecret())
      .update(token)
      .digest('hex');
  }

  private hashResetCode(code: string, secret: string): string {
    return createHmac('sha256', secret).update(code).digest('hex');
  }

  private getPasswordResetSecret(): string {
    return this.getHmacSecret();
  }

  private getHmacSecret(): string {
    const secret = this.configService.get<string>('jwt.secret');
    if (!secret) {
      throw new ServiceUnavailableException('Authentication is not configured');
    }
    return secret;
  }

  private getPasswordResetEmailConfig(): {
    apiKey: string;
    from: string;
    endpoint: URL;
  } {
    const apiKey = this.configService.get<string>('RESEND_API_KEY')?.trim();
    const from = this.configService.get<string>('AUTH_EMAIL_FROM')?.trim();
    const endpointValue =
      this.configService.get<string>('AUTH_EMAIL_API_URL')?.trim() ||
      'https://api.resend.com/emails';

    let endpoint: URL;
    try {
      endpoint = new URL(endpointValue);
    } catch {
      throw new ServiceUnavailableException(
        'Password reset email is not configured',
      );
    }

    const localHttp = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(
      endpoint.hostname,
    );
    if (
      !apiKey ||
      !from ||
      (endpoint.protocol !== 'https:' &&
        !(endpoint.protocol === 'http:' && localHttp))
    ) {
      throw new ServiceUnavailableException(
        'Password reset email is not configured',
      );
    }

    return { apiKey, from, endpoint };
  }

  private async sendPasswordResetEmail(
    config: { apiKey: string; from: string; endpoint: URL },
    email: string,
    code: string,
  ): Promise<void> {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        from: config.from,
        to: [email],
        subject: 'Код для відновлення пароля',
        html: `<p>Введіть цей код, щоб змінити пароль:</p><p style="font-size:28px;font-weight:700;letter-spacing:5px">${code}</p><p>Код діє 15 хвилин. Якщо ви не запитували зміну пароля, проігноруйте цей лист.</p>`,
      }),
      signal: AbortSignal.timeout(PASSWORD_RESET_EMAIL_TIMEOUT_MS),
    });

    if (!response.ok) throw new Error('Email provider rejected the request');
  }

  private async revokeUserCredentials(userId: string): Promise<void> {
    const userObjectId = new Types.ObjectId(userId);
    await Promise.all([
      this.refreshTokenModel.deleteMany({ userId: userObjectId }).exec(),
      this.passwordResetTokenModel.deleteMany({ userId: userObjectId }).exec(),
    ]);
  }
}
