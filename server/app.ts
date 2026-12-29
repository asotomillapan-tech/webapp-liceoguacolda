import express from "express";
import {
  isValidGeminiApiKey,
  runEvaluateRequest,
  runEvaluateSchedule,
} from "./decisions.ts";
import {
  checkDbHealth,
  getDbMode,
  getTursoError,
  isTursoConfigured,
  readSchoolStateParsed,
  sanitizeDbError,
  writeSchoolStateRow,
} from "./db.ts";
import {
  type AccountRole,
  authenticateRequest,
  authenticateToken,
  checkLoginRateLimit,
  clearLoginFailures,
  clearRememberSessionCookie,
  countAdminUsers,
  createSessionForUser,
  createUserAccount,
  deleteUserAccount,
  extractRememberCookieToken,
  findUserByEmailWithHash,
  getAuthStatus,
  getEnvAdminConfig,
  hashToken,
  isSameOriginRequest,
  listUsers,
  normalizeAssignedCourseIds,
  normalizeEmail,
  recordLoginFailure,
  revokeSession,
  setRememberSessionCookie,
  syncEnvAdminAccount,
  updateUserAccount,
  validateRole,
  verifyPassword,
} from "./auth.ts";
import {
  type AttendanceStatus,
  createSupportAction,
  deleteSupportAction,
  findSupportActionById,
  getChileTodayInfo,
  isEditableAttendanceDate,
  isValidDateIso,
  isValidMonthIso,
  queryAttendanceRecords,
  querySupportActions,
  updateSupportAction,
  upsertAttendanceBatch,
  validateActionStatus,
  validateActionType,
  validateTriggerReason,
} from "./attendance.ts";
import {
  createPersonalNoteForUser,
  deletePersonalNoteForUser,
  listPersonalNotesForUser,
  updatePersonalNoteForUser,
  validateNoteColor,
} from "./personalNotes.ts";
import {
  createAcademicCalendarEvent,
  deleteAcademicCalendarEvent,
  getAcademicCalendarForYear,
  updateAcademicCalendarEvent,
  upsertAcademicCalendarSettings,
} from "./academicCalendar.ts";
import {
  createNotificationRecord,
  deleteNotificationById,
  dispatchDueScheduledNotifications,
  listAllAdminNotifications,
  listNotificationsForUser,
  markAllNotificationsReadForUser,
  markNotificationRead,
} from "./notifications.ts";
import {
  type StoredSchoolPayload,
  getTeacherDivisionForPair,
  getTeacherHomeroomCourseId,
  getTeacherVisibleCourseIds,
  scopeSchoolDataForUser,
} from "./schoolScope.ts";
import {
  broadcastAcademicCalendarUpdated,
  broadcastAttendanceUpdated,
  broadcastGradeUpdated,
  broadcastNotificationDeleted,
  broadcastNotificationDispatched,
  broadcastPersonalNoteEvent,
  broadcastSchoolUpdated,
  broadcastSupportEvent,
  broadcastUserAccountUpdated,
} from "./realtime.ts";
import { executeAdminBulkDelete } from "./bulkCleanup.ts";
import type { BulkDeleteEntityType } from "../src/utils/bulkCleanup.ts";
import {
  countPushSubscriptionsForUser,
  getPublicVapidKey,
  removePushSubscriptionForUser,
  savePushSubscriptionForUser,
  sendWebPushForNotification,
  sendWebPushToUsers,
  validatePushSubscriptionInput,
} from "./webPush.ts";

async function loadStoredSchoolPayload(): Promise<StoredSchoolPayload | null> {
  const cached = await readSchoolStateParsed<StoredSchoolPayload>();
  return cached ? cached.data : null;
}

function getClientIp(req: express.Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function isValidNotificationId(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return trimmed.length >= 1 && trimmed.length <= 120;
}

function teacherTeachesPair(
  school: StoredSchoolPayload,
  teacherId: string,
  courseId: string,
  subjectId: string
): boolean {
  const hasEntry = (school.entries ?? []).some(
    (e) =>
      e.courseId === courseId &&
      e.subjectId === subjectId &&
      (e.teacherId === teacherId || e.secondaryTeacherId === teacherId)
  );
  if (hasEntry) return true;
  return (school.requirements ?? []).some(
    (r) =>
      r.courseId === courseId &&
      r.subjectId === subjectId &&
      (r.preferredTeacherId === teacherId || r.secondaryTeacherId === teacherId)
  );
}

function isStoredColumnLocked(
  school: StoredSchoolPayload,
  courseId: string,
  subjectId: string,
  semester: 1 | 2,
  slotIndex: number
): boolean {
  const cfg = (school.gradebook?.columns ?? []).find(
    (c) => c.courseId === courseId && c.subjectId === subjectId
  );
  const locked = cfg?.semesters?.[String(semester)]?.lockedIndices;
  return Array.isArray(locked) && locked.includes(slotIndex);
}

export function createApiApp(options?: { finalizeApi404?: boolean }): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  app.use(express.json({ limit: "6mb" }));

  // Handle malformed JSON payloads gracefully for API routes
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof SyntaxError && "body" in err) {
        res.status(400).json({ error: "Cuerpo JSON malformado." });
        return;
      }
      next(err);
    }
  );

  // Health (public)
  app.get("/api/health", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const db = await checkDbHealth();
    res.json({
      ok: db.ok,
      dbMode: db.mode,
      tursoConfigured: db.tursoConfigured && db.mode === "turso",
      tursoError: db.tursoError,
      geminiConfigured: isValidGeminiApiKey(process.env.GEMINI_API_KEY),
    });
  });

  // Auth status (public)
  app.get("/api/auth/status", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const status = await getAuthStatus();
      res.json({
        ...status,
        dbMode: getDbMode(),
        tursoConfigured: isTursoConfigured() && getDbMode() === "turso",
        tursoError: getTursoError(),
      });
    } catch (err) {
      res.status(503).json({
        error: sanitizeDbError(err),
      });
    }
  });

  // One-time bootstrap admin setup (only when ADMIN_PASSWORD is not set and 0 admins exist)
  app.post("/api/auth/bootstrap-admin", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const ipKey = getClientIp(req);
    const limit = checkLoginRateLimit(ipKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Demasiados intentos. Intenta nuevamente en ${Math.ceil(
          limit.retryAfterSeconds / 60
        )} minuto(s).`,
      });
      return;
    }
    try {
      const envCfg = getEnvAdminConfig();
      if (envCfg.password) {
        recordLoginFailure(ipKey);
        res.status(403).json({
          error:
            "La cuenta administradora ya está configurada por variables de entorno.",
        });
        return;
      }
      const existingAdmins = await countAdminUsers();
      if (existingAdmins > 0) {
        recordLoginFailure(ipKey);
        res.status(409).json({
          error: "Ya existe una cuenta administradora registrada.",
        });
        return;
      }

      const email = normalizeEmail(req.body?.email);
      const name =
        typeof req.body?.name === "string" && req.body.name.trim().length >= 2
          ? req.body.name.trim().slice(0, 120)
          : "Coordinación Técnico Pedagógica";
      const password =
        typeof req.body?.password === "string" ? req.body.password : "";

      if (!email) {
        res.status(400).json({ error: "Ingresa un correo electrónico válido." });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({
          error: "La contraseña debe tener entre 6 y 128 caracteres.",
        });
        return;
      }

      const rememberMe = Boolean(req.body?.rememberMe);
      const user = await createUserAccount({
        email,
        name,
        role: "administrador",
        linkedTeacherId: null,
        password,
      });
      const session = await createSessionForUser(user.id, { rememberMe });
      if (rememberMe) {
        setRememberSessionCookie(req, res, session.token);
      } else {
        clearRememberSessionCookie(req, res);
      }
      res.status(201).json({
        token: session.token,
        expiresAt: session.expiresAt,
        user,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.toLowerCase().includes("unique")) {
        res.status(409).json({ error: "Ese correo ya está registrado." });
        return;
      }
      res.status(500).json({ error: "No se pudo crear la cuenta administradora." });
    }
  });

  // Sign in
  app.post("/api/auth/login", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const ipKey = getClientIp(req);
    const limit = checkLoginRateLimit(ipKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Demasiados intentos fallidos. Intenta nuevamente en ${Math.ceil(
          limit.retryAfterSeconds / 60
        )} minuto(s).`,
      });
      return;
    }

    try {
      await syncEnvAdminAccount();
      const email = normalizeEmail(req.body?.email);
      const password =
        typeof req.body?.password === "string" ? req.body.password : "";

      if (!email || !password) {
        res.status(400).json({ error: "Ingresa correo y contraseña." });
        return;
      }

      const found = await findUserByEmailWithHash(email);
      if (!found || !found.user.active) {
        recordLoginFailure(ipKey);
        res.status(401).json({ error: "Correo o contraseña incorrectos." });
        return;
      }

      const valid = await verifyPassword(password, found.passwordHash);
      if (!valid) {
        recordLoginFailure(ipKey);
        res.status(401).json({ error: "Correo o contraseña incorrectos." });
        return;
      }

      clearLoginFailures(ipKey);
      const rememberMe = Boolean(req.body?.rememberMe);
      const session = await createSessionForUser(found.user.id, { rememberMe });
      if (rememberMe) {
        setRememberSessionCookie(req, res, session.token);
      } else {
        clearRememberSessionCookie(req, res);
      }
      res.json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: found.user,
      });
    } catch {
      res.status(500).json({ error: "Error al iniciar sesión." });
    }
  });

  // Restore remembered session from HttpOnly cookie (never stored in localStorage)
  app.get("/api/auth/session", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isSameOriginRequest(req)) {
      res.status(403).json({ error: "Origen no autorizado." });
      return;
    }
    try {
      const cookieToken = extractRememberCookieToken(req);
      if (!cookieToken) {
        res.json({ authenticated: false });
        return;
      }
      const session = await authenticateToken(cookieToken);
      if (!session) {
        clearRememberSessionCookie(req, res);
        res.json({ authenticated: false });
        return;
      }
      res.json({
        authenticated: true,
        token: cookieToken,
        user: session.user,
      });
    } catch {
      res.json({ authenticated: false });
    }
  });

  // Sign out
  app.post("/api/auth/logout", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isSameOriginRequest(req)) {
      res.status(403).json({ error: "Origen no autorizado." });
      return;
    }
    try {
      const auth = await authenticateRequest(req);
      if (auth) {
        await revokeSession(auth.tokenHash);
      }
      const cookieToken = extractRememberCookieToken(req);
      if (cookieToken) {
        await revokeSession(hashToken(cookieToken));
      }
      clearRememberSessionCookie(req, res);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo cerrar la sesión." });
    }
  });

  // Current user
  app.get("/api/auth/me", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Sesión no válida o expirada." });
        return;
      }
      res.json({
        user: auth.user,
        dbMode: getDbMode(),
        tursoConfigured: isTursoConfigured() && getDbMode() === "turso",
      });
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  // Read role-scoped SchoolData state (authenticated users, cached + conditional sinceVersion)
  app.get("/api/school-data", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión para acceder." });
        return;
      }
      const bypassCache = req.query.fresh === "1";
      const sinceVersionRaw =
        typeof req.query.sinceVersion === "string"
          ? Number.parseInt(req.query.sinceVersion, 10)
          : NaN;
      const cached = await readSchoolStateParsed<StoredSchoolPayload>({
        bypassCache,
      });
      if (!cached) {
        res.json({
          data: null,
          unchanged: false,
          scoped: auth.user.role !== "administrador",
          version: 0,
          updatedAt: null,
          dbMode: getDbMode(),
          tursoConfigured: isTursoConfigured() && getDbMode() === "turso",
        });
        return;
      }
      if (Number.isInteger(sinceVersionRaw) && sinceVersionRaw >= cached.version) {
        res.json({
          data: null,
          unchanged: true,
          scoped: auth.user.role !== "administrador",
          version: cached.version,
          updatedAt: cached.updatedAt,
          updatedBy: cached.updatedBy,
          dbMode: getDbMode(),
          tursoConfigured: isTursoConfigured() && getDbMode() === "turso",
        });
        return;
      }
      const projected = scopeSchoolDataForUser(cached.data, auth.user);
      res.json({
        data: projected,
        unchanged: false,
        scoped: auth.user.role !== "administrador",
        version: cached.version,
        updatedAt: cached.updatedAt,
        updatedBy: cached.updatedBy,
        dbMode: getDbMode(),
        tursoConfigured: isTursoConfigured() && getDbMode() === "turso",
      });
    } catch {
      res.status(500).json({ error: "No se pudieron leer los datos guardados." });
    }
  });

  // Save full SchoolData state (Administrator only) + real-time broadcast
  app.put("/api/school-data", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión para guardar." });
        return;
      }
      if (auth.user.role !== "administrador") {
        res.status(403).json({
          error: "Solo Administración puede reemplazar el estado completo del liceo.",
        });
        return;
      }
      const payload = req.body?.data;
      if (
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload) ||
        !Array.isArray(payload.courses) ||
        !Array.isArray(payload.subjects) ||
        !Array.isArray(payload.teachers) ||
        !Array.isArray(payload.blocks) ||
        !Array.isArray(payload.entries) ||
        !Array.isArray(payload.requirements)
      ) {
        res.status(400).json({ error: "Formato de datos del establecimiento inválido." });
        return;
      }
      const saved = await writeSchoolStateRow(
        JSON.stringify(payload),
        auth.user.email,
        payload
      );
      broadcastSchoolUpdated({
        version: saved.version,
        updatedAt: saved.updatedAt,
        actorUserId: auth.user.id,
      });
      res.json({
        ok: true,
        version: saved.version,
        updatedAt: saved.updatedAt,
        dbMode: getDbMode(),
        tursoConfigured: isTursoConfigured() && getDbMode() === "turso",
      });
    } catch {
      res.status(500).json({ error: "No se pudo guardar en la base de datos." });
    }
  });

  // Granular grade/column update (Admin or Teachers on their own unlocked pairs) + scoped real-time broadcast
  app.put("/api/grades", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión para registrar notas." });
        return;
      }

      const { courseId, subjectId, semester, action, studentId, slotIndex, value } =
        req.body ?? {};
      if (
        typeof courseId !== "string" ||
        typeof subjectId !== "string" ||
        (semester !== 1 && semester !== 2)
      ) {
        res.status(400).json({ error: "Parámetros de asignatura o semestre inválidos." });
        return;
      }

      const cached = await readSchoolStateParsed<StoredSchoolPayload>();
      if (!cached) {
        res.status(404).json({ error: "No hay datos base inicializados en el servidor." });
        return;
      }
      // Clone safely before mutating so in-memory cache stays immutable until DB write succeeds
      const school = structuredClone(cached.data);

      if (auth.user.role !== "administrador") {
        if (
          !auth.user.linkedTeacherId ||
          !teacherTeachesPair(school, auth.user.linkedTeacherId, courseId, subjectId)
        ) {
          res.status(403).json({
            error: "No tienes permiso para modificar calificaciones de esta asignatura.",
          });
          return;
        }
      }

      if (!school.gradebook) {
        school.gradebook = {
          students: [],
          columns: [],
          grades: [],
          subjectOrderByCourse: {},
        };
      }
      const gb = school.gradebook;
      if (!Array.isArray(gb.columns)) gb.columns = [];
      if (!Array.isArray(gb.grades)) gb.grades = [];

      let broadcastAction: "set_grade" | "add_column" | "remove_column" | "toggle_lock";
      let normalizedValue: number | null | undefined = undefined;

      if (action === "add_column") {
        broadcastAction = "add_column";
        let cfg = gb.columns.find(
          (c) => c.courseId === courseId && c.subjectId === subjectId
        );
        if (!cfg) {
          cfg = {
            courseId,
            subjectId,
            semesters: {
              "1": { count: 1, lockedIndices: [] },
              "2": { count: 1, lockedIndices: [] },
            },
          };
          gb.columns.push(cfg);
        }
        const semKey = String(semester);
        const semCfg = cfg.semesters[semKey] ?? { count: 1, lockedIndices: [] };
        semCfg.count = Math.min(20, semCfg.count + 1);
        cfg.semesters[semKey] = semCfg;
      } else if (action === "remove_column") {
        broadcastAction = "remove_column";
        const cfg = gb.columns.find(
          (c) => c.courseId === courseId && c.subjectId === subjectId
        );
        const semKey = String(semester);
        const semCfg = cfg?.semesters?.[semKey];
        if (!cfg || !semCfg || semCfg.count <= 1) {
          res.status(400).json({ error: "No se puede quitar la columna Nota 1." });
          return;
        }
        const lastIdx = semCfg.count - 1;
        const hasValues = gb.grades.some(
          (g) =>
            g.courseId === courseId &&
            g.subjectId === subjectId &&
            g.semester === semester &&
            g.slotIndex === lastIdx &&
            g.value !== null
        );
        if (hasValues) {
          res.status(400).json({ error: "La última columna tiene calificaciones registradas." });
          return;
        }
        if (
          auth.user.role !== "administrador" &&
          Array.isArray(semCfg.lockedIndices) &&
          semCfg.lockedIndices.includes(lastIdx)
        ) {
          res.status(403).json({ error: "Esta columna está bloqueada por Administración." });
          return;
        }
        semCfg.count = lastIdx;
        semCfg.lockedIndices = (semCfg.lockedIndices ?? []).filter((i) => i < lastIdx);
      } else if (action === "toggle_lock") {
        if (auth.user.role !== "administrador") {
          res.status(403).json({ error: "Solo Administración puede bloquear columnas." });
          return;
        }
        if (
          typeof slotIndex !== "number" ||
          !Number.isInteger(slotIndex) ||
          slotIndex < 0 ||
          slotIndex > 19
        ) {
          res.status(400).json({ error: "Índice de columna inválido." });
          return;
        }
        broadcastAction = "toggle_lock";
        let cfg = gb.columns.find(
          (c) => c.courseId === courseId && c.subjectId === subjectId
        );
        if (!cfg) {
          cfg = {
            courseId,
            subjectId,
            semesters: {
              "1": { count: Math.max(1, slotIndex + 1), lockedIndices: [] },
              "2": { count: Math.max(1, slotIndex + 1), lockedIndices: [] },
            },
          };
          gb.columns.push(cfg);
        }
        const semKey = String(semester);
        const semCfg = cfg.semesters[semKey] ?? {
          count: Math.max(1, slotIndex + 1),
          lockedIndices: [],
        };
        const exists = semCfg.lockedIndices.includes(slotIndex);
        semCfg.lockedIndices = exists
          ? semCfg.lockedIndices.filter((i) => i !== slotIndex)
          : [...semCfg.lockedIndices, slotIndex].sort((a, b) => a - b);
        cfg.semesters[semKey] = semCfg;
      } else if (action === "set_grade") {
        broadcastAction = "set_grade";
        if (
          typeof studentId !== "string" ||
          typeof slotIndex !== "number" ||
          !Number.isInteger(slotIndex) ||
          slotIndex < 0 ||
          slotIndex > 19
        ) {
          res.status(400).json({ error: "Parámetros de estudiante o columna inválidos." });
          return;
        }
        if (
          value !== null &&
          (typeof value !== "number" ||
            !Number.isFinite(value) ||
            value < 2.0 ||
            value > 7.0)
        ) {
          res.status(400).json({ error: "La nota debe estar entre 2,0 y 7,0." });
          return;
        }
        if (
          auth.user.role !== "administrador" &&
          isStoredColumnLocked(school, courseId, subjectId, semester, slotIndex)
        ) {
          res.status(403).json({
            error: "Esta columna está bloqueada por Administración.",
          });
          return;
        }
        const studentInCourse = (gb.students ?? []).some(
          (s) => s.id === studentId && s.courseId === courseId
        );
        if (!studentInCourse) {
          res.status(400).json({
            error: "El estudiante no pertenece a este curso.",
          });
          return;
        }
        if (auth.user.role !== "administrador" && auth.user.linkedTeacherId) {
          const teacherDiv = getTeacherDivisionForPair(
            school,
            auth.user.linkedTeacherId,
            courseId,
            subjectId
          );
          if (teacherDiv === null) {
            res.status(403).json({
              error: "No tienes permiso para modificar calificaciones de esta asignatura.",
            });
            return;
          }
          if (teacherDiv === 0 || teacherDiv === 1) {
            const assignedDiv =
              gb.subjectDivisions?.[`${courseId}|${subjectId}`]?.[studentId];
            if (assignedDiv !== teacherDiv) {
              res.status(403).json({
                error:
                  "Solo puedes editar calificaciones de los estudiantes asignados a tu división.",
              });
              return;
            }
          }
        }

        const idx = gb.grades.findIndex(
          (g) =>
            g.studentId === studentId &&
            g.courseId === courseId &&
            g.subjectId === subjectId &&
            g.semester === semester &&
            g.slotIndex === slotIndex
        );
        if (value === null) {
          normalizedValue = null;
          if (idx >= 0) gb.grades.splice(idx, 1);
        } else {
          const rounded = Math.round(value * 10) / 10;
          normalizedValue = rounded;
          if (idx >= 0) {
            gb.grades[idx] = { ...gb.grades[idx], value: rounded };
          } else {
            gb.grades.push({
              studentId,
              courseId,
              subjectId,
              semester,
              slotIndex,
              value: rounded,
            });
          }
        }
      } else {
        res.status(400).json({ error: "Acción de calificación no soportada." });
        return;
      }

      const saved = await writeSchoolStateRow(
        JSON.stringify(school),
        auth.user.email,
        school
      );
      broadcastGradeUpdated({
        action: broadcastAction,
        courseId,
        subjectId,
        semester,
        studentId: typeof studentId === "string" ? studentId : undefined,
        slotIndex: typeof slotIndex === "number" ? slotIndex : undefined,
        value: normalizedValue,
        version: saved.version,
        updatedAt: saved.updatedAt,
        actorUserId: auth.user.id,
        school,
      });
      res.json({
        ok: true,
        version: saved.version,
        updatedAt: saved.updatedAt,
      });
    } catch {
      res.status(500).json({ error: "No se pudo actualizar la calificación." });
    }
  });

  // Admin: User accounts management
  app.get("/api/admin/users", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      if (auth.user.role !== "administrador") {
        res.status(403).json({ error: "Solo Administración puede gestionar cuentas." });
        return;
      }
      const users = await listUsers();
      res.json({ users });
    } catch {
      res.status(500).json({ error: "No se pudo obtener el listado de cuentas." });
    }
  });

  app.post("/api/admin/users", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      if (auth.user.role !== "administrador") {
        res.status(403).json({ error: "Solo Administración puede crear cuentas." });
        return;
      }

      const email = normalizeEmail(req.body?.email);
      const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
      const role = validateRole(req.body?.role);
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      const linkedTeacherId =
        typeof req.body?.linkedTeacherId === "string" &&
        req.body.linkedTeacherId.trim().length > 0
          ? req.body.linkedTeacherId.trim()
          : null;
      const assignedCourseIds =
        role === "inspector_piso"
          ? normalizeAssignedCourseIds(req.body?.assignedCourseIds)
          : null;

      if (!email) {
        res.status(400).json({ error: "Ingresa un correo electrónico válido." });
        return;
      }
      if (name.length < 2 || name.length > 120) {
        res.status(400).json({ error: "Ingresa un nombre válido (2–120 caracteres)." });
        return;
      }
      if (!role) {
        res.status(400).json({ error: "Rol inválido." });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({
          error: "La contraseña debe tener entre 6 y 128 caracteres.",
        });
        return;
      }

      const user = await createUserAccount({
        email,
        name,
        role,
        linkedTeacherId:
          role === "docente" || role === "profesor_jefe" ? linkedTeacherId : null,
        assignedCourseIds,
        password,
      });
      res.status(201).json({ user });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.toLowerCase().includes("unique")) {
        res.status(409).json({ error: "Ya existe una cuenta con ese correo." });
        return;
      }
      res.status(500).json({ error: "No se pudo crear la cuenta." });
    }
  });

  app.patch("/api/admin/users/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      if (auth.user.role !== "administrador") {
        res.status(403).json({ error: "Solo Administración puede modificar cuentas." });
        return;
      }

      const userId = req.params.id;
      const patch: {
        name?: string;
        role?: AccountRole;
        linkedTeacherId?: string | null;
        assignedCourseIds?: string[] | null;
        active?: boolean;
        password?: string;
      } = {};

      if (req.body?.name !== undefined) {
        if (typeof req.body.name !== "string" || req.body.name.trim().length < 2) {
          res.status(400).json({ error: "Nombre inválido." });
          return;
        }
        patch.name = req.body.name.trim().slice(0, 120);
      }
      if (req.body?.role !== undefined) {
        const role = validateRole(req.body.role);
        if (!role) {
          res.status(400).json({ error: "Rol inválido." });
          return;
        }
        if (userId === auth.user.id && role !== "administrador") {
          res.status(400).json({ error: "No puedes quitarte el rol de Administrador." });
          return;
        }
        patch.role = role;
      }
      if (req.body?.linkedTeacherId !== undefined) {
        patch.linkedTeacherId =
          typeof req.body.linkedTeacherId === "string" &&
          req.body.linkedTeacherId.trim().length > 0
            ? req.body.linkedTeacherId.trim()
            : null;
      }
      if (req.body?.assignedCourseIds !== undefined) {
        patch.assignedCourseIds = normalizeAssignedCourseIds(
          req.body.assignedCourseIds
        );
      }
      if (req.body?.active !== undefined) {
        if (typeof req.body.active !== "boolean") {
          res.status(400).json({ error: "Estado inválido." });
          return;
        }
        if (userId === auth.user.id && !req.body.active) {
          res.status(400).json({ error: "No puedes desactivar tu propia cuenta." });
          return;
        }
        patch.active = req.body.active;
      }
      if (req.body?.password !== undefined && req.body.password !== "") {
        if (
          typeof req.body.password !== "string" ||
          req.body.password.length < 6 ||
          req.body.password.length > 128
        ) {
          res.status(400).json({
            error: "La nueva contraseña debe tener entre 6 y 128 caracteres.",
          });
          return;
        }
        patch.password = req.body.password;
      }

      const updated = await updateUserAccount(userId, patch);
      if (!updated) {
        res.status(404).json({ error: "Cuenta no encontrada." });
        return;
      }
      broadcastUserAccountUpdated({ userId: updated.id, user: updated });
      res.json({ user: updated });
    } catch {
      res.status(500).json({ error: "No se pudo actualizar la cuenta." });
    }
  });

  // ---------------------------------------------------------------------------
  // Daily Attendance (Monthly matrix, binary P/A, edited ONLY by Inspector de Piso)
  // ---------------------------------------------------------------------------
  app.get("/api/attendance/meta", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const today = getChileTodayInfo();
      res.json({
        ...today,
        timezone: "America/Santiago",
        canEdit: auth.user.role === "inspector_piso",
        assignedCourseIds: auth.user.assignedCourseIds,
      });
    } catch {
      res.status(500).json({ error: "No se pudo obtener la fecha del servidor." });
    }
  });

  app.get("/api/attendance", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }

      const courseIdParam =
        typeof req.query.courseId === "string" && req.query.courseId.trim()
          ? req.query.courseId.trim()
          : null;
      const monthParam =
        typeof req.query.month === "string" && isValidMonthIso(req.query.month.trim())
          ? req.query.month.trim()
          : null;
      const yearParam =
        typeof req.query.year === "string" && /^\d{4}$/.test(req.query.year.trim())
          ? req.query.year.trim()
          : null;

      let allowedCourseIds: string[] | null = null;
      if (
        auth.user.role === "administrador" ||
        auth.user.role === "inspector_general" ||
        auth.user.role === "coordinador_convivencia"
      ) {
        allowedCourseIds = null;
      } else if (auth.user.role === "inspector_piso") {
        allowedCourseIds = auth.user.assignedCourseIds; // null = all courses
      } else {
        const school = await loadStoredSchoolPayload();
        allowedCourseIds = getTeacherVisibleCourseIds(
          school,
          auth.user.linkedTeacherId,
          auth.user.role === "profesor_jefe"
        );
      }

      if (
        courseIdParam &&
        allowedCourseIds !== null &&
        !allowedCourseIds.includes(courseIdParam)
      ) {
        res.status(403).json({
          error: "No tienes permiso para ver la asistencia de este curso.",
        });
        return;
      }

      const records = await queryAttendanceRecords({
        allowedCourseIds,
        courseId: courseIdParam,
        month: monthParam,
        year: yearParam,
      });

      const today = getChileTodayInfo();
      res.json({
        records,
        todayIso: today.todayIso,
        currentMonth: today.currentMonth,
      });
    } catch {
      res.status(500).json({ error: "No se pudo consultar la asistencia." });
    }
  });

  app.put("/api/attendance/batch", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      if (auth.user.role !== "inspector_piso") {
        res.status(403).json({
          error: "Solo el rol Inspector de Piso puede registrar o modificar la asistencia diaria.",
        });
        return;
      }

      const courseId =
        typeof req.body?.courseId === "string" ? req.body.courseId.trim() : "";
      const rawEntries = req.body?.entries;

      if (!courseId || !Array.isArray(rawEntries) || rawEntries.length === 0) {
        res.status(400).json({
          error: "Debes indicar el curso y al menos un registro de asistencia.",
        });
        return;
      }
      if (rawEntries.length > 2500) {
        res.status(400).json({ error: "Demasiados registros en un solo envío." });
        return;
      }
      if (
        auth.user.assignedCourseIds !== null &&
        !auth.user.assignedCourseIds.includes(courseId)
      ) {
        res.status(403).json({
          error: "No tienes asignado este curso para registrar asistencia.",
        });
        return;
      }

      const todayInfo = getChileTodayInfo();
      const validatedEntries: Array<{
        studentId: string;
        dateIso: string;
        status: AttendanceStatus | null;
      }> = [];

      for (const item of rawEntries) {
        const studentId =
          typeof item?.studentId === "string" ? item.studentId.trim() : "";
        const dateIso =
          typeof item?.dateIso === "string" ? item.dateIso.trim() : "";
        const status = item?.status;

        if (!studentId) {
          res.status(400).json({ error: "Falta identificador de estudiante." });
          return;
        }
        const dateCheck = isEditableAttendanceDate(dateIso, todayInfo);
        if (!dateCheck.ok) {
          res.status(403).json({ error: dateCheck.error });
          return;
        }
        if (status !== "P" && status !== "A" && status !== null) {
          res.status(400).json({
            error: "Estado de asistencia inválido (solo Presente 'P' o Ausente 'A').",
          });
          return;
        }
        validatedEntries.push({ studentId, dateIso, status });
      }

      const saved = await upsertAttendanceBatch({
        user: auth.user,
        courseId,
        entries: validatedEntries,
      });
      const school = await loadStoredSchoolPayload();
      broadcastAttendanceUpdated({
        courseId,
        entries: validatedEntries,
        recordedByUserId: auth.user.id,
        recordedByName: auth.user.name,
        updatedAt: saved.updatedAt,
        actorUserId: auth.user.id,
        school,
      });
      res.json({ ok: true, ...saved });
    } catch {
      res.status(500).json({ error: "No se pudo guardar la asistencia." });
    }
  });

  // ---------------------------------------------------------------------------
  // Individualized Support History & Reminders (Resumen)
  // ---------------------------------------------------------------------------
  app.get("/api/support-actions", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }

      let allowedCourseIds: string[] | null = null;
      if (
        auth.user.role === "administrador" ||
        auth.user.role === "coordinador_convivencia"
      ) {
        allowedCourseIds = null;
      } else if (auth.user.role === "profesor_jefe") {
        const school = await loadStoredSchoolPayload();
        const hrCourse = getTeacherHomeroomCourseId(school, auth.user.linkedTeacherId);
        allowedCourseIds = hrCourse ? [hrCourse] : [];
      } else {
        res.status(403).json({
          error: "El Historial de Trabajo Individualizado está reservado para Convivencia Educativa, Profesores Jefes y Administración.",
        });
        return;
      }

      const courseIdParam =
        typeof req.query.courseId === "string" && req.query.courseId.trim()
          ? req.query.courseId.trim()
          : null;
      const studentIdParam =
        typeof req.query.studentId === "string" && req.query.studentId.trim()
          ? req.query.studentId.trim()
          : null;

      if (
        courseIdParam &&
        allowedCourseIds !== null &&
        !allowedCourseIds.includes(courseIdParam)
      ) {
        res.status(403).json({
          error: "Solo puedes consultar el historial de tu curso de jefatura.",
        });
        return;
      }

      const actions = await querySupportActions({
        allowedCourseIds,
        courseId: courseIdParam,
        studentId: studentIdParam,
      });
      res.json({ actions });
    } catch {
      res.status(500).json({ error: "No se pudo obtener el historial individualizado." });
    }
  });

  app.post("/api/support-actions", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }

      if (
        auth.user.role !== "administrador" &&
        auth.user.role !== "coordinador_convivencia" &&
        auth.user.role !== "profesor_jefe"
      ) {
        res.status(403).json({
          error: "No tienes permiso para registrar acciones en el historial individualizado.",
        });
        return;
      }

      const studentId =
        typeof req.body?.studentId === "string" ? req.body.studentId.trim() : "";
      const courseId =
        typeof req.body?.courseId === "string" ? req.body.courseId.trim() : "";
      const actionType = validateActionType(req.body?.actionType);
      const triggerReason =
        validateTriggerReason(req.body?.triggerReason) ?? "preventivo";
      const summary =
        typeof req.body?.summary === "string" ? req.body.summary.trim() : "";
      const scheduledDate =
        typeof req.body?.scheduledDate === "string"
          ? req.body.scheduledDate.trim()
          : "";
      const status = validateActionStatus(req.body?.status) ?? "pendiente";

      if (!studentId || !courseId) {
        res.status(400).json({ error: "Debes seleccionar curso y estudiante." });
        return;
      }
      if (!actionType) {
        res.status(400).json({ error: "Tipo de acción inválido." });
        return;
      }
      if (summary.length < 3 || summary.length > 1500) {
        res.status(400).json({
          error: "Describe la sugerencia o acuerdo (entre 3 y 1500 caracteres).",
        });
        return;
      }
      if (!isValidDateIso(scheduledDate)) {
        res.status(400).json({ error: "Ingresa una fecha programada válida." });
        return;
      }

      if (auth.user.role === "profesor_jefe") {
        const school = await loadStoredSchoolPayload();
        const hrCourse = getTeacherHomeroomCourseId(school, auth.user.linkedTeacherId);
        if (!hrCourse || hrCourse !== courseId) {
          res.status(403).json({
            error: "Como Profesor Jefe solo puedes registrar acciones para tu curso de jefatura.",
          });
          return;
        }
      }

      const action = await createSupportAction({
        studentId,
        courseId,
        author: auth.user,
        actionType,
        summary,
        triggerReason,
        scheduledDate,
        status,
      });
      const school = await loadStoredSchoolPayload();
      broadcastSupportEvent({
        kind: "created",
        courseId: action.courseId,
        id: action.id,
        action,
        actorUserId: auth.user.id,
        school,
      });
      res.status(201).json({ action });
    } catch {
      res.status(500).json({ error: "No se pudo registrar la acción." });
    }
  });

  app.patch("/api/support-actions/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }

      const existing = await findSupportActionById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: "Registro no encontrado." });
        return;
      }

      if (auth.user.role === "profesor_jefe") {
        const school = await loadStoredSchoolPayload();
        const hrCourse = getTeacherHomeroomCourseId(school, auth.user.linkedTeacherId);
        if (!hrCourse || hrCourse !== existing.courseId) {
          res.status(403).json({
            error: "Solo puedes modificar registros de tu curso de jefatura.",
          });
          return;
        }
      } else if (
        auth.user.role !== "administrador" &&
        auth.user.role !== "coordinador_convivencia"
      ) {
        res.status(403).json({
          error: "No tienes permiso para modificar este registro.",
        });
        return;
      }

      const patch: {
        actionType?: ReturnType<typeof validateActionType> extends infer T ? Exclude<T, null> : never;
        summary?: string;
        triggerReason?: ReturnType<typeof validateTriggerReason> extends infer T ? Exclude<T, null> : never;
        scheduledDate?: string;
        status?: "pendiente" | "realizada";
      } = {};

      if (req.body?.actionType !== undefined) {
        const t = validateActionType(req.body.actionType);
        if (!t) {
          res.status(400).json({ error: "Tipo de acción inválido." });
          return;
        }
        patch.actionType = t;
      }
      if (req.body?.summary !== undefined) {
        if (
          typeof req.body.summary !== "string" ||
          req.body.summary.trim().length < 3 ||
          req.body.summary.trim().length > 1500
        ) {
          res.status(400).json({ error: "Detalle inválido (3–1500 caracteres)." });
          return;
        }
        patch.summary = req.body.summary.trim();
      }
      if (req.body?.triggerReason !== undefined) {
        const tr = validateTriggerReason(req.body.triggerReason);
        if (!tr) {
          res.status(400).json({ error: "Motivo inválido." });
          return;
        }
        patch.triggerReason = tr;
      }
      if (req.body?.scheduledDate !== undefined) {
        if (!isValidDateIso(req.body.scheduledDate)) {
          res.status(400).json({ error: "Fecha programada inválida." });
          return;
        }
        patch.scheduledDate = req.body.scheduledDate;
      }
      if (req.body?.status !== undefined) {
        const st = validateActionStatus(req.body.status);
        if (!st) {
          res.status(400).json({ error: "Estado inválido." });
          return;
        }
        patch.status = st;
      }

      const updated = await updateSupportAction(existing.id, patch);
      if (updated) {
        const school = await loadStoredSchoolPayload();
        broadcastSupportEvent({
          kind: "updated",
          courseId: updated.courseId,
          id: updated.id,
          action: updated,
          actorUserId: auth.user.id,
          school,
        });
      }
      res.json({ action: updated });
    } catch {
      res.status(500).json({ error: "No se pudo actualizar el registro." });
    }
  });

  app.delete("/api/support-actions/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const existing = await findSupportActionById(req.params.id);
      if (!existing) {
        res.status(404).json({ error: "Registro no encontrado." });
        return;
      }
      if (auth.user.role === "profesor_jefe") {
        const school = await loadStoredSchoolPayload();
        const hrCourse = getTeacherHomeroomCourseId(school, auth.user.linkedTeacherId);
        if (!hrCourse || hrCourse !== existing.courseId) {
          res.status(403).json({
            error: "Solo puedes eliminar registros de tu curso de jefatura.",
          });
          return;
        }
      } else if (
        auth.user.role !== "administrador" &&
        auth.user.role !== "coordinador_convivencia"
      ) {
        res.status(403).json({ error: "No tienes permiso para eliminar este registro." });
        return;
      }

      await deleteSupportAction(existing.id);
      const school = await loadStoredSchoolPayload();
      broadcastSupportEvent({
        kind: "deleted",
        courseId: existing.courseId,
        id: existing.id,
        actorUserId: auth.user.id,
        school,
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo eliminar el registro." });
    }
  });

  app.delete("/api/admin/users/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      if (auth.user.role !== "administrador") {
        res.status(403).json({ error: "Solo Administración puede eliminar cuentas." });
        return;
      }
      if (req.params.id === auth.user.id) {
        res.status(400).json({ error: "No puedes eliminar tu propia cuenta." });
        return;
      }
      const deleted = await deleteUserAccount(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: "Cuenta no encontrada." });
        return;
      }
      broadcastUserAccountUpdated({
        userId: req.params.id,
        user: null,
        deleted: true,
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo eliminar la cuenta." });
    }
  });

  // Personal notes & programmable reminders (strictly owned by authenticated user)
  app.get("/api/personal-notes", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const notes = await listPersonalNotesForUser(auth.user.id);
      res.json({ notes });
    } catch {
      res.status(500).json({ error: "No se pudieron cargar tus notas." });
    }
  });

  app.post("/api/personal-notes", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
      const color =
        req.body?.color !== undefined ? validateNoteColor(req.body.color) : "ivory";
      const rawDueDate = req.body?.dueDate;
      const pinned = req.body?.pinned === true;

      if (title.length < 1 || title.length > 120) {
        res.status(400).json({ error: "Ingresa un título para la nota (1–120 caracteres)." });
        return;
      }
      if (content.length > 1500) {
        res.status(400).json({ error: "El contenido no puede superar los 1500 caracteres." });
        return;
      }
      if (!color) {
        res.status(400).json({ error: "Color de nota inválido." });
        return;
      }
      let dueDate: string | null = null;
      if (rawDueDate !== undefined && rawDueDate !== null && rawDueDate !== "") {
        if (!isValidDateIso(rawDueDate)) {
          res.status(400).json({ error: "Fecha inválida (usa formato AAAA-MM-DD)." });
          return;
        }
        dueDate = rawDueDate;
      }

      const note = await createPersonalNoteForUser({
        userId: auth.user.id,
        title,
        content,
        color,
        dueDate,
        pinned,
      });
      broadcastPersonalNoteEvent({
        kind: "created",
        userId: auth.user.id,
        id: note.id,
        note,
      });
      res.status(201).json({ note });
    } catch {
      res.status(500).json({ error: "No se pudo guardar la nota." });
    }
  });

  app.patch("/api/personal-notes/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const patch: {
        title?: string;
        content?: string;
        color?: NonNullable<ReturnType<typeof validateNoteColor>>;
        dueDate?: string | null;
        completed?: boolean;
        pinned?: boolean;
      } = {};

      if (req.body?.title !== undefined) {
        if (typeof req.body.title !== "string" || req.body.title.trim().length < 1) {
          res.status(400).json({ error: "Título inválido." });
          return;
        }
        patch.title = req.body.title.trim().slice(0, 120);
      }
      if (req.body?.content !== undefined) {
        if (typeof req.body.content !== "string" || req.body.content.length > 1500) {
          res.status(400).json({ error: "Contenido inválido." });
          return;
        }
        patch.content = req.body.content;
      }
      if (req.body?.color !== undefined) {
        const validColor = validateNoteColor(req.body.color);
        if (!validColor) {
          res.status(400).json({ error: "Color de nota inválido." });
          return;
        }
        patch.color = validColor;
      }
      if (req.body?.dueDate !== undefined) {
        if (req.body.dueDate === null || req.body.dueDate === "") {
          patch.dueDate = null;
        } else if (isValidDateIso(req.body.dueDate)) {
          patch.dueDate = req.body.dueDate;
        } else {
          res.status(400).json({ error: "Fecha inválida." });
          return;
        }
      }
      if (req.body?.completed !== undefined) {
        patch.completed = Boolean(req.body.completed);
      }
      if (req.body?.pinned !== undefined) {
        patch.pinned = Boolean(req.body.pinned);
      }

      const updated = await updatePersonalNoteForUser(auth.user.id, req.params.id, patch);
      if (!updated) {
        res.status(404).json({ error: "Nota no encontrada." });
        return;
      }
      broadcastPersonalNoteEvent({
        kind: "updated",
        userId: auth.user.id,
        id: updated.id,
        note: updated,
      });
      res.json({ note: updated });
    } catch {
      res.status(500).json({ error: "No se pudo actualizar la nota." });
    }
  });

  app.delete("/api/personal-notes/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const deleted = await deletePersonalNoteForUser(auth.user.id, req.params.id);
      if (!deleted) {
        res.status(404).json({ error: "Nota no encontrada." });
        return;
      }
      broadcastPersonalNoteEvent({
        kind: "deleted",
        userId: auth.user.id,
        id: req.params.id,
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo eliminar la nota." });
    }
  });

  // -------------------------------------------------------------------------
  // Academic Calendar (visible to all authenticated roles, editable by Admin)
  // -------------------------------------------------------------------------
  app.get("/api/academic-calendar", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const defaultYear = getChileTodayInfo().year;
      const yearParam =
        typeof req.query.year === "string"
          ? Number.parseInt(req.query.year, 10)
          : defaultYear;
      const year =
        Number.isInteger(yearParam) && yearParam >= 2020 && yearParam <= 2050
          ? yearParam
          : defaultYear;
      const calendar = await getAcademicCalendarForYear(year);
      res.json(calendar);
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  app.put("/api/academic-calendar/settings", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Solo Administración puede modificar el calendario académico.",
        });
        return;
      }
      const academicYear = Number(req.body?.academicYear ?? getChileTodayInfo().year);
      const startDate = String(req.body?.startDate ?? "");
      const endDate = String(req.body?.endDate ?? "");
      const settings = await upsertAcademicCalendarSettings({
        academicYear,
        startDate,
        endDate,
        updatedBy: auth.user.name,
      });
      broadcastAcademicCalendarUpdated({
        academicYear: settings.academicYear,
        actorUserId: auth.user.id,
      });
      res.json({ settings });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudieron guardar las fechas del año escolar.";
      res.status(400).json({ error: msg });
    }
  });

  app.post("/api/academic-calendar/events", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Solo Administración puede crear eventos del calendario académico.",
        });
        return;
      }
      const event = await createAcademicCalendarEvent({
        academicYear: Number(req.body?.academicYear ?? getChileTodayInfo().year),
        startDate: String(req.body?.startDate ?? ""),
        endDate: req.body?.endDate ? String(req.body.endDate) : undefined,
        kind: req.body?.kind,
        title: String(req.body?.title ?? ""),
        description: typeof req.body?.description === "string" ? req.body.description : "",
        notifyAll: req.body?.notifyAll !== false,
        createdByUserId: auth.user.id,
        createdByName: auth.user.name,
      });
      broadcastAcademicCalendarUpdated({
        academicYear: event.academicYear,
        actorUserId: auth.user.id,
      });
      res.status(201).json({ event });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo crear el evento.";
      res.status(400).json({ error: msg });
    }
  });

  app.patch("/api/academic-calendar/events/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Solo Administración puede modificar eventos del calendario académico.",
        });
        return;
      }
      const updated = await updateAcademicCalendarEvent(req.params.id, {
        startDate: typeof req.body?.startDate === "string" ? req.body.startDate : undefined,
        endDate: typeof req.body?.endDate === "string" ? req.body.endDate : undefined,
        kind: req.body?.kind,
        title: typeof req.body?.title === "string" ? req.body.title : undefined,
        description: typeof req.body?.description === "string" ? req.body.description : undefined,
        notifyAll: typeof req.body?.notifyAll === "boolean" ? req.body.notifyAll : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: "Evento no encontrado." });
        return;
      }
      broadcastAcademicCalendarUpdated({
        academicYear: updated.academicYear,
        actorUserId: auth.user.id,
      });
      res.json({ event: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo actualizar el evento.";
      res.status(400).json({ error: msg });
    }
  });

  app.delete("/api/academic-calendar/events/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Solo Administración puede eliminar eventos del calendario académico.",
        });
        return;
      }
      const result = await deleteAcademicCalendarEvent(req.params.id);
      if (!result.deleted) {
        res.status(404).json({ error: "Evento no encontrado." });
        return;
      }
      broadcastAcademicCalendarUpdated({
        academicYear: result.academicYear ?? getChileTodayInfo().year,
        actorUserId: auth.user.id,
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo eliminar el evento." });
    }
  });

  // -------------------------------------------------------------------------
  // Institutional Notifications (in-app + Web/PWA + Web Push + Admin scheduler)
  // -------------------------------------------------------------------------
  app.get("/api/push/vapid-public-key", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const [publicKey, subscribedCount] = await Promise.all([
        getPublicVapidKey(),
        countPushSubscriptionsForUser(auth.user.id),
      ]);
      res.json({ publicKey, subscribedCount });
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  app.post("/api/push/subscribe", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const validated = validatePushSubscriptionInput(req.body?.subscription ?? req.body);
      if (!validated) {
        res.status(400).json({
          error: "Suscripción push inválida. Debe usar HTTPS y claves válidas.",
        });
        return;
      }
      const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
      await savePushSubscriptionForUser(auth.user.id, validated, ua);
      const subscribedCount = await countPushSubscriptionsForUser(auth.user.id);
      res.status(201).json({ ok: true, subscribedCount });
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  app.post("/api/push/unsubscribe", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint.trim() : "";
      if (!endpoint) {
        res.status(400).json({ error: "Endpoint requerido para desactivar." });
        return;
      }
      await removePushSubscriptionForUser(auth.user.id, endpoint);
      const subscribedCount = await countPushSubscriptionsForUser(auth.user.id);
      res.json({ ok: true, subscribedCount });
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  app.post("/api/push/test", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const pushResult = await sendWebPushToUsers([auth.user.id], {
        title: "Prueba de notificación · Liceo Guacolda",
        body: "Las alertas en segundo plano están activas en este dispositivo.",
        tag: `guacolda-test-${Date.now()}`,
        url: "/",
        category: "general",
      });
      res.json({ ok: true, pushResult });
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  app.get("/api/notifications", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      const delivered = await dispatchDueScheduledNotifications();
      if (delivered.length > 0) {
        for (const n of delivered) {
          broadcastNotificationDispatched(n);
        }
        await Promise.race([
          Promise.allSettled(delivered.map((n) => sendWebPushForNotification(n))),
          new Promise<void>((resolve) => setTimeout(resolve, 3500)),
        ]);
      }
      const notifications = await listNotificationsForUser(auth.user);
      res.json({ notifications });
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  app.post("/api/notifications/read-all", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      await markAllNotificationsReadForUser(auth.user);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudieron marcar las notificaciones." });
    }
  });

  app.post("/api/notifications/:id/read", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión." });
        return;
      }
      if (!isValidNotificationId(req.params.id)) {
        res.status(400).json({ error: "Identificador de notificación inválido." });
        return;
      }
      await markNotificationRead(req.params.id.trim(), auth.user.id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo marcar la notificación." });
    }
  });

  app.get("/api/admin/notifications", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Solo Administración puede gestionar avisos institucionales.",
        });
        return;
      }
      const delivered = await dispatchDueScheduledNotifications();
      if (delivered.length > 0) {
        for (const n of delivered) {
          broadcastNotificationDispatched(n);
        }
        await Promise.race([
          Promise.allSettled(delivered.map((n) => sendWebPushForNotification(n))),
          new Promise<void>((resolve) => setTimeout(resolve, 3500)),
        ]);
      }
      const notifications = await listAllAdminNotifications();
      res.json({ notifications });
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  app.post("/api/admin/notifications", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Solo Administración puede enviar o programar notificaciones.",
        });
        return;
      }
      const created = await createNotificationRecord({
        title: String(req.body?.title ?? ""),
        body: String(req.body?.body ?? ""),
        category: req.body?.category,
        templateKey: typeof req.body?.templateKey === "string" ? req.body.templateKey : null,
        audienceType: req.body?.audienceType ?? "all",
        targetRoles: Array.isArray(req.body?.targetRoles) ? req.body.targetRoles : null,
        targetUserIds: Array.isArray(req.body?.targetUserIds) ? req.body.targetUserIds : null,
        scheduledFor: typeof req.body?.scheduledFor === "string" ? req.body.scheduledFor : null,
        createdByUserId: auth.user.id,
        createdByName: auth.user.name,
      });
      let pushResult = null;
      if (created.dispatched) {
        broadcastNotificationDispatched(created);
        // Await Web Push delivery (bounded to 4s) before responding so Cloud Run never throttles background pushes
        pushResult = await Promise.race([
          sendWebPushForNotification(created),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
        ]);
      }
      res.status(201).json({ notification: created, pushResult });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "No se pudo crear la notificación.";
      res.status(400).json({ error: msg });
    }
  });

  app.delete("/api/admin/notifications/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Solo Administración puede eliminar o cancelar notificaciones.",
        });
        return;
      }
      if (!isValidNotificationId(req.params.id)) {
        res.status(400).json({ error: "Identificador de notificación inválido." });
        return;
      }
      const notificationId = req.params.id.trim();
      const deleted = await deleteNotificationById(notificationId);
      if (!deleted) {
        res.status(404).json({ error: "Notificación no encontrada." });
        return;
      }
      broadcastNotificationDeleted(notificationId);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo eliminar la notificación." });
    }
  });

  // Decision API routes (protected by session)
  app.post("/api/decisions/evaluate-schedule", async (req, res) => {
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Requiere sesión de Administrador.",
        });
        return;
      }
      const result = await runEvaluateSchedule(
        req.body,
        process.env.GEMINI_API_KEY
      );
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  app.post("/api/decisions/evaluate-request", async (req, res) => {
    try {
      const auth = await authenticateRequest(req);
      if (!auth || auth.user.role !== "administrador") {
        res.status(auth ? 403 : 401).json({
          error: "Requiere sesión de Administrador.",
        });
        return;
      }
      const result = await runEvaluateRequest(
        req.body,
        process.env.GEMINI_API_KEY
      );
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(503).json({ error: sanitizeDbError(err) });
    }
  });

  // Admin Bulk Delete for Teachers, Students, or Courses (wiping test/sample groups)
  app.post("/api/admin/bulk-delete", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (!auth) {
        res.status(401).json({ error: "Debes iniciar sesión como Administrador." });
        return;
      }
      if (auth.user.role !== "administrador") {
        res.status(403).json({
          error: "Solo Administración puede eliminar grupos masivos de datos.",
        });
        return;
      }

      const rawType = req.body?.entityType;
      if (
        rawType !== "teachers" &&
        rawType !== "students" &&
        rawType !== "courses"
      ) {
        res.status(400).json({
          error: "Tipo de entidad inválido. Debe ser teachers, students o courses.",
        });
        return;
      }
      const entityType: BulkDeleteEntityType = rawType;

      const rawIds = req.body?.ids;
      if (!Array.isArray(rawIds) || rawIds.length === 0) {
        res.status(400).json({
          error: "Selecciona al menos un elemento para eliminar.",
        });
        return;
      }
      if (rawIds.length > 5000) {
        res.status(400).json({
          error: "Se excedió el límite máximo de 5.000 elementos por lote.",
        });
        return;
      }
      const cleanIds = Array.from(
        new Set(
          rawIds
            .filter((x): x is string => typeof x === "string")
            .map((x) => x.trim())
            .filter((x) => x.length > 0 && x.length <= 128)
        )
      );
      if (cleanIds.length === 0) {
        res.status(400).json({
          error: "Los identificadores entregados no son válidos.",
        });
        return;
      }

      const outcome = await executeAdminBulkDelete({
        entityType,
        ids: cleanIds,
        actorEmail: auth.user.email,
      });

      if (outcome.deletedIds.length > 0) {
        broadcastSchoolUpdated({
          version: outcome.version,
          updatedAt: outcome.updatedAt,
          actorUserId: auth.user.id,
        });
        for (const affectedUser of outcome.affectedUsers) {
          broadcastUserAccountUpdated({
            userId: affectedUser.id,
            user: affectedUser,
          });
        }
      }

      res.json({
        ok: true,
        deletedIds: outcome.deletedIds,
        impact: outcome.impact,
        relatedAttendanceDeleted: outcome.relatedAttendanceDeleted,
        relatedSupportDeleted: outcome.relatedSupportDeleted,
        unlinkedAccountsCount: outcome.affectedUsers.length,
        version: outcome.version,
        updatedAt: outcome.updatedAt,
        data: outcome.data,
      });
    } catch (err) {
      res.status(500).json({ error: sanitizeDbError(err) });
    }
  });

  // Always return JSON 404 for unknown API paths instead of SPA HTML
  if (options?.finalizeApi404 !== false) {
    app.all("/api/*", (_req, res) => {
      res.status(404).json({ error: "Ruta API no encontrada." });
    });
  }

  // Fallback JSON error handler for /api/* so clients never receive raw HTML 500 pages
  app.use(
    "/api",
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      res.setHeader("Cache-Control", "no-store");
      res.status(500).json({ error: sanitizeDbError(err) });
    }
  );

  return app;
}
