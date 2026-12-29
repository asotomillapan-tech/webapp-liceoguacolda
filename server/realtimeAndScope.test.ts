import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import WebSocket from "ws";

// Isolate test database BEFORE importing server modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "guacolda-rt-scope-test-"));
process.env.LOCAL_DB_PATH = path.join(tmpDir, "test.db");
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

import type { StoredSchoolPayload } from "./schoolScope.ts";
import type { PublicUser } from "./auth.ts";

let createApiApp: typeof import("./app.ts").createApiApp;
let attachRealtimeServer: typeof import("./realtime.ts").attachRealtimeServer;
let scopeSchoolDataForUser: typeof import("./schoolScope.ts").scopeSchoolDataForUser;
let getTeacherDivisionForPair: typeof import("./schoolScope.ts").getTeacherDivisionForPair;
let createUserAccount: typeof import("./auth.ts").createUserAccount;
let createSessionForUser: typeof import("./auth.ts").createSessionForUser;
let writeSchoolStateRow: typeof import("./db.ts").writeSchoolStateRow;

let httpServer: http.Server;
let wssServer: ReturnType<typeof import("./realtime.ts").attachRealtimeServer>;
let getChileTodayInfo: typeof import("./attendance.ts").getChileTodayInfo;
let baseUrl = "";
let wsUrl = "";

let adminToken = "";
let teacherAToken = "";
let teacherBToken = "";
let inspectorToken = "";

const SAMPLE_SCHOOL: StoredSchoolPayload = {
  blocks: [
    { id: "b1", label: "Bloque 1", start: "08:00", end: "09:30", durationMinutes: 90, isBreak: false },
  ],
  courses: [
    { id: "c-1a", name: "1º Medio A", grade: 1, section: "A", specialty: "Plan Común", room: "Sala 1" },
    { id: "c-2b", name: "2º Medio B", grade: 2, section: "B", specialty: "Plan Común", room: "Sala 2" },
    { id: "c-4d", name: "4º Medio D", grade: 4, section: "D", specialty: "Gastronomía", room: "Taller 4" },
  ],
  subjects: [
    { id: "sub-mat", name: "Matemática", code: "MAT" },
    { id: "sub-len", name: "Lenguaje", code: "LEN" },
    { id: "sub-his", name: "Historia", code: "HIS" },
  ],
  teachers: [
    {
      id: "t-ana",
      name: "Ana Soto",
      email: "ana.private@liceoguacolda.cl",
      role: "asignatura",
      systemRole: "docente",
      subjectIds: ["sub-mat"],
      courseIds: ["c-1a"],
      homeroomCourseId: null,
      chronologicalHours: 44,
      maxWeeklyBlocks: 16,
      availability: { lunes: ["b1"], martes: [], miercoles: [], jueves: [], viernes: [] },
    },
    {
      id: "t-bruno",
      name: "Bruno Díaz",
      email: "bruno.private@liceoguacolda.cl",
      role: "asignatura",
      systemRole: "docente",
      subjectIds: ["sub-len"],
      courseIds: ["c-4d"],
      homeroomCourseId: null,
      chronologicalHours: 44,
      maxWeeklyBlocks: 16,
      availability: { lunes: ["b1"], martes: [], miercoles: [], jueves: [], viernes: [] },
    },
    {
      id: "t-carla",
      name: "Carla Jefe",
      email: "carla.private@liceoguacolda.cl",
      role: "asignatura",
      systemRole: "profesor_jefe",
      subjectIds: ["sub-his"],
      courseIds: ["c-1a", "c-2b"],
      homeroomCourseId: "c-1a",
      chronologicalHours: 44,
      maxWeeklyBlocks: 16,
      availability: { lunes: ["b1"], martes: [], miercoles: [], jueves: [], viernes: [] },
    },
  ],
  requirements: [
    { courseId: "c-1a", subjectId: "sub-mat", weeklyHours: 4, preferredTeacherId: "t-ana" },
    { courseId: "c-1a", subjectId: "sub-his", weeklyHours: 2, preferredTeacherId: "t-carla" },
    { courseId: "c-2b", subjectId: "sub-his", weeklyHours: 2, preferredTeacherId: "t-carla" },
    { courseId: "c-2b", subjectId: "sub-mat", weeklyHours: 4, preferredTeacherId: "t-bruno" },
    { courseId: "c-4d", subjectId: "sub-len", weeklyHours: 4, preferredTeacherId: "t-bruno" },
  ],
  entries: [
    { id: "e1", courseId: "c-1a", day: "lunes", blockId: "b1", subjectId: "sub-mat", teacherId: "t-ana" },
    { id: "e2", courseId: "c-1a", day: "martes", blockId: "b1", subjectId: "sub-his", teacherId: "t-carla" },
    { id: "e3", courseId: "c-2b", day: "miercoles", blockId: "b1", subjectId: "sub-his", teacherId: "t-carla" },
    { id: "e4", courseId: "c-4d", day: "lunes", blockId: "b1", subjectId: "sub-len", teacherId: "t-bruno" },
  ],
  gradebook: {
    students: [
      { id: "st-1a-1", courseId: "c-1a", apellidoPaterno: "Araya", nombres: "Matías" },
      { id: "st-2b-1", courseId: "c-2b", apellidoPaterno: "Bustos", nombres: "Sofía" },
      { id: "st-4d-1", courseId: "c-4d", apellidoPaterno: "Castro", nombres: "Diego" },
    ],
    columns: [
      { courseId: "c-1a", subjectId: "sub-mat", semesters: { "1": { count: 4, lockedIndices: [] }, "2": { count: 4, lockedIndices: [] } } },
      { courseId: "c-1a", subjectId: "sub-his", semesters: { "1": { count: 4, lockedIndices: [] }, "2": { count: 4, lockedIndices: [] } } },
      { courseId: "c-2b", subjectId: "sub-his", semesters: { "1": { count: 4, lockedIndices: [] }, "2": { count: 4, lockedIndices: [] } } },
      { courseId: "c-2b", subjectId: "sub-mat", semesters: { "1": { count: 4, lockedIndices: [] }, "2": { count: 4, lockedIndices: [] } } },
      { courseId: "c-4d", subjectId: "sub-len", semesters: { "1": { count: 4, lockedIndices: [] }, "2": { count: 4, lockedIndices: [] } } },
    ],
    grades: [
      { studentId: "st-1a-1", courseId: "c-1a", subjectId: "sub-mat", semester: 1, slotIndex: 0, value: 6.0 },
      { studentId: "st-1a-1", courseId: "c-1a", subjectId: "sub-his", semester: 1, slotIndex: 0, value: 5.5 },
      { studentId: "st-2b-1", courseId: "c-2b", subjectId: "sub-his", semester: 1, slotIndex: 0, value: 5.8 },
      { studentId: "st-2b-1", courseId: "c-2b", subjectId: "sub-mat", semester: 1, slotIndex: 0, value: 4.9 },
      { studentId: "st-4d-1", courseId: "c-4d", subjectId: "sub-len", semester: 1, slotIndex: 0, value: 6.4 },
    ],
    subjectOrderByCourse: {
      "c-1a": ["sub-mat", "sub-his"],
      "c-2b": ["sub-his", "sub-mat"],
      "c-4d": ["sub-len"],
    },
  },
};

function makeUser(overrides: Partial<PublicUser> & Pick<PublicUser, "id" | "role">): PublicUser {
  return {
    email: `${overrides.id}@liceoguacolda.cl`,
    name: overrides.id,
    linkedTeacherId: null,
    assignedCourseIds: null,
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

interface ConnectedTestSocket {
  ws: WebSocket;
  events: Array<Record<string, unknown>>;
  waitForEvent: (
    predicate: (evt: Record<string, unknown>) => boolean,
    timeoutMs?: number
  ) => Promise<Record<string, unknown>>;
  close: () => Promise<void>;
}

async function connectAuthedSocket(token: string): Promise<ConnectedTestSocket> {
  const ws = new WebSocket(wsUrl);
  const events: Array<Record<string, unknown>> = [];
  const waiters: Array<{
    predicate: (evt: Record<string, unknown>) => boolean;
    resolve: (evt: Record<string, unknown>) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  ws.on("message", (raw) => {
    const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
    events.push(parsed);
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      const w = waiters[i];
      if (w.predicate(parsed)) {
        clearTimeout(w.timer);
        waiters.splice(i, 1);
        w.resolve(parsed);
      }
    }
  });

  const waitForEvent = (
    predicate: (evt: Record<string, unknown>) => boolean,
    timeoutMs = 2000
  ) => {
    const existing = events.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.findIndex((w) => w.resolve === resolve);
        if (idx >= 0) waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for WS event after ${timeoutMs}ms`));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  };

  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });

  ws.send(JSON.stringify({ type: "auth", token }));
  await waitForEvent((e) => e.type === "auth:ok");

  return {
    ws,
    events,
    waitForEvent,
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once("close", () => resolve());
        ws.close();
      }),
  };
}

before(async () => {
  const appMod = await import("./app.ts");
  const rtMod = await import("./realtime.ts");
  const scopeMod = await import("./schoolScope.ts");
  const authMod = await import("./auth.ts");
  const dbMod = await import("./db.ts");
  const attMod = await import("./attendance.ts");

  createApiApp = appMod.createApiApp;
  attachRealtimeServer = rtMod.attachRealtimeServer;
  scopeSchoolDataForUser = scopeMod.scopeSchoolDataForUser;
  getTeacherDivisionForPair = scopeMod.getTeacherDivisionForPair;
  createUserAccount = authMod.createUserAccount;
  createSessionForUser = authMod.createSessionForUser;
  writeSchoolStateRow = dbMod.writeSchoolStateRow;
  getChileTodayInfo = attMod.getChileTodayInfo;

  // Seed school state in isolated DB
  await writeSchoolStateRow(JSON.stringify(SAMPLE_SCHOOL), "seed", SAMPLE_SCHOOL);

  // Create test accounts
  const adminUser = await createUserAccount({
    email: "admin@liceoguacolda.cl",
    name: "Admin Test",
    password: "password123",
    role: "administrador",
    linkedTeacherId: null,
  });
  const teacherAUser = await createUserAccount({
    email: "ana@liceoguacolda.cl",
    name: "Ana Soto",
    password: "password123",
    role: "docente",
    linkedTeacherId: "t-ana",
  });
  const teacherBUser = await createUserAccount({
    email: "bruno@liceoguacolda.cl",
    name: "Bruno Díaz",
    password: "password123",
    role: "docente",
    linkedTeacherId: "t-bruno",
  });
  const inspectorUser = await createUserAccount({
    email: "inspector@liceoguacolda.cl",
    name: "Inspector Piso 1",
    password: "password123",
    role: "inspector_piso",
    linkedTeacherId: null,
    assignedCourseIds: ["c-1a"],
  });

  adminToken = (await createSessionForUser(adminUser.id)).token;
  teacherAToken = (await createSessionForUser(teacherAUser.id)).token;
  teacherBToken = (await createSessionForUser(teacherBUser.id)).token;
  inspectorToken = (await createSessionForUser(inspectorUser.id)).token;

  const app = createApiApp();
  httpServer = http.createServer(app);
  wssServer = attachRealtimeServer(httpServer);

  await new Promise<void>((resolve) => {
    httpServer.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = httpServer.address();
  assert.ok(addr && typeof addr === "object");
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
});

after(async () => {
  await new Promise<void>((resolve) => {
    wssServer.close(() => resolve());
  });
  await new Promise<void>((resolve) => {
    httpServer.close(() => resolve());
  });
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
});

describe("Strict server-side read scoping (scopeSchoolDataForUser)", () => {
  it("docente ONLY reads courses, students, grades, and entries they teach", () => {
    const anaUser = makeUser({ id: "u-ana", role: "docente", linkedTeacherId: "t-ana" });
    const scoped = scopeSchoolDataForUser(SAMPLE_SCHOOL, anaUser);

    assert.deepEqual(scoped.courses?.map((c) => c.id), ["c-1a"]);
    assert.deepEqual(scoped.teachers?.map((t) => t.id), ["t-ana"]);
    assert.deepEqual(scoped.entries?.map((e) => e.id), ["e1"]);
    assert.deepEqual(scoped.gradebook?.students?.map((s) => s.id), ["st-1a-1"]);
    // Must ONLY see Matemática in 1ºA, NOT Historia in 1ºA or any other course
    assert.deepEqual(
      scoped.gradebook?.grades?.map((g) => `${g.courseId}|${g.subjectId}`),
      ["c-1a|sub-mat"]
    );
    assert.deepEqual(
      scoped.gradebook?.columns?.map((c) => `${c.courseId}|${c.subjectId}`),
      ["c-1a|sub-mat"]
    );
    const serialized = JSON.stringify(scoped);
    assert.equal(serialized.includes("c-4d"), false);
    assert.equal(serialized.includes("st-4d-1"), false);
    assert.equal(serialized.includes("bruno.private"), false);
  });

  it("profesor_jefe reads homeroom course + taught subjects, zero unrelated courses", () => {
    const carlaUser = makeUser({ id: "u-carla", role: "profesor_jefe", linkedTeacherId: "t-carla" });
    const scoped = scopeSchoolDataForUser(SAMPLE_SCHOOL, carlaUser);

    assert.deepEqual(scoped.courses?.map((c) => c.id).sort(), ["c-1a", "c-2b"]);
    assert.deepEqual(scoped.gradebook?.students?.map((s) => s.id).sort(), ["st-1a-1", "st-2b-1"]);
    // Sees all subjects in homeroom c-1a + Historia in c-2b, NOT Matemática in c-2b, NOT c-4d
    assert.deepEqual(
      scoped.gradebook?.grades?.map((g) => `${g.courseId}|${g.subjectId}`).sort(),
      ["c-1a|sub-his", "c-1a|sub-mat", "c-2b|sub-his"]
    );
    // Other teachers in homeroom must have emails stripped
    const anaStub = scoped.teachers?.find((t) => t.id === "t-ana");
    assert.ok(anaStub);
    assert.equal(anaStub.email, "");
    assert.equal(JSON.stringify(scoped).includes("c-4d"), false);
  });

  it("inspector_piso reads ONLY assigned courses and rosters, ZERO grades/columns", () => {
    const inspUser = makeUser({
      id: "u-insp",
      role: "inspector_piso",
      assignedCourseIds: ["c-1a"],
    });
    const scoped = scopeSchoolDataForUser(SAMPLE_SCHOOL, inspUser);

    assert.deepEqual(scoped.courses?.map((c) => c.id), ["c-1a"]);
    assert.deepEqual(scoped.gradebook?.students?.map((s) => s.id), ["st-1a-1"]);
    assert.equal(scoped.gradebook?.grades?.length, 0);
    assert.equal(scoped.gradebook?.columns?.length, 0);
    assert.equal(JSON.stringify(scoped).includes("c-4d"), false);
  });
});

describe("HTTP API read/write optimizations & granular grades", () => {
  it("GET /api/school-data returns scoped payload and supports ?sinceVersion= unchanged short-circuit", async () => {
    const res1 = await fetch(`${baseUrl}/api/school-data`, {
      headers: { Authorization: `Bearer ${teacherAToken}` },
    });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as {
      version: number;
      scoped?: boolean;
      data: StoredSchoolPayload;
    };
    assert.equal(body1.scoped, true);
    assert.deepEqual(body1.data.courses?.map((c) => c.id), ["c-1a"]);
    assert.equal(JSON.stringify(body1.data).includes("c-4d"), false);

    // Conditional version check skips resending the payload
    const res2 = await fetch(`${baseUrl}/api/school-data?sinceVersion=${body1.version}`, {
      headers: { Authorization: `Bearer ${teacherAToken}` },
    });
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as {
      version: number;
      unchanged?: boolean;
      data: unknown;
    };
    assert.equal(body2.unchanged, true);
    assert.equal(body2.data, null);
    assert.equal(body2.version, body1.version);
  });

  it("PUT /api/grades rejects unauthorized teacher on course they do not teach", async () => {
    const res = await fetch(`${baseUrl}/api/grades`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${teacherBToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        action: "set_grade",
        courseId: "c-1a",
        subjectId: "sub-mat",
        semester: 1,
        studentId: "st-1a-1",
        slotIndex: 0,
        value: 7.0,
      }),
    });
    assert.equal(res.status, 403);
  });
});

describe("Real-time WebSocket multi-client sync & strict course isolation", () => {
  it("rejects unauthenticated or invalid-token WebSocket clients with code 4001", async () => {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve) => ws.once("open", () => resolve()));

    const closed = new Promise<number>((resolve) => {
      ws.once("close", (code) => resolve(code));
    });
    ws.send(JSON.stringify({ type: "auth", token: "invalid-token-123" }));
    const closeCode = await closed;
    assert.equal(closeCode, 4001);
  });

  it("pushes grade, attendance, and personal note updates in real time ONLY to authorized clients", async () => {
    const [adminSock, teacherASock, teacherBSock, inspectorSock] = await Promise.all([
      connectAuthedSocket(adminToken),
      connectAuthedSocket(teacherAToken),
      connectAuthedSocket(teacherBToken),
      connectAuthedSocket(inspectorToken),
    ]);

    try {
      // 1. Admin edits a grade in 1ºA Matemática -> Admin & Teacher A receive it; Teacher B & Inspector do NOT
      const gradeRes = await fetch(`${baseUrl}/api/grades`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${adminToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "set_grade",
          courseId: "c-1a",
          subjectId: "sub-mat",
          semester: 1,
          studentId: "st-1a-1",
          slotIndex: 1,
          value: 6.7,
        }),
      });
      assert.equal(gradeRes.status, 200);

      const [evtAdmin, evtTeacherA] = await Promise.all([
        adminSock.waitForEvent((e) => e.type === "grade:updated" && e.value === 6.7),
        teacherASock.waitForEvent((e) => e.type === "grade:updated" && e.value === 6.7),
      ]);
      assert.equal(evtAdmin.courseId, "c-1a");
      assert.equal(evtTeacherA.studentId, "st-1a-1");

      // 2. Admin adds column, locks it, and removes it -> Teacher A receives all 3 granular events
      for (const action of ["add_column", "toggle_lock", "remove_column"] as const) {
        const res = await fetch(`${baseUrl}/api/grades`, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${adminToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action,
            courseId: "c-1a",
            subjectId: "sub-mat",
            semester: 1,
            ...(action === "toggle_lock" ? { slotIndex: 0 } : {}),
          }),
        });
        assert.equal(res.status, 200);
        const evt = await teacherASock.waitForEvent(
          (e) => e.type === "grade:updated" && e.action === action
        );
        assert.equal(evt.courseId, "c-1a");
      }

      // 3. Inspector de Piso marks attendance in 1ºA on a valid editable school weekday -> Admin, Inspector & Teacher A receive it; Teacher B does NOT
      const todayIso = getChileTodayInfo().todayIso;
      const [y, m, d] = todayIso.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) {
        dt.setUTCDate(dt.getUTCDate() - 1);
      }
      const validWeekdayIso = dt.toISOString().slice(0, 10);
      const attRes = await fetch(`${baseUrl}/api/attendance/batch`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${inspectorToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          courseId: "c-1a",
          entries: [{ studentId: "st-1a-1", dateIso: validWeekdayIso, status: "P" }],
        }),
      });
      assert.equal(attRes.status, 200);

      const [attAdmin, attInsp, attTeacherA] = await Promise.all([
        adminSock.waitForEvent((e) => e.type === "attendance:updated"),
        inspectorSock.waitForEvent((e) => e.type === "attendance:updated"),
        teacherASock.waitForEvent((e) => e.type === "attendance:updated"),
      ]);
      assert.equal(attAdmin.courseId, "c-1a");
      assert.equal(attInsp.courseId, "c-1a");
      assert.equal(attTeacherA.courseId, "c-1a");

      // 4. Teacher A creates a personal note -> ONLY Teacher A receives note:created
      const noteRes = await fetch(`${baseUrl}/api/personal-notes`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${teacherAToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Nota privada Ana",
          content: "Solo para mí",
          color: "amber",
        }),
      });
      assert.equal(noteRes.status, 201);

      const noteEvt = await teacherASock.waitForEvent((e) => e.type === "note:created");
      assert.ok(noteEvt.note);

      // Brief settle window to ensure no stray leaked events arrive at unauthorized sockets
      await new Promise((r) => setTimeout(r, 150));

      assert.equal(
        teacherBSock.events.some((e) => e.type === "grade:updated"),
        false,
        "Teacher B (4ºD) must NEVER receive 1ºA grade events"
      );
      assert.equal(
        teacherBSock.events.some((e) => e.type === "attendance:updated"),
        false,
        "Teacher B (4ºD) must NEVER receive 1ºA attendance events"
      );
      assert.equal(
        teacherBSock.events.some((e) => e.type === "note:created"),
        false,
        "Teacher B must NEVER receive Teacher A personal notes"
      );
      assert.equal(
        adminSock.events.some((e) => e.type === "note:created"),
        false,
        "Admin must NEVER receive Teacher A personal notes"
      );
      assert.equal(
        inspectorSock.events.some((e) => e.type === "grade:updated"),
        false,
        "Inspector de Piso must NEVER receive grade events"
      );
    } finally {
      await Promise.all([
        adminSock.close(),
        teacherASock.close(),
        teacherBSock.close(),
        inspectorSock.close(),
      ]);
    }
  });
});

describe("Dual-division Artes authorization and scoping", () => {
  it("isolates Artes Visuales and Música teachers in scopeSchoolDataForUser and blocks cross-division grade edits", async () => {
    const dualSchool: StoredSchoolPayload = {
      blocks: SAMPLE_SCHOOL.blocks,
      courses: [
        { id: "c-1a", name: "1º Medio A", grade: 1, section: "A", specialty: "Plan Común", room: "Sala 1" },
      ],
      subjects: [
        { id: "sub-art", name: "Artes", code: "ART", isDualDivision: true, divisionLabels: ["Artes Visuales", "Música"] },
      ],
      teachers: [
        {
          id: "t-vis",
          name: "Prof Visuales",
          email: "vis@liceo.cl",
          role: "asignatura",
          systemRole: "docente",
          subjectIds: ["sub-art"],
          courseIds: ["c-1a"],
          homeroomCourseId: null,
          availability: { lunes: ["b1"], martes: [], miercoles: [], jueves: [], viernes: [] },
        },
        {
          id: "t-mus",
          name: "Prof Musica",
          email: "mus@liceo.cl",
          role: "asignatura",
          systemRole: "docente",
          subjectIds: ["sub-art"],
          courseIds: ["c-1a"],
          homeroomCourseId: null,
          availability: { lunes: ["b1"], martes: [], miercoles: [], jueves: [], viernes: [] },
        },
      ],
      requirements: [
        {
          courseId: "c-1a",
          subjectId: "sub-art",
          weeklyHours: 2,
          preferredTeacherId: "t-vis",
          secondaryTeacherId: "t-mus",
          room: "Sala Artes",
          secondaryRoom: "Sala Música",
        },
      ],
      entries: [
        {
          id: "e-art",
          courseId: "c-1a",
          day: "lunes",
          blockId: "b1",
          subjectId: "sub-art",
          teacherId: "t-vis",
          secondaryTeacherId: "t-mus",
          room: "Sala Artes",
          secondaryRoom: "Sala Música",
        },
      ],
      gradebook: {
        students: [
          { id: "st-v", courseId: "c-1a", apellidoPaterno: "Visual", nombres: "Uno" },
          { id: "st-m", courseId: "c-1a", apellidoPaterno: "Musica", nombres: "Dos" },
        ],
        columns: [
          { courseId: "c-1a", subjectId: "sub-art", semesters: { "1": { count: 2, lockedIndices: [] }, "2": { count: 2, lockedIndices: [] } } },
        ],
        grades: [
          { studentId: "st-v", courseId: "c-1a", subjectId: "sub-art", semester: 1, slotIndex: 0, value: 6.2 },
          { studentId: "st-m", courseId: "c-1a", subjectId: "sub-art", semester: 1, slotIndex: 0, value: 5.4 },
        ],
        subjectOrderByCourse: {},
        subjectDivisions: {
          "c-1a|sub-art": { "st-v": 0, "st-m": 1 },
        },
      },
    };

    assert.equal(getTeacherDivisionForPair(dualSchool, "t-vis", "c-1a", "sub-art"), 0);
    assert.equal(getTeacherDivisionForPair(dualSchool, "t-mus", "c-1a", "sub-art"), 1);

    const visUser = makeUser({ id: "u-vis", role: "docente", linkedTeacherId: "t-vis" });
    const musUser = makeUser({ id: "u-mus", role: "docente", linkedTeacherId: "t-mus" });

    const scopedVis = scopeSchoolDataForUser(dualSchool, visUser);
    const scopedMus = scopeSchoolDataForUser(dualSchool, musUser);

    assert.deepEqual(scopedVis.entries?.map((e) => e.id), ["e-art"]);
    assert.deepEqual(scopedMus.entries?.map((e) => e.id), ["e-art"]);
    assert.deepEqual(scopedVis.gradebook?.grades?.map((g) => g.studentId), ["st-v"]);
    assert.deepEqual(scopedMus.gradebook?.grades?.map((g) => g.studentId), ["st-m"]);
    assert.ok(scopedVis.gradebook?.subjectDivisions?.["c-1a|sub-art"]);
    assert.ok(scopedMus.gradebook?.subjectDivisions?.["c-1a|sub-art"]);

    // HTTP enforcement: write dualSchool, create accounts for t-vis & t-mus, verify 403 on cross-division and 400 on wrong course
    await writeSchoolStateRow(JSON.stringify(dualSchool), "seed-dual", dualSchool);
    const visAcc = await createUserAccount({
      email: "vis-http@liceoguacolda.cl",
      name: "Prof Visuales",
      password: "password123",
      role: "docente",
      linkedTeacherId: "t-vis",
    });
    const visToken = (await createSessionForUser(visAcc.id)).token;

    const okRes = await fetch(`${baseUrl}/api/grades`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${visToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_grade",
        courseId: "c-1a",
        subjectId: "sub-art",
        semester: 1,
        studentId: "st-v",
        slotIndex: 0,
        value: 6.8,
      }),
    });
    assert.equal(okRes.status, 200);

    const crossDivRes = await fetch(`${baseUrl}/api/grades`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${visToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_grade",
        courseId: "c-1a",
        subjectId: "sub-art",
        semester: 1,
        studentId: "st-m",
        slotIndex: 0,
        value: 4.0,
      }),
    });
    assert.equal(crossDivRes.status, 403);

    const wrongCourseStudentRes = await fetch(`${baseUrl}/api/grades`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${visToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_grade",
        courseId: "c-1a",
        subjectId: "sub-art",
        semester: 1,
        studentId: "st-nonexistent",
        slotIndex: 0,
        value: 5.0,
      }),
    });
    assert.equal(wrongCourseStudentRes.status, 400);
  });
});

