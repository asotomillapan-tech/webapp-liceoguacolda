import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "guacolda-att-test-"));
const dbPath = path.join(tmpDir, "legacy.db");

// Pre-seed legacy 3-role users schema BEFORE importing server/db.ts
const legacyClient = createClient({ url: `file:${dbPath}` });

process.env.TURSO_DATABASE_URL = `file:${dbPath}`;
delete process.env.TURSO_AUTH_TOKEN;

describe("server migration and attendance validation", () => {
  before(async () => {
    await legacyClient.execute(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('administrador', 'profesor_jefe', 'docente')),
        linked_teacher_id TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    await legacyClient.execute(`
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    await legacyClient.execute({
      sql: `INSERT INTO users (id, email, name, password_hash, role, linked_teacher_id, active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      args: [
        "u-admin-1",
        "admin@test.cl",
        "Admin Test",
        "scrypt:dummy:dummy",
        "administrador",
        null,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      ],
    });
    await legacyClient.execute({
      sql: `INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
            VALUES (?, ?, ?, ?)`,
      args: [
        "hash-1",
        "u-admin-1",
        "2030-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      ],
    });
  });

  after(() => {
    legacyClient.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("migrates legacy 3-role users table to 6 roles while preserving users and sessions", async () => {
    const { ensureDbSchema, getDb } = await import("./db.ts");
    await ensureDbSchema();

    const db = getDb();
    const preservedUsers = await db.execute("SELECT id, email, role FROM users WHERE id = 'u-admin-1'");
    assert.equal(preservedUsers.rows.length, 1);
    assert.equal(String(preservedUsers.rows[0].email), "admin@test.cl");

    const preservedSessions = await db.execute("SELECT token_hash, user_id FROM sessions WHERE token_hash = 'hash-1'");
    assert.equal(preservedSessions.rows.length, 1);

    // Ensure new inspector_piso role and assigned_course_ids_json column work cleanly
    await db.execute({
      sql: `INSERT INTO users (id, email, name, password_hash, role, linked_teacher_id, assigned_course_ids_json, active, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      args: [
        "u-insp-1",
        "inspector@test.cl",
        "Inspector Piso",
        "scrypt:dummy:dummy",
        "inspector_piso",
        null,
        JSON.stringify(["1A", "2A"]),
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      ],
    });

    const insp = await db.execute("SELECT role, assigned_course_ids_json FROM users WHERE id = 'u-insp-1'");
    assert.equal(String(insp.rows[0].role), "inspector_piso");
    assert.deepEqual(JSON.parse(String(insp.rows[0].assigned_course_ids_json)), ["1A", "2A"]);
  });

  it("validates attendance dates in America/Santiago and rejects non-binary statuses", async () => {
    const { isEditableAttendanceDate, upsertAttendanceBatch, queryAttendanceRecords } = await import(
      "./attendance.ts"
    );

    const fixedToday = {
      todayIso: "2026-04-15",
      currentMonth: "2026-04",
      year: 2026,
      month: 4,
      day: 15,
    };

    assert.equal(isEditableAttendanceDate("2026-04-15", fixedToday).ok, true);
    assert.equal(isEditableAttendanceDate("2026-04-16", fixedToday).ok, false);
    assert.equal(isEditableAttendanceDate("2026-03-31", fixedToday).ok, false);
    assert.equal(isEditableAttendanceDate("2026-04-12", fixedToday).ok, false);

    const inspectorUser = {
      id: "u-insp-1",
      email: "inspector@test.cl",
      name: "Inspector Piso",
      role: "inspector_piso" as const,
      linkedTeacherId: null,
      assignedCourseIds: ["1A", "2A"],
      active: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    // Non-binary statuses must be rejected via DB CHECK constraint
    await assert.rejects(() =>
      upsertAttendanceBatch({
        user: inspectorUser,
        courseId: "1A",
        entries: [{ studentId: "st-1", dateIso: "2026-04-15", status: "T" as "P" }],
      })
    );

    await upsertAttendanceBatch({
      user: inspectorUser,
      courseId: "1A",
      entries: [
        { studentId: "st-1", dateIso: "2026-04-15", status: "P" },
        { studentId: "st-2", dateIso: "2026-04-15", status: "A" },
      ],
    });

    const rows = await queryAttendanceRecords({ allowedCourseIds: ["1A"], month: "2026-04" });
    assert.equal(rows.length, 2);
    assert.equal(rows.find((r) => r.studentId === "st-1")?.status, "P");
    assert.equal(rows.find((r) => r.studentId === "st-2")?.status, "A");
  });
});
