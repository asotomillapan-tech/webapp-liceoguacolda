import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import WebSocket from "ws";

// Isolate test database BEFORE importing server modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "guacolda-bulk-del-test-"));
process.env.LOCAL_DB_PATH = path.join(tmpDir, "test.db");
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

import type { SchoolData } from "../src/types/schedule.ts";
import { bulkDeleteFromSchoolData } from "../src/utils/bulkCleanup.ts";

let createApiApp: typeof import("./app.ts").createApiApp;
let attachRealtimeServer: typeof import("./realtime.ts").attachRealtimeServer;
let createUserAccount: typeof import("./auth.ts").createUserAccount;
let writeSchoolStateRow: typeof import("./db.ts").writeSchoolStateRow;
let listUsers: typeof import("./auth.ts").listUsers;
let upsertAttendanceBatch: typeof import("./attendance.ts").upsertAttendanceBatch;
let createSupportAction: typeof import("./attendance.ts").createSupportAction;
let queryAttendanceRecords: typeof import("./attendance.ts").queryAttendanceRecords;
let querySupportActions: typeof import("./attendance.ts").querySupportActions;

let httpServer: http.Server;
let wssServer: ReturnType<typeof import("./realtime.ts").attachRealtimeServer>;
let baseUrl = "";
let wsUrl = "";

let adminToken = "";
let docenteUserId = "";
let docenteToken = "";
let inspectorUserId = "";

function buildFixtureSchool(): SchoolData {
  return {
    institutionName: "Liceo Guacolda Test",
    commune: "Chol-Chol",
    academicYear: 2026,
    blocks: [
      {
        id: "b1",
        label: "Bloque 1",
        startTime: "08:00",
        endTime: "09:30",
        kind: "class",
        pedagogicalHours: 2,
        order: 1,
      },
    ],
    courses: [
      { id: "1A", name: "1º Medio A", grade: 1, section: "A", specialty: "plan_general", room: "Sala 101" },
      { id: "2B", name: "2º Medio B", grade: 2, section: "B", specialty: "plan_general", room: "Sala 202" },
    ],
    subjects: [
      { id: "sub-mat", name: "Matemática", code: "MAT", accentColor: "#111318", planTypes: ["plan_general"] },
      { id: "sub-len", name: "Lenguaje", code: "LEN", accentColor: "#A5000E", planTypes: ["plan_general"] },
    ],
    teachers: [
      {
        id: "t1",
        name: "Profe Uno",
        email: "uno@test.cl",
        role: "asignatura",
        systemRole: "profesor_jefe",
        subjectIds: ["sub-mat"],
        courseIds: ["1A", "2B"],
        homeroomCourseId: "1A",
        chronologicalHours: 44,
        maxWeeklyBlocks: 16,
        availability: { lunes: ["b1"], martes: [], miercoles: [], jueves: [], viernes: [] },
      },
      {
        id: "t2",
        name: "Profe PIE",
        email: "pie@test.cl",
        role: "diferencial",
        systemRole: "docente",
        subjectIds: ["sub-mat"],
        courseIds: ["1A"],
        homeroomCourseId: null,
        chronologicalHours: 30,
        maxWeeklyBlocks: 10,
        availability: { lunes: ["b1"], martes: [], miercoles: [], jueves: [], viernes: [] },
      },
      {
        id: "t3",
        name: "Profe Tres",
        email: "tres@test.cl",
        role: "asignatura",
        systemRole: "docente",
        subjectIds: ["sub-len"],
        courseIds: ["2B"],
        homeroomCourseId: null,
        chronologicalHours: 44,
        maxWeeklyBlocks: 16,
        availability: { lunes: ["b1"], martes: [], miercoles: [], jueves: [], viernes: [] },
      },
    ],
    requirements: [
      { courseId: "1A", subjectId: "sub-mat", weeklyHours: 4, preferredTeacherId: "t1", supportTeacherId: "t2" },
      { courseId: "2B", subjectId: "sub-len", weeklyHours: 4, preferredTeacherId: "t3" },
    ],
    entries: [
      { id: "e1", courseId: "1A", day: "lunes", blockId: "b1", subjectId: "sub-mat", teacherId: "t1", supportTeacherId: "t2", room: "Sala 101" },
      { id: "e2", courseId: "2B", day: "lunes", blockId: "b1", subjectId: "sub-len", teacherId: "t3", supportTeacherId: null, room: "Sala 202" },
    ],
    gradebook: {
      students: [
        { id: "s1", courseId: "1A", apellidoPaterno: "Araya", apellidoMaterno: "Díaz", nombres: "Camila" },
        { id: "s2", courseId: "1A", apellidoPaterno: "Bravo", apellidoMaterno: "Soto", nombres: "Diego" },
        { id: "s3", courseId: "2B", apellidoPaterno: "Castro", apellidoMaterno: "Vera", nombres: "Elena" },
      ],
      columns: [
        {
          courseId: "1A",
          subjectId: "sub-mat",
          semesters: {
            1: { count: 4, lockedIndices: [] },
            2: { count: 4, lockedIndices: [] },
          },
        },
        {
          courseId: "2B",
          subjectId: "sub-len",
          semesters: {
            1: { count: 4, lockedIndices: [] },
            2: { count: 4, lockedIndices: [] },
          },
        },
      ],
      grades: [
        { studentId: "s1", courseId: "1A", subjectId: "sub-mat", semester: 1, slotIndex: 0, value: 6.2 },
        { studentId: "s2", courseId: "1A", subjectId: "sub-mat", semester: 1, slotIndex: 0, value: 5.5 },
        { studentId: "s3", courseId: "2B", subjectId: "sub-len", semester: 1, slotIndex: 0, value: 6.0 },
      ],
      subjectOrderByCourse: {
        "1A": ["sub-mat"],
        "2B": ["sub-len"],
      },
    },
  };
}

async function apiReq<T = unknown>(
  urlPath: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

function connectWs(token: string): Promise<{
  ws: WebSocket;
  waitFor: (
    predicate: (evt: Record<string, unknown>) => boolean,
    timeoutMs?: number
  ) => Promise<Record<string, unknown>>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const events: Array<Record<string, unknown>> = [];
    const waiters: Array<{
      predicate: (evt: Record<string, unknown>) => boolean;
      resolve: (evt: Record<string, unknown>) => void;
    }> = [];

    ws.on("message", (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
        events.push(parsed);
        for (let i = waiters.length - 1; i >= 0; i--) {
          if (waiters[i].predicate(parsed)) {
            waiters.splice(i, 1)[0].resolve(parsed);
          }
        }
      } catch {
        // Ignore
      }
    });

    const waitFor = (
      predicate: (evt: Record<string, unknown>) => boolean,
      timeoutMs = 3000
    ) => {
      const existing = events.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise<Record<string, unknown>>((res, rej) => {
        const timer = setTimeout(() => rej(new Error("WS timeout")), timeoutMs);
        waiters.push({
          predicate,
          resolve: (evt) => {
            clearTimeout(timer);
            res(evt);
          },
        });
      });
    };

    ws.on("open", () => {
      ws.send(JSON.stringify({ type: "auth", token }));
      void waitFor((e) => e.type === "auth:ok")
        .then(() => resolve({ ws, waitFor }))
        .catch(reject);
    });
    ws.on("error", reject);
  });
}

describe("Admin Bulk Delete (Teachers, Students, Courses)", () => {
  before(async () => {
    const appMod = await import("./app.ts");
    const rtMod = await import("./realtime.ts");
    const authMod = await import("./auth.ts");
    const dbMod = await import("./db.ts");
    const attMod = await import("./attendance.ts");

    createApiApp = appMod.createApiApp;
    attachRealtimeServer = rtMod.attachRealtimeServer;
    createUserAccount = authMod.createUserAccount;
    listUsers = authMod.listUsers;
    writeSchoolStateRow = dbMod.writeSchoolStateRow;
    upsertAttendanceBatch = attMod.upsertAttendanceBatch;
    createSupportAction = attMod.createSupportAction;
    queryAttendanceRecords = attMod.queryAttendanceRecords;
    querySupportActions = attMod.querySupportActions;

    const app = await createApiApp();
    httpServer = http.createServer(app);
    wssServer = attachRealtimeServer(httpServer);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = httpServer.address();
    assert.ok(addr && typeof addr === "object");
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

    const fixture = buildFixtureSchool();
    await writeSchoolStateRow(JSON.stringify(fixture), "admin@bulk.test", fixture);

    const admin = await createUserAccount({
      email: "admin@bulk.test",
      name: "Admin Bulk",
      password: "Password123!",
      role: "administrador",
      linkedTeacherId: null,
    });
    const doc = await createUserAccount({
      email: "doc@bulk.test",
      name: "Profe Uno",
      password: "Password123!",
      role: "profesor_jefe",
      linkedTeacherId: "t1",
    });
    docenteUserId = doc.id;
    const insp = await createUserAccount({
      email: "insp@bulk.test",
      name: "Inspector Piso",
      password: "Password123!",
      role: "inspector_piso",
      linkedTeacherId: null,
      assignedCourseIds: ["1A", "2B"],
    });
    inspectorUserId = insp.id;

    // Seed attendance & support records across both courses & students
    await upsertAttendanceBatch({
      user: admin,
      courseId: "1A",
      entries: [
        { studentId: "s1", dateIso: "2026-03-04", status: "P" },
        { studentId: "s2", dateIso: "2026-03-04", status: "A" },
      ],
    });
    await upsertAttendanceBatch({
      user: admin,
      courseId: "2B",
      entries: [{ studentId: "s3", dateIso: "2026-03-04", status: "P" }],
    });
    await createSupportAction({
      studentId: "s1",
      courseId: "1A",
      author: admin,
      actionType: "entrevista_estudiante",
      triggerReason: "inasistencia_alta",
      scheduledDate: "2026-03-10",
      status: "pendiente",
      summary: "Test s1",
    });
    await createSupportAction({
      studentId: "s3",
      courseId: "2B",
      author: admin,
      actionType: "entrevista_apoderado",
      triggerReason: "riesgo_repitencia",
      scheduledDate: "2026-03-12",
      status: "pendiente",
      summary: "Test s3",
    });

    adminToken = (
      await apiReq<{ token: string }>("/api/auth/login", {
        method: "POST",
        body: { email: "admin@bulk.test", password: "Password123!" },
      })
    ).data.token;
    docenteToken = (
      await apiReq<{ token: string }>("/api/auth/login", {
        method: "POST",
        body: { email: "doc@bulk.test", password: "Password123!" },
      })
    ).data.token;
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      wssServer.close(() => httpServer.close(() => resolve()));
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("1. pure helper cascades teachers, students, and all courses cleanly", () => {
    const base = buildFixtureSchool();

    const afterTeachers = bulkDeleteFromSchoolData(base, "teachers", ["t2"]);
    assert.equal(afterTeachers.data.teachers.length, 2);
    assert.equal(afterTeachers.data.entries[0].supportTeacherId, null);
    assert.equal(afterTeachers.data.requirements[0].supportTeacherId, undefined);
    assert.equal(afterTeachers.impact.clearedSupportLinksCount, 1);

    const afterStudents = bulkDeleteFromSchoolData(base, "students", ["s1", "s2"]);
    assert.equal(afterStudents.data.gradebook?.students.length, 1);
    assert.equal(afterStudents.data.gradebook?.grades.length, 1);
    assert.equal(afterStudents.impact.removedGradesCount, 2);

    const afterAllCourses = bulkDeleteFromSchoolData(base, "courses", ["1A", "2B"]);
    assert.equal(afterAllCourses.data.courses.length, 0);
    assert.equal(afterAllCourses.data.entries.length, 0);
    assert.equal(afterAllCourses.data.requirements.length, 0);
    assert.equal(afterAllCourses.data.gradebook?.students.length, 0);
    assert.equal(afterAllCourses.data.gradebook?.grades.length, 0);
    assert.equal(afterAllCourses.data.gradebook?.columns.length, 0);
    assert.equal(afterAllCourses.data.teachers[0].homeroomCourseId, null);
    assert.deepEqual(afterAllCourses.data.teachers[0].courseIds, []);
  });

  it("2. rejects unauthenticated, non-admin, and invalid bulk-delete requests", async () => {
    const unauth = await apiReq("/api/admin/bulk-delete", {
      method: "POST",
      body: { entityType: "teachers", ids: ["t1"] },
    });
    assert.equal(unauth.status, 401);

    const forbidden = await apiReq("/api/admin/bulk-delete", {
      method: "POST",
      token: docenteToken,
      body: { entityType: "teachers", ids: ["t1"] },
    });
    assert.equal(forbidden.status, 403);

    const badType = await apiReq("/api/admin/bulk-delete", {
      method: "POST",
      token: adminToken,
      body: { entityType: "users", ids: ["u1"] },
    });
    assert.equal(badType.status, 400);

    const emptyIds = await apiReq("/api/admin/bulk-delete", {
      method: "POST",
      token: adminToken,
      body: { entityType: "students", ids: [] },
    });
    assert.equal(emptyIds.status, 400);
  });

  it("3. bulk-deletes teachers, unlinks user accounts, and broadcasts real-time WS events", async () => {
    const docWs = await connectWs(docenteToken);
    try {
      const res = await apiReq<{
        ok: boolean;
        deletedIds: string[];
        unlinkedAccountsCount: number;
        data: SchoolData;
      }>("/api/admin/bulk-delete", {
        method: "POST",
        token: adminToken,
        body: { entityType: "teachers", ids: ["t1", "t2"] },
      });
      assert.equal(res.status, 200);
      assert.deepEqual(res.data.deletedIds.sort(), ["t1", "t2"]);
      assert.equal(res.data.unlinkedAccountsCount, 1);
      assert.equal(res.data.data.teachers.length, 1);
      assert.equal(res.data.data.teachers[0].id, "t3");

      // Verify user.linkedTeacherId was cleared in DB & pushed over WS
      const updatedUser = (await listUsers()).find((u) => u.id === docenteUserId);
      assert.equal(updatedUser?.linkedTeacherId, null);

      const wsEvt = await docWs.waitFor((e) => e.type === "user:updated");
      assert.equal((wsEvt.user as { linkedTeacherId: string | null }).linkedTeacherId, null);
    } finally {
      docWs.ws.close();
    }
  });

  it("4. bulk-deletes students and cascades SQL attendance & support rows", async () => {
    const res = await apiReq<{
      ok: boolean;
      deletedIds: string[];
      relatedAttendanceDeleted: number;
      relatedSupportDeleted: number;
      data: SchoolData;
    }>("/api/admin/bulk-delete", {
      method: "POST",
      token: adminToken,
      body: { entityType: "students", ids: ["s1"] },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.deletedIds, ["s1"]);
    assert.equal(res.data.relatedAttendanceDeleted, 1);
    assert.equal(res.data.relatedSupportDeleted, 1);
    assert.equal(res.data.data.gradebook?.students.length, 2);

    const remainingAtt = await queryAttendanceRecords({ allowedCourseIds: null });
    assert.equal(remainingAtt.some((r) => r.studentId === "s1"), false);
    const remainingSup = await querySupportActions({ allowedCourseIds: null });
    assert.equal(remainingSup.some((a) => a.studentId === "s1"), false);
  });

  it("5. bulk-deletes ALL courses and cleans attendance, support, and inspector course assignments", async () => {
    const res = await apiReq<{
      ok: boolean;
      deletedIds: string[];
      relatedAttendanceDeleted: number;
      relatedSupportDeleted: number;
      unlinkedAccountsCount: number;
      data: SchoolData;
    }>("/api/admin/bulk-delete", {
      method: "POST",
      token: adminToken,
      body: { entityType: "courses", ids: ["1A", "2B"] },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.deletedIds.length, 2);
    assert.equal(res.data.data.courses.length, 0);
    assert.equal(res.data.data.gradebook?.students.length, 0);
    assert.equal(res.data.relatedAttendanceDeleted, 2);
    assert.equal(res.data.relatedSupportDeleted, 1);
    assert.equal(res.data.unlinkedAccountsCount, 1);

    const remainingAtt = await queryAttendanceRecords({ allowedCourseIds: null });
    assert.equal(remainingAtt.length, 0);
    const remainingSup = await querySupportActions({ allowedCourseIds: null });
    assert.equal(remainingSup.length, 0);

    const updatedInspector = (await listUsers()).find((u) => u.id === inspectorUserId);
    assert.equal(updatedInspector?.assignedCourseIds, null);
  });
});
