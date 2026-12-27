import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import WebSocket from "ws";

// Isolate test database BEFORE importing server modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "guacolda-cal-notif-test-"));
process.env.LOCAL_DB_PATH = path.join(tmpDir, "test.db");
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

import { computeStudentAttendanceStats } from "../src/utils/attendanceRules.ts";
import type { DailyAttendanceRecord } from "../src/types/schedule.ts";

let createApiApp: typeof import("./app.ts").createApiApp;
let attachRealtimeServer: typeof import("./realtime.ts").attachRealtimeServer;
let createUserAccount: typeof import("./auth.ts").createUserAccount;
let dispatchDueScheduledNotifications: typeof import("./notifications.ts").dispatchDueScheduledNotifications;

let httpServer: http.Server;
let wssServer: ReturnType<typeof import("./realtime.ts").attachRealtimeServer>;
let baseUrl = "";
let wsUrl = "";

let adminToken = "";
let docenteUserId = "";
let docenteToken = "";
let jefeUserId = "";
let jefeToken = "";

async function apiReq<T = unknown>(
  urlPath: string,
  options: {
    method?: string;
    token?: string;
    cookie?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: T; setCookieHeaders: string[] }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const setCookieHeaders =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : res.headers.get("set-cookie")
        ? [res.headers.get("set-cookie") as string]
        : [];
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data, setCookieHeaders };
}

function connectWs(token: string): Promise<{
  ws: WebSocket;
  events: Array<Record<string, unknown>>;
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
            const w = waiters.splice(i, 1)[0];
            w.resolve(parsed);
          }
        }
      } catch {
        // Ignore malformed
      }
    });

    const waitFor = (
      predicate: (evt: Record<string, unknown>) => boolean,
      timeoutMs = 3000
    ) => {
      const existing = events.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise<Record<string, unknown>>((res, rej) => {
        const timer = setTimeout(() => {
          rej(new Error("Timed out waiting for WebSocket event"));
        }, timeoutMs);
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
        .then(() => resolve({ ws, events, waitFor }))
        .catch(reject);
    });
    ws.on("error", reject);
  });
}

describe("Attendance PDF cutoff, Remember-Me Cookie, Academic Calendar & Notifications", () => {
  before(async () => {
    const appMod = await import("./app.ts");
    const rtMod = await import("./realtime.ts");
    const authMod = await import("./auth.ts");
    const notifMod = await import("./notifications.ts");

    createApiApp = appMod.createApiApp;
    attachRealtimeServer = rtMod.attachRealtimeServer;
    createUserAccount = authMod.createUserAccount;
    dispatchDueScheduledNotifications = notifMod.dispatchDueScheduledNotifications;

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

    // Seed accounts
    await createUserAccount({
      email: "admin@guacolda.test",
      name: "Admin Test",
      password: "Password123!",
      role: "administrador",
      linkedTeacherId: null,
    });
    const doc = await createUserAccount({
      email: "docente@guacolda.test",
      name: "Docente Test",
      password: "Password123!",
      role: "docente",
      linkedTeacherId: null,
    });
    docenteUserId = doc.id;
    const jefe = await createUserAccount({
      email: "jefe@guacolda.test",
      name: "Jefe Test",
      password: "Password123!",
      role: "profesor_jefe",
      linkedTeacherId: null,
    });
    jefeUserId = jefe.id;

    // Login each to get bearer tokens
    const adminLogin = await apiReq<{ token: string }>("/api/auth/login", {
      method: "POST",
      body: {
        email: "admin@guacolda.test",
        password: "Password123!",
        rememberMe: false,
      },
    });
    assert.equal(adminLogin.status, 200);
    adminToken = adminLogin.data.token;

    const docLogin = await apiReq<{ token: string }>("/api/auth/login", {
      method: "POST",
      body: {
        email: "docente@guacolda.test",
        password: "Password123!",
        rememberMe: false,
      },
    });
    docenteToken = docLogin.data.token;

    const jefeLogin = await apiReq<{ token: string }>("/api/auth/login", {
      method: "POST",
      body: {
        email: "jefe@guacolda.test",
        password: "Password123!",
        rememberMe: false,
      },
    });
    jefeToken = jefeLogin.data.token;
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      wssServer.close(() => httpServer.close(() => resolve()));
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("1. computes accumulated attendance strictly up to issuance date (untilDateIso)", () => {
    const records: DailyAttendanceRecord[] = [
      { courseId: "c1", studentId: "s1", dateIso: "2026-03-04", status: "P", recordedByUserId: "u1", recordedByName: "A", updatedAt: "" },
      { courseId: "c1", studentId: "s1", dateIso: "2026-03-05", status: "P", recordedByUserId: "u1", recordedByName: "A", updatedAt: "" },
      { courseId: "c1", studentId: "s1", dateIso: "2026-03-06", status: "A", recordedByUserId: "u1", recordedByName: "A", updatedAt: "" },
      { courseId: "c1", studentId: "s1", dateIso: "2026-03-09", status: "P", recordedByUserId: "u1", recordedByName: "A", updatedAt: "" },
      // Future dates after issuance date 2026-03-09 MUST be excluded
      { courseId: "c1", studentId: "s1", dateIso: "2026-03-10", status: "P", recordedByUserId: "u1", recordedByName: "A", updatedAt: "" },
      { courseId: "c1", studentId: "s1", dateIso: "2026-03-11", status: "P", recordedByUserId: "u1", recordedByName: "A", updatedAt: "" },
    ];

    const asOfMarch9 = computeStudentAttendanceStats(records, "s1", {
      untilDateIso: "2026-03-09",
    });
    assert.equal(asOfMarch9.totalDays, 4);
    assert.equal(asOfMarch9.presentCount, 3);
    assert.equal(asOfMarch9.absentCount, 1);
    assert.equal(asOfMarch9.percent, 75);
    assert.equal(asOfMarch9.isLowAttendance, true);

    const asOfMarch11 = computeStudentAttendanceStats(records, "s1", {
      untilDateIso: "2026-03-11",
    });
    assert.equal(asOfMarch11.totalDays, 6);
    assert.equal(asOfMarch11.presentCount, 5);
    // 5/6 = 83.333... -> truncated 1 decimal = 83.3%
    assert.equal(asOfMarch11.percent, 83.3);
  });

  it("2. handles Remember-Me HttpOnly cookie session restore and clean logout", async () => {
    // Login WITH rememberMe: true
    const loginRes = await apiReq<{ token: string; user: { email: string } }>(
      "/api/auth/login",
      {
        method: "POST",
        body: {
          email: "docente@guacolda.test",
          password: "Password123!",
          rememberMe: true,
        },
      }
    );
    assert.equal(loginRes.status, 200);
    const cookieHeader = loginRes.setCookieHeaders.find((c) =>
      c.startsWith("guacolda_session=")
    );
    assert.ok(cookieHeader, "Should set guacolda_session cookie");
    assert.match(cookieHeader, /HttpOnly/i);
    const cookiePair = cookieHeader.split(";")[0];

    // Restore session using ONLY the HttpOnly cookie (no Bearer header!)
    const sessionRes = await apiReq<{
      authenticated: boolean;
      token?: string;
      user?: { email: string };
    }>("/api/auth/session", { cookie: cookiePair });
    assert.equal(sessionRes.status, 200);
    assert.equal(sessionRes.data.authenticated, true);
    assert.equal(sessionRes.data.user?.email, "docente@guacolda.test");
    assert.ok(sessionRes.data.token);

    // Logout revokes session & clears cookie
    const logoutRes = await apiReq<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
      cookie: cookiePair,
    });
    assert.equal(logoutRes.status, 200);
    const clearCookie = logoutRes.setCookieHeaders.find((c) =>
      c.startsWith("guacolda_session=")
    );
    assert.ok(clearCookie && /Max-Age=0/i.test(clearCookie));

    // Trying to restore again with the old cookie MUST fail
    const afterLogout = await apiReq<{ authenticated: boolean }>(
      "/api/auth/session",
      { cookie: cookiePair }
    );
    assert.equal(afterLogout.data.authenticated, false);

    // Login WITHOUT rememberMe clears cookie (Max-Age=0)
    const noRememberRes = await apiReq<{ token: string }>("/api/auth/login", {
      method: "POST",
      body: {
        email: "docente@guacolda.test",
        password: "Password123!",
        rememberMe: false,
      },
    });
    assert.equal(noRememberRes.status, 200);
    const noRemCookie = noRememberRes.setCookieHeaders.find((c) =>
      c.startsWith("guacolda_session=")
    );
    assert.ok(noRemCookie && /Max-Age=0/i.test(noRemCookie));
  });

  it("3. enforces Admin-only writes & all-role reads + live WS updates on Academic Calendar", async () => {
    const docWs = await connectWs(docenteToken);

    try {
      // Non-admin cannot change school year dates
      const forbiddenSettings = await apiReq("/api/academic-calendar/settings", {
        method: "PUT",
        token: docenteToken,
        body: { academicYear: 2026, startDate: "2026-03-02", endDate: "2026-12-10" },
      });
      assert.equal(forbiddenSettings.status, 403);

      // Admin updates school year start & end dates
      const putSettings = await apiReq<{
        settings: { academicYear: number; startDate: string; endDate: string };
      }>("/api/academic-calendar/settings", {
        method: "PUT",
        token: adminToken,
        body: { academicYear: 2026, startDate: "2026-03-02", endDate: "2026-12-18" },
      });
      assert.equal(putSettings.status, 200);
      assert.equal(putSettings.data.settings.startDate, "2026-03-02");
      assert.equal(putSettings.data.settings.endDate, "2026-12-18");

      const calEvt1 = await docWs.waitFor((e) => e.type === "calendar:updated");
      assert.equal(calEvt1.academicYear, 2026);

      // Admin creates a "sin_clases" range event (Fiestas Patrias)
      const createEvt = await apiReq<{
        event: { id: string; kind: string; title: string; startDate: string; endDate: string };
      }>("/api/academic-calendar/events", {
        method: "POST",
        token: adminToken,
        body: {
          academicYear: 2026,
          startDate: "2026-09-14",
          endDate: "2026-09-18",
          kind: "sin_clases",
          title: "Vacaciones de Fiestas Patrias",
          description: "Receso oficial",
          notifyAll: true,
        },
      });
      assert.equal(createEvt.status, 201);
      const eventId = createEvt.data.event.id;

      // Admin modifies event to cambio_actividades
      const patchEvt = await apiReq<{
        event: { id: string; kind: string; title: string };
      }>(`/api/academic-calendar/events/${eventId}`, {
        method: "PATCH",
        token: adminToken,
        body: {
          kind: "cambio_actividades",
          title: "Semana de actividades patrias",
        },
      });
      assert.equal(patchEvt.status, 200);
      assert.equal(patchEvt.data.event.kind, "cambio_actividades");

      // Docente can read the full calendar
      const getCal = await apiReq<{
        settings: { startDate: string; endDate: string };
        events: Array<{ id: string; title: string; kind: string }>;
      }>("/api/academic-calendar?year=2026", { token: docenteToken });
      assert.equal(getCal.status, 200);
      assert.equal(getCal.data.settings.startDate, "2026-03-02");
      assert.equal(getCal.data.events.length, 1);
      assert.equal(getCal.data.events[0].title, "Semana de actividades patrias");

      // Admin deletes the event
      const delEvt = await apiReq<{ ok: boolean }>(
        `/api/academic-calendar/events/${eventId}`,
        { method: "DELETE", token: adminToken }
      );
      assert.equal(delEvt.status, 200);

      const getAfterDel = await apiReq<{ events: unknown[] }>(
        "/api/academic-calendar?year=2026",
        { token: docenteToken }
      );
      assert.equal(getAfterDel.data.events.length, 0);
    } finally {
      docWs.ws.close();
    }
  });

  it("4. delivers audience-scoped real-time notifications, scheduled notifications, and read receipts", async () => {
    const docWs = await connectWs(docenteToken);
    const jefeWs = await connectWs(jefeToken);

    try {
      // Non-admin cannot send institutional notifications
      const forbiddenPost = await apiReq("/api/admin/notifications", {
        method: "POST",
        token: docenteToken,
        body: {
          title: "No permitido",
          body: "Intento docente",
          audienceType: "all",
        },
      });
      assert.equal(forbiddenPost.status, 403);

      // Admin sends notification targeted ONLY to profesor_jefe role
      const roleNotif = await apiReq<{
        notification: { id: string; dispatchedAt: string | null };
      }>("/api/admin/notifications", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Reunión de Profesores Jefe",
          body: "Preparar informes de notas y asistencia.",
          category: "reunion",
          templateKey: "reunion_apoderados",
          audienceType: "roles",
          targetRoles: ["profesor_jefe"],
        },
      });
      assert.equal(roleNotif.status, 201);
      assert.ok(roleNotif.data.notification.dispatchedAt);
      const jefeNotifId = roleNotif.data.notification.id;

      // Profesor Jefe MUST receive it over WebSocket
      const receivedByJefe = await jefeWs.waitFor(
        (e) =>
          e.type === "notification:received" &&
          (e.notification as { id: string }).id === jefeNotifId
      );
      assert.equal(
        (receivedByJefe.notification as { title: string }).title,
        "Reunión de Profesores Jefe"
      );

      // Wait briefly and verify Docente did NOT receive the profesor_jefe-only notification
      await new Promise((r) => setTimeout(r, 150));
      const leakedToDoc = docWs.events.some(
        (e) =>
          e.type === "notification:received" &&
          (e.notification as { id: string }).id === jefeNotifId
      );
      assert.equal(leakedToDoc, false, "Docente must NOT receive profesor_jefe-only notice");

      // Also verify REST GET /api/notifications filters strictly by audience
      const docList = await apiReq<{ notifications: Array<{ id: string }> }>(
        "/api/notifications",
        { token: docenteToken }
      );
      assert.equal(
        docList.data.notifications.some((n) => n.id === jefeNotifId),
        false
      );

      const jefeList = await apiReq<{
        notifications: Array<{ id: string; readAt: string | null }>;
      }>("/api/notifications", { token: jefeToken });
      const foundInJefe = jefeList.data.notifications.find(
        (n) => n.id === jefeNotifId
      );
      assert.ok(foundInJefe);
      assert.equal(foundInJefe.readAt, null);

      // Mark as read and verify persistence
      const markRead = await apiReq<{ ok: boolean }>(
        `/api/notifications/${jefeNotifId}/read`,
        { method: "POST", token: jefeToken }
      );
      assert.equal(markRead.status, 200);

      const jefeListAfterRead = await apiReq<{
        notifications: Array<{ id: string; readAt: string | null }>;
      }>("/api/notifications", { token: jefeToken });
      const readItem = jefeListAfterRead.data.notifications.find(
        (n) => n.id === jefeNotifId
      );
      assert.ok(readItem?.readAt, "readAt should be persisted");

      // Scheduled notification in the near future (not yet dispatched) -> then due -> dispatched
      const futureIso = new Date(Date.now() + 3600_000).toISOString();
      const scheduledRes = await apiReq<{
        notification: { id: string; dispatchedAt: string | null; scheduledFor: string | null };
      }>("/api/admin/notifications", {
        method: "POST",
        token: adminToken,
        body: {
          title: "Subir evaluaciones viernes",
          body: "Recuerde completar las calificaciones antes de las 17:00.",
          category: "evaluaciones",
          audienceType: "users",
          targetUserIds: [docenteUserId],
          scheduledFor: futureIso,
        },
      });
      assert.equal(scheduledRes.status, 201);
      assert.equal(scheduledRes.data.notification.dispatchedAt, null);
      const schedId = scheduledRes.data.notification.id;

      // Not visible to docente yet while scheduled in future
      const docBeforeDue = await apiReq<{ notifications: Array<{ id: string }> }>(
        "/api/notifications",
        { token: docenteToken }
      );
      assert.equal(
        docBeforeDue.data.notifications.some((n) => n.id === schedId),
        false
      );

      // Simulate time advancing past scheduledFor using dispatchDueScheduledNotifications
      const dispatched = await dispatchDueScheduledNotifications(
        new Date(Date.now() + 7200_000).toISOString()
      );
      assert.equal(dispatched.some((n) => n.id === schedId), true);

      // Now visible to docente (and NOT to profesor_jefe)
      const docAfterDue = await apiReq<{ notifications: Array<{ id: string }> }>(
        "/api/notifications",
        { token: docenteToken }
      );
      assert.equal(
        docAfterDue.data.notifications.some((n) => n.id === schedId),
        true
      );
      const jefeAfterDue = await apiReq<{ notifications: Array<{ id: string }> }>(
        "/api/notifications",
        { token: jefeToken }
      );
      assert.equal(
        jefeAfterDue.data.notifications.some((n) => n.id === schedId),
        false
      );
      assert.ok(jefeUserId.length > 0);
    } finally {
      docWs.ws.close();
      jefeWs.ws.close();
    }
  });

  it("8. enforces security headers, rejects cross-origin session/logout/WS requests, and validates payloads", async () => {
    // 1. Security headers present and X-Powered-By disabled (and no X-Frame-Options for iframe embed)
    const statusRes = await fetch(`${baseUrl}/api/auth/status`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.headers.get("x-powered-by"), null);
    assert.equal(statusRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(statusRes.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(statusRes.headers.get("x-frame-options"), null);

    // 2. Cross-origin session & logout rejected with 403
    const crossSession = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(crossSession.status, 403);

    const crossLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(crossLogout.status, 403);

    // Same-origin allowed
    const sameOriginSession = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Origin: baseUrl },
    });
    assert.equal(sameOriginSession.status, 200);

    // 3. Cross-origin WebSocket upgrade closed with 4003
    const closeCode = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/ws`, {
        headers: { Origin: "https://evil.example" },
      });
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error("Cross-origin WS close timeout"));
      }, 3000);
      ws.on("close", (code) => {
        clearTimeout(timer);
        resolve(code);
      });
      ws.on("error", () => {
        // Ignore expected close error
      });
    });
    assert.equal(closeCode, 4003);

    // 4. PUT /api/school-data requires entries and requirements arrays
    const badSchool = await apiReq("/api/school-data", {
      method: "PUT",
      token: adminToken,
      body: {
        data: {
          courses: [],
          subjects: [],
          teachers: [],
          blocks: [],
        },
      },
    });
    assert.equal(badSchool.status, 400);

    // 5. Overlong notification ID rejected with 400
    const longId = "a".repeat(150);
    const badRead = await apiReq(`/api/notifications/${longId}/read`, {
      method: "POST",
      token: docenteToken,
    });
    assert.equal(badRead.status, 400);
  });
});
