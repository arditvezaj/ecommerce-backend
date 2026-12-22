import type { ConfigService } from '@nestjs/config';

const MIN_SECRET_LENGTH = 32;
/** Values from .env.example and old fallbacks; anyone can sign tokens with them. */
const PUBLIC_SECRETS = /^(dev-|change-?me|secret$|your-|replace)/i;

/** Tests and OpenAPI generation boot without real secrets; nothing else may. */
const secretsOptional = () =>
  process.env.NODE_ENV === 'test' || process.env.SKIP_PRISMA_CONNECT === 'true';

/**
 * Checked once at boot (ConfigModule `validate`): the API refuses to start
 * rather than sign tokens with a secret that is missing or publicly known.
 */
export function validateEnv(env: Record<string, unknown>) {
  if (secretsOptional()) return env;
  const problems: string[] = [];
  const production = env.NODE_ENV === 'production';
  const text = (name: string) =>
    typeof env[name] === 'string' ? env[name].trim() : '';

  if (!text('DATABASE_URL')) problems.push('DATABASE_URL is not set.');
  if (!text('JWT_ACCESS_SECRET')) {
    problems.push(
      'JWT_ACCESS_SECRET is not set. Generate one with: openssl rand -hex 32',
    );
  }
  if (production) {
    for (const name of ['JWT_ACCESS_SECRET', 'JWT_CUSTOMER_ACCESS_SECRET']) {
      const value = text(name);
      if (!value) {
        if (name !== 'JWT_ACCESS_SECRET') problems.push(`${name} is not set.`);
      } else if (
        value.length < MIN_SECRET_LENGTH ||
        PUBLIC_SECRETS.test(value)
      ) {
        problems.push(
          `${name} must be a random value of at least ${MIN_SECRET_LENGTH} characters.`,
        );
      }
    }
    if (
      text('JWT_ACCESS_SECRET') &&
      text('JWT_ACCESS_SECRET') === text('JWT_CUSTOMER_ACCESS_SECRET')
    ) {
      problems.push(
        'JWT_ACCESS_SECRET and JWT_CUSTOMER_ACCESS_SECRET must be different.',
      );
    }
    if (!text('PUBLIC_BASE_URL')) problems.push('PUBLIC_BASE_URL is not set.');
    if (!text('CORS_ORIGIN')) problems.push('CORS_ORIGIN is not set.');
  }
  if (problems.length) {
    throw new Error(`Invalid configuration:\n- ${problems.join('\n- ')}`);
  }
  return env;
}

/** Secret that signs staff access tokens. */
export const adminAccessSecret = (config: ConfigService): string => {
  const secret = config.get<string>('JWT_ACCESS_SECRET');
  if (secret) return secret;
  if (secretsOptional()) return 'test-only-secret';
  throw new Error('JWT_ACCESS_SECRET is not set.');
};
