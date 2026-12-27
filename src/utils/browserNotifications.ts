import { NotificationCategory } from "../types/schedule";

export interface AdminNotificationTemplate {
  key: string;
  label: string;
  category: NotificationCategory;
  title: string;
  body: string;
}

export const ADMIN_NOTIFICATION_TEMPLATES: AdminNotificationTemplate[] = [
  {
    key: "subir_evaluaciones",
    label: "Recordar subir evaluaciones",
    category: "evaluaciones",
    title: "Recordatorio: registro de evaluaciones",
    body: "Se recuerda a los docentes actualizar las calificaciones pendientes en la planilla antes del cierre semanal.",
  },
  {
    key: "cambio_actividades",
    label: "Cambio de actividades esta semana",
    category: "cambio_actividades",
    title: "Cambio de actividades programado",
    body: "Esta semana contamos con cambio de actividades en el liceo. Revisa el Calendario Escolar para ver los detalles de la jornada.",
  },
  {
    key: "reunion_consejo",
    label: "Citación a reunión / consejo",
    category: "reunion",
    title: "Citación a Consejo de Profesores",
    body: "Se cita al equipo docente y directivo a reunión institucional. Por favor confirmar asistencia y revisar tabla de temas.",
  },
  {
    key: "cierre_semestre",
    label: "Cierre de semestre y promedios",
    category: "evaluaciones",
    title: "Cierre de semestre y revisión de notas",
    body: "Estamos próximos al cierre de semestre. Verifica que todas las notas estén ingresadas y revisa estudiantes con riesgo Decreto 67.",
  },
  {
    key: "suspension_clases",
    label: "Día sin clases / suspensión",
    category: "calendario",
    title: "Aviso de día sin clases",
    body: "Se informa a toda la comunidad educativa que habrá suspensión de clases según lo registrado en el Calendario Escolar.",
  },
  {
    key: "reunion_apoderados",
    label: "Reunión de apoderados",
    category: "reunion",
    title: "Recordatorio: reunión de apoderados",
    body: "Se recuerda a Profesores Jefe preparar los informes de notas y asistencia para la próxima reunión de apoderados.",
  },
];

export type BrowserNotificationPermissionState =
  | NotificationPermission
  | "unsupported";

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (!isBrowserNotificationSupported()) return "unsupported";
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  if (!isBrowserNotificationSupported()) return "unsupported";
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

/**
 * Displays a native OS / PWA notification via the active Service Worker when installed,
 * falling back cleanly to the Web Notification API in desktop browsers.
 */
export async function showWebOrAppNotification(params: {
  title: string;
  body: string;
  tag?: string;
}): Promise<boolean> {
  if (!isBrowserNotificationSupported()) return false;
  if (Notification.permission !== "granted") return false;

  const opts: NotificationOptions = {
    body: params.body,
    icon: "/pwa-192x192.png",
    badge: "/pwa-192x192.png",
    tag: params.tag,
  };

  try {
    if ("serviceWorker" in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(params.title, opts);
        return true;
      }
    }
  } catch {
    // Fallback to standard Notification constructor below
  }

  try {
    new Notification(params.title, opts);
    return true;
  } catch {
    return false;
  }
}

const NOTIFIED_KEYS_STORAGE = "guacolda_notified_keys_v1";

function loadNotifiedMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(NOTIFIED_KEYS_STORAGE);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

export function hasNotifiedKey(key: string, todayIso: string): boolean {
  if (typeof window === "undefined") return false;
  const map = loadNotifiedMap();
  return map[key] === todayIso;
}

export function markNotifiedKey(key: string, todayIso: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = loadNotifiedMap();
    // Prune older dates to keep storage tiny
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(map)) {
      if (v === todayIso) next[k] = v;
    }
    next[key] = todayIso;
    window.localStorage.setItem(NOTIFIED_KEYS_STORAGE, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}
