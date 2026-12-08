import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Model, Types } from 'mongoose';
import { User, UserSchema } from '../users/schemas/user.schema';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google-auth.service';
import { GoogleAuthTransaction } from './schemas/google-auth-transaction.schema';
import { GoogleAuthTransactionSchema } from './schemas/google-auth-transaction.schema';
import { GoogleOidcClient, VerifiedGoogleIdentity } from './google-oidc.client';

const ISSUER = 'https://tenant.example.test/';
const CLIENT_SECRET = 'test-jwt-secret';
const GOOGLE_IDENTITY: VerifiedGoogleIdentity = {
  issuer: ISSUER,
  subject: 'google-oauth2|google-user-42',
  email: 'person@example.test',
  name: 'Google Person',
};

function query<T>(value: T) {
  const result = {
    select: jest.fn(function () {
      return result;
    }),
    exec: jest.fn().mockResolvedValue(value),
  };
  return result;
}

function makeUser(overrides: Partial<User> = {}): User {
  return {
    _id: new Types.ObjectId(),
    email: 'person@example.test',
    password: 'stored-hash',
    name: 'Local Person',
    role: 'user',
    isActive: true,
    tokenVersion: 0,
    ...overrides,
  } as User;
}

function transaction(
  overrides: Partial<GoogleAuthTransaction> = {},
): GoogleAuthTransaction {
  return {
    mode: 'login',
    nonce: 'saved-nonce',
    pkceCodeVerifier: 'saved-pkce-verifier',
    ...overrides,
  } as GoogleAuthTransaction;
}

describe('GoogleAuthService', () => {
  let service: GoogleAuthService;
  let users: {
    findOne: jest.Mock;
    findOneAndUpdate: jest.Mock;
    findById: jest.Mock;
    create: jest.Mock;
  };
  let transactions: {
    create: jest.Mock;
    findOneAndDelete: jest.Mock;
  };
  let auth: {
    verifyCurrentPasswordForLink: jest.Mock;
    createGoogleLoginSession: jest.Mock;
  };
  let oidc: {
    createAuthorizationRequest: jest.Mock;
    exchangeAuthorizationCode: jest.Mock;
  };

  beforeEach(() => {
    users = {
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
    };
    transactions = {
      create: jest.fn().mockResolvedValue({}),
      findOneAndDelete: jest.fn().mockReturnValue(query(transaction())),
    };
    auth = {
      verifyCurrentPasswordForLink: jest.fn(),
      createGoogleLoginSession: jest
        .fn()
        .mockResolvedValue({ access: 'access-value', refresh: 'refresh-value' }),
    };
    oidc = {
      createAuthorizationRequest: jest.fn().mockResolvedValue({
        authorizationUrl: 'https://tenant.example.test/authorize?state=oidc-state',
        state: 'oidc-state',
        nonce: 'oidc-nonce',
        pkceCodeVerifier: 'pkce-verifier',
      }),
      exchangeAuthorizationCode: jest.fn().mockResolvedValue(GOOGLE_IDENTITY),
    };
    const config = {
      get: jest.fn((key: string) => {
        if (key === 'jwt.secret') return CLIENT_SECRET;
        if (key === 'auth0.issuerUrl') return ISSUER;
        return undefined;
      }),
    };

    service = new GoogleAuthService(
      users as unknown as Model<User>,
      transactions as unknown as Model<GoogleAuthTransaction>,
      auth as unknown as AuthService,
      oidc as unknown as GoogleOidcClient,
      config as unknown as ConfigService,
    );
  });

  it('creates a short lived login transaction with only a keyed transaction hash stored', async () => {
    const result = await service.startLogin();
    const saved = transactions.create.mock.calls[0][0] as {
      transactionHash: string;
      stateHash: string;
      mode: string;
      expiresAt: Date;
    };

    expect(oidc.createAuthorizationRequest).toHaveBeenCalledWith('login');
    expect(result.authorizationUrl).toContain('tenant.example.test');
    expect(result.transaction).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(saved.transactionHash).not.toBe(result.transaction);
    expect(saved.transactionHash).toHaveLength(64);
    expect(saved.stateHash).not.toBe('oidc-state');
    expect(saved.mode).toBe('login');
    expect(saved.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('checks the current local password and binds link transactions to the user token version', async () => {
    const userId = new Types.ObjectId().toString();
    auth.verifyCurrentPasswordForLink.mockResolvedValue({
      userId,
      tokenVersion: 7,
    });

    await service.startLink(userId, 'CurrentPassword123');

    expect(auth.verifyCurrentPasswordForLink).toHaveBeenCalledWith(
      userId,
      'CurrentPassword123',
    );
    expect(oidc.createAuthorizationRequest).toHaveBeenCalledWith('link');
    expect(transactions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'link',
        userId: new Types.ObjectId(userId),
        tokenVersion: 7,
      }),
    );
  });

  it('provisions a minimal Google account and returns only the session mode and tokens', async () => {
    const createdUser = makeUser();
    oidc.exchangeAuthorizationCode.mockResolvedValue({
      ...GOOGLE_IDENTITY,
      email: 'Person@Example.Test',
    });
    users.findOne
      .mockReturnValueOnce(query(null))
      .mockReturnValueOnce(query(null));
    users.create.mockResolvedValue(createdUser);

    const result = await service.complete({
      code: 'authorization-code',
      state: 'oidc-state',
      transaction: 'x'.repeat(43),
    });

    const savedUser = users.create.mock.calls[0][0] as Record<string, unknown>;
    expect(savedUser).toMatchObject({
      email: 'person@example.test',
      auth0Issuer: ISSUER,
      auth0Subject: GOOGLE_IDENTITY.subject,
      role: 'user',
      isActive: true,
      tokenVersion: 0,
    });
    expect(savedUser.password).not.toBe('stored-hash');
    expect(result).toEqual({
      mode: 'login',
      access: 'access-value',
      refresh: 'refresh-value',
    });
    expect(auth.createGoogleLoginSession).toHaveBeenCalledWith(
      createdUser._id.toString(),
    );
  });

  it('returns 409 instead of silently linking a matching local email', async () => {
    users.findOne
      .mockReturnValueOnce(query(null))
      .mockReturnValueOnce(query(makeUser()));

    await expect(
      service.complete({
        code: 'authorization-code',
        state: 'oidc-state',
        transaction: 'x'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(users.create).not.toHaveBeenCalled();
    expect(auth.createGoogleLoginSession).not.toHaveBeenCalled();
  });

  it('returns 409 when the Google subject is linked to a different profile', async () => {
    const target = makeUser();
    const linked = makeUser();
    transactions.findOneAndDelete.mockReturnValue(
      query(
        transaction({
          mode: 'link',
          userId: target._id,
          tokenVersion: 0,
        }),
      ),
    );
    users.findOne.mockReturnValue(query(linked));

    await expect(
      service.complete({
        code: 'authorization-code',
        state: 'oidc-state',
        transaction: 'x'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(users.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('links only the Auth0 issuer and subject after an atomic token-version check', async () => {
    const target = makeUser({ tokenVersion: 3 });
    transactions.findOneAndDelete.mockReturnValue(
      query(
        transaction({
          mode: 'link',
          userId: target._id,
          tokenVersion: 3,
        }),
      ),
    );
    users.findOne.mockReturnValue(query(null));
    users.findOneAndUpdate.mockReturnValue(query(target));

    await expect(
      service.complete({
        code: 'authorization-code',
        state: 'oidc-state',
        transaction: 'x'.repeat(43),
      }),
    ).resolves.toEqual({ mode: 'link' });

    const [, update] = users.findOneAndUpdate.mock.calls[0];
    expect(update).toEqual({
      $set: {
        auth0Issuer: ISSUER,
        auth0Subject: GOOGLE_IDENTITY.subject,
      },
    });
    expect(update.$set).not.toHaveProperty('password');
    expect(update.$set).not.toHaveProperty('role');
  });

  it('rejects a stale link transaction after the local token version changes', async () => {
    const target = makeUser({ tokenVersion: 1 });
    transactions.findOneAndDelete.mockReturnValue(
      query(
        transaction({
          mode: 'link',
          userId: target._id,
          tokenVersion: 0,
        }),
      ),
    );
    users.findOne.mockReturnValue(query(null));
    users.findOneAndUpdate.mockReturnValue(query(null));
    users.findById.mockReturnValue(
      query(makeUser({ _id: target._id, tokenVersion: 1 })),
    );

    await expect(
      service.complete({
        code: 'authorization-code',
        state: 'oidc-state',
        transaction: 'x'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects disabled Google accounts', async () => {
    users.findOne.mockReturnValue(query(makeUser({ isActive: false })));

    await expect(
      service.complete({
        code: 'authorization-code',
        state: 'oidc-state',
        transaction: 'x'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(auth.createGoogleLoginSession).not.toHaveBeenCalled();
  });

  it('does not exchange an authorization code when a transaction was already consumed', async () => {
    transactions.findOneAndDelete.mockReturnValue(query(null));

    await expect(
      service.complete({
        code: 'authorization-code',
        state: 'oidc-state',
        transaction: 'x'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(oidc.exchangeAuthorizationCode).not.toHaveBeenCalled();
  });
});

describe('Google identity indexes and safe profile status', () => {
  it('defines a unique partial index for Auth0 issuer and subject', () => {
    const identityIndex = UserSchema.indexes().find(([fields]) =>
      Object.keys(fields).includes('auth0Issuer'),
    );

    expect(identityIndex?.[1]).toMatchObject({
      unique: true,
      partialFilterExpression: {
        auth0Issuer: { $type: 'string' },
        auth0Subject: { $type: 'string' },
      },
    });
  });

  it('defines a TTL index for one-time Google transactions', () => {
    const expiryIndex = GoogleAuthTransactionSchema.indexes().find(([fields]) =>
      Object.keys(fields).includes('expiresAt'),
    );

    expect(expiryIndex?.[1]).toMatchObject({ expireAfterSeconds: 0 });
  });

  it('returns the safe googleLinked flag from retrieve-me user data', async () => {
    const user = makeUser({ auth0Subject: GOOGLE_IDENTITY.subject });
    const selection = query(user);
    const usersService = new UsersService({
      findById: jest.fn().mockReturnValue(selection),
    } as unknown as Model<User>);

    const profile = await usersService.findOne(user._id.toString());

    expect(selection.select).toHaveBeenCalledWith('+auth0Subject');
    expect(profile.googleLinked).toBe(true);
    expect(profile).not.toHaveProperty('auth0Subject');
    expect(profile).not.toHaveProperty('password');
  });
});
