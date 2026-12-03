import crypto from 'node:crypto';
import type { StaffRole } from '../src/types.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.STAFF_SESSION_SECRET || EPHEMERAL_SECRET;
}

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscode(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derivedBuf = crypto.scryptSync(passcode, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derivedBuf.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, storedBuf);
}

function getEnvRolePasscode(role: StaffRole): string | undefined {
  const keyMap: Record<StaffRole, string> = {
    Owner: 'OWNER_PASSCODE',
    Manager: 'MANAGER_PASSCODE',
    Chef: 'CHEF_PASSCODE',
    Cashier: 'CASHIER_PASSCODE',
    Waiter: 'WAITER_PASSCODE',
  };
  const val = process.env[keyMap[role]]?.trim();
  return val || undefined;
}

export function isRoleEnvConfigured(role: StaffRole): boolean {
  return Boolean(getEnvRolePasscode(role));
}

function timingSafeMatch(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyEnvBootstrapPasscode(passcode: string): boolean {
  const envPass = process.env.STAFF_BOOTSTRAP_PASSCODE?.trim();
  if (!envPass) return false;
  return timingSafeMatch(passcode, envPass);
}

export function verifyEnvRolePasscode(role: StaffRole, passcode: string): boolean {
  const rolePass = getEnvRolePasscode(role);
  if (!rolePass) return false;
  return timingSafeMatch(passcode, rolePass);
}

export interface TokenPayload {
  staffId: number;
  name: string;
  role: StaffRole;
  exp: number;
}

export function signStaffToken(payload: Omit<TokenPayload, 'exp'>): string {
  const fullPayload: TokenPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const data = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyStaffToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
