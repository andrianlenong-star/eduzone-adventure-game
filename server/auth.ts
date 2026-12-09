import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDataStore } from './store';
import type { UserProfile, UserRole } from '../src/shared/types';

export interface AuthedRequest extends Request {
  user?: UserProfile;
  authToken?: string;
}

const TOKEN_SECRET = crypto
  .createHash('sha256')
  .update(
    process.env.AUTH_SECRET ||
      process.env.VERCEL_PROJECT_ID ||
      process.env.GEMINI_API_KEY ||
      'eduzone-quiz-arena-session-secret-v1',
  )
  .digest();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signStatelessToken(user: UserProfile, expiresAtIso: string): string {
  const payload = Buffer.from(
    JSON.stringify({ user, expiresAt: expiresAtIso }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return `ez1.${payload}.${sig}`;
}

function verifyStatelessToken(token: string): UserProfile | null {
  if (!token.startsWith('ez1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      user?: UserProfile;
      expiresAt?: string;
    };
    if (!parsed.user || !parsed.expiresAt) return null;
    if (new Date(parsed.expiresAt).getTime() < Date.now()) return null;
    return parsed.user;
  } catch {
    return null;
  }
}

export function createSessionToken(userId: string): string {
  const store = getDataStore();
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const expiresIso = expires.toISOString();

  let token: string;
  if (store.isPureMemory) {
    const user = store.findUserById(userId);
    token = user
      ? signStatelessToken(
          {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            schoolName: user.schoolName ?? '',
            avatarId: user.avatarId ?? 'av_pustaka',
            bio: user.bio ?? '',
            createdAt: user.createdAt,
          },
          expiresIso,
        )
      : crypto.randomBytes(32).toString('hex');
  } else {
    token = crypto.randomBytes(32).toString('hex');
  }

  store.createSession(token, userId, expiresIso, now.toISOString());
  return token;
}

export function getUserByToken(token: string): UserProfile | null {
  if (!token) return null;
  const store = getDataStore();
  const row = store.getSessionUser(token);
  if (row) {
    if (new Date(row.expiresAt).getTime() < Date.now()) {
      store.deleteSession(token);
      return null;
    }
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      schoolName: row.schoolName ?? '',
      avatarId: row.avatarId ?? 'av_pustaka',
      bio: row.bio ?? '',
      createdAt: row.createdAt,
    };
  }

  // Stateless HMAC fallback for multi-container serverless environments
  if (store.isPureMemory && token.startsWith('ez1.')) {
    const verifiedUser = verifyStatelessToken(token);
    if (verifiedUser) {
      store.ensureUserExists(verifiedUser);
      return verifiedUser;
    }
  }

  return null;
}

export function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (token) {
    const user = getUserByToken(token);
    if (user) {
      req.user = user;
      req.authToken = token;
    }
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (!user) {
    res
      .status(401)
      .json({ error: 'Sesi login tidak valid atau telah berakhir. Silakan masuk kembali.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin untuk aksi ini.' });
      return;
    }
    next();
  };
}
