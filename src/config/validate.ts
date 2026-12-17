const AUTH0_KEYS = [
  'AUTH0_ISSUER_URL',
  'AUTH0_CLIENT_ID',
  'AUTH0_CLIENT_SECRET',
  'AUTH0_CALLBACK_URL',
] as const;

type ValidatedEnvironment = Record<string, unknown> &
  Partial<Record<(typeof AUTH0_KEYS)[number], string | null>> & {
    PORT: number;
    CORS_ORIGINS: string;
  };

export function validateEnvironment(
  env: Record<string, unknown>,
): ValidatedEnvironment {
  if (
    typeof env.DB_HOST !== 'string' ||
    !/^mongodb(?:\+srv)?:\/\//.test(env.DB_HOST)
  ) {
    throw new Error('DB_HOST must be a MongoDB connection URI');
  }
  if (
    typeof env.JWT_SECRET !== 'string' ||
    Buffer.byteLength(env.JWT_SECRET) < 32
  ) {
    throw new Error('JWT_SECRET must be at least 32 bytes');
  }
  const port = Number(env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid PORT');
  const configuredOrigins = env.CORS_ORIGINS ?? '';
  if (typeof configuredOrigins !== 'string')
    throw new Error('Invalid CORS_ORIGINS');
  const origins = configuredOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of origins) {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) {
      throw new Error('CORS_ORIGINS must contain comma-separated HTTP origins');
    }
  }
  const auth0Values = AUTH0_KEYS.map((key) => {
    const value = env[key];
    if (value === undefined || value === null || value === '') return '';
    if (typeof value !== 'string') {
      throw new Error('Invalid value for ' + key);
    }
    return value.trim();
  });
  const configuredAuth0Values = auth0Values.filter(Boolean);
  if (
    configuredAuth0Values.length !== 0 &&
    configuredAuth0Values.length !== AUTH0_KEYS.length
  ) {
    throw new Error(
      'AUTH0_ISSUER_URL, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET and AUTH0_CALLBACK_URL must be configured together',
    );
  }

  if (configuredAuth0Values.length === AUTH0_KEYS.length) {
    const [issuerValue, clientId, clientSecret, callbackValue] =
      auth0Values as [string, string, string, string];

    let issuer: URL;
    let callback: URL;
    try {
      issuer = new URL(issuerValue);
      callback = new URL(callbackValue);
    } catch {
      throw new Error('Invalid Auth0 URL configuration');
    }

    if (
      issuer.protocol !== 'https:' ||
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash
    ) {
      throw new Error('AUTH0_ISSUER_URL must be an HTTPS issuer URL');
    }

    const localCallbackHost = [
      'localhost',
      '127.0.0.1',
      '[::1]',
      '::1',
    ].includes(callback.hostname);
    if (
      !clientId ||
      !clientSecret ||
      callback.pathname !== '/api/auth/google/callback' ||
      callback.search ||
      callback.hash ||
      callback.username ||
      callback.password ||
      (callback.protocol !== 'https:' &&
        !(callback.protocol === 'http:' && localCallbackHost))
    ) {
      throw new Error(
        'AUTH0_CALLBACK_URL must be a secure URL ending in /api/auth/google/callback',
      );
    }
  }

  return {
    ...env,
    PORT: port,
    CORS_ORIGINS: origins.join(','),
    ...(configuredAuth0Values.length === AUTH0_KEYS.length
      ? Object.fromEntries(
          AUTH0_KEYS.map((key, index) => [key, auth0Values[index]]),
        )
      : {}),
  };
}
