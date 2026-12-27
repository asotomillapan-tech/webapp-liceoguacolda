import { SchoolData, SemesterNumber, SystemRole } from "../types/schedule";

export type DbMode = "turso" | "local-libsql";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: SystemRole;
  linkedTeacherId: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthStatusResponse {
  needsAdminSetup: boolean;
  suggestedAdminEmail: string;
  envAdminConfigured: boolean;
  dbMode: DbMode;
  tursoConfigured: boolean;
}

export interface SchoolDataRemoteResponse {
  data: SchoolData | null;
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

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error(
      `El servidor respondió en un formato inesperado (${res.status}). Verifica el despliegue de las rutas /api y las variables de entorno.`
    );
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(body.error || `Error ${res.status} al comunicarse con el servidor.`);
  }
  return body;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch("/api/auth/status", { cache: "no-store" });
  return parseJsonOrThrow<AuthStatusResponse>(res);
}

export async function bootstrapAdmin(input: {
  email: string;
  name: string;
  password: string;
}): Promise<{ token: string; expiresAt: string; user: AuthUser }> {
  const res = await fetch("/api/auth/bootstrap-admin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function loginWithPassword(input: {
  email: string;
  password: string;
}): Promise<{ token: string; expiresAt: string; user: AuthUser }> {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow(res);
}

export async function logoutSession(): Promise<void> {
  if (!inMemoryToken) return;
  await fetch("/api/auth/logout", {
    method: "POST",
    headers: getAuthHeaders(),
  }).catch(() => {
    // Best-effort revoke
  });
  inMemoryToken = null;
}

export async function fetchRemoteSchoolData(): Promise<SchoolDataRemoteResponse> {
  const res = await fetch("/api/school-data", {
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
  action: "set_grade" | "add_column";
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
