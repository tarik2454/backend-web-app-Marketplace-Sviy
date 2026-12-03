export function validateEnvironment(env: Record<string, unknown>) {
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
  return { ...env, PORT: port, CORS_ORIGINS: origins.join(',') };
}
