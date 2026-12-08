import { validateEnvironment } from './validate';

const BASE_ENV = {
  DB_HOST: 'mongodb://127.0.0.1:27017/sviy-test',
  JWT_SECRET: 'test-secret-with-more-than-thirty-two-bytes',
  PORT: '3001',
};

const LOCAL_AUTH0_ENV = {
  AUTH0_ISSUER_URL: 'https://tenant.example.test/',
  AUTH0_CLIENT_ID: 'test-client-id',
  AUTH0_CLIENT_SECRET: 'test-client-secret',
  AUTH0_CALLBACK_URL: 'http://localhost:3000/api/auth/google/callback',
};

describe('validateEnvironment Auth0 settings', () => {
  it('allows the feature to remain unconfigured', () => {
    expect(validateEnvironment(BASE_ENV)).not.toHaveProperty(
      'AUTH0_CLIENT_SECRET',
    );
  });

  it('accepts a complete Auth0 setup with the local BFF callback', () => {
    const result = validateEnvironment({
      ...BASE_ENV,
      ...LOCAL_AUTH0_ENV,
    });

    expect(result.AUTH0_CALLBACK_URL).toBe(
      'http://localhost:3000/api/auth/google/callback',
    );
  });

  it('requires all Auth0 values to be configured together', () => {
    expect(() =>
      validateEnvironment({
        ...BASE_ENV,
        AUTH0_ISSUER_URL: LOCAL_AUTH0_ENV.AUTH0_ISSUER_URL,
      }),
    ).toThrow('must be configured together');
  });

  it('requires an HTTPS issuer', () => {
    expect(() =>
      validateEnvironment({
        ...BASE_ENV,
        ...LOCAL_AUTH0_ENV,
        AUTH0_ISSUER_URL: 'http://tenant.example.test/',
      }),
    ).toThrow('HTTPS issuer URL');
  });

  it('requires the exact callback path and no query string', () => {
    for (const callbackUrl of [
      'https://app.example.test/api/auth/google/callback/',
      'https://app.example.test/api/auth/google/callback?next=/',
    ]) {
      expect(() =>
        validateEnvironment({
          ...BASE_ENV,
          ...LOCAL_AUTH0_ENV,
          AUTH0_CALLBACK_URL: callbackUrl,
        }),
      ).toThrow('/api/auth/google/callback');
    }
  });

  it('rejects insecure non-local callback URLs', () => {
    expect(() =>
      validateEnvironment({
        ...BASE_ENV,
        ...LOCAL_AUTH0_ENV,
        AUTH0_CALLBACK_URL:
          'http://app.example.test/api/auth/google/callback',
      }),
    ).toThrow('/api/auth/google/callback');
  });
});
