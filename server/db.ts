import { createClient, type Client } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

export type DbMode = "turso" | "local-libsql";

let clientInstance: Client | null = null;
let initializedPromise: Promise<void> | null = null;
let currentMode: DbMode = "local-libsql";
let lastTursoError: string | null = null;

export function isTursoConfigured(): boolean {
  const url = process.env.TURSO_DATABASE_URL?.trim() ?? "";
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
    role TEXT NOT NULL CHECK (role IN ('administrador', 'profesor_jefe', 'docente')),
    linked_teacher_id TEXT,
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

  CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
`;

export function getDb(): Client {
  if (clientInstance) return clientInstance;

  const envUrl = process.env.TURSO_DATABASE_URL?.trim();
  const envToken = process.env.TURSO_AUTH_TOKEN?.trim();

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

export async function readSchoolStateRow(): Promise<{
  payloadJson: string;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
} | null> {
  const db = await ensureDbSchema();
  const res = await db.execute({
    sql: "SELECT payload_json, version, updated_at, updated_by FROM school_state WHERE id = ? LIMIT 1",
    args: ["primary"],
  });
  const row = res.rows[0];
  if (!row) return null;
  return {
    payloadJson: String(row.payload_json),
    version: Number(row.version ?? 1),
    updatedAt: String(row.updated_at),
    updatedBy: row.updated_by ? String(row.updated_by) : null,
  };
}

export async function writeSchoolStateRow(
  payloadJson: string,
  updatedBy: string | null
): Promise<{ version: number; updatedAt: string }> {
  const db = await ensureDbSchema();
  const now = new Date().toISOString();
  const existing = await readSchoolStateRow();
  const nextVersion = existing ? existing.version + 1 : 1;

  await db.execute({
    sql: `
      INSERT INTO school_state (id, payload_json, version, updated_at, updated_by)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        payload_json = excluded.payload_json,
        version = excluded.version,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
    `,
    args: ["primary", payloadJson, nextVersion, now, updatedBy],
  });

  return { version: nextVersion, updatedAt: now };
}
