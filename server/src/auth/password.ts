import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'cattle_session';
export const SESSION_TTL_SECONDS = 43200; // 12 hours

const SCRYPT_KEYLEN = 64;

/**
 * Generates a salted scrypt password hash formatted as `scrypt$<saltHex>$<hashHex>`.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Verifies a plaintext password against a stored `scrypt$<salt>$<hash>` value using timingSafeEqual.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) {
    return false;
  }
  try {
    const expectedBuf = Buffer.from(hashHex, 'hex');
    if (expectedBuf.length !== SCRYPT_KEYLEN) {
      return false;
    }
    const actualBuf = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Compares two non-empty secret strings in constant time using SHA-256 + timingSafeEqual.
 */
export function verifyConstantTimeSecret(candidate: string, expected: string): boolean {
  if (!candidate || !expected) {
    return false;
  }
  const candDigest = crypto.createHash('sha256').update(candidate).digest();
  const expDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(candDigest, expDigest);
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key !== name) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function validateLogin(raw: unknown): { login?: string; loginNorm?: string; error?: string } {
  if (typeof raw !== 'string') {
    return { error: 'Логин обязателен для заполнения.' };
  }
  const login = raw.trim();
  if (login.length < 3 || login.length > 40) {
    return { error: 'Логин должен содержать от 3 до 40 символов.' };
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(login)) {
    return { error: 'Логин может содержать только латинские буквы, цифры, точку, дефис и подчёркивание.' };
  }
  return { login, loginNorm: login.toLowerCase() };
}

export function validatePassword(raw: unknown): { password?: string; error?: string } {
  if (typeof raw !== 'string') {
    return { error: 'Пароль обязателен для заполнения.' };
  }
  if (raw.length < 8 || raw.length > 128) {
    return { error: 'Пароль должен содержать от 8 до 128 символов.' };
  }
  return { password: raw };
}

export function validateFullName(raw: unknown): { fullName?: string; error?: string } {
  if (typeof raw !== 'string') {
    return { error: 'Укажите ФИО сотрудника.' };
  }
  const fullName = raw.trim().replace(/\s+/g, ' ');
  if (fullName.length < 2 || fullName.length > 120) {
    return { error: 'ФИО должно содержать от 2 до 120 символов.' };
  }
  return { fullName };
}
