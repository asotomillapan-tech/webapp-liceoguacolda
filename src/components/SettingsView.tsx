import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Database,
  Eye,
  GraduationCap,
  HeartHandshake,
  KeyRound,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  Course,
  SYSTEM_ROLE_LABELS,
  SchoolData,
  SystemRole,
  Teacher,
  TeacherRole,
  TimeBlock,
  ViewSimulationState,
} from "../types/schedule";
import {
  AdminBulkDeleteResponse,
  AuthUser,
  DbMode,
  createAdminUser,
  deleteAdminUser,
  fetchAdminUsers,
  updateAdminUser,
} from "../utils/api";
import { getTeacherTaughtPairs } from "../utils/gradesRules";
import { sortCoursesByLevel } from "../utils/schedulerRules";
import {
  buildQuickTeacherProfile,
  findMatchingTeachers,
} from "../utils/teacherMatch";
import { AdminBulkCleanupPanel } from "./AdminBulkCleanupPanel";

interface SettingsViewProps {
  data: SchoolData;
  currentUser: AuthUser;
  dbMode: DbMode;
  tursoConfigured: boolean;
  syncStatus: "idle" | "saving" | "saved" | "error";
  syncMessage: string | null;
  lastSyncedAt: string | null;
  onSyncNow: () => void;
  onReloadRemote: () => void;
  activeView: ViewSimulationState;
  onChangeView: (next: ViewSimulationState) => void;
  onSaveTeacher: (teacher: Teacher) => void;
  onBulkDeleted: (result: AdminBulkDeleteResponse) => void;
}

interface TeacherLinkFieldProps {
  idPrefix: string;
  accountName: string;
  accountRole: SystemRole;
  teachers: Teacher[];
  courses: Course[];
  blocks: TimeBlock[];
  linkedTeacherId: string;
  onSelectTeacherId: (teacherId: string) => void;
  onCreateTeacher: (teacher: Teacher) => void;
  onSuggestHomeroomRole?: () => void;
}

function TeacherLinkField({
  idPrefix,
  accountName,
  accountRole,
  teachers,
  courses,
  blocks,
  linkedTeacherId,
  onSelectTeacherId,
  onCreateTeacher,
  onSuggestHomeroomRole,
}: TeacherLinkFieldProps) {
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickType, setQuickType] = useState<TeacherRole>("asignatura");
  const [quickHomeroomId, setQuickHomeroomId] = useState("");
  const [justCreatedName, setJustCreatedName] = useState<string | null>(null);

  const matches = useMemo(
    () => findMatchingTeachers(teachers, accountName, 3),
    [teachers, accountName]
  );

  const selectedTeacher = useMemo(
    () => teachers.find((t) => t.id === linkedTeacherId) ?? null,
    [teachers, linkedTeacherId]
  );

  const courseNameMap = useMemo(
    () => new Map(courses.map((c) => [c.id, c.name])),
    [courses]
  );

  const hasExactMatch = matches.some((m) => m.exact);

  const openQuickCreate = () => {
    setQuickName(accountName.trim());
    setQuickType("asignatura");
    setQuickHomeroomId("");
    setShowQuickCreate(true);
  };

  const handleQuickCreateSubmit = () => {
    const trimmed = quickName.trim();
    if (!trimmed) return;
    const newTeacher = buildQuickTeacherProfile({
      name: trimmed,
      role: quickType,
      homeroomCourseId:
        quickType === "asignatura" && quickHomeroomId ? quickHomeroomId : null,
      blocks,
    });
    onCreateTeacher(newTeacher);
    onSelectTeacherId(newTeacher.id);
    if (
      newTeacher.homeroomCourseId &&
      accountRole === "docente" &&
      onSuggestHomeroomRole
    ) {
      onSuggestHomeroomRole();
    }
    setJustCreatedName(newTeacher.name);
    setShowQuickCreate(false);
  };

  return (
    <div className="space-y-2 rounded-xl border border-black/10 bg-[#FAFAFB] p-3">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={`${idPrefix}-teacher`}
          className="font-semibold text-[#111318]"
        >
          Profesor asignado en el horario
        </label>
        {!showQuickCreate && (
          <button
            type="button"
            onClick={openQuickCreate}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A5000E] hover:underline whitespace-nowrap"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            <span>Crear profesor nuevo</span>
          </button>
        )}
      </div>

      <select
        id={`${idPrefix}-teacher`}
        value={linkedTeacherId}
        onChange={(e) => {
          onSelectTeacherId(e.target.value);
          setJustCreatedName(null);
        }}
        className="w-full min-h-[38px] rounded-xl bg-white border border-black/12 px-3 text-xs font-medium text-[#111318] focus:border-[#111318] focus:outline-none"
      >
        <option value="">Sin vincular</option>
        <optgroup label="Profesores de Asignatura">
          {teachers
            .filter((t) => t.role === "asignatura")
            .map((t) => {
              const hrName = t.homeroomCourseId
                ? courseNameMap.get(t.homeroomCourseId) ?? t.homeroomCourseId
                : null;
              return (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {hrName ? ` (Jefatura ${hrName})` : ""}
                </option>
              );
            })}
        </optgroup>
        <optgroup label="Educación Diferencial (PIE)">
          {teachers
            .filter((t) => t.role === "diferencial")
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} (PIE)
              </option>
            ))}
        </optgroup>
      </select>

      {justCreatedName && selectedTeacher && (
        <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D]">
          <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Profesor creado y vinculado: {justCreatedName}</span>
        </p>
      )}

      {/* Smart name-matching suggestions when typing account name */}
      {!showQuickCreate && !linkedTeacherId && accountName.trim().length >= 2 && (
        <div className="space-y-1.5 pt-1">
          {matches.length > 0 ? (
            <>
              <p className="text-[11px] font-medium text-[#4B5563]">
                {hasExactMatch
                  ? "Se encontró este profesor en el catálogo:"
                  : "Posibles coincidencias en el catálogo:"}
              </p>
              <div className="space-y-1">
                {matches.map(({ teacher, exact }) => {
                  const hrName = teacher.homeroomCourseId
                    ? courseNameMap.get(teacher.homeroomCourseId) ??
                      teacher.homeroomCourseId
                    : null;
                  return (
                    <div
                      key={teacher.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-white border border-black/10 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-[#111318] truncate">
                          {teacher.name}
                          {exact && (
                            <span className="ml-1.5 text-[10px] font-semibold text-[#15803D]">
                              · Coincidencia exacta
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-[#6B7280] truncate">
                          {teacher.role === "diferencial"
                            ? "Educación Diferencial (PIE)"
                            : "Profesor de Asignatura"}
                          {hrName ? ` · Jefatura ${hrName}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTeacherId(teacher.id);
                          setJustCreatedName(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111318] hover:bg-[#262932] text-white text-[11px] font-semibold shrink-0"
                      >
                        <Link2 className="h-3 w-3" aria-hidden="true" />
                        <span>Vincular</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-2.5 py-2">
              <span className="text-[11px] text-[#92400E]">
                No existe ningún profesor registrado como{" "}
                <strong className="font-semibold">
                  “{accountName.trim()}”
                </strong>
                .
              </span>
              <button
                type="button"
                onClick={openQuickCreate}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111318] hover:bg-[#262932] text-white text-[11px] font-semibold shrink-0"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>Crear profesor</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Inline Quick Create Teacher Sub-form */}
      {showQuickCreate && (
        <div className="rounded-xl bg-white border border-[#111318]/15 p-3 space-y-2.5 mt-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#111318]">
              Nuevo perfil docente rápido
            </span>
            <button
              type="button"
              onClick={() => setShowQuickCreate(false)}
              className="text-[11px] font-medium text-[#6B7280] hover:text-[#111318]"
            >
              Cancelar
            </button>
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`${idPrefix}-quick-name`}
              className="block text-[11px] font-semibold text-[#374151]"
            >
              Nombre del profesor
            </label>
            <input
              id={`${idPrefix}-quick-name`}
              type="text"
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              placeholder="Ej. Prof. Ángel Soto"
              className="w-full min-h-[36px] rounded-lg bg-[#F6F7F9] border border-black/10 px-2.5 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="space-y-1">
              <label
                htmlFor={`${idPrefix}-quick-type`}
                className="block text-[11px] font-semibold text-[#374151]"
              >
                Tipo
              </label>
              <select
                id={`${idPrefix}-quick-type`}
                value={quickType}
                onChange={(e) => {
                  const nextType = e.target.value as TeacherRole;
                  setQuickType(nextType);
                  if (nextType === "diferencial") setQuickHomeroomId("");
                }}
                className="w-full min-h-[36px] rounded-lg bg-[#F6F7F9] border border-black/10 px-2.5 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
              >
                <option value="asignatura">Asignatura</option>
                <option value="diferencial">PIE / Diferencial</option>
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor={`${idPrefix}-quick-hr`}
                className="block text-[11px] font-semibold text-[#374151]"
              >
                Jefatura opcional
              </label>
              <select
                id={`${idPrefix}-quick-hr`}
                disabled={quickType === "diferencial"}
                value={quickHomeroomId}
                onChange={(e) => setQuickHomeroomId(e.target.value)}
                className="w-full min-h-[36px] rounded-lg bg-[#F6F7F9] border border-black/10 px-2.5 text-xs text-[#111318] disabled:opacity-50 focus:bg-white focus:border-[#111318] focus:outline-none"
              >
                <option value="">Sin jefatura</option>
                {courses.map((c) => {
                  const existingHr = teachers.find(
                    (t) => t.homeroomCourseId === c.id
                  );
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {existingHr ? ` (actual: ${existingHr.name})` : ""}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
          <div className="flex justify-end pt-0.5">
            <button
              type="button"
              disabled={!quickName.trim()}
              onClick={handleQuickCreateSubmit}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-lg bg-[#A5000E] hover:bg-[#8C000C] disabled:opacity-50 text-white text-[11px] font-semibold"
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Crear y vincular profesor</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function SettingsView({
  data,
  currentUser,
  dbMode,
  tursoConfigured,
  syncStatus,
  syncMessage,
  lastSyncedAt,
  onSyncNow,
  onReloadRemote,
  activeView,
  onChangeView,
  onSaveTeacher,
  onBulkDeleted,
}: SettingsViewProps) {
  const navigate = useNavigate();
  const isRealAdmin = currentUser.role === "administrador";

  const homeroomTeachers = useMemo(
    () => data.teachers.filter((t) => Boolean(t.homeroomCourseId)),
    [data.teachers]
  );
  const classroomTeachers = useMemo(
    () => data.teachers.filter((t) => t.role === "asignatura"),
    [data.teachers]
  );
  const sortedCourses = useMemo(
    () => sortCoursesByLevel(data.courses, "asc"),
    [data.courses]
  );

  const [selectedDocenteId, setSelectedDocenteId] = useState<string>(
    activeView.mode === "docente" && activeView.activeTeacherId
      ? activeView.activeTeacherId
      : classroomTeachers.find((t) => !t.homeroomCourseId)?.id ??
          classroomTeachers[0]?.id ??
          ""
  );

  const [selectedJefeId, setSelectedJefeId] = useState<string>(
    activeView.mode === "profesor_jefe" && activeView.activeTeacherId
      ? activeView.activeTeacherId
      : homeroomTeachers[0]?.id ?? ""
  );

  const [quickCourseId, setQuickCourseId] = useState<string>(
    sortedCourses[0]?.id ?? ""
  );

  // Admin User Management State
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);
  const [userNotice, setUserNotice] = useState<string | null>(null);
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
  const [newPasswordValue, setNewPasswordValue] = useState("");
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<AuthUser | null>(null);

  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<SystemRole>("docente");
  const [newLinkedTeacherId, setNewLinkedTeacherId] = useState("");
  const [newAssignedCourseIds, setNewAssignedCourseIds] = useState<string[]>([]);
  const [newPassword, setNewPassword] = useState("");
  const [submittingUser, setSubmittingUser] = useState(false);

  const [editTarget, setEditTarget] = useState<AuthUser | null>(null);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState<SystemRole>("docente");
  const [editLinkedTeacherId, setEditLinkedTeacherId] = useState("");
  const [editAssignedCourseIds, setEditAssignedCourseIds] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  const openEditModal = (user: AuthUser) => {
    setEditTarget(user);
    setEditName(user.name);
    setEditRole(user.role);
    setEditLinkedTeacherId(user.linkedTeacherId ?? "");
    setEditAssignedCourseIds(user.assignedCourseIds ?? []);
    setUserError(null);
  };

  const loadUsers = useCallback(async () => {
    if (!isRealAdmin) return;
    setLoadingUsers(true);
    setUserError(null);
    try {
      const list = await fetchAdminUsers();
      setUsers(list);
    } catch (err) {
      setUserError(
        err instanceof Error ? err.message : "No se pudieron cargar las cuentas."
      );
    } finally {
      setLoadingUsers(false);
    }
  }, [isRealAdmin]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setUserError(null);
    setUserNotice(null);
    setSubmittingUser(true);
    try {
      const needsTeacherLink = newRole === "docente" || newRole === "profesor_jefe";
      const created = await createAdminUser({
        email: newEmail,
        name: newName,
        role: newRole,
        linkedTeacherId: needsTeacherLink ? newLinkedTeacherId || null : null,
        assignedCourseIds:
          newRole === "inspector_piso"
            ? newAssignedCourseIds.length > 0
              ? newAssignedCourseIds
              : null
            : null,
        password: newPassword,
      });
      setUsers((prev) => [...prev, created]);
      setUserNotice(`Cuenta creada para ${created.email}.`);
      setNewEmail("");
      setNewName("");
      setNewRole("docente");
      setNewLinkedTeacherId("");
      setNewAssignedCourseIds([]);
      setNewPassword("");
      setShowCreateUser(false);
    } catch (err) {
      setUserError(
        err instanceof Error ? err.message : "No se pudo crear la cuenta."
      );
    } finally {
      setSubmittingUser(false);
    }
  };

  const handleSaveEditAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setUserError(null);
    setUserNotice(null);
    setSavingEdit(true);
    try {
      const needsTeacherLink =
        editRole === "docente" || editRole === "profesor_jefe";
      const updated = await updateAdminUser(editTarget.id, {
        name: editName.trim(),
        role: editRole,
        linkedTeacherId: needsTeacherLink ? editLinkedTeacherId || null : null,
        assignedCourseIds:
          editRole === "inspector_piso"
            ? editAssignedCourseIds.length > 0
              ? editAssignedCourseIds
              : null
            : null,
      });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setUserNotice(`Cuenta actualizada para ${updated.email}.`);
      setEditTarget(null);
      setEditAssignedCourseIds([]);
    } catch (err) {
      setUserError(
        err instanceof Error ? err.message : "No se pudo actualizar la cuenta."
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleCourseInList = (
    list: string[],
    courseId: string,
    setter: (next: string[]) => void
  ) => {
    if (list.includes(courseId)) {
      setter(list.filter((id) => id !== courseId));
    } else {
      setter([...list, courseId]);
    }
  };

  const handleToggleActive = async (user: AuthUser) => {
    setUserError(null);
    setUserNotice(null);
    try {
      const updated = await updateAdminUser(user.id, { active: !user.active });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setUserNotice(
        updated.active
          ? `Cuenta ${updated.email} reactivada.`
          : `Cuenta ${updated.email} suspendida.`
      );
    } catch (err) {
      setUserError(
        err instanceof Error ? err.message : "No se pudo actualizar la cuenta."
      );
    }
  };

  const handleResetPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setUserError(null);
    setUserNotice(null);
    try {
      await updateAdminUser(resetTarget.id, { password: newPasswordValue });
      setUserNotice(`Contraseña actualizada para ${resetTarget.email}.`);
      setResetTarget(null);
      setNewPasswordValue("");
    } catch (err) {
      setUserError(
        err instanceof Error ? err.message : "No se pudo cambiar la contraseña."
      );
    }
  };

  const handleDeleteUser = async (user: AuthUser) => {
    setUserError(null);
    setUserNotice(null);
    try {
      await deleteAdminUser(user.id);
      setUsers((prev) => prev.filter((u) => u.id !== user.id));
      setConfirmDeleteUser(null);
      setUserNotice(`Cuenta ${user.email} eliminada.`);
    } catch (err) {
      setUserError(
        err instanceof Error ? err.message : "No se pudo eliminar la cuenta."
      );
    }
  };

  const activateMode = (mode: SystemRole) => {
    if (
      mode === "administrador" ||
      mode === "inspector_general" ||
      mode === "inspector_piso" ||
      mode === "coordinador_convivencia"
    ) {
      onChangeView({ mode, activeTeacherId: null });
      return;
    }
    if (mode === "docente") {
      const targetId =
        selectedDocenteId ||
        classroomTeachers.find((t) => !t.homeroomCourseId)?.id ||
        data.teachers[0]?.id ||
        null;
      onChangeView({ mode: "docente", activeTeacherId: targetId });
      return;
    }
    const targetId = selectedJefeId || homeroomTeachers[0]?.id || null;
    onChangeView({ mode: "profesor_jefe", activeTeacherId: targetId });
  };

  const roleCards: Array<{
    id: SystemRole;
    title: string;
    subtitle: string;
    description: string;
    icon: typeof ShieldCheck;
  }> = [
    {
      id: "administrador",
      title: "Administrador",
      subtitle: "UTP · Dirección",
      description:
        "Acceso total a horarios, notas, asistencia, seguimiento, cuentas y estadísticas del liceo.",
      icon: ShieldCheck,
    },
    {
      id: "inspector_piso",
      title: "Inspector de Piso",
      subtitle: "Registro diario P / A",
      description:
        "Marca la asistencia mensual (Presente / Ausente) de sus cursos asignados para días hábiles transcurridos.",
      icon: CalendarCheck,
    },
    {
      id: "inspector_general",
      title: "Inspector General",
      subtitle: "Supervisión escolar",
      description:
        "Consulta todas las asistencias del liceo, horarios y estadísticas generales (sin editar registros).",
      icon: Users,
    },
    {
      id: "coordinador_convivencia",
      title: "Coord. de Convivencia",
      subtitle: "Historial completo",
      description:
        "Accede al historial de trabajo individualizado de todo el liceo, alertas <85% y entrevistas.",
      icon: HeartHandshake,
    },
    {
      id: "docente",
      title: "Docente de Aula",
      subtitle: "Sin jefatura",
      description:
        "Edita notas y consulta asistencia en los cursos que imparte, más su horario personal.",
      icon: User,
    },
    {
      id: "profesor_jefe",
      title: "Profesor Jefe",
      subtitle: "Con jefatura de curso",
      description:
        "Gestiona notas de sus clases, consulta asistencia y registra seguimiento individualizado de su curso.",
      icon: GraduationCap,
    },
  ];

  const previewDocente = data.teachers.find((t) => t.id === selectedDocenteId);
  const previewDocentePairs = useMemo(
    () => (previewDocente ? getTeacherTaughtPairs(data, previewDocente.id) : []),
    [data, previewDocente]
  );

  const previewJefe = data.teachers.find((t) => t.id === selectedJefeId);
  const previewJefeCourse = previewJefe?.homeroomCourseId
    ? data.courses.find((c) => c.id === previewJefe.homeroomCourseId)
    : undefined;

  const teacherNameMap = useMemo(
    () => new Map(data.teachers.map((t) => [t.id, t.name])),
    [data.teachers]
  );

  const courseNameMap = useMemo(
    () => new Map(data.courses.map((c) => [c.id, c.name])),
    [data.courses]
  );

  if (!isRealAdmin) {
    return (
      <div className="rounded-2xl border border-black/8 bg-white p-6 sm:p-8 text-center space-y-2">
        <ShieldCheck className="h-7 w-7 mx-auto text-[#A5000E]" aria-hidden="true" />
        <h2 className="font-display text-base font-bold text-[#111318]">
          Sección reservada para Administración
        </h2>
        <p className="text-xs text-[#6B7280] max-w-md mx-auto">
          Solo las cuentas con rol Administrador pueden crear usuarios, sincronizar la
          base de datos Turso y cambiar la vista de roles.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Turso Cloud Database Sync Card */}
      <section className="rounded-2xl border border-black/8 bg-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
              tursoConfigured
                ? "bg-[#ECFDF5] text-[#15803D]"
                : "bg-[#FEF3C7] text-[#B45309]"
            }`}
          >
            <Database className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#111318]">
                Base de datos: {dbMode === "turso" ? "Turso Cloud" : "SQLite local (preparado para Turso)"}
              </h2>
              <span
                className={`text-[11px] font-semibold ${
                  tursoConfigured ? "text-[#15803D]" : "text-[#B45309]"
                }`}
              >
                {syncStatus === "saving"
                  ? "Guardando..."
                  : syncStatus === "error"
                    ? "Error de sincronización"
                    : tursoConfigured
                      ? "Conectado"
                      : "Pendiente conectar nube"}
              </span>
            </div>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              {tursoConfigured
                ? "Todos los horarios, calificaciones, nóminas y cuentas se guardan en Turso."
                : "Para conectar Turso Cloud, configura TURSO_DATABASE_URL y TURSO_AUTH_TOKEN en los secretos del entorno."}
              {lastSyncedAt
                ? ` · Última sincronización: ${new Date(lastSyncedAt).toLocaleString("es-CL", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  })}`
                : ""}
            </p>
            {syncMessage && (
              <p
                className={`text-[11px] font-medium ${
                  syncStatus === "error" ? "text-[#A5000E]" : "text-[#15803D]"
                }`}
              >
                {syncMessage}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onReloadRemote}
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] transition-colors flex-1 sm:flex-none whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Recargar BD</span>
          </button>
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncStatus === "saving"}
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#111318] hover:bg-[#262932] disabled:opacity-60 text-xs font-semibold text-white transition-colors flex-1 sm:flex-none whitespace-nowrap"
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Guardar ahora</span>
          </button>
        </div>
      </section>

      {/* Admin-Only User Accounts Management */}
      <section className="rounded-2xl border border-black/8 bg-white overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-black/8 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-[#111318]">
                Cuentas de acceso (solo Administrador)
              </h2>
            </div>
            <p className="text-xs text-[#6B7280]">
              Crea cuentas para docentes, profesores jefe, inspectores, convivencia y administradores. No existe registro público.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateUser(true)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>Crear cuenta</span>
          </button>
        </div>

        {userError && (
          <div
            role="alert"
            className="mx-5 sm:mx-6 mt-4 rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#991B1B]"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {userError}
            </span>
            <button
              type="button"
              onClick={() => setUserError(null)}
              aria-label="Cerrar error"
              className="p-1 rounded-md hover:bg-[#FEE2E2]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {userNotice && (
          <div
            role="status"
            className="mx-5 sm:mx-6 mt-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#065F46]"
          >
            <span>{userNotice}</span>
            <button
              type="button"
              onClick={() => setUserNotice(null)}
              aria-label="Cerrar aviso"
              className="p-1 rounded-md hover:bg-[#D1FAE5]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="overflow-x-auto touch-scroll-x mt-2">
          <table className="w-full border-collapse text-left text-xs min-w-[660px]">
            <thead>
              <tr className="bg-[#F6F7F9] border-y border-black/8 text-[#4B5563] font-semibold">
                <th className="px-5 py-3">Nombre</th>
                <th className="px-4 py-3">Correo</th>
                <th className="px-4 py-3">Rol</th>
                <th className="px-4 py-3">Vínculo / Cursos</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-5 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/6 text-[#374151]">
              {loadingUsers ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-[#6B7280]">
                    Cargando cuentas...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-[#6B7280]">
                    No hay cuentas registradas todavía.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  return (
                    <tr key={u.id} className="hover:bg-[#F9FAFB]">
                      <td className="px-5 py-3 font-semibold text-[#111318] whitespace-nowrap">
                        {u.name}
                        {isSelf && (
                          <span className="ml-2 text-[10px] font-medium text-[#6B7280]">
                            (Tú)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#4B5563]">
                        {u.email}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#111318] whitespace-nowrap">
                        {SYSTEM_ROLE_LABELS[u.role]}
                      </td>
                      <td className="px-4 py-3 text-[#6B7280] max-w-[220px]">
                        {u.role === "inspector_piso" ? (
                          <span className="truncate block">
                            {u.assignedCourseIds && u.assignedCourseIds.length > 0
                              ? u.assignedCourseIds
                                  .map((cid) => courseNameMap.get(cid) ?? cid)
                                  .join(", ")
                              : "Todos los cursos"}
                          </span>
                        ) : u.linkedTeacherId ? (
                          teacherNameMap.get(u.linkedTeacherId) ?? "Docente eliminado"
                        ) : u.role === "docente" || u.role === "profesor_jefe" ? (
                          <span className="text-amber-700 font-medium">Sin vincular</span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`text-[11px] font-semibold ${
                            u.active ? "text-[#15803D]" : "text-[#9CA3AF]"
                          }`}
                        >
                          {u.active ? "Activa" : "Suspendida"}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            title="Editar cuenta y docente asignado"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/10 hover:bg-[#F3F4F6] text-[11px] font-semibold text-[#111318]"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setNewPasswordValue("");
                            }}
                            title="Cambiar contraseña"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-black/10 hover:bg-[#F3F4F6] text-[11px] font-semibold text-[#111318]"
                          >
                            <KeyRound className="h-3 w-3" aria-hidden="true" />
                            <span>Clave</span>
                          </button>
                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleToggleActive(u)}
                                className="px-2.5 py-1.5 rounded-lg border border-black/10 hover:bg-[#F3F4F6] text-[11px] font-semibold text-[#4B5563]"
                              >
                                {u.active ? "Suspender" : "Activar"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUser(u)}
                                aria-label={`Eliminar cuenta ${u.email}`}
                                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#A5000E] hover:bg-[#FDF2F2]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Admin Bulk Cleanup of Test Data (Teachers, Students, Courses) */}
      <AdminBulkCleanupPanel
        data={data}
        users={users}
        onBulkDeleted={(res) => {
          onBulkDeleted(res);
          if (res.unlinkedAccountsCount > 0) {
            void loadUsers();
          }
        }}
      />

      {/* Role Preview / Vista Section */}
      <div className="rounded-2xl border border-black/8 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-[#111318]">
                Vista (simular rol)
              </h2>
            </div>
            <p className="text-xs text-[#6B7280] mt-1 max-w-2xl">
              Cambia temporalmente tu vista activa para comprobar qué verá cada rol al ingresar.
              Al simular Inspector de Piso, el servidor protege las escrituras según tu cuenta real.
            </p>
          </div>
          {activeView.mode !== "administrador" && (
            <button
              type="button"
              onClick={() => activateMode("administrador")}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932] whitespace-nowrap"
            >
              Volver a Administrador
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {roleCards.map((card) => {
            const Icon = card.icon;
            const active = activeView.mode === card.id;
            const disabled = card.id === "profesor_jefe" && homeroomTeachers.length === 0;
            return (
              <button
                key={card.id}
                type="button"
                disabled={disabled}
                onClick={() => activateMode(card.id)}
                className={`text-left rounded-2xl p-4 border transition-all flex flex-col justify-between gap-3 disabled:opacity-50 ${
                  active
                    ? "border-[#111318] bg-[#F6F7F9]"
                    : "border-black/8 bg-white hover:bg-[#F9FAFB]"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Icon
                      className={`h-5 w-5 ${active ? "text-[#A5000E]" : "text-[#6B7280]"}`}
                      aria-hidden="true"
                    />
                    {active && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#111318]">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                        Activa
                      </span>
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#111318]">{card.title}</h3>
                    <p className="text-[11px] text-[#6B7280]">{card.subtitle}</p>
                  </div>
                </div>
                <p className="text-xs text-[#4B5563] leading-relaxed">
                  {card.description}
                </p>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-black/6">
          <div className="space-y-2 min-w-0">
            <label
              htmlFor="vista-docente-select"
              className="block text-xs font-semibold text-[#111318]"
            >
              Simular como Docente de Aula
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <select
                id="vista-docente-select"
                value={selectedDocenteId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedDocenteId(nextId);
                  if (activeView.mode === "docente") {
                    onChangeView({ mode: "docente", activeTeacherId: nextId });
                  }
                }}
                className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-white border border-black/15 px-3 py-2 text-xs font-medium text-[#111318] focus:border-[#111318] focus:outline-none"
              >
                {data.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.homeroomCourseId ? " (tiene jefatura)" : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!selectedDocenteId) return;
                  onChangeView({ mode: "docente", activeTeacherId: selectedDocenteId });
                  navigate("/notas");
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] whitespace-nowrap"
              >
                Probar
              </button>
            </div>
            <p className="text-[11px] text-[#6B7280]">
              {previewDocente
                ? `${previewDocentePairs.length} cursos/asignaturas impartidas vinculadas.`
                : "Selecciona un docente para previsualizar."}
            </p>
          </div>

          <div className="space-y-2 min-w-0">
            <label
              htmlFor="vista-jefe-select"
              className="block text-xs font-semibold text-[#111318]"
            >
              Simular como Profesor Jefe
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <select
                id="vista-jefe-select"
                disabled={homeroomTeachers.length === 0}
                value={selectedJefeId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedJefeId(nextId);
                  if (activeView.mode === "profesor_jefe") {
                    onChangeView({ mode: "profesor_jefe", activeTeacherId: nextId });
                  }
                }}
                className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-white border border-black/15 px-3 py-2 text-xs font-medium text-[#111318] disabled:bg-[#F3F4F6] focus:border-[#111318] focus:outline-none"
              >
                {homeroomTeachers.length === 0 ? (
                  <option value="">Sin profesores jefe asignados</option>
                ) : (
                  homeroomTeachers.map((t) => {
                    const hrCourse = data.courses.find((c) => c.id === t.homeroomCourseId);
                    return (
                      <option key={t.id} value={t.id}>
                        {t.name} · Jefatura {hrCourse?.name ?? t.homeroomCourseId}
                      </option>
                    );
                  })
                )}
              </select>
              <button
                type="button"
                disabled={!selectedJefeId}
                onClick={() => {
                  if (!selectedJefeId) return;
                  onChangeView({
                    mode: "profesor_jefe",
                    activeTeacherId: selectedJefeId,
                  });
                  navigate("/notas?tab=curso");
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318] disabled:opacity-40 whitespace-nowrap"
              >
                Probar
              </button>
            </div>
            <p className="text-[11px] text-[#6B7280]">
              {previewJefeCourse
                ? `Verá promedios y horario de ${previewJefeCourse.name} en solo lectura.`
                : "Asigna jefaturas en la sección Profesores."}
            </p>
          </div>
        </div>
      </div>

      {/* Quick Admin Summary Jumps */}
      <div className="rounded-2xl border border-black/8 bg-white p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-sm font-bold text-[#111318]">
            Accesos rápidos de supervisión (Administrador)
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Abre directamente el resumen de notas o estadísticas por curso
          </p>
        </div>
        <div className="flex flex-col sm:flex-row flex-wrap sm:items-center gap-2.5">
          <select
            aria-label="Curso para inspección rápida"
            value={quickCourseId}
            onChange={(e) => setQuickCourseId(e.target.value)}
            className="w-full sm:w-auto min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/8 px-3.5 py-2 text-xs font-semibold text-[#111318]"
          >
            {sortedCourses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() =>
              navigate(`/notas?tab=curso&course=${encodeURIComponent(quickCourseId)}`)
            }
            className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318]"
          >
            <span>Resumen de notas</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              navigate(`/notas?tab=asignatura&course=${encodeURIComponent(quickCourseId)}`)
            }
            className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318]"
          >
            <span>Planillas por asignatura</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              navigate(`/asistencia?course=${encodeURIComponent(quickCourseId)}`)
            }
            className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318]"
          >
            <span>Asistencia mensual</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => navigate("/seguimiento")}
            className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318]"
          >
            <span>Historial individualizado</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => navigate("/estadisticas")}
            className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-black/10 bg-white hover:bg-[#F6F7F9] text-xs font-semibold text-[#111318]"
          >
            <span>Estadísticas generales</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Create User Modal */}
      {showCreateUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-user-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateUser(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleCreateUser}
            className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl bg-white border border-black/8 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between shrink-0">
              <h3 id="create-user-title" className="font-display text-base font-bold text-[#111318]">
                Crear nueva cuenta
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                aria-label="Cerrar modal"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs overflow-y-auto">
              <div className="space-y-1">
                <label htmlFor="new-user-name" className="font-semibold text-[#111318]">
                  Nombre completo
                </label>
                <input
                  id="new-user-name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Prof. Juan Pérez"
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-email" className="font-semibold text-[#111318]">
                  Correo electrónico
                </label>
                <input
                  id="new-user-email"
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="docente@liceoguacolda.cl"
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="new-user-role" className="font-semibold text-[#111318]">
                  Rol
                </label>
                <select
                  id="new-user-role"
                  value={newRole}
                  onChange={(e) => {
                    const next = e.target.value as SystemRole;
                    setNewRole(next);
                    if (next !== "inspector_piso") {
                      setNewAssignedCourseIds([]);
                    }
                    if (next !== "docente" && next !== "profesor_jefe") {
                      setNewLinkedTeacherId("");
                    }
                  }}
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs focus:bg-white focus:border-[#111318] focus:outline-none"
                >
                  <option value="docente">Docente (sin jefatura)</option>
                  <option value="profesor_jefe">Profesor Jefe (con jefatura)</option>
                  <option value="inspector_piso">Inspector de Piso (asistencia diaria)</option>
                  <option value="inspector_general">Inspector General (supervisión)</option>
                  <option value="coordinador_convivencia">Coordinador de Convivencia Educativa</option>
                  <option value="administrador">Administrador (UTP / Dirección)</option>
                </select>
              </div>
              {(newRole === "docente" || newRole === "profesor_jefe") && (
                <TeacherLinkField
                  idPrefix="new-user"
                  accountName={newName}
                  accountRole={newRole}
                  teachers={data.teachers}
                  courses={sortedCourses}
                  blocks={data.blocks}
                  linkedTeacherId={newLinkedTeacherId}
                  onSelectTeacherId={setNewLinkedTeacherId}
                  onCreateTeacher={onSaveTeacher}
                  onSuggestHomeroomRole={() => setNewRole("profesor_jefe")}
                />
              )}
              {newRole === "inspector_piso" && (
                <div className="space-y-1.5">
                  <span className="font-semibold text-[#111318] block">
                    Cursos asignados (vacío = todos los cursos)
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto rounded-xl bg-[#F6F7F9] border border-black/10 p-2.5">
                    {sortedCourses.map((c) => {
                      const checked = newAssignedCourseIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-2 text-[11px] font-medium text-[#111318] cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              toggleCourseInList(
                                newAssignedCourseIds,
                                c.id,
                                setNewAssignedCourseIds
                              )
                            }
                            className="h-3.5 w-3.5 accent-[#A5000E]"
                          />
                          <span className="truncate">{c.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="space-y-1">
                <label htmlFor="new-user-password" className="font-semibold text-[#111318]">
                  Contraseña inicial (mínimo 6 caracteres)
                </label>
                <input
                  id="new-user-password"
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-[#F6F7F9] border-t border-black/8 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="min-h-[38px] px-4 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submittingUser}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932] disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{submittingUser ? "Creando..." : "Crear cuenta"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setResetTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleResetPasswordSubmit}
            className="w-full max-w-sm rounded-2xl bg-white border border-black/8 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#111318]">
                Restablecer contraseña
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-[#4B5563]">
                Nueva clave para <strong className="text-[#111318]">{resetTarget.email}</strong>
              </p>
              <input
                type="password"
                required
                minLength={6}
                placeholder="Mínimo 6 caracteres"
                value={newPasswordValue}
                onChange={(e) => setNewPasswordValue(e.target.value)}
                className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs focus:bg-white focus:border-[#111318] focus:outline-none"
              />
            </div>
            <div className="px-5 py-3.5 bg-[#F6F7F9] border-t border-black/8 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="min-h-[36px] px-3.5 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[36px] px-4 rounded-xl bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932]"
              >
                Guardar clave
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete User Confirm Modal */}
      {confirmDeleteUser && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDeleteUser(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-black/8 shadow-2xl p-5 space-y-4 text-xs">
            <h3 className="font-display text-sm font-bold text-[#111318]">
              Eliminar cuenta de acceso
            </h3>
            <p className="text-[#4B5563] leading-relaxed">
              ¿Eliminar definitivamente la cuenta <strong className="text-[#111318]">{confirmDeleteUser.email}</strong>? Ya no podrá iniciar sesión.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="min-h-[36px] px-3.5 rounded-xl border border-black/10 bg-white font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteUser(confirmDeleteUser)}
                className="min-h-[36px] px-4 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-white font-semibold"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Account Modal (name, role, linked teacher with quick-create, or assigned courses) */}
      {editTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-user-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditTarget(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form
            onSubmit={handleSaveEditAccount}
            className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl bg-white border border-black/8 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3
                  id="edit-user-title"
                  className="font-display text-base font-bold text-[#111318]"
                >
                  Editar cuenta
                </h3>
                <p className="text-[11px] font-mono text-[#6B7280] truncate">
                  {editTarget.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs overflow-y-auto">
              <div className="space-y-1">
                <label
                  htmlFor="edit-user-name"
                  className="font-semibold text-[#111318]"
                >
                  Nombre completo
                </label>
                <input
                  id="edit-user-name"
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-user-role"
                  className="font-semibold text-[#111318]"
                >
                  Rol
                </label>
                <select
                  id="edit-user-role"
                  disabled={editTarget.id === currentUser.id}
                  value={editRole}
                  onChange={(e) => {
                    const next = e.target.value as SystemRole;
                    setEditRole(next);
                    if (next !== "inspector_piso") {
                      setEditAssignedCourseIds([]);
                    }
                    if (next !== "docente" && next !== "profesor_jefe") {
                      setEditLinkedTeacherId("");
                    }
                  }}
                  className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs disabled:opacity-60 focus:bg-white focus:border-[#111318] focus:outline-none"
                >
                  <option value="docente">Docente (sin jefatura)</option>
                  <option value="profesor_jefe">Profesor Jefe (con jefatura)</option>
                  <option value="inspector_piso">Inspector de Piso (asistencia diaria)</option>
                  <option value="inspector_general">Inspector General (supervisión)</option>
                  <option value="coordinador_convivencia">Coordinador de Convivencia Educativa</option>
                  <option value="administrador">Administrador (UTP / Dirección)</option>
                </select>
                {editTarget.id === currentUser.id && (
                  <p className="text-[11px] text-[#6B7280]">
                    No puedes cambiar tu propio rol de Administrador.
                  </p>
                )}
              </div>

              {(editRole === "docente" || editRole === "profesor_jefe") && (
                <TeacherLinkField
                  idPrefix="edit-user"
                  accountName={editName}
                  accountRole={editRole}
                  teachers={data.teachers}
                  courses={sortedCourses}
                  blocks={data.blocks}
                  linkedTeacherId={editLinkedTeacherId}
                  onSelectTeacherId={setEditLinkedTeacherId}
                  onCreateTeacher={onSaveTeacher}
                  onSuggestHomeroomRole={() => setEditRole("profesor_jefe")}
                />
              )}

              {editRole === "inspector_piso" && (
                <div className="space-y-2">
                  <span className="font-semibold text-[#111318] block">
                    Cursos asignados (vacío = todos los cursos)
                  </span>
                  <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto rounded-xl bg-[#F6F7F9] border border-black/10 p-3">
                    {sortedCourses.map((c) => {
                      const checked = editAssignedCourseIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-2 text-[11px] font-medium text-[#111318] cursor-pointer select-none"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              toggleCourseInList(
                                editAssignedCourseIds,
                                c.id,
                                setEditAssignedCourseIds
                              )
                            }
                            className="h-3.5 w-3.5 accent-[#A5000E]"
                          />
                          <span className="truncate">{c.name}</span>
                        </label>
                      );
                    })}
                  </div>
                  {editAssignedCourseIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEditAssignedCourseIds([])}
                      className="text-[11px] font-semibold text-[#A5000E] hover:underline"
                    >
                      Habilitar todos los cursos
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="px-5 py-3.5 bg-[#F6F7F9] border-t border-black/8 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="min-h-[38px] px-4 rounded-xl border border-black/10 bg-white text-xs font-semibold text-[#4B5563]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[38px] px-4 rounded-xl bg-[#111318] text-white text-xs font-semibold hover:bg-[#262932] disabled:opacity-60"
              >
                {savingEdit ? "Guardando..." : "Guardar cambios"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
