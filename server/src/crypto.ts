import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Passwords and session tokens, with nothing but node:crypto: scrypt for passwords (memory-hard, in the standard
 * library) and 256 bits of randomness for tokens, of which the server stores only the SHA-256.
 */
const KEY_BYTES = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(password, salt, KEY_BYTES).toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  if (expected.length === 0) return false;
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** A fresh session token, sent to the phone once and never stored in this form. */
export function newToken(): string {
  return randomBytes(32).toString('hex');
}

/** What the session table holds instead of the token, so a stolen database still cannot be used to sign in. */
export function tokenId(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A short, readable half of an invite code: no 0/O or 1/I, so it can be read out loud. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newInviteCode(length = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}
