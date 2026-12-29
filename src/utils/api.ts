import {
  AcademicCalendarEvent,
  AcademicCalendarEventKind,
  AcademicCalendarSettings,
  AttendanceStatus,
  DailyAttendanceRecord,
  IndividualSupportAction,
  InstitutionalNotification,
  NotificationAudienceType,
  NotificationCategory,
  PersonalNote,
  PersonalNoteColor,
  SchoolData,
  SemesterNumber,
  SupportActionStatus,
  SupportActionType,
  SupportTriggerReason,
  SystemRole,
} from "../types/schedule";
import type {
  BulkDeleteEntityType,
  BulkDeleteImpactSummary,
} from "./bulkCleanup";

export type DbMode = "turso" | "local-libsql";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: SystemRole;
  linkedTeacherId: string | null;
  assignedCourseIds?: string[] | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthStatusResponse {
  needsAdminSetup: boolean;
  envAdminConfigured: boolean;
  dbMode: DbMode;
  tursoConfigured: boolean;
}

export interface SchoolDataRemoteResponse {
  data: SchoolData | null;
  unchanged?: boolean;
  scoped?: boolean;
  version: number;
  updatedAt: string | null;
  updatedBy?: string | null;
  dbMode: DbMode;
  tursoConfigured: boolean;
}

// Session token held strictly in memory (never written to localStorage/sessionStorage)
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function getAuthHeaders(extra?: HeadersInit): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  if (extra) {
    if (extra instanceof Headers) {
      extra.forEach((v, k) => {
        headers[k] = v;
      });
    } else if (Array.isArray(extra)) {
      for (const [k, v] of extra) headers[k] = v;
    } else {
      Object.assign(headers, extra);
    }
  }
  return headers;
}

export function extractApiErrorMessage(
  body: unknown,
  status: number,
  fallback?: string
): string {
  const defaultMsg =
    fallback || `Error ${status} al comunicarse con el servidor.`;

  if (typeof body === "string") {
    const trimmed = body.trim();
    return trimmed || defaultMsg;
  }

  if (!body || typeof body !== "object") {
    return defaultMsg;
  }

  const record = body as Record<string, unknown>;
  const rawError = record.error;

  if (typeof rawError === "string" && rawError.trim()) {
    return rawError.trim();
  }

  if (rawError && typeof rawError === "object") {
    const errObj = rawError as Record<string, unknown>;
    const code =
      typeof errObj.code === "string" || typeof errObj.code === "number"
        ? String(errObj.code).trim()
        : "";
    const msg =
      typeof errObj.message === "string" ? errObj.message.trim() : "";

    if (
      /FUNCTION_INVOCATION_FAILED|MIDDLEWARE_INVOCATION_FAILED/i.test(code) ||
      status === 500 ||
      code === "500"
    ) {
      return "Error interno en el servidor de la API (500). Verifica las variables de entorno (TURSO_DATABASE_URL, TURSO_AUTH_TOKEN) y el despliegue en Vercel.";
    }
    if (/FUNCTION_INVOCATION_TIMEOUT/i.test(code) || status === 504) {
      return "El servidor tardó demasiado en responder (504). Intenta nuevamente en unos segundos.";
    }
    if (/NOT_FOUND/i.test(code) || status === 404) {
      return "No se encontró la ruta del servidor (/api). Verifica el despliegue de las funciones API.";
    }
    if (status === 403 || code === "403") {
      return "Acceso denegado por el servidor o el despliegue (403). Recarga la página o revisa los permisos de acceso del sitio.";
    }
    if (msg && msg !== "[object Object]") {
      return code ? `${msg} (${code})` : msg;
    }
    if (code) {
      return `Error del servidor (${code}). Intenta nuevamente o revisa la configuración del despliegue.`;
    }
  }

  if (typeof record.message === "string" && record.message.trim()) {
    return record.message.trim();
  }

  return defaultMsg;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    if (res.redirected && res.url && !res.url.includes("/api/")) {
      throw new Error(
        "La sesión de acceso del navegador fue redirigida antes de llegar al servidor. Recarga la página para renovar la sesión."
      );
    }
    if (res.status === 403) {
      throw new Error(
        "El acceso a /api fue bloqueado por el proxy o la sesión del sitio antes de llegar al servidor (403). Recarga la página para renovar el acceso; si abriste un enlace compartido o externo, verifica los permisos del dominio o inicia sesión nuevamente."
      );
    }
    throw new Error(
      `El servidor respondió en un formato inesperado (${res.status}). Verifica el despliegue de las rutas /api y las variables de entorno.`
    );
  }
  const body = (await res.json().catch(() => ({}))) as { error?: unknown } & T;
  if (!res.ok) {
    throw new Error(extractApiErrorMessage(body, res.status));
  }
  return body;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch("/api/auth/status", {
    cache: "no-store",
    credentials: "include",
    headers: {
      Accept: "application/json",
    },
  });
  return parseJsonOrThrow<AuthStatusResponse>(res);
}

export async function bootstrapAdmin(input: {
  email: string;
  name: string;
  password: string;
  rememberMe?: boolean;
}): Promise<{ token: string; expiresAt: string; user: AuthUser }> {
  const res = await fetch("/api/auth/bootstrap-admin", {
    method: "POST",
    credentials: "include",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function loginWithPassword(input: {
  email: string;
  password: string;
  rememberMe?: boolean;
}): Promise<{ token: string; expiresAt: string; user: AuthUser }> {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "include",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function restoreRememberedSession(): Promise<{
  authenticated: boolean;
  token?: string;
  user?: AuthUser;
}> {
  const res = await fetch("/api/auth/session", {
    cache: "no-store",
    credentials: "include",
    headers: {
      Accept: "application/json",
    },
  });
  if (!res.ok) return { authenticated: false };
  return parseJsonOrThrow(res);
}

export async function logoutSession(): Promise<void> {
  await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "include",
    headers: getAuthHeaders(),
  }).catch(() => {
    // Best-effort revoke
  });
  inMemoryToken = null;
}

export async function fetchRemoteSchoolData(options?: {
  sinceVersion?: number;
  fresh?: boolean;
}): Promise<SchoolDataRemoteResponse> {
  const qs = new URLSearchParams();
  if (
    typeof options?.sinceVersion === "number" &&
    Number.isInteger(options.sinceVersion) &&
    options.sinceVersion > 0
  ) {
    qs.set("sinceVersion", String(options.sinceVersion));
  }
  if (options?.fresh) {
    qs.set("fresh", "1");
  }
  const query = qs.toString();
  const res = await fetch(`/api/school-data${query ? `?${query}` : ""}`, {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  return parseJsonOrThrow<SchoolDataRemoteResponse>(res);
}

export async function saveRemoteSchoolData(
  data: SchoolData
): Promise<{
  ok: boolean;
  version: number;
  updatedAt: string;
  dbMode: DbMode;
  tursoConfigured: boolean;
}> {
  const res = await fetch("/api/school-data", {
    method: "PUT",
    headers: getAuthHeaders(),
    body: JSON.stringify({ data }),
  });
  return parseJsonOrThrow(res);
}

export async function saveRemoteGradeMutation(input: {
  courseId: string;
  subjectId: string;
  semester: SemesterNumber;
  action: "set_grade" | "add_column" | "remove_column" | "toggle_lock";
  studentId?: string;
  slotIndex?: number;
  value?: number | null;
}): Promise<{ ok: boolean; version: number; updatedAt: string }> {
  const res = await fetch("/api/grades", {
    method: "PUT",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function fetchAdminUsers(): Promise<AuthUser[]> {
  const res = await fetch("/api/admin/users", {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  const body = await parseJsonOrThrow<{ users: AuthUser[] }>(res);
  return body.users;
}

export async function createAdminUser(input: {
  email: string;
  name: string;
  role: SystemRole;
  linkedTeacherId: string | null;
  assignedCourseIds?: string[] | null;
  password: string;
}): Promise<AuthUser> {
  const res = await fetch("/api/admin/users", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  const body = await parseJsonOrThrow<{ user: AuthUser }>(res);
  return body.user;
}

export async function updateAdminUser(
  userId: string,
  patch: {
    name?: string;
    role?: SystemRole;
    linkedTeacherId?: string | null;
    assignedCourseIds?: string[] | null;
    active?: boolean;
    password?: string;
  }
): Promise<AuthUser> {
  const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    headers: getAuthHeaders(),
    body: JSON.stringify(patch),
  });
  const body = await parseJsonOrThrow<{ user: AuthUser }>(res);
  return body.user;
}

export async function deleteAdminUser(userId: string): Promise<void> {
  const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

// ---------------------------------------------------------------------------
// Daily Attendance API (P/A binary monthly matrix)
// ---------------------------------------------------------------------------
export interface AttendanceMetaResponse {
  todayIso: string;
  currentMonth: string;
  year: number;
  month: number;
  day: number;
  timezone: string;
  canEdit: boolean;
  assignedCourseIds: string[] | null;
}

export async function fetchAttendanceMeta(): Promise<AttendanceMetaResponse> {
  const res = await fetch("/api/attendance/meta", {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  return parseJsonOrThrow<AttendanceMetaResponse>(res);
}

export async function fetchAttendanceRecords(params?: {
  courseId?: string;
  month?: string;
  year?: string;
}): Promise<{
  records: DailyAttendanceRecord[];
  todayIso: string;
  currentMonth: string;
}> {
  const qs = new URLSearchParams();
  if (params?.courseId) qs.set("courseId", params.courseId);
  if (params?.month) qs.set("month", params.month);
  if (params?.year) qs.set("year", params.year);
  const query = qs.toString();
  const res = await fetch(`/api/attendance${query ? `?${query}` : ""}`, {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  return parseJsonOrThrow(res);
}

export async function saveAttendanceBatch(input: {
  courseId: string;
  entries: Array<{
    studentId: string;
    dateIso: string;
    status: AttendanceStatus | null;
  }>;
}): Promise<{ ok: boolean; savedCount: number; deletedCount: number; updatedAt: string }> {
  const res = await fetch("/api/attendance/batch", {
    method: "PUT",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

// ---------------------------------------------------------------------------
// Individualized Support History & Reminders API
// ---------------------------------------------------------------------------
export async function fetchSupportActions(params?: {
  courseId?: string;
  studentId?: string;
}): Promise<IndividualSupportAction[]> {
  const qs = new URLSearchParams();
  if (params?.courseId) qs.set("courseId", params.courseId);
  if (params?.studentId) qs.set("studentId", params.studentId);
  const query = qs.toString();
  const res = await fetch(`/api/support-actions${query ? `?${query}` : ""}`, {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  const body = await parseJsonOrThrow<{ actions: IndividualSupportAction[] }>(res);
  return body.actions;
}

export async function createSupportActionApi(input: {
  studentId: string;
  courseId: string;
  actionType: SupportActionType;
  summary: string;
  triggerReason: SupportTriggerReason;
  scheduledDate: string;
  status?: SupportActionStatus;
}): Promise<IndividualSupportAction> {
  const res = await fetch("/api/support-actions", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  const body = await parseJsonOrThrow<{ action: IndividualSupportAction }>(res);
  return body.action;
}

export async function updateSupportActionApi(
  id: string,
  patch: {
    actionType?: SupportActionType;
    summary?: string;
    triggerReason?: SupportTriggerReason;
    scheduledDate?: string;
    status?: SupportActionStatus;
  }
): Promise<IndividualSupportAction> {
  const res = await fetch(`/api/support-actions/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: getAuthHeaders(),
    body: JSON.stringify(patch),
  });
  const body = await parseJsonOrThrow<{ action: IndividualSupportAction }>(res);
  return body.action;
}

export async function deleteSupportActionApi(id: string): Promise<void> {
  const res = await fetch(`/api/support-actions/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

// ---------------------------------------------------------------------------
// Personal Notes & Programmable Reminders API (per authenticated user)
// ---------------------------------------------------------------------------
export async function fetchPersonalNotes(): Promise<PersonalNote[]> {
  const res = await fetch("/api/personal-notes", {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  const body = await parseJsonOrThrow<{ notes: PersonalNote[] }>(res);
  return body.notes;
}

export async function createPersonalNoteApi(input: {
  title: string;
  content?: string;
  color?: PersonalNoteColor;
  dueDate?: string | null;
  pinned?: boolean;
}): Promise<PersonalNote> {
  const res = await fetch("/api/personal-notes", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  const body = await parseJsonOrThrow<{ note: PersonalNote }>(res);
  return body.note;
}

export async function updatePersonalNoteApi(
  id: string,
  patch: {
    title?: string;
    content?: string;
    color?: PersonalNoteColor;
    dueDate?: string | null;
    completed?: boolean;
    pinned?: boolean;
  }
): Promise<PersonalNote> {
  const res = await fetch(`/api/personal-notes/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: getAuthHeaders(),
    body: JSON.stringify(patch),
  });
  const body = await parseJsonOrThrow<{ note: PersonalNote }>(res);
  return body.note;
}

export async function deletePersonalNoteApi(id: string): Promise<void> {
  const res = await fetch(`/api/personal-notes/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

// ---------------------------------------------------------------------------
// Academic Calendar API
// ---------------------------------------------------------------------------
export async function fetchAcademicCalendar(year?: number): Promise<{
  settings: AcademicCalendarSettings;
  events: AcademicCalendarEvent[];
}> {
  const qs = year ? `?year=${encodeURIComponent(String(year))}` : "";
  const res = await fetch(`/api/academic-calendar${qs}`, {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  return parseJsonOrThrow(res);
}

export async function saveAcademicCalendarSettingsApi(input: {
  academicYear: number;
  startDate: string;
  endDate: string;
}): Promise<AcademicCalendarSettings> {
  const res = await fetch("/api/academic-calendar/settings", {
    method: "PUT",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  const body = await parseJsonOrThrow<{ settings: AcademicCalendarSettings }>(res);
  return body.settings;
}

export async function createAcademicCalendarEventApi(input: {
  academicYear: number;
  startDate: string;
  endDate?: string;
  kind: AcademicCalendarEventKind;
  title: string;
  description?: string;
  notifyAll?: boolean;
}): Promise<AcademicCalendarEvent> {
  const res = await fetch("/api/academic-calendar/events", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  const body = await parseJsonOrThrow<{ event: AcademicCalendarEvent }>(res);
  return body.event;
}

export async function updateAcademicCalendarEventApi(
  id: string,
  patch: {
    startDate?: string;
    endDate?: string;
    kind?: AcademicCalendarEventKind;
    title?: string;
    description?: string;
    notifyAll?: boolean;
  }
): Promise<AcademicCalendarEvent> {
  const res = await fetch(
    `/api/academic-calendar/events/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: getAuthHeaders(),
      body: JSON.stringify(patch),
    }
  );
  const body = await parseJsonOrThrow<{ event: AcademicCalendarEvent }>(res);
  return body.event;
}

export async function deleteAcademicCalendarEventApi(id: string): Promise<void> {
  const res = await fetch(
    `/api/academic-calendar/events/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: getAuthHeaders(),
    }
  );
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

// ---------------------------------------------------------------------------
// Institutional Notifications API
// ---------------------------------------------------------------------------
export async function fetchUserNotifications(): Promise<
  InstitutionalNotification[]
> {
  const res = await fetch("/api/notifications", {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  const body = await parseJsonOrThrow<{
    notifications: InstitutionalNotification[];
  }>(res);
  return body.notifications;
}

export async function markNotificationReadApi(id: string): Promise<void> {
  const res = await fetch(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    {
      method: "POST",
      headers: getAuthHeaders(),
    }
  );
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function markAllNotificationsReadApi(): Promise<void> {
  const res = await fetch("/api/notifications/read-all", {
    method: "POST",
    headers: getAuthHeaders(),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function fetchAdminNotifications(): Promise<
  InstitutionalNotification[]
> {
  const res = await fetch("/api/admin/notifications", {
    cache: "no-store",
    headers: getAuthHeaders(),
  });
  const body = await parseJsonOrThrow<{
    notifications: InstitutionalNotification[];
  }>(res);
  return body.notifications;
}

export async function createAdminNotificationApi(input: {
  title: string;
  body: string;
  category?: NotificationCategory;
  templateKey?: string | null;
  audienceType: NotificationAudienceType;
  targetRoles?: SystemRole[] | null;
  targetUserIds?: string[] | null;
  scheduledFor?: string | null;
}): Promise<InstitutionalNotification> {
  const res = await fetch("/api/admin/notifications", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  const body = await parseJsonOrThrow<{
    notification: InstitutionalNotification;
  }>(res);
  return body.notification;
}

export async function deleteAdminNotificationApi(id: string): Promise<void> {
  const res = await fetch(
    `/api/admin/notifications/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: getAuthHeaders(),
    }
  );
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

// ---------------------------------------------------------------------------
// Web Push Subscription API (Closed-App PWA Notifications)
// ---------------------------------------------------------------------------
export async function fetchVapidPublicKeyApi(): Promise<{
  publicKey: string;
  subscribedCount: number;
}> {
  const res = await fetch("/api/push/vapid-public-key", {
    cache: "no-store",
    credentials: "include",
    headers: getAuthHeaders(),
  });
  return parseJsonOrThrow<{ publicKey: string; subscribedCount: number }>(res);
}

export async function subscribeWebPushApi(subscription: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}): Promise<{ ok: boolean; subscribedCount: number }> {
  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    credentials: "include",
    headers: getAuthHeaders(),
    body: JSON.stringify({ subscription }),
  });
  return parseJsonOrThrow<{ ok: boolean; subscribedCount: number }>(res);
}

export async function unsubscribeWebPushApi(
  endpoint: string
): Promise<{ ok: boolean; subscribedCount: number }> {
  const res = await fetch("/api/push/unsubscribe", {
    method: "POST",
    credentials: "include",
    headers: getAuthHeaders(),
    body: JSON.stringify({ endpoint }),
  });
  return parseJsonOrThrow<{ ok: boolean; subscribedCount: number }>(res);
}

export async function sendTestWebPushApi(): Promise<{
  ok: boolean;
  pushResult: {
    targetedDevices: number;
    delivered: number;
    removedExpired: number;
    failed: number;
  };
}> {
  const res = await fetch("/api/push/test", {
    method: "POST",
    credentials: "include",
    headers: getAuthHeaders(),
  });
  return parseJsonOrThrow(res);
}

// ---------------------------------------------------------------------------
// Admin Bulk Delete API (Teachers, Students, Courses)
// ---------------------------------------------------------------------------
export interface AdminBulkDeleteResponse {
  ok: boolean;
  deletedIds: string[];
  impact: BulkDeleteImpactSummary;
  relatedAttendanceDeleted: number;
  relatedSupportDeleted: number;
  unlinkedAccountsCount: number;
  version: number;
  updatedAt: string;
  data: SchoolData;
}

export async function bulkDeleteAdminEntitiesApi(
  entityType: BulkDeleteEntityType,
  ids: string[]
): Promise<AdminBulkDeleteResponse> {
  const res = await fetch("/api/admin/bulk-delete", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ entityType, ids }),
  });
  return parseJsonOrThrow<AdminBulkDeleteResponse>(res);
}
