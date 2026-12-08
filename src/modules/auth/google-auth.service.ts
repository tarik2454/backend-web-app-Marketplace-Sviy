import {
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { isEmail } from 'class-validator';
import * as bcrypt from 'bcrypt';
import { createHmac, randomBytes } from 'node:crypto';
import { Model, Types } from 'mongoose';
import { isDuplicateKeyError } from '../../database/is-duplicate-key-error';
import { User } from '../users/schemas/user.schema';
import { AuthService } from './auth.service';
import { GoogleAuthCompleteDto } from './dto/google-auth-complete.dto';
import { GoogleAuthTransaction } from './schemas/google-auth-transaction.schema';
import {
  GoogleAuthorizationMode,
  GoogleOidcClient,
  VerifiedGoogleIdentity,
} from './google-oidc.client';

const GOOGLE_TRANSACTION_TTL_MS = 10 * 60 * 1000;
const GOOGLE_PASSWORD_HASH_ROUNDS = 12;
const GOOGLE_SUBJECT_PREFIX = 'google-oauth2|';

type LinkTarget = { userId: string; tokenVersion: number };

@Injectable()
export class GoogleAuthService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(GoogleAuthTransaction.name)
    private readonly transactionModel: Model<GoogleAuthTransaction>,
    private readonly authService: AuthService,
    private readonly oidcClient: GoogleOidcClient,
    private readonly configService: ConfigService,
  ) {}

  async startLogin(): Promise<{
    authorizationUrl: string;
    transaction: string;
  }> {
    return this.startAuthorization('login');
  }

  async startLink(
    userId: string,
    currentPassword: string,
  ): Promise<{ authorizationUrl: string; transaction: string }> {
    const target = await this.authService.verifyCurrentPasswordForLink(
      userId,
      currentPassword,
    );
    return this.startAuthorization('link', target);
  }

  async complete(
    dto: GoogleAuthCompleteDto,
  ): Promise<
    | { mode: 'login'; access: string; refresh: string }
    | { mode: 'link' }
  > {
    const transactionHash = this.hashSecret(dto.transaction);
    const stateHash = this.hashSecret(dto.state);
    const transaction = await this.transactionModel
      .findOneAndDelete({
        transactionHash,
        stateHash,
        expiresAt: { $gt: new Date() },
      })
      .select(
        '+stateHash +pkceCodeVerifier +nonce +userId +tokenVersion',
      )
      .exec();

    if (!transaction) {
      throw new UnauthorizedException(
        'Invalid or expired Google sign-in transaction',
      );
    }

    const identity = await this.oidcClient.exchangeAuthorizationCode({
      code: dto.code,
      state: dto.state,
      nonce: transaction.nonce,
      pkceCodeVerifier: transaction.pkceCodeVerifier,
      mode: transaction.mode,
    });
    this.assertVerifiedGoogleIdentity(identity);

    if (transaction.mode === 'link') {
      return this.completeLink(identity, transaction);
    }

    const user = await this.findOrCreateGoogleUser(identity);
    const session = await this.authService.createGoogleLoginSession(
      user._id.toString(),
    );

    return {
      mode: 'login',
      access: session.access,
      refresh: session.refresh,
    };
  }

  private async startAuthorization(
    mode: GoogleAuthorizationMode,
    target?: LinkTarget,
  ): Promise<{ authorizationUrl: string; transaction: string }> {
    const authorization = await this.oidcClient.createAuthorizationRequest(
      mode,
    );
    const transaction = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + GOOGLE_TRANSACTION_TTL_MS);

    await this.transactionModel.create({
      transactionHash: this.hashSecret(transaction),
      stateHash: this.hashSecret(authorization.state),
      pkceCodeVerifier: authorization.pkceCodeVerifier,
      nonce: authorization.nonce,
      mode,
      ...(target
        ? {
            userId: new Types.ObjectId(target.userId),
            tokenVersion: target.tokenVersion,
          }
        : {}),
      expiresAt,
    });

    return {
      authorizationUrl: authorization.authorizationUrl,
      transaction,
    };
  }

  private async findOrCreateGoogleUser(
    identity: VerifiedGoogleIdentity,
  ): Promise<User> {
    const email = identity.email.trim().toLowerCase();
    const linkedUser = await this.userModel
      .findOne({
        auth0Issuer: identity.issuer,
        auth0Subject: identity.subject,
      })
      .exec();
    if (linkedUser) {
      this.assertAccountActive(linkedUser);
      return linkedUser;
    }

    const emailUser = await this.userModel
      .findOne({ email })
      .exec();
    if (emailUser) {
      this.assertAccountActive(emailUser);
      throw new ConflictException(
        'A local account already uses this email. Sign in and link Google from account settings.',
      );
    }

    const fullName =
      identity.name?.trim().slice(0, 120) ||
      email.split('@')[0] ||
      'Google user';
    const generatedPassword = randomBytes(48).toString('base64url');

    try {
      return await this.userModel.create({
        name: fullName,
        full_name: fullName,
        email,
        password: await bcrypt.hash(
          generatedPassword,
          GOOGLE_PASSWORD_HASH_ROUNDS,
        ),
        role: 'user',
        isActive: true,
        tokenVersion: 0,
        auth0Issuer: identity.issuer,
        auth0Subject: identity.subject,
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;

      const racedIdentity = await this.userModel
        .findOne({
          auth0Issuer: identity.issuer,
          auth0Subject: identity.subject,
        })
        .exec();
      if (racedIdentity) {
        this.assertAccountActive(racedIdentity);
        return racedIdentity;
      }

      const racedEmail = await this.userModel
        .findOne({ email })
        .exec();
      if (racedEmail) {
        this.assertAccountActive(racedEmail);
        throw new ConflictException(
          'A local account already uses this email. Sign in and link Google from account settings.',
        );
      }

      throw new ConflictException(
        'This Google account is already linked to another profile',
      );
    }
  }

  private async completeLink(
    identity: VerifiedGoogleIdentity,
    transaction: GoogleAuthTransaction,
  ): Promise<{ mode: 'link' }> {
    const userId = transaction.userId?.toString();
    const tokenVersion = transaction.tokenVersion;
    if (!userId || typeof tokenVersion !== 'number') {
      throw new UnauthorizedException(
        'Invalid or expired Google sign-in transaction',
      );
    }

    const linkedUser = await this.userModel
      .findOne({
        auth0Issuer: identity.issuer,
        auth0Subject: identity.subject,
      })
      .exec();
    if (linkedUser) {
      if (linkedUser._id.toString() !== userId) {
        throw new ConflictException(
          'This Google account is already linked to another profile',
        );
      }
      this.assertLinkTargetCurrent(linkedUser, userId, tokenVersion);
      return { mode: 'link' };
    }

    const versionCondition =
      tokenVersion === 0
        ? {
            $or: [
              { tokenVersion: 0 },
              { tokenVersion: { $exists: false } },
            ],
          }
        : { tokenVersion };

    try {
      const linked = await this.userModel
        .findOneAndUpdate(
          {
            _id: new Types.ObjectId(userId),
            isActive: { $ne: false },
            $and: [
              versionCondition,
              {
                auth0Issuer: { $exists: false },
                auth0Subject: { $exists: false },
              },
            ],
          },
          {
            $set: {
              auth0Issuer: identity.issuer,
              auth0Subject: identity.subject,
            },
          },
          { new: true, runValidators: true },
        )
        .exec();

      if (linked) return { mode: 'link' };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }

    const currentTarget = await this.userModel.findById(userId).exec();
    if (
      !currentTarget ||
      currentTarget.isActive === false ||
      (currentTarget.tokenVersion ?? 0) !== tokenVersion
    ) {
      throw new UnauthorizedException(
        'The account changed during Google linking. Please start again.',
      );
    }

    const racedIdentity = await this.userModel
      .findOne({
        auth0Issuer: identity.issuer,
        auth0Subject: identity.subject,
      })
      .exec();
    if (racedIdentity?._id.toString() === userId) return { mode: 'link' };
    if (racedIdentity) {
      throw new ConflictException(
        'This Google account is already linked to another profile',
      );
    }

    throw new ConflictException(
      'A Google account is already linked to this profile',
    );
  }

  private assertLinkTargetCurrent(
    user: User,
    expectedUserId: string,
    expectedTokenVersion: number,
  ): void {
    if (
      user._id.toString() !== expectedUserId ||
      user.isActive === false ||
      (user.tokenVersion ?? 0) !== expectedTokenVersion
    ) {
      throw new UnauthorizedException(
        'The account changed during Google linking. Please start again.',
      );
    }
  }

  private assertAccountActive(user: User): void {
    if (user.isActive === false) {
      throw new ForbiddenException('This account is disabled');
    }
  }

  private assertVerifiedGoogleIdentity(
    identity: VerifiedGoogleIdentity,
  ): void {
    const issuer = this.configService
      .get<string>('auth0.issuerUrl')
      ?.trim();
    if (
      !issuer ||
      identity.issuer !== new URL(issuer).href ||
      !identity.subject.startsWith(GOOGLE_SUBJECT_PREFIX) ||
      identity.subject.length <= GOOGLE_SUBJECT_PREFIX.length ||
      !isEmail(identity.email) ||
      identity.email.length > 254
    ) {
      throw new UnauthorizedException('Invalid Google identity');
    }
  }

  private hashSecret(value: string): string {
    const secret = this.configService.get<string>('jwt.secret');
    if (!secret) {
      throw new ServiceUnavailableException(
        'Authentication is not configured',
      );
    }

    return createHmac('sha256', secret).update(value).digest('hex');
  }
}
