import type http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import {
  authenticateToken,
  extractRememberCookieToken,
  isSameOriginRequest,
  type PublicUser,
} from "./auth.ts";
import { getSchoolStateVersion } from "./db.ts";
import type { AttendanceStatus, SupportActionRow } from "./attendance.ts";
import type { PersonalNoteRow } from "./personalNotes.ts";
import {
  type NotificationRow,
  dispatchDueScheduledNotifications,
  doesNotificationTargetUser,
} from "./notifications.ts";
import {
  dispatchDailyReminderWebPushes,
  sendWebPushForNotification,
} from "./webPush.ts";
import {
  type StoredSchoolPayload,
  canUserReadCourseAttendance,
  canUserReadGradePair,
  canUserReadStudentGrade,
  canUserReadSupportCourse,
} from "./schoolScope.ts";

interface ConnectedClient {
  ws: WebSocket;
  user: PublicUser | null;
  alive: boolean;
  authenticated: boolean;
  authTimer: ReturnType<typeof setTimeout> | null;
}

const clients = new Set<ConnectedClient>();

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore transient write errors on closing sockets
  }
}

export function getConnectedClientCount(): number {
  let count = 0;
  for (const c of clients) {
    if (c.authenticated && c.ws.readyState === WebSocket.OPEN) count += 1;
  }
  return count;
}

export function attachRealtimeServer(httpServer: http.Server): WebSocketServer {
  const wss = new WebSocketServer({
    server: httpServer,
    path: "/ws",
    maxPayload: 16 * 1024,
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        clients.delete(client);
        client.ws.terminate();
        continue;
      }
      client.alive = false;
      try {
        client.ws.ping();
      } catch {
        clients.delete(client);
        client.ws.terminate();
      }
    }
  }, 25_000);
  heartbeat.unref?.();

  // Periodically deliver due scheduled notifications & background Web Push reminders
  const notificationTick = setInterval(() => {
    void dispatchDueScheduledNotifications()
      .then((delivered) => {
        for (const n of delivered) {
          broadcastNotificationDispatched(n);
          void sendWebPushForNotification(n);
        }
      })
      .catch(() => {
        // Ignore transient DB errors in background tick
      });

    void dispatchDailyReminderWebPushes().catch(() => {
      // Ignore transient errors in daily reminder Web Push tick
    });
  }, 15_000);
  notificationTick.unref?.();

  wss.on("close", () => {
    clearInterval(heartbeat);
    clearInterval(notificationTick);
    for (const c of clients) {
      if (c.authTimer) clearTimeout(c.authTimer);
    }
    clients.clear();
  });

  wss.on("connection", (ws, req) => {
    const client: ConnectedClient = {
      ws,
      user: null,
      alive: true,
      authenticated: false,
      authTimer: setTimeout(() => {
        if (!client.authenticated) {
          safeSend(ws, { type: "auth:error", error: "Tiempo de autenticación agotado." });
          ws.close(4001, "Auth timeout");
        }
      }, 10_000),
    };

    clients.add(client);

    const completeAuthWithToken = async (rawToken: string): Promise<void> => {
      if (client.authenticated) return;
      try {
        const session = await authenticateToken(rawToken);
        if (!session) {
          safeSend(ws, { type: "auth:error", error: "Sesión no válida." });
          ws.close(4001, "Unauthorized");
          return;
        }
        if (client.authTimer) {
          clearTimeout(client.authTimer);
          client.authTimer = null;
        }
        client.user = session.user;
        client.authenticated = true;
        const schoolVersion = await getSchoolStateVersion().catch(() => 0);
        safeSend(ws, {
          type: "auth:ok",
          userId: session.user.id,
          role: session.user.role,
          schoolVersion,
        });
      } catch {
        safeSend(ws, { type: "auth:error", error: "Error de autenticación." });
        ws.close(4001, "Auth error");
      }
    };

    // Reject cross-origin WebSocket upgrades to prevent CSWSH with SameSite=None cookies
    if (!isSameOriginRequest(req)) {
      safeSend(ws, { type: "auth:error", error: "Origen no autorizado." });
      ws.close(4003, "Invalid origin");
      return;
    }

    // Seamless fallback: if HttpOnly session cookie is attached on the WS upgrade request, authenticate immediately
    const cookieToken = extractRememberCookieToken(req);
    if (cookieToken) {
      void completeAuthWithToken(cookieToken);
    }

    ws.on("pong", () => {
      client.alive = true;
    });

    ws.on("message", async (raw) => {
      client.alive = true;
      let msg: { type?: string; token?: string };
      try {
        msg = JSON.parse(String(raw)) as { type?: string; token?: string };
      } catch {
        return;
      }

      if (msg.type === "ping") {
        safeSend(ws, { type: "pong" });
        return;
      }

      if (msg.type === "auth" && typeof msg.token === "string") {
        await completeAuthWithToken(msg.token);
      }
    });

    ws.on("close", () => {
      if (client.authTimer) {
        clearTimeout(client.authTimer);
        client.authTimer = null;
      }
      clients.delete(client);
    });

    ws.on("error", () => {
      if (client.authTimer) {
        clearTimeout(client.authTimer);
        client.authTimer = null;
      }
      clients.delete(client);
    });
  });

  return wss;
}

export function broadcastSchoolUpdated(params: {
  version: number;
  updatedAt: string;
  actorUserId: string;
}): void {
  const event = {
    type: "school:updated",
    version: params.version,
    updatedAt: params.updatedAt,
    actorUserId: params.actorUserId,
  };
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    safeSend(client.ws, event);
  }
}

export function broadcastGradeUpdated(params: {
  action: "set_grade" | "add_column" | "remove_column" | "toggle_lock";
  courseId: string;
  subjectId: string;
  semester: 1 | 2;
  studentId?: string;
  slotIndex?: number;
  value?: number | null;
  version: number;
  updatedAt: string;
  actorUserId: string;
  school: StoredSchoolPayload;
}): void {
  const event = {
    type: "grade:updated",
    action: params.action,
    courseId: params.courseId,
    subjectId: params.subjectId,
    semester: params.semester,
    studentId: params.studentId,
    slotIndex: params.slotIndex,
    value: params.value,
    version: params.version,
    updatedAt: params.updatedAt,
    actorUserId: params.actorUserId,
  };
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    const allowed =
      params.action === "set_grade" && params.studentId
        ? canUserReadStudentGrade(
            params.school,
            client.user,
            params.courseId,
            params.subjectId,
            params.studentId
          )
        : canUserReadGradePair(
            params.school,
            client.user,
            params.courseId,
            params.subjectId
          );
    if (allowed) {
      safeSend(client.ws, event);
    }
  }
}

export function broadcastAttendanceUpdated(params: {
  courseId: string;
  entries: Array<{
    studentId: string;
    dateIso: string;
    status: AttendanceStatus | null;
  }>;
  recordedByUserId: string;
  recordedByName: string;
  updatedAt: string;
  actorUserId: string;
  school: StoredSchoolPayload | null;
}): void {
  const event = {
    type: "attendance:updated",
    courseId: params.courseId,
    entries: params.entries,
    recordedByUserId: params.recordedByUserId,
    recordedByName: params.recordedByName,
    updatedAt: params.updatedAt,
    actorUserId: params.actorUserId,
  };
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    if (
      canUserReadCourseAttendance(params.school, client.user, params.courseId)
    ) {
      safeSend(client.ws, event);
    }
  }
}

export function broadcastSupportEvent(params: {
  kind: "created" | "updated" | "deleted";
  courseId: string;
  id: string;
  action?: SupportActionRow;
  actorUserId: string;
  school: StoredSchoolPayload | null;
}): void {
  const event = {
    type: `support:${params.kind}`,
    courseId: params.courseId,
    id: params.id,
    action: params.action,
    actorUserId: params.actorUserId,
  };
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    if (canUserReadSupportCourse(params.school, client.user, params.courseId)) {
      safeSend(client.ws, event);
    }
  }
}

export function broadcastPersonalNoteEvent(params: {
  kind: "created" | "updated" | "deleted";
  userId: string;
  id: string;
  note?: PersonalNoteRow;
}): void {
  const event = {
    type: `note:${params.kind}`,
    id: params.id,
    note: params.note,
  };
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    if (client.user.id === params.userId) {
      safeSend(client.ws, event);
    }
  }
}

export function broadcastUserAccountUpdated(params: {
  userId: string;
  user: PublicUser | null;
  deleted?: boolean;
}): void {
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    if (client.user.id !== params.userId) continue;

    if (params.deleted || !params.user || !params.user.active) {
      safeSend(client.ws, { type: "session:revoked" });
      client.ws.close(4003, "Account disabled");
      continue;
    }

    client.user = params.user;
    safeSend(client.ws, {
      type: "user:updated",
      user: params.user,
    });
  }
}

export function broadcastAcademicCalendarUpdated(params: {
  academicYear: number;
  actorUserId: string;
}): void {
  const event = {
    type: "calendar:updated",
    academicYear: params.academicYear,
    actorUserId: params.actorUserId,
  };
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    safeSend(client.ws, event);
  }
}

export function broadcastNotificationDispatched(
  notification: NotificationRow
): void {
  const event = {
    type: "notification:received",
    notification: {
      ...notification,
      isRead: false,
      readAt: null,
    },
  };
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    if (doesNotificationTargetUser(notification, client.user)) {
      safeSend(client.ws, event);
    }
  }
}

export function broadcastNotificationDeleted(id: string): void {
  const event = {
    type: "notification:deleted",
    id,
  };
  for (const client of clients) {
    if (!client.authenticated || !client.user) continue;
    safeSend(client.ws, event);
  }
}
