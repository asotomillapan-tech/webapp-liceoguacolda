import {
  AttendanceStatus,
  IndividualSupportAction,
  InstitutionalNotification,
  PersonalNote,
  SemesterNumber,
  SystemRole,
} from "../types/schedule";
import { AuthUser } from "./api";

export type RealtimeServerEvent =
  | {
      type: "auth:ok";
      userId: string;
      role: SystemRole;
      schoolVersion: number;
    }
  | {
      type: "school:updated";
      version: number;
      updatedAt: string;
      actorUserId: string;
    }
  | {
      type: "grade:updated";
      action: "set_grade" | "add_column" | "remove_column" | "toggle_lock";
      courseId: string;
      subjectId: string;
      semester: SemesterNumber;
      studentId?: string;
      slotIndex?: number;
      value?: number | null;
      version: number;
      updatedAt: string;
      actorUserId: string;
    }
  | {
      type: "attendance:updated";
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
    }
  | {
      type: "support:created";
      courseId: string;
      id: string;
      action: IndividualSupportAction;
      actorUserId: string;
    }
  | {
      type: "support:updated";
      courseId: string;
      id: string;
      action: IndividualSupportAction;
      actorUserId: string;
    }
  | {
      type: "support:deleted";
      courseId: string;
      id: string;
      actorUserId: string;
    }
  | {
      type: "note:created";
      id: string;
      note: PersonalNote;
    }
  | {
      type: "note:updated";
      id: string;
      note: PersonalNote;
    }
  | {
      type: "note:deleted";
      id: string;
    }
  | {
      type: "user:updated";
      user: AuthUser;
    }
  | {
      type: "calendar:updated";
      academicYear: number;
      actorUserId: string;
    }
  | {
      type: "notification:received";
      notification: InstitutionalNotification;
    }
  | {
      type: "notification:deleted";
      id: string;
    }
  | {
      type: "session:revoked";
    };

export interface RealtimeConnectionHandle {
  disconnect: () => void;
}

export function connectRealtimeClient(options: {
  getToken: () => string | null;
  onEvent: (event: RealtimeServerEvent) => void;
  onReconnect: (schoolVersion: number) => void;
}): RealtimeConnectionHandle {
  let ws: WebSocket | null = null;
  let closedByUser = false;
  let hasConnectedOnce = false;
  let reconnectAttempts = 0;
  let reconnectTimer: number | null = null;
  let pingTimer: number | null = null;

  const clearTimers = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (closedByUser || reconnectTimer !== null) return;
    const token = options.getToken();
    if (!token) return;
    const delayMs = Math.min(10_000, 1000 * Math.pow(2, reconnectAttempts));
    reconnectAttempts = Math.min(reconnectAttempts + 1, 5);
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      openSocket();
    }, delayMs);
  };

  const openSocket = () => {
    if (closedByUser) return;
    const token = options.getToken();
    if (!token) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    try {
      ws = new WebSocket(wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.addEventListener("open", () => {
      const currentToken = options.getToken();
      if (!currentToken || closedByUser) {
        ws?.close();
        return;
      }
      ws?.send(JSON.stringify({ type: "auth", token: currentToken }));
      if (pingTimer !== null) window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, 20_000);
    });

    ws.addEventListener("message", (evt) => {
      let parsed:
        | RealtimeServerEvent
        | { type: "pong" }
        | { type: "auth:error"; error?: string };
      try {
        parsed = JSON.parse(String(evt.data)) as
          | RealtimeServerEvent
          | { type: "pong" }
          | { type: "auth:error"; error?: string };
      } catch {
        return;
      }
      if (!parsed || typeof parsed.type !== "string") return;
      if (parsed.type === "pong") return;

      if (parsed.type === "auth:ok") {
        reconnectAttempts = 0;
        const wasReconnect = hasConnectedOnce;
        hasConnectedOnce = true;
        options.onEvent(parsed);
        if (wasReconnect) {
          options.onReconnect(parsed.schoolVersion);
        }
        return;
      }

      if (parsed.type === "auth:error") {
        closedByUser = true;
        ws?.close();
        return;
      }

      options.onEvent(parsed);
    });

    ws.addEventListener("close", () => {
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      ws = null;
      if (!closedByUser) {
        scheduleReconnect();
      }
    });

    ws.addEventListener("error", () => {
      // Browser always follows error with close event
    });
  };

  const handleVisibility = () => {
    if (document.visibilityState === "visible" && !closedByUser) {
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        clearTimers();
        reconnectAttempts = 0;
        openSocket();
      }
    }
  };

  const handleOnline = () => {
    if (!closedByUser && (!ws || ws.readyState === WebSocket.CLOSED)) {
      clearTimers();
      reconnectAttempts = 0;
      openSocket();
    }
  };

  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("online", handleOnline);

  openSocket();

  return {
    disconnect: () => {
      closedByUser = true;
      clearTimers();
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("online", handleOnline);
      if (ws) {
        try {
          ws.close(1000, "Client logout");
        } catch {
          // ignore
        }
        ws = null;
      }
    },
  };
}
