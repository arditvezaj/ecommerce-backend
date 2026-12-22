import { validateEnv } from './env';

describe('validateEnv', () => {
  const nodeEnv = process.env.NODE_ENV;
  beforeEach(() => (process.env.NODE_ENV = 'development'));
  afterEach(() => (process.env.NODE_ENV = nodeEnv));

  const production = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://x',
    JWT_ACCESS_SECRET: 'a'.repeat(40),
    JWT_CUSTOMER_ACCESS_SECRET: 'b'.repeat(40),
    PUBLIC_BASE_URL: 'https://api.example.com',
    CORS_ORIGIN: 'https://admin.example.com',
  };

  it('refuses to start without a signing secret in any environment', () => {
    expect(() => validateEnv({ DATABASE_URL: 'postgresql://x' })).toThrow(
      'JWT_ACCESS_SECRET is not set',
    );
  });

  it('accepts a complete production configuration', () => {
    expect(validateEnv(production)).toBe(production);
  });

  it.each([
    ['short', { JWT_ACCESS_SECRET: 'short' }],
    ['placeholder', { JWT_ACCESS_SECRET: `change-me-${'x'.repeat(40)}` }],
    ['shared', { JWT_CUSTOMER_ACCESS_SECRET: 'a'.repeat(40) }],
    ['missing customer', { JWT_CUSTOMER_ACCESS_SECRET: '' }],
  ])('rejects a %s secret in production', (_name, change) => {
    expect(() => validateEnv({ ...production, ...change })).toThrow(
      'Invalid configuration',
    );
  });
});
