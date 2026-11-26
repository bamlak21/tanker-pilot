import crypto from 'node:crypto';
import type { UserRole } from '@tankerpilot/shared';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

interface StoredUser extends AuthUser {
  passwordHash: string;
}

const AUTH_SECRET = process.env.AUTH_SECRET ?? 'tankerpilot-dev-hmac-secret-change-in-prod';

function hashPassword(password: string, salt = 'tp_salt_v2'): string {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

const USERS: StoredUser[] = [
  {
    id: 'usr_dispatcher',
    email: 'dispatcher@tankerpilot.local',
    name: 'Maya Lin',
    role: 'dispatcher',
    passwordHash: hashPassword('dispatch123'),
  },
  {
    id: 'usr_manager',
    email: 'manager@tankerpilot.local',
    name: 'David Kowalski',
    role: 'manager',
    passwordHash: hashPassword('manager123'),
  },
  {
    id: 'usr_viewer',
    email: 'viewer@tankerpilot.local',
    name: 'Sarah Vance',
    role: 'viewer',
    passwordHash: hashPassword('viewer123'),
  },
];

export function authenticateUser(email: string, password: string): AuthUser | null {
  const normalized = email.trim().toLowerCase();
  const user = USERS.find((u) => u.email === normalized);
  if (!user) return null;
  const candidate = hashPassword(password);
  if (!crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(user.passwordHash, 'hex'))) {
    return null;
  }
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

export function signAuthToken(user: AuthUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      exp: Date.now() + 24 * 3600_000,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAuthToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub: string;
      email: string;
      name: string;
      role: UserRole;
      exp: number;
    };
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return {
      id: parsed.sub,
      email: parsed.email,
      name: parsed.name,
      role: parsed.role,
    };
  } catch {
    return null;
  }
}
