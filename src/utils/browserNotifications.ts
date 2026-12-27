import { NotificationCategory } from "../types/schedule";
import {
  fetchVapidPublicKeyApi,
  subscribeWebPushApi,
  unsubscribeWebPushApi,
} from "./api";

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

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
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

// ---------------------------------------------------------------------------
// Synthesized Notification Chime (Web Audio API, works offline & in PWA)
// ---------------------------------------------------------------------------
const SOUND_ENABLED_KEY = "guacolda_notification_sound_v1";
let sharedAudioContext: AudioContext | null = null;
let audioUnlocked = false;

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(SOUND_ENABLED_KEY);
    return stored !== "0";
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOUND_ENABLED_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors
  }
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedAudioContext) return sharedAudioContext;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioContext = new Ctor();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

/**
 * Unlocks Web Audio on the first user gesture so real-time incoming alerts
 * can immediately play their chime under Chrome/Safari autoplay policies.
 */
export function unlockNotificationAudio(): void {
  if (audioUnlocked) return;
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  audioUnlocked = true;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {
      audioUnlocked = false;
    });
  }
}

/**
 * Plays a pleasant, soft two-note institutional bell chime (E6 -> G#6 -> B6)
 * with zero external audio asset dependency.
 */
export function playNotificationChime(options?: { force?: boolean }): boolean {
  if (!options?.force && !isNotificationSoundEnabled()) return false;
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  const scheduleNotes = () => {
    try {
      const now = ctx.currentTime + 0.01;
      const notes = [
        { freq: 880, start: 0, duration: 0.2, gain: 0.14 }, // A5
        { freq: 1174.66, start: 0.11, duration: 0.24, gain: 0.15 }, // D6
        { freq: 1318.51, start: 0.22, duration: 0.34, gain: 0.11 }, // E6
      ];

      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(note.freq, now + note.start);

        gainNode.gain.setValueAtTime(0.0001, now + note.start);
        gainNode.gain.exponentialRampToValueAtTime(
          note.gain,
          now + note.start + 0.02
        );
        gainNode.gain.exponentialRampToValueAtTime(
          0.0001,
          now + note.start + note.duration
        );

        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        osc.start(now + note.start);
        osc.stop(now + note.start + note.duration + 0.03);
      }
      return true;
    } catch {
      return false;
    }
  };

  if (ctx.state === "suspended") {
    void ctx
      .resume()
      .then(() => {
        scheduleNotes();
      })
      .catch(() => {
        // Autoplay policy blocked before user gesture
      });
    return true;
  }

  return scheduleNotes();
}

// ---------------------------------------------------------------------------
// Web Push Subscription Management (Closed-App PWA Notifications)
// ---------------------------------------------------------------------------
function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function waitForServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
    ]);
    return reg;
  } catch {
    return null;
  }
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  const reg = await waitForServiceWorkerRegistration();
  if (!reg || !reg.pushManager) return null;
  try {
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export interface EnablePushResult {
  permission: BrowserNotificationPermissionState;
  webPushActive: boolean;
  error?: string;
}

/**
 * Requests browser notification permission (when invoked from a user click)
 * and registers a VAPID Web Push subscription so installed PWAs receive alerts
 * even when the app and browser are closed.
 */
export async function enableDeviceNotificationsAndPush(): Promise<EnablePushResult> {
  unlockNotificationAudio();
  const permission = await requestBrowserNotificationPermission();
  if (permission !== "granted") {
    return { permission, webPushActive: false };
  }

  if (!isWebPushSupported()) {
    return { permission, webPushActive: false };
  }

  try {
    const reg = await waitForServiceWorkerRegistration();
    if (!reg || !reg.pushManager) {
      return {
        permission,
        webPushActive: false,
        error: "Service Worker aún inicializando. Recarga la app si necesitas alertas en segundo plano.",
      };
    }

    const { publicKey } = await fetchVapidPublicKeyApi();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { permission, webPushActive: false };
    }

    await subscribeWebPushApi({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
    });
    return { permission, webPushActive: true };
  } catch (err) {
    return {
      permission,
      webPushActive: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo registrar el canal push en segundo plano.",
    };
  }
}

/**
 * Silently ensures an already-granted device is subscribed and synced to the
 * authenticated user's account in Turso (never prompts for permission).
 */
export async function syncExistingPushSubscription(): Promise<boolean> {
  if (!isWebPushSupported()) return false;
  if (Notification.permission !== "granted") return false;
  try {
    const reg = await waitForServiceWorkerRegistration();
    if (!reg || !reg.pushManager) return false;
    const { publicKey } = await fetchVapidPublicKeyApi();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return false;
    }
    await subscribeWebPushApi({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function disableDevicePushSubscription(): Promise<void> {
  const sub = await getCurrentPushSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await unsubscribeWebPushApi(endpoint).catch(() => {});
  await sub.unsubscribe().catch(() => {});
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
    silent: false,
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
