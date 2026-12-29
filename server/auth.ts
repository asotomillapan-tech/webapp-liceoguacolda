import crypto from "node:crypto";
import { promisify } from "node:util";
import type express from "express";
import { ensureDbSchema } from "./db.ts";

const scryptAsync = promisify(crypto.scrypt);

export type AccountRole =
  | "administrador"
  | "inspector_general"
  | "inspector_piso"
  | "coordinador_convivencia"
  | "profesor_jefe"
  | "docente";

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: AccountRole;
  linkedTeacherId: string | null;
  assignedCourseIds: string[] | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  user: PublicUser;
  tokenHash: string;
}

const VALID_ROLES = new Set<AccountRole>([
  "administrador",
  "inspector_general",
  "inspector_piso",
  "coordinador_convivencia",
  "profesor_jefe",
  "docente",
]);

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours standard session
const REMEMBER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days persistent session
export const REMEMBER_COOKIE_NAME = "guacolda_session";
export const REMEMBER_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

// In-memory login attempt limiter (per IP) to deter brute-force guesses
const failedLoginBuckets = new Map<string, { count: number; resetAt: number }>();
const MAX_FAILED_ATTEMPTS = 10;
const FAILED_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_BUCKETS = 5000;

function normalizeRequestHost(rawHost: string, protocol: string): string | null {
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed) return null;
  try {
    return new URL(`${protocol}//${trimmed}`).host.toLowerCase();
  } catch {
    return null;
  }
}

export function isSameOriginRequest(req: {
  headers: Record<string, string | string[] | undefined>;
}): boolean {
  const originHeader = req.headers.origin;
  const rawOrigin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  // Non-browser clients (curl, server tests, native requests) do not send Origin
  if (!rawOrigin || typeof rawOrigin !== "string") {
    return true;
  }
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(rawOrigin);
  } catch {
    return false;
  }
  if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") {
    return false;
  }
  const fwdHost = req.headers["x-forwarded-host"];
  const rawFwdHost = Array.isArray(fwdHost) ? fwdHost[0] : fwdHost;
  const hostHeader = req.headers.host;
  const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  const candidateHost = (rawFwdHost?.split(",")[0]?.trim() || rawHost?.trim() || "");
  const normalizedTarget = normalizeRequestHost(
    candidateHost,
    parsedOrigin.protocol
  );
  if (!normalizedTarget) return false;
  return parsedOrigin.host.toLowerCase() === normalizedTarget;
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 5 || email.length > 160) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function validateRole(raw: unknown): AccountRole | null {
  if (typeof raw !== "string") return null;
  return VALID_ROLES.has(raw as AccountRole) ? (raw as AccountRole) : null;
}

export function normalizeAssignedCourseIds(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) return null;
  if (!Array.isArray(raw)) return null;
  const cleaned = Array.from(
    new Set(
      raw
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && item.length <= 80)
    )
  );
  return cleaned.length > 0 ? cleaned : null;
}

function parseAssignedCourseIds(raw: unknown): string[] | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    return normalizeAssignedCourseIds(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = (await scryptAsync(password, salt, 64)) as Buffer;
    const expected = Buffer.from(keyHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function rowToPublicUser(row: Record<string, unknown>): PublicUser {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: validateRole(row.role) ?? "docente",
    linkedTeacherId: row.linked_teacher_id ? String(row.linked_teacher_id) : null,
    assignedCourseIds: parseAssignedCourseIds(row.assigned_course_ids_json),
    active: Number(row.active) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getEnvAdminConfig(): {
  email: string | null;
  password: string | null;
} {
  const email = normalizeEmail(process.env.ADMIN_EMAIL);
  const password =
    typeof process.env.ADMIN_PASSWORD === "string" &&
    process.env.ADMIN_PASSWORD.length >= 6
      ? process.env.ADMIN_PASSWORD
      : null;
  return { email, password };
}

export async function syncEnvAdminAccount(): Promise<void> {
  const { email, password } = getEnvAdminConfig();
  if (!email || !password) return;

  const db = await ensureDbSchema();
  const existing = await db.execute({
    sql: "SELECT id, password_hash, role, active FROM users WHERE email = ? LIMIT 1",
    args: [email],
  });
  const now = new Date().toISOString();

  if (existing.rows.length === 0) {
    const pwHash = await hashPassword(password);
    await db.execute({
      sql: `
        INSERT INTO users (id, email, name, role, linked_teacher_id, assigned_course_ids_json, password_hash, active, created_at, updated_at)
        VALUES (?, ?, ?, 'administrador', NULL, NULL, ?, 1, ?, ?)
      `,
      args: [
        `usr-admin-${crypto.randomUUID()}`,
        email,
        "Coordinación Técnico Pedagógica",
        pwHash,
        now,
        now,
      ],
    });
    return;
  }

  const row = existing.rows[0];
  const matches = await verifyPassword(password, String(row.password_hash));
  if (
    !matches ||
    String(row.role) !== "administrador" ||
    Number(row.active) !== 1
  ) {
    const pwHash = matches
      ? String(row.password_hash)
      : await hashPassword(password);
    await db.execute({
      sql: `
        UPDATE users
        SET password_hash = ?, role = 'administrador', active = 1, updated_at = ?
        WHERE id = ?
      `,
      args: [pwHash, now, String(row.id)],
    });
  }
}

export async function countAdminUsers(): Promise<number> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: "SELECT COUNT(*) AS cnt FROM users WHERE role = 'administrador' AND active = 1",
    args: [],
  });
  return Number(res.rows[0]?.cnt ?? 0);
}

export async function getAuthStatus(): Promise<{
  needsAdminSetup: boolean;
  envAdminConfigured: boolean;
}> {
  await syncEnvAdminAccount();
  const envCfg = getEnvAdminConfig();
  const adminCount = await countAdminUsers();
  return {
    needsAdminSetup: !envCfg.password && adminCount === 0,
    envAdminConfigured: Boolean(envCfg.email && envCfg.password),
  };
}

export async function createSessionForUser(
  userId: string,
  options?: { rememberMe?: boolean }
): Promise<{
  token: string;
  expiresAt: string;
}> {
  const db = await ensureDbSchema();
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const ttlMs = options?.rememberMe ? REMEMBER_SESSION_TTL_MS : SESSION_TTL_MS;
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();

  // Opportunistic expired session cleanup
  await db.execute({
    sql: "DELETE FROM sessions WHERE expires_at < ?",
    args: [now.toISOString()],
  });

  await db.execute({
    sql: `
      INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
      VALUES (?, ?, ?, ?)
    `,
    args: [tokenHash, userId, expiresAt, now.toISOString()],
  });

  return { token: rawToken, expiresAt };
}

export async function revokeSession(tokenHash: string): Promise<void> {
  const db = await ensureDbSchema();
  await db.execute({
    sql: "DELETE FROM sessions WHERE token_hash = ?",
    args: [tokenHash],
  });
}

function isSecureRequest(req: express.Request): boolean {
  if (req.secure) return true;
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string") {
    return proto.split(",")[0].trim().toLowerCase() === "https";
  }
  return false;
}

export function setRememberSessionCookie(
  req: express.Request,
  res: express.Response,
  rawToken: string
): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${REMEMBER_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${REMEMBER_COOKIE_MAX_AGE_SECONDS}`,
  ];
  if (secure) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearRememberSessionCookie(
  req: express.Request,
  res: express.Response
): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${REMEMBER_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
  ];
  if (secure) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function extractRememberCookieToken(req: {
  headers: { cookie?: string };
}): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader || typeof cookieHeader !== "string") return null;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx < 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key !== REMEMBER_COOKIE_NAME) continue;
    try {
      const val = decodeURIComponent(pair.slice(eqIdx + 1).trim());
      return val.length >= 16 ? val : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  if (!header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token.length >= 16 ? token : null;
}

export async function authenticateToken(
  rawToken: string
): Promise<AuthSession | null> {
  const token = rawToken.trim();
  if (token.length < 16) return null;

  const db = await ensureDbSchema();
  const tokenHash = hashToken(token);
  const res = await db.execute({
    sql: `
      SELECT u.id, u.email, u.name, u.role, u.linked_teacher_id, u.assigned_course_ids_json, u.active, u.created_at, u.updated_at, s.expires_at
      FROM sessions s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
      LIMIT 1
    `,
    args: [tokenHash],
  });
  const row = res.rows[0];
  if (!row) return null;

  if (Number(row.active) !== 1) return null;
  if (Date.parse(String(row.expires_at)) <= Date.now()) {
    await revokeSession(tokenHash);
    return null;
  }

  return {
    user: rowToPublicUser(row as unknown as Record<string, unknown>),
    tokenHash,
  };
}

export async function authenticateRequest(
  req: express.Request
): Promise<AuthSession | null> {
  const rawToken = extractBearerToken(req);
  if (!rawToken) return null;
  return authenticateToken(rawToken);
}

export function checkLoginRateLimit(ipKey: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const entry = failedLoginBuckets.get(ipKey);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (entry.count >= MAX_FAILED_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordLoginFailure(ipKey: string): void {
  const now = Date.now();
  if (failedLoginBuckets.size >= MAX_LOGIN_BUCKETS) {
    for (const [key, bucket] of failedLoginBuckets) {
      if (bucket.resetAt <= now) {
        failedLoginBuckets.delete(key);
      }
    }
    if (failedLoginBuckets.size >= MAX_LOGIN_BUCKETS) {
      const oldestKey = failedLoginBuckets.keys().next().value;
      if (oldestKey !== undefined) {
        failedLoginBuckets.delete(oldestKey);
      }
    }
  }
  const entry = failedLoginBuckets.get(ipKey);
  if (!entry || entry.resetAt <= now) {
    failedLoginBuckets.set(ipKey, { count: 1, resetAt: now + FAILED_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailures(ipKey: string): void {
  failedLoginBuckets.delete(ipKey);
}

export async function listUsers(): Promise<PublicUser[]> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: `
      SELECT id, email, name, role, linked_teacher_id, assigned_course_ids_json, active, created_at, updated_at
      FROM users
      ORDER BY
        CASE role
          WHEN 'administrador' THEN 0
          WHEN 'inspector_general' THEN 1
          WHEN 'inspector_piso' THEN 2
          WHEN 'coordinador_convivencia' THEN 3
          WHEN 'profesor_jefe' THEN 4
          ELSE 5
        END,
        name COLLATE NOCASE ASC
    `,
    args: [],
  });
  return res.rows.map((r) => rowToPublicUser(r as unknown as Record<string, unknown>));
}

export async function findUserByEmailWithHash(email: string): Promise<{
  user: PublicUser;
  passwordHash: string;
} | null> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: `
      SELECT id, email, name, role, linked_teacher_id, assigned_course_ids_json, password_hash, active, created_at, updated_at
      FROM users
      WHERE email = ?
      LIMIT 1
    `,
    args: [email],
  });
  const row = res.rows[0];
  if (!row) return null;
  return {
    user: rowToPublicUser(row as unknown as Record<string, unknown>),
    passwordHash: String(row.password_hash),
  };
}

export async function createUserAccount(input: {
  email: string;
  name: string;
  role: AccountRole;
  linkedTeacherId: string | null;
  assignedCourseIds?: string[] | null;
  password: string;
}): Promise<PublicUser> {
  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  const id = `usr-${crypto.randomUUID()}`;
  const pwHash = await hashPassword(input.password);
  const assignedCourseIds =
    input.role === "inspector_piso"
      ? normalizeAssignedCourseIds(input.assignedCourseIds)
      : null;

  await db.execute({
    sql: `
      INSERT INTO users (id, email, name, role, linked_teacher_id, assigned_course_ids_json, password_hash, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `,
    args: [
      id,
      input.email,
      input.name.trim(),
      input.role,
      input.role === "docente" || input.role === "profesor_jefe"
        ? input.linkedTeacherId || null
        : null,
      assignedCourseIds ? JSON.stringify(assignedCourseIds) : null,
      pwHash,
      now,
      now,
    ],
  });

  return {
    id,
    email: input.email,
    name: input.name.trim(),
    role: input.role,
    linkedTeacherId:
      input.role === "docente" || input.role === "profesor_jefe"
        ? input.linkedTeacherId || null
        : null,
    assignedCourseIds,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateUserAccount(
  userId: string,
  patch: {
    name?: string;
    role?: AccountRole;
    linkedTeacherId?: string | null;
    assignedCourseIds?: string[] | null;
    active?: boolean;
    password?: string;
  }
): Promise<PublicUser | null> {
  const db = await ensureDbSchema();
  const existing = await db.execute({
    sql: `
      SELECT id, email, name, role, linked_teacher_id, assigned_course_ids_json, active, created_at, updated_at
      FROM users
      WHERE id = ?
      LIMIT 1
    `,
    args: [userId],
  });
  const row = existing.rows[0];
  if (!row) return null;

  const now = new Date().toISOString();
  const nextName = patch.name !== undefined ? patch.name.trim() : String(row.name);
  const nextRole = patch.role ?? validateRole(row.role) ?? "docente";
  const nextLinkedTeacherId =
    nextRole === "docente" || nextRole === "profesor_jefe"
      ? patch.linkedTeacherId !== undefined
        ? patch.linkedTeacherId || null
        : row.linked_teacher_id
          ? String(row.linked_teacher_id)
          : null
      : null;
  const nextAssignedCourseIds =
    nextRole === "inspector_piso"
      ? patch.assignedCourseIds !== undefined
        ? normalizeAssignedCourseIds(patch.assignedCourseIds)
        : parseAssignedCourseIds(row.assigned_course_ids_json)
      : null;
  const nextActive =
    patch.active !== undefined ? (patch.active ? 1 : 0) : Number(row.active);

  if (patch.password !== undefined) {
    const pwHash = await hashPassword(patch.password);
    await db.execute({
      sql: `
        UPDATE users
        SET name = ?, role = ?, linked_teacher_id = ?, assigned_course_ids_json = ?, active = ?, password_hash = ?, updated_at = ?
        WHERE id = ?
      `,
      args: [
        nextName,
        nextRole,
        nextLinkedTeacherId,
        nextAssignedCourseIds ? JSON.stringify(nextAssignedCourseIds) : null,
        nextActive,
        pwHash,
        now,
        userId,
      ],
    });
    // Revoke existing sessions when password changes
    await db.execute({ sql: "DELETE FROM sessions WHERE user_id = ?", args: [userId] });
  } else {
    await db.execute({
      sql: `
        UPDATE users
        SET name = ?, role = ?, linked_teacher_id = ?, assigned_course_ids_json = ?, active = ?, updated_at = ?
        WHERE id = ?
      `,
      args: [
        nextName,
        nextRole,
        nextLinkedTeacherId,
        nextAssignedCourseIds ? JSON.stringify(nextAssignedCourseIds) : null,
        nextActive,
        now,
        userId,
      ],
    });
    if (nextActive === 0) {
      await db.execute({ sql: "DELETE FROM sessions WHERE user_id = ?", args: [userId] });
    }
  }

  return {
    id: String(row.id),
    email: String(row.email),
    name: nextName,
    role: nextRole,
    linkedTeacherId: nextLinkedTeacherId,
    assignedCourseIds: nextAssignedCourseIds,
    active: nextActive === 1,
    createdAt: String(row.created_at),
    updatedAt: now,
  };
}

export async function deleteUserAccount(userId: string): Promise<boolean> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: "DELETE FROM users WHERE id = ?",
    args: [userId],
  });
  if (Number(res.rowsAffected ?? 0) === 0) {
    return false;
  }
  await Promise.all([
    db.execute({ sql: "DELETE FROM sessions WHERE user_id = ?", args: [userId] }),
    db.execute({
      sql: "DELETE FROM push_subscriptions WHERE user_id = ?",
      args: [userId],
    }),
    db.execute({
      sql: "DELETE FROM personal_notes WHERE user_id = ?",
      args: [userId],
    }),
    db.execute({
      sql: "DELETE FROM notification_reads WHERE user_id = ?",
      args: [userId],
    }),
  ]);
  return true;
}
