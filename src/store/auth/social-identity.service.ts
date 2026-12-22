import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, createPublicKey, type JsonWebKey } from 'crypto';
import { err } from '../../common/i18n/translate';

export const SOCIAL_PROVIDERS = ['google', 'apple'] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

export interface SocialIdentity {
  provider: SocialProvider;
  subject: string;
  /** Only when the provider vouches for it. */
  verifiedEmail: string | null;
  name: string | null;
}

const PROVIDERS: Record<
  SocialProvider,
  { keys: string; issuers: [string, ...string[]]; clients: string }
> = {
  google: {
    keys: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    clients: 'GOOGLE_CLIENT_IDS',
  },
  apple: {
    keys: 'https://appleid.apple.com/auth/keys',
    issuers: ['https://appleid.apple.com'],
    clients: 'APPLE_CLIENT_IDS',
  },
};

const KEYS_TTL_MS = 60 * 60_000;
/** An unknown key id refetches the list, but not more often than this. */
const REFETCH_MS = 60_000;

type SigningKey = JsonWebKey & { kid?: string };

/** Checks the ID token the app got from Google or Apple: signature, app and age. */
@Injectable()
export class SocialIdentityService {
  private readonly logger = new Logger(SocialIdentityService.name);
  private readonly keys = new Map<
    SocialProvider,
    { at: number; keys: SigningKey[] }
  >();

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async verify(
    provider: SocialProvider,
    idToken: string,
    nonce?: string,
  ): Promise<SocialIdentity> {
    const { issuers, clients } = PROVIDERS[provider];
    const audience = (this.config.get<string>(clients) ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (!audience.length)
      throw new BadRequestException(err('auth.socialUnavailable'));

    let claims: Record<string, unknown>;
    try {
      const decoded = this.jwt.decode<{ header?: { kid?: string } } | null>(
        idToken,
        { complete: true },
      );
      const key = await this.key(provider, decoded?.header?.kid);
      claims = await this.jwt.verifyAsync<Record<string, unknown>>(idToken, {
        secret: key,
        algorithms: ['RS256'],
        audience: audience as [string, ...string[]],
        issuer: issuers,
      });
    } catch (error) {
      this.logger.warn(
        `${provider} sign-in refused: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new UnauthorizedException(err('auth.socialInvalid'));
    }
    // Apple apps send the hash of the nonce to Apple, others the nonce itself.
    if (
      nonce &&
      claims.nonce !== nonce &&
      claims.nonce !== createHash('sha256').update(nonce).digest('hex')
    )
      throw new UnauthorizedException(err('auth.socialInvalid'));
    if (typeof claims.sub !== 'string' || !claims.sub)
      throw new UnauthorizedException(err('auth.socialInvalid'));

    const verified =
      claims.email_verified === true || claims.email_verified === 'true';
    return {
      provider,
      subject: claims.sub,
      verifiedEmail:
        verified && typeof claims.email === 'string'
          ? claims.email.toLowerCase().trim()
          : null,
      name: typeof claims.name === 'string' ? claims.name.trim() : null,
    };
  }

  private async key(provider: SocialProvider, kid: string | undefined) {
    if (!kid) throw new Error('The token names no key.');
    let known = this.keys.get(provider);
    const find = () => known?.keys.find((key) => key.kid === kid);
    const age = known ? Date.now() - known.at : Infinity;
    if (age > KEYS_TTL_MS || (!find() && age > REFETCH_MS)) {
      const response = await fetch(PROVIDERS[provider].keys, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`Key list: HTTP ${response.status}`);
      const body = (await response.json()) as { keys: SigningKey[] };
      known = { at: Date.now(), keys: body.keys };
      this.keys.set(provider, known);
    }
    const key = find();
    if (!key) throw new Error('The token was signed with an unknown key.');
    return createPublicKey({ key, format: 'jwk' }).export({
      type: 'spki',
      format: 'pem',
    }) as string;
  }
}
