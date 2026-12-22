import {
  base32Encode,
  openSecret,
  sealSecret,
  totpCode,
  verifyTotp,
} from './totp';

const secret = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP', () => {
  // RFC 6238 appendix B (SHA-1), last six digits.
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [20000000000, '353130'],
  ])('matches the RFC vector at %i', (seconds, code) => {
    expect(totpCode(secret, Math.floor(seconds / 30))).toBe(code);
  });

  it('allows one step of drift but never a used step', () => {
    const now = 1111111109_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(secret, totpCode(secret, step - 1), null, now)).toBe(
      step - 1,
    );
    expect(
      verifyTotp(secret, totpCode(secret, step - 2), null, now),
    ).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step), step, now)).toBeNull();
    expect(verifyTotp(secret, 'abcdef', null, now)).toBeNull();
  });

  it('seals secrets so only the same key opens them', () => {
    const sealed = sealSecret(secret, 'key');
    expect(sealed).not.toContain(secret);
    expect(openSecret(sealed, 'key')).toBe(secret);
    expect(() => openSecret(sealed, 'other')).toThrow();
  });
});
