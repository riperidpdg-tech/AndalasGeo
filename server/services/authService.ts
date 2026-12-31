import crypto from 'node:crypto';
import pg from 'pg';
import {
  ApiKeyRecord,
  AuthSessionResponse,
  AuthStatus,
  AuthUser,
  CreatedApiKeyResponse,
} from '../../src/shared/types.js';

interface StoredUser extends AuthUser {
  passwordHash: string; // format: scrypt:<saltHex>:<hashHex>
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  expiresAtMs: number;
}

interface StoredApiKey extends ApiKeyRecord {
  keyHash: string;
}

interface RateLimitState {
  windowStartMs: number;
  count: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetUnixSeconds: number;
}

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;

function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLELIZATION,
  });
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

function verifyPassword(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const expected = Buffer.from(hexDigest, 'hex');
    const actual = crypto.scryptSync(plainPassword, salt, expected.length, {
      N: SCRYPT_COST,
      r: SCRYPT_BLOCK_SIZE,
      p: SCRYPT_PARALLELIZATION,
    });
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  } catch {
    return false;
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function toPublicUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

function toPublicApiKey(record: StoredApiKey): ApiKeyRecord {
  return {
    id: record.id,
    name: record.name,
    keyPrefix: record.keyPrefix,
    rateLimitPerMinute: record.rateLimitPerMinute,
    status: record.status,
    requestCount: record.requestCount,
    lastUsedAt: record.lastUsedAt,
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
  };
}

export class AuthService {
  private usersByEmail = new Map<string, StoredUser>();
  private usersById = new Map<string, StoredUser>();
  private sessions = new Map<string, StoredSession>();
  private apiKeysById = new Map<string, StoredApiKey>();
  private rateLimits = new Map<string, RateLimitState>();
  private pgPool: pg.Pool | null = null;
  private driver: 'memory' | 'postgres' = 'memory';
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  constructor() {
    this.seedFromEnvSync();
    const dbUrl = (process.env.DATABASE_URL || '').trim();
    if (dbUrl && process.env.VITEST !== 'true') {
      try {
        this.pgPool = new pg.Pool({ connectionString: dbUrl, max: 5, connectionTimeoutMillis: 2500 });
        this.driver = 'postgres';
      } catch {
        this.pgPool = null;
        this.driver = 'memory';
      }
    }
  }

  public getDriver(): 'memory' | 'postgres' {
    return this.driver;
  }

  public getSessionTtlHours(): number {
    const raw = Number(process.env.SESSION_TTL_HOURS);
    if (!Number.isFinite(raw) || raw < 1 || raw > 168) {
      return 12;
    }
    return Math.round(raw);
  }

  public getMaxUploadMb(): number {
    const raw = Number(process.env.MAX_UPLOAD_MB);
    if (!Number.isFinite(raw) || raw < 1 || raw > 2048) {
      return 500;
    }
    return Math.floor(raw);
  }

  public isEnvAdminConfigured(): boolean {
    const email = normalizeEmail(process.env.ADMIN_EMAIL || '');
    const password = process.env.ADMIN_PASSWORD || '';
    return Boolean(email && password.length >= 8);
  }

  private seedFromEnvSync(): void {
    const email = normalizeEmail(process.env.ADMIN_EMAIL || '');
    const password = process.env.ADMIN_PASSWORD || '';
    if (!email || password.length < 8) return;

    const existing = this.usersByEmail.get(email);
    const user: StoredUser = {
      id: existing?.id || `usr_env_${sha256Hex(email).slice(0, 12)}`,
      email,
      role: 'admin',
      passwordHash: hashPassword(password),
      createdAt: existing?.createdAt || new Date().toISOString(),
      lastLoginAt: existing?.lastLoginAt || null,
    };
    this.usersByEmail.set(email, user);
    this.usersById.set(user.id, user);
  }

  public async ensureReady(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (this.pgPool) {
        try {
          await this.pgPool.query(`
            CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY,
              email TEXT NOT NULL UNIQUE,
              password_hash TEXT NOT NULL,
              role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin')),
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              last_login_at TIMESTAMPTZ
            );
          `);
          await this.pgPool.query(`
            CREATE TABLE IF NOT EXISTS api_keys (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              key_prefix TEXT NOT NULL,
              key_hash TEXT NOT NULL UNIQUE,
              rate_limit_per_minute INTEGER NOT NULL DEFAULT 60 CHECK (rate_limit_per_minute BETWEEN 5 AND 6000),
              status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
              request_count BIGINT NOT NULL DEFAULT 0,
              last_used_at TIMESTAMPTZ,
              expires_at TIMESTAMPTZ,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
          `);

          // Sync env admin if provided
          for (const envUser of this.usersByEmail.values()) {
            await this.pgPool.query(
              `INSERT INTO users (id, email, password_hash, role, created_at)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
              [envUser.id, envUser.email, envUser.passwordHash, envUser.role, envUser.createdAt]
            );
          }

          const usersRes = await this.pgPool.query(
            `SELECT id, email, password_hash, role, created_at, last_login_at FROM users`
          );
          for (const row of usersRes.rows) {
            const u: StoredUser = {
              id: String(row.id),
              email: normalizeEmail(String(row.email)),
              passwordHash: String(row.password_hash),
              role: 'admin',
              createdAt: new Date(row.created_at).toISOString(),
              lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
            };
            this.usersByEmail.set(u.email, u);
            this.usersById.set(u.id, u);
          }

          const keysRes = await this.pgPool.query(
            `SELECT id, name, key_prefix, key_hash, rate_limit_per_minute, status, request_count, last_used_at, expires_at, created_at
             FROM api_keys ORDER BY created_at DESC`
          );
          for (const row of keysRes.rows) {
            const k: StoredApiKey = {
              id: String(row.id),
              name: String(row.name),
              keyPrefix: String(row.key_prefix),
              keyHash: String(row.key_hash),
              rateLimitPerMinute: Number(row.rate_limit_per_minute),
              status: row.status === 'revoked' ? 'revoked' : 'active',
              requestCount: Number(row.request_count || 0),
              lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
              expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
              createdAt: new Date(row.created_at).toISOString(),
            };
            this.apiKeysById.set(k.id, k);
          }
          this.driver = 'postgres';
        } catch {
          // Graceful fallback to in-memory store when DB is unreachable
          this.pgPool = null;
          this.driver = 'memory';
        }
      }
      this.initialized = true;
    })();

    return this.initPromise;
  }

  public isSetupRequired(): boolean {
    return this.usersByEmail.size === 0;
  }

  public async getStatus(sessionToken?: string | null): Promise<AuthStatus> {
    await this.ensureReady();
    const user = sessionToken ? this.verifySession(sessionToken) : null;
    return {
      setupRequired: this.isSetupRequired(),
      authenticated: Boolean(user),
      user,
      driver: this.driver,
      sessionTtlHours: this.getSessionTtlHours(),
      maxUploadMb: this.getMaxUploadMb(),
      envConfigured: this.isEnvAdminConfigured(),
    };
  }

  public async setupInitialAdmin(emailInput: string, password: string): Promise<AuthSessionResponse> {
    await this.ensureReady();
    if (!this.isSetupRequired()) {
      throw new Error('Akun admin sudah dibuat. Silakan login.');
    }
    const email = normalizeEmail(emailInput);
    const now = new Date().toISOString();
    const user: StoredUser = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      email,
      passwordHash: hashPassword(password),
      role: 'admin',
      createdAt: now,
      lastLoginAt: now,
    };

    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO users (id, email, password_hash, role, created_at, last_login_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [user.id, user.email, user.passwordHash, user.role, user.createdAt, user.lastLoginAt]
      );
    }

    this.usersByEmail.set(user.email, user);
    this.usersById.set(user.id, user);
    return this.createSession(user);
  }

  public async login(emailInput: string, password: string): Promise<AuthSessionResponse | null> {
    await this.ensureReady();
    const email = normalizeEmail(emailInput);
    const user = this.usersByEmail.get(email);
    if (!user) {
      // Mitigate timing side-channel slightly
      hashPassword('dummy_constant_work');
      return null;
    }

    if (!verifyPassword(password, user.passwordHash)) {
      return null;
    }

    user.lastLoginAt = new Date().toISOString();
    if (this.pgPool) {
      void this.pgPool
        .query(`UPDATE users SET last_login_at = $1 WHERE id = $2`, [user.lastLoginAt, user.id])
        .catch(() => {});
    }

    return this.createSession(user);
  }

  private createSession(user: StoredUser): AuthSessionResponse {
    this.pruneExpiredSessions();
    const rawToken = `ags_${crypto.randomBytes(32).toString('base64url')}`;
    const tokenHash = sha256Hex(rawToken);
    const expiresAtMs = Date.now() + this.getSessionTtlHours() * 3600 * 1000;

    this.sessions.set(tokenHash, {
      tokenHash,
      userId: user.id,
      expiresAtMs,
    });

    return {
      token: rawToken,
      expiresAt: new Date(expiresAtMs).toISOString(),
      user: toPublicUser(user),
    };
  }

  private pruneExpiredSessions(): void {
    const now = Date.now();
    for (const [hash, session] of this.sessions.entries()) {
      if (session.expiresAtMs <= now) {
        this.sessions.delete(hash);
      }
    }
  }

  public verifySession(rawToken: string): AuthUser | null {
    if (!rawToken || !rawToken.startsWith('ags_')) return null;
    const tokenHash = sha256Hex(rawToken);
    const session = this.sessions.get(tokenHash);
    if (!session) return null;
    if (session.expiresAtMs <= Date.now()) {
      this.sessions.delete(tokenHash);
      return null;
    }
    const user = this.usersById.get(session.userId);
    return user ? toPublicUser(user) : null;
  }

  public revokeSession(rawToken: string): boolean {
    if (!rawToken) return false;
    const tokenHash = sha256Hex(rawToken);
    return this.sessions.delete(tokenHash);
  }

  // --- API Keys Management ---

  public async listApiKeys(): Promise<ApiKeyRecord[]> {
    await this.ensureReady();
    return Array.from(this.apiKeysById.values())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toPublicApiKey);
  }

  public async createApiKey(params: {
    name: string;
    rateLimitPerMinute: number;
    expiresInDays?: number | null;
  }): Promise<CreatedApiKeyResponse> {
    await this.ensureReady();
    const randomPart = crypto.randomBytes(24).toString('base64url');
    const secret = `agk_live_${randomPart}`;
    const keyPrefix = `${secret.slice(0, 15)}...`;
    const keyHash = sha256Hex(secret);
    const createdAt = new Date().toISOString();
    const expiresAt =
      params.expiresInDays && params.expiresInDays > 0
        ? new Date(Date.now() + params.expiresInDays * 24 * 3600 * 1000).toISOString()
        : null;

    const record: StoredApiKey = {
      id: `key_${crypto.randomBytes(8).toString('hex')}`,
      name: params.name.trim(),
      keyPrefix,
      keyHash,
      rateLimitPerMinute: params.rateLimitPerMinute,
      status: 'active',
      requestCount: 0,
      lastUsedAt: null,
      expiresAt,
      createdAt,
    };

    if (this.pgPool) {
      await this.pgPool.query(
        `INSERT INTO api_keys (id, name, key_prefix, key_hash, rate_limit_per_minute, status, request_count, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8)`,
        [
          record.id,
          record.name,
          record.keyPrefix,
          record.keyHash,
          record.rateLimitPerMinute,
          record.status,
          record.expiresAt,
          record.createdAt,
        ]
      );
    }

    this.apiKeysById.set(record.id, record);
    return { key: toPublicApiKey(record), secret };
  }

  public async updateApiKey(
    id: string,
    patch: { status?: 'active' | 'revoked'; rateLimitPerMinute?: number; name?: string }
  ): Promise<ApiKeyRecord | null> {
    await this.ensureReady();
    const record = this.apiKeysById.get(id);
    if (!record) return null;

    if (patch.status) record.status = patch.status;
    if (patch.rateLimitPerMinute !== undefined) record.rateLimitPerMinute = patch.rateLimitPerMinute;
    if (patch.name !== undefined && patch.name.trim()) record.name = patch.name.trim();

    if (this.pgPool) {
      await this.pgPool.query(
        `UPDATE api_keys SET name = $1, status = $2, rate_limit_per_minute = $3 WHERE id = $4`,
        [record.name, record.status, record.rateLimitPerMinute, record.id]
      );
    }

    return toPublicApiKey(record);
  }

  public async deleteApiKey(id: string): Promise<boolean> {
    await this.ensureReady();
    const existed = this.apiKeysById.delete(id);
    this.rateLimits.delete(id);
    if (existed && this.pgPool) {
      await this.pgPool.query(`DELETE FROM api_keys WHERE id = $1`, [id]);
    }
    return existed;
  }

  public authenticateApiKey(rawKey: string): {
    key: ApiKeyRecord | null;
    reason?: 'invalid' | 'revoked' | 'expired';
    rateLimit?: RateLimitResult;
  } {
    if (!rawKey || !rawKey.startsWith('agk_')) {
      return { key: null, reason: 'invalid' };
    }
    const candidateHash = sha256Hex(rawKey);
    let matched: StoredApiKey | null = null;
    for (const record of this.apiKeysById.values()) {
      if (timingSafeHexEqual(record.keyHash, candidateHash)) {
        matched = record;
        break;
      }
    }
    if (!matched) {
      return { key: null, reason: 'invalid' };
    }
    if (matched.status !== 'active') {
      return { key: null, reason: 'revoked' };
    }
    if (matched.expiresAt && new Date(matched.expiresAt).getTime() <= Date.now()) {
      return { key: null, reason: 'expired' };
    }

    const rateLimit = this.consumeRateLimit(matched.id, matched.rateLimitPerMinute);
    if (rateLimit.allowed) {
      matched.requestCount += 1;
      matched.lastUsedAt = new Date().toISOString();
      if (this.pgPool) {
        void this.pgPool
          .query(`UPDATE api_keys SET request_count = request_count + 1, last_used_at = $1 WHERE id = $2`, [
            matched.lastUsedAt,
            matched.id,
          ])
          .catch(() => {});
      }
    }

    return { key: toPublicApiKey(matched), rateLimit };
  }

  private consumeRateLimit(keyId: string, limitPerMinute: number): RateLimitResult {
    const windowMs = 60_000;
    const now = Date.now();
    let bucket = this.rateLimits.get(keyId);
    if (!bucket || now - bucket.windowStartMs >= windowMs) {
      bucket = { windowStartMs: now, count: 0 };
      this.rateLimits.set(keyId, bucket);
    }

    const resetUnixSeconds = Math.ceil((bucket.windowStartMs + windowMs) / 1000);
    if (bucket.count >= limitPerMinute) {
      return {
        allowed: false,
        limit: limitPerMinute,
        remaining: 0,
        resetUnixSeconds,
      };
    }

    bucket.count += 1;
    return {
      allowed: true,
      limit: limitPerMinute,
      remaining: Math.max(0, limitPerMinute - bucket.count),
      resetUnixSeconds,
    };
  }

  public resetForTests(): void {
    this.usersByEmail.clear();
    this.usersById.clear();
    this.sessions.clear();
    this.apiKeysById.clear();
    this.rateLimits.clear();
    this.initialized = true;
    this.initPromise = null;
    this.seedFromEnvSync();
  }
}

export const authService = new AuthService();
