import { createClient, type Client } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

export type DbMode = "turso" | "local-libsql";

let clientInstance: Client | null = null;
let initializedPromise: Promise<void> | null = null;
let currentMode: DbMode = "local-libsql";
let lastTursoError: string | null = null;

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function isTursoConfigured(): boolean {
  const url = cleanEnvValue(process.env.TURSO_DATABASE_URL);
  return Boolean(url && !url.startsWith("file:") && !url.includes("MY_"));
}

export function getDbMode(): DbMode {
  return currentMode;
}

export function getTursoError(): string | null {
  return lastTursoError;
}

export function isServerlessReadOnly(): boolean {
  return process.env.VERCEL === "1" || process.env.VERCEL === "true";
}

function createLocalClient(): Client {
  const customPath = process.env.LOCAL_DB_PATH?.trim();
  if (customPath) {
    fs.mkdirSync(path.dirname(path.resolve(customPath)), { recursive: true });
    currentMode = "local-libsql";
    return createClient({ url: `file:${path.resolve(customPath)}` });
  }
  const dataDir = path.resolve(process.cwd(), "data");
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "intranet-guacolda.db");
  currentMode = "local-libsql";
  return createClient({ url: `file:${dbPath}` });
}

export function sanitizeDbError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/TURSO_MISSING_ON_VERCEL/i.test(msg)) {
    return "Falta configurar TURSO_DATABASE_URL y TURSO_AUTH_TOKEN en las variables de entorno de Vercel.";
  }
  if (/401|403|unauthorized|forbidden|jwt|token/i.test(msg)) {
    return "Credenciales de Turso rechazadas. Revisa TURSO_AUTH_TOKEN.";
  }
  if (/url|scheme|invalid|malformed/i.test(msg)) {
    return "Formato de TURSO_DATABASE_URL inválido (usa libsql:// o https://).";
  }
  return "No se pudo conectar a Turso en este momento. Revisa URL y token.";
}

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('administrador', 'inspector_general', 'inspector_piso', 'coordinador_convivencia', 'profesor_jefe', 'docente')),
    linked_teacher_id TEXT,
    assigned_course_ids_json TEXT,
    password_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS school_state (
    id TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  );

  CREATE TABLE IF NOT EXISTS daily_attendance (
    course_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    date_iso TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('P', 'A')),
    recorded_by_user_id TEXT NOT NULL,
    recorded_by_name TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (course_id, student_id, date_iso)
  );

  CREATE TABLE IF NOT EXISTS individual_support_actions (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL,
    course_id TEXT NOT NULL,
    author_user_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_role TEXT NOT NULL,
    action_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    trigger_reason TEXT NOT NULL,
    scheduled_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pendiente', 'realizada')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS personal_notes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL CHECK (color IN ('ivory', 'amber', 'sky', 'sage', 'lavender', 'crimson')),
    due_date TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS academic_calendar_settings (
    academic_year INTEGER PRIMARY KEY,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  );

  CREATE TABLE IF NOT EXISTS academic_calendar_events (
    id TEXT PRIMARY KEY,
    academic_year INTEGER NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('sin_clases', 'cambio_actividades', 'hito', 'reunion')),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    notify_all INTEGER NOT NULL DEFAULT 1,
    created_by_user_id TEXT NOT NULL,
    created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('evaluaciones', 'cambio_actividades', 'reunion', 'calendario', 'general')),
    template_key TEXT,
    audience_type TEXT NOT NULL CHECK (audience_type IN ('all', 'roles', 'users')),
    target_roles_json TEXT,
    target_user_ids_json TEXT,
    scheduled_for TEXT NOT NULL,
    dispatched INTEGER NOT NULL DEFAULT 0,
    dispatched_at TEXT,
    created_by_user_id TEXT NOT NULL,
    created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notification_reads (
    notification_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    read_at TEXT NOT NULL,
    PRIMARY KEY (notification_id, user_id),
    FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS push_reminder_log (
    dedup_key TEXT PRIMARY KEY,
    sent_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_daily_attendance_course_date ON daily_attendance(course_id, date_iso);
  CREATE INDEX IF NOT EXISTS idx_daily_attendance_student ON daily_attendance(student_id);
  CREATE INDEX IF NOT EXISTS idx_support_course ON individual_support_actions(course_id);
  CREATE INDEX IF NOT EXISTS idx_support_student ON individual_support_actions(student_id);
  CREATE INDEX IF NOT EXISTS idx_support_status_date ON individual_support_actions(status, scheduled_date);
  CREATE INDEX IF NOT EXISTS idx_personal_notes_user ON personal_notes(user_id, pinned, due_date);
  CREATE INDEX IF NOT EXISTS idx_calendar_events_year_date ON academic_calendar_events(academic_year, start_date);
  CREATE INDEX IF NOT EXISTS idx_notifications_dispatch ON notifications(dispatched, scheduled_for);
  CREATE INDEX IF NOT EXISTS idx_notification_reads_user ON notification_reads(user_id);
  CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);
`;

async function migrateUsersTableIfNeeded(db: Client): Promise<void> {
  const meta = await db.execute({
    sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users' LIMIT 1",
    args: [],
  });
  const createSql = String(meta.rows[0]?.sql ?? "");
  const hasNewRoles = createSql.includes("inspector_piso") && createSql.includes("coordinador_convivencia");
  const hasAssignedCoursesCol = createSql.includes("assigned_course_ids_json");
  if (hasNewRoles && hasAssignedCoursesCol) {
    return;
  }

  const existingUsers = await db.execute({
    sql: `SELECT id, email, name, role, linked_teacher_id, password_hash, active, created_at, updated_at FROM users`,
    args: [],
  });
  const existingSessions = await db.execute({
    sql: `SELECT token_hash, user_id, expires_at, created_at FROM sessions`,
    args: [],
  });

  const hasAssignedInRows = hasAssignedCoursesCol
    ? await db.execute({
        sql: `SELECT id, assigned_course_ids_json FROM users`,
        args: [],
      })
    : null;
  const assignedMap = new Map<string, string | null>();
  if (hasAssignedInRows) {
    for (const r of hasAssignedInRows.rows) {
      assignedMap.set(
        String(r.id),
        r.assigned_course_ids_json ? String(r.assigned_course_ids_json) : null
      );
    }
  }

  const stmts: Array<{ sql: string; args?: Array<string | number | null> }> = [
    { sql: "DROP TABLE IF EXISTS sessions" },
    { sql: "DROP TABLE IF EXISTS users" },
    {
      sql: `
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('administrador', 'inspector_general', 'inspector_piso', 'coordinador_convivencia', 'profesor_jefe', 'docente')),
          linked_teacher_id TEXT,
          assigned_course_ids_json TEXT,
          password_hash TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `,
    },
    {
      sql: `
        CREATE TABLE sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
      `,
    },
  ];

  for (const row of existingUsers.rows) {
    const uid = String(row.id);
    stmts.push({
      sql: `
        INSERT INTO users (id, email, name, role, linked_teacher_id, assigned_course_ids_json, password_hash, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        uid,
        String(row.email),
        String(row.name),
        String(row.role),
        row.linked_teacher_id ? String(row.linked_teacher_id) : null,
        assignedMap.get(uid) ?? null,
        String(row.password_hash),
        Number(row.active ?? 1),
        String(row.created_at),
        String(row.updated_at),
      ],
    });
  }

  for (const s of existingSessions.rows) {
    stmts.push({
      sql: `
        INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
        VALUES (?, ?, ?, ?)
      `,
      args: [
        String(s.token_hash),
        String(s.user_id),
        String(s.expires_at),
        String(s.created_at),
      ],
    });
  }

  stmts.push({ sql: "CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)" });
  stmts.push({ sql: "CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)" });
  stmts.push({ sql: "CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)" });

  await db.batch(stmts, "write");
}

export function getDb(): Client {
  if (clientInstance) return clientInstance;

  const envUrl = cleanEnvValue(process.env.TURSO_DATABASE_URL);
  const envToken = cleanEnvValue(process.env.TURSO_AUTH_TOKEN);

  if (envUrl && !envUrl.includes("MY_")) {
    if (envUrl.startsWith("file:")) {
      if (isServerlessReadOnly()) {
        throw new Error("TURSO_MISSING_ON_VERCEL");
      }
      const rawPath = envUrl.slice("file:".length);
      const dir = path.dirname(path.resolve(rawPath));
      fs.mkdirSync(dir, { recursive: true });
      currentMode = "local-libsql";
      clientInstance = createClient({ url: envUrl });
    } else {
      // Prefer https:// for libSQL HTTP compatibility inside serverless/sandboxed containers
      const normalizedUrl = envUrl;
      currentMode = "turso";
      clientInstance = createClient({
        url: normalizedUrl,
        authToken: envToken || undefined,
      });
    }
  } else {
    if (isServerlessReadOnly()) {
      throw new Error("TURSO_MISSING_ON_VERCEL");
    }
    clientInstance = createLocalClient();
  }

  return clientInstance;
}

export async function ensureDbSchema(): Promise<Client> {
  if (!initializedPromise) {
    initializedPromise = (async () => {
      const candidate = getDb();
      try {
        await candidate.executeMultiple(SCHEMA_SQL);
        await migrateUsersTableIfNeeded(candidate);
        lastTursoError = null;
      } catch (err) {
        if (currentMode === "turso") {
          const safeMsg = sanitizeDbError(err);
          lastTursoError = safeMsg;
          if (isServerlessReadOnly()) {
            // Never silently write ephemeral data to disk on Vercel
            clientInstance = null;
            throw new Error(safeMsg);
          }
          console.error("[DB] Turso unavailable, falling back to local libSQL:", safeMsg);
          // Fallback cleanly to local SQLite/libSQL so the app stays operational locally
          clientInstance = createLocalClient();
          await clientInstance.executeMultiple(SCHEMA_SQL);
          await migrateUsersTableIfNeeded(clientInstance);
        } else {
          throw err;
        }
      }
    })().catch((err) => {
      initializedPromise = null;
      throw err;
    });
  }
  await initializedPromise;
  return clientInstance!;
}

export async function checkDbHealth(): Promise<{
  ok: boolean;
  mode: DbMode;
  tursoConfigured: boolean;
  tursoError: string | null;
}> {
  try {
    const db = await ensureDbSchema();
    await db.execute("SELECT 1 AS ok");
    return {
      ok: true,
      mode: currentMode,
      tursoConfigured: isTursoConfigured(),
      tursoError: lastTursoError,
    };
  } catch (err) {
    return {
      ok: false,
      mode: currentMode,
      tursoConfigured: isTursoConfigured(),
      tursoError: sanitizeDbError(err),
    };
  }
}

interface CachedSchoolStateRow {
  payloadJson: string;
  parsed: unknown;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
  cachedAt: number;
}

const SCHOOL_STATE_CACHE_TTL_MS = 15_000;
let schoolStateCache: CachedSchoolStateRow | null = null;

export function clearSchoolStateCache(): void {
  schoolStateCache = null;
}

export async function readSchoolStateRow(options?: {
  bypassCache?: boolean;
}): Promise<{
  payloadJson: string;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
} | null> {
  if (
    !options?.bypassCache &&
    schoolStateCache &&
    Date.now() - schoolStateCache.cachedAt < SCHOOL_STATE_CACHE_TTL_MS
  ) {
    return {
      payloadJson: schoolStateCache.payloadJson,
      version: schoolStateCache.version,
      updatedAt: schoolStateCache.updatedAt,
      updatedBy: schoolStateCache.updatedBy,
    };
  }

  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: "SELECT payload_json, version, updated_at, updated_by FROM school_state WHERE id = ? LIMIT 1",
    args: ["primary"],
  });
  const row = res.rows[0];
  if (!row) {
    schoolStateCache = null;
    return null;
  }

  const payloadJson = String(row.payload_json);
  const version = Number(row.version ?? 1);
  const updatedAt = String(row.updated_at);
  const updatedBy = row.updated_by ? String(row.updated_by) : null;

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(payloadJson);
  } catch {
    parsed = null;
  }

  schoolStateCache = {
    payloadJson,
    parsed,
    version,
    updatedAt,
    updatedBy,
    cachedAt: Date.now(),
  };

  return { payloadJson, version, updatedAt, updatedBy };
}

export async function readSchoolStateParsed<T = unknown>(options?: {
  bypassCache?: boolean;
}): Promise<{
  data: T;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
} | null> {
  if (
    !options?.bypassCache &&
    schoolStateCache &&
    schoolStateCache.parsed !== null &&
    Date.now() - schoolStateCache.cachedAt < SCHOOL_STATE_CACHE_TTL_MS
  ) {
    return {
      data: schoolStateCache.parsed as T,
      version: schoolStateCache.version,
      updatedAt: schoolStateCache.updatedAt,
      updatedBy: schoolStateCache.updatedBy,
    };
  }

  const row = await readSchoolStateRow(options);
  if (!row || !schoolStateCache || schoolStateCache.parsed === null) {
    return null;
  }
  return {
    data: schoolStateCache.parsed as T,
    version: schoolStateCache.version,
    updatedAt: schoolStateCache.updatedAt,
    updatedBy: schoolStateCache.updatedBy,
  };
}

export async function getSchoolStateVersion(): Promise<number> {
  if (
    schoolStateCache &&
    Date.now() - schoolStateCache.cachedAt < SCHOOL_STATE_CACHE_TTL_MS
  ) {
    return schoolStateCache.version;
  }
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: "SELECT version FROM school_state WHERE id = ? LIMIT 1",
    args: ["primary"],
  });
  return res.rows[0] ? Number(res.rows[0].version ?? 0) : 0;
}

export async function writeSchoolStateRow(
  payloadJson: string,
  updatedBy: string | null,
  parsedObj?: unknown
): Promise<{ version: number; updatedAt: string }> {
  const db = await ensureDbSchema();
  const now = new Date().toISOString();

  const res = await db.execute({
    sql: `
      INSERT INTO school_state (id, payload_json, version, updated_at, updated_by)
      VALUES (?, ?, 1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        payload_json = excluded.payload_json,
        version = school_state.version + 1,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
      RETURNING version, updated_at
    `,
    args: ["primary", payloadJson, now, updatedBy],
  });

  const version = Number(res.rows[0]?.version ?? 1);
  const updatedAt = String(res.rows[0]?.updated_at ?? now);

  let parsed = parsedObj;
  if (parsed === undefined) {
    try {
      parsed = JSON.parse(payloadJson);
    } catch {
      parsed = null;
    }
  }

  schoolStateCache = {
    payloadJson,
    parsed: parsed ?? null,
    version,
    updatedAt,
    updatedBy,
    cachedAt: Date.now(),
  };

  return { version, updatedAt };
}
