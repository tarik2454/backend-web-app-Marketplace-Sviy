import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';

export type GoogleAuthorizationMode = 'login' | 'link';

export type GoogleAuthorizationRequest = {
  authorizationUrl: string;
  state: string;
  nonce: string;
  pkceCodeVerifier: string;
};

export type VerifiedGoogleIdentity = {
  issuer: string;
  subject: string;
  email: string;
  name?: string;
};

type OidcModule = typeof import('openid-client');
type OidcConfiguration = import('openid-client').Configuration;

type OidcContext = {
  client: OidcModule;
  configuration: OidcConfiguration;
  issuer: string;
  clientId: string;
  callbackUrl: string;
};

@Injectable()
export class GoogleOidcClient {
  private contextPromise?: Promise<OidcContext>;

  constructor(private readonly configService: ConfigService) {}

  async createAuthorizationRequest(
    mode: GoogleAuthorizationMode,
  ): Promise<GoogleAuthorizationRequest> {
    const context = await this.getContext();
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const pkceCodeVerifier = context.client.randomPKCECodeVerifier();
    const codeChallenge =
      await context.client.calculatePKCECodeChallenge(pkceCodeVerifier);

    const parameters: Record<string, string> = {
      redirect_uri: context.callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      connection: 'google-oauth2',
    };

    if (mode === 'link') {
      parameters.prompt = 'login';
      parameters.max_age = '0';
    }

    try {
      const authorizationUrl = context.client.buildAuthorizationUrl(
        context.configuration,
        parameters,
      );
      return {
        authorizationUrl: authorizationUrl.href,
        state,
        nonce,
        pkceCodeVerifier,
      };
    } catch {
      throw new ServiceUnavailableException(
        'Google authentication is unavailable',
      );
    }
  }

  async exchangeAuthorizationCode(input: {
    code: string;
    state: string;
    nonce: string;
    pkceCodeVerifier: string;
    mode: GoogleAuthorizationMode;
  }): Promise<VerifiedGoogleIdentity> {
    const context = await this.getContext();
    const callbackResponseUrl = new URL(context.callbackUrl);
    callbackResponseUrl.searchParams.set('code', input.code);
    callbackResponseUrl.searchParams.set('state', input.state);

    const checks: import('openid-client').AuthorizationCodeGrantChecks = {
      expectedState: input.state,
      expectedNonce: input.nonce,
      pkceCodeVerifier: input.pkceCodeVerifier,
      ...(input.mode === 'link' ? { maxAge: 0 } : {}),
    };

    let claims: import('openid-client').IDToken;
    try {
      const tokens = await context.client.authorizationCodeGrant(
        context.configuration,
        callbackResponseUrl,
        checks,
      );
      const verifiedClaims = tokens.claims();
      if (!verifiedClaims) {
        throw new UnauthorizedException('Invalid Google identity');
      }
      claims = verifiedClaims;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException(
        'Google authorization could not be verified',
      );
    }

    const audience = claims.aud;
    const audienceMatches =
      audience === context.clientId ||
      (Array.isArray(audience) && audience.includes(context.clientId));
    const authorizedPartyMatches =
      claims.azp === undefined || claims.azp === context.clientId;
    const googleSubjectPrefix = 'google-oauth2|';

    if (
      claims.iss !== context.issuer ||
      !audienceMatches ||
      !authorizedPartyMatches ||
      typeof claims.sub !== 'string' ||
      !claims.sub.startsWith(googleSubjectPrefix) ||
      claims.sub.length <= googleSubjectPrefix.length ||
      claims.email_verified !== true ||
      typeof claims.email !== 'string'
    ) {
      throw new UnauthorizedException('Invalid Google identity');
    }

    return {
      issuer: context.issuer,
      subject: claims.sub,
      email: claims.email.trim().toLowerCase(),
      ...(typeof claims.name === 'string' ? { name: claims.name } : {}),
    };
  }

  private async getContext(): Promise<OidcContext> {
    if (!this.contextPromise) {
      this.contextPromise = this.createContext().catch((error: unknown) => {
        this.contextPromise = undefined;
        throw error;
      });
    }
    return this.contextPromise;
  }

  private async createContext(): Promise<OidcContext> {
    const issuer = this.configService.get<string>('auth0.issuerUrl')?.trim();
    const clientId = this.configService.get<string>('auth0.clientId')?.trim();
    const clientSecret = this.configService
      .get<string>('auth0.clientSecret')
      ?.trim();
    const callbackUrl = this.configService
      .get<string>('auth0.callbackUrl')
      ?.trim();

    if (!issuer || !clientId || !clientSecret || !callbackUrl) {
      throw new ServiceUnavailableException(
        'Google authentication is not configured',
      );
    }

    try {
      const issuerUrl = new URL(issuer);
      const callback = new URL(callbackUrl);
      if (
        issuerUrl.protocol !== 'https:' ||
        callback.pathname !== '/api/auth/google/callback' ||
        callback.search ||
        callback.hash
      ) {
        throw new Error('Invalid OAuth configuration');
      }

      const client = await import('openid-client');
      const configuration = await client.discovery(
        issuerUrl,
        clientId,
        { client_secret: clientSecret },
      );
      client.enableNonRepudiationChecks(configuration);

      return {
        client,
        configuration,
        issuer: issuerUrl.href,
        clientId,
        callbackUrl: callback.href,
      };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException(
        'Google authentication is unavailable',
      );
    }
  }
}
