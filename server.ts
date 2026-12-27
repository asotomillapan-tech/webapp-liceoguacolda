import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  isValidGeminiApiKey,
  runEvaluateRequest,
  runEvaluateSchedule,
} from "./server/decisions.ts";
import {
  checkDbHealth,
  ensureDbSchema,
  getDbMode,
  getTursoError,
  isTursoConfigured,
  readSchoolStateRow,
  writeSchoolStateRow,
} from "./server/db.ts";
import {
  authenticateRequest,
  checkLoginRateLimit,
  clearLoginFailures,
  countAdminUsers,
  createSessionForUser,
  createUserAccount,
  deleteUserAccount,
  findUserByEmailWithHash,
  getAuthStatus,
  getEnvAdminConfig,
  listUsers,
  normalizeEmail,
  recordLoginFailure,
  revokeSession,
  syncEnvAdminAccount,
  updateUserAccount,
  validateRole,
  verifyPassword,
} from "./server/auth.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

interface StoredGradeColumn {
  courseId: string;
  subjectId: string;
  semesters: Record<string, { count: number; lockedIndices: number[] }>;
}

interface StoredGradeRecord {
  studentId: string;
  courseId: string;
  subjectId: string;
  semester: 1 | 2;
  slotIndex: number;
  value: number | null;
}

interface StoredSchoolPayload {
  entries?: Array<{
    courseId: string;
    subjectId: string;
    teacherId: string;
    supportTeacherId?: string | null;
  }>;
  requirements?: Array<{
    courseId: string;
    subjectId: string;
    preferredTeacherId?: string;
  }>;
  gradebook?: {
    students?: Array<{ id: string; courseId: string }>;
    columns?: StoredGradeColumn[];
    grades?: StoredGradeRecord[];
    subjectOrderByCourse?: Record<string, string[]>;
  };
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim();
  }
  return req.socket.remoteAddress ?? "unknown";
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
      e.teacherId === teacherId
  );
  if (hasEntry) return true;
  return (school.requirements ?? []).some(
    (r) =>
      r.courseId === courseId &&
      r.subjectId === subjectId &&
      r.preferredTeacherId === teacherId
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

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "6mb" }));

  // Initialize DB schema and sync optional env-configured admin account
  await ensureDbSchema().catch((err) => {
    console.error("Error inicializando base de datos:", err);
  });
  await syncEnvAdminAccount().catch((err) => {
    console.error("Error sincronizando cuenta administradora:", err);
  });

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
      tursoConfigured: db.tursoConfigured,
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
    } catch {
      res.status(500).json({ error: "No se pudo consultar el estado de acceso." });
    }
  });

  // One-time bootstrap admin setup (only when ADMIN_PASSWORD is not set and 0 admins exist)
  app.post("/api/auth/bootstrap-admin", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const envCfg = getEnvAdminConfig();
      if (envCfg.password) {
        res.status(403).json({
          error:
            "La cuenta administradora ya está configurada por variables de entorno.",
        });
        return;
      }
      const existingAdmins = await countAdminUsers();
      if (existingAdmins > 0) {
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

      const user = await createUserAccount({
        email,
        name,
        role: "administrador",
        linkedTeacherId: null,
        password,
      });
      const session = await createSessionForUser(user.id);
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
      const session = await createSessionForUser(found.user.id);
      res.json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: found.user,
      });
    } catch {
      res.status(500).json({ error: "Error al iniciar sesión." });
    }
  });

  // Sign out
  app.post("/api/auth/logout", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const auth = await authenticateRequest(req);
      if (auth) {
        await revokeSession(auth.tokenHash);
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo cerrar la sesión." });
    }
  });

  // Current user
  app.get("/api/auth/me", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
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
  });

  // Read shared SchoolData state (authenticated users)
  app.get("/api/school-data", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const auth = await authenticateRequest(req);
    if (!auth) {
      res.status(401).json({ error: "Debes iniciar sesión para acceder." });
      return;
    }
    try {
      const row = await readSchoolStateRow();
      if (!row) {
        res.json({
          data: null,
          version: 0,
          updatedAt: null,
          dbMode: getDbMode(),
          tursoConfigured: isTursoConfigured() && getDbMode() === "turso",
        });
        return;
      }
      res.json({
        data: JSON.parse(row.payloadJson),
        version: row.version,
        updatedAt: row.updatedAt,
        updatedBy: row.updatedBy,
        dbMode: getDbMode(),
        tursoConfigured: isTursoConfigured() && getDbMode() === "turso",
      });
    } catch {
      res.status(500).json({ error: "No se pudieron leer los datos guardados." });
    }
  });

  // Save full SchoolData state (Administrator only)
  app.put("/api/school-data", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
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
      !Array.isArray(payload.blocks)
    ) {
      res.status(400).json({ error: "Formato de datos del establecimiento inválido." });
      return;
    }
    try {
      const saved = await writeSchoolStateRow(
        JSON.stringify(payload),
        auth.user.email
      );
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

  // Granular grade/column update (Teachers allowed only on their own unlocked pairs)
  app.put("/api/grades", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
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

    try {
      const row = await readSchoolStateRow();
      if (!row) {
        res.status(404).json({ error: "No hay datos base inicializados en el servidor." });
        return;
      }
      const school = JSON.parse(row.payloadJson) as StoredSchoolPayload;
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

      if (action === "add_column") {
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
      } else if (action === "set_grade") {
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

        const idx = gb.grades.findIndex(
          (g) =>
            g.studentId === studentId &&
            g.courseId === courseId &&
            g.subjectId === subjectId &&
            g.semester === semester &&
            g.slotIndex === slotIndex
        );
        if (value === null) {
          if (idx >= 0) gb.grades.splice(idx, 1);
        } else {
          const rounded = Math.round(value * 10) / 10;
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

      const saved = await writeSchoolStateRow(JSON.stringify(school), auth.user.email);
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
    const auth = await authenticateRequest(req);
    if (!auth) {
      res.status(401).json({ error: "Debes iniciar sesión." });
      return;
    }
    if (auth.user.role !== "administrador") {
      res.status(403).json({ error: "Solo Administración puede gestionar cuentas." });
      return;
    }
    try {
      const users = await listUsers();
      res.json({ users });
    } catch {
      res.status(500).json({ error: "No se pudo obtener el listado de cuentas." });
    }
  });

  app.post("/api/admin/users", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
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

    try {
      const user = await createUserAccount({
        email,
        name,
        role,
        linkedTeacherId: role === "administrador" ? null : linkedTeacherId,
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
      role?: "administrador" | "profesor_jefe" | "docente";
      linkedTeacherId?: string | null;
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

    try {
      const updated = await updateUserAccount(userId, patch);
      if (!updated) {
        res.status(404).json({ error: "Cuenta no encontrada." });
        return;
      }
      res.json({ user: updated });
    } catch {
      res.status(500).json({ error: "No se pudo actualizar la cuenta." });
    }
  });

  app.delete("/api/admin/users/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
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
    try {
      const deleted = await deleteUserAccount(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: "Cuenta no encontrada." });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "No se pudo eliminar la cuenta." });
    }
  });

  // Decision API routes (protected by session)
  app.post("/api/decisions/evaluate-schedule", async (req, res) => {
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
  });

  app.post("/api/decisions/evaluate-request", async (req, res) => {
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
  });

  // Always return JSON 404 for unknown API paths instead of SPA HTML
  app.all("/api/*", (_req, res) => {
    res.status(404).json({ error: "Ruta API no encontrada." });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });

    app.get("/@vite/client", (_req, res) => {
      res.type("application/javascript").send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith(".") && !url.startsWith("/")) return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + hash;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Intranet Liceo Guacolda escuchando en http://0.0.0.0:${PORT}`);
  });
}

startServer();
