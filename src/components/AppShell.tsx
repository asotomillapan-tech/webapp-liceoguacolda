import { ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronLeft,
  ClipboardList,
  Clock,
  Database,
  Download,
  Eye,
  HeartHandshake,
  LayoutGrid,
  LogOut,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import {
  AcademicCalendarEvent,
  InstitutionalNotification,
  NOTIFICATION_CATEGORY_LABELS,
  PersonalNote,
  SYSTEM_ROLE_LABELS,
  SystemRole,
  ViewSimulationState,
} from "../types/schedule";
import { AuthUser, DbMode } from "../utils/api";
import { OfflineIndicator, PWAInstallButton } from "./PWAInstallButton";
import { GuacoldaCrest } from "./GuacoldaCrest";
import { NotificationBellDrawer } from "./NotificationCenter";

interface AppShellProps {
  currentUser: AuthUser;
  dbMode: DbMode;
  tursoConfigured: boolean;
  syncStatus: "idle" | "saving" | "saved" | "error";
  violationCount: number;
  lastSavedAt: string | null;
  notice: string | null;
  liveNotification: InstitutionalNotification | null;
  onDismissLiveNotification: () => void;
  onMarkLiveNotificationRead: (id: string) => void;
  activeView: ViewSimulationState;
  activeTeacherName: string | null;
  notifications: InstitutionalNotification[];
  calendarEvents: AcademicCalendarEvent[];
  personalNotes: PersonalNote[];
  todayIso: string;
  onNotificationsChanged: (next: InstitutionalNotification[]) => void;
  onNotify: (msg: string) => void;
  onResetView: () => void;
  onLogout: () => void;
  children: ReactNode;
}

const MANAGEMENT_ROUTES = [
  { path: "/profesores", label: "Profesores", icon: Users },
  { path: "/asignaturas", label: "Asignaturas", icon: BookOpen },
  { path: "/jornada", label: "Jornada", icon: Clock },
  { path: "/horarios?panel=reglas", label: "Reglas", icon: SlidersHorizontal },
  { path: "/notificaciones", label: "Notificaciones", icon: Bell },
  { path: "/configuracion", label: "Cuentas y Vista", icon: SlidersHorizontal },
] as const;

type DockId =
  | "resumen"
  | "horarios"
  | "asistencia"
  | "notas"
  | "seguimiento"
  | "estadisticas"
  | "gestion"
  | "reportes";

const DOCK_ITEMS: ReadonlyArray<{
  id: DockId;
  path: string;
  label: string;
  shortLabel: string;
  icon: typeof LayoutGrid;
  roles: ReadonlyArray<SystemRole>;
}> = [
  {
    id: "resumen",
    path: "/",
    label: "Inicio",
    shortLabel: "Inicio",
    icon: LayoutGrid,
    roles: [
      "administrador",
      "inspector_general",
      "inspector_piso",
      "coordinador_convivencia",
      "profesor_jefe",
      "docente",
    ],
  },
  {
    id: "horarios",
    path: "/horarios",
    label: "Horarios",
    shortLabel: "Horarios",
    icon: Calendar,
    roles: [
      "administrador",
      "inspector_general",
      "inspector_piso",
      "coordinador_convivencia",
      "profesor_jefe",
      "docente",
    ],
  },
  {
    id: "asistencia",
    path: "/asistencia",
    label: "Asistencia",
    shortLabel: "Asist.",
    icon: CalendarCheck,
    roles: [
      "administrador",
      "inspector_general",
      "inspector_piso",
      "coordinador_convivencia",
      "profesor_jefe",
      "docente",
    ],
  },
  {
    id: "notas",
    path: "/notas",
    label: "Notas",
    shortLabel: "Notas",
    icon: ClipboardList,
    roles: ["administrador", "profesor_jefe", "docente"],
  },
  {
    id: "seguimiento",
    path: "/seguimiento",
    label: "Seguimiento",
    shortLabel: "Seguim.",
    icon: HeartHandshake,
    roles: ["administrador", "coordinador_convivencia", "profesor_jefe"],
  },
  {
    id: "estadisticas",
    path: "/estadisticas",
    label: "Estadísticas",
    shortLabel: "Stats",
    icon: BarChart3,
    roles: ["inspector_general", "coordinador_convivencia", "profesor_jefe"],
  },
  {
    id: "gestion",
    path: "/configuracion",
    label: "Gestión",
    shortLabel: "Gestión",
    icon: SlidersHorizontal,
    roles: ["administrador"],
  },
];

function getRouteMeta(pathname: string, roleMode: SystemRole): {
  title: string;
  subtitle: string;
  showBack: boolean;
  isManagement: boolean;
  dockId: DockId | null;
} {
  const todayLabel = new Date().toLocaleDateString("es-CL", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const formattedDate =
    todayLabel.charAt(0).toUpperCase() + todayLabel.slice(1);

  if (pathname === "/") {
    return {
      title: "Intranet Liceo Guacolda",
      subtitle: formattedDate,
      showBack: false,
      isManagement: false,
      dockId: "resumen",
    };
  }
  if (pathname.startsWith("/horarios")) {
    const subtitle =
      roleMode === "docente"
        ? "Mi horario semanal y salas"
        : roleMode === "profesor_jefe"
          ? "Mi horario y curso en jefatura"
          : roleMode === "inspector_piso"
            ? "Horarios de mis cursos asignados"
            : "Plan Oficial 42 hrs · Por Curso y Profesor";
    return {
      title: "Horarios",
      subtitle,
      showBack: false,
      isManagement: false,
      dockId: "horarios",
    };
  }
  if (pathname.startsWith("/asignaturas")) {
    return {
      title: "Asignaturas y Plan",
      subtitle: "Plan General 1º–4º y Especialidades TP 3º–4º",
      showBack: true,
      isManagement: true,
      dockId: "gestion",
    };
  }
  if (pathname.startsWith("/jornada")) {
    return {
      title: "Jornada Escolar",
      subtitle: "Bloques pedagógicos, recreos y almuerzo",
      showBack: true,
      isManagement: true,
      dockId: "gestion",
    };
  }
  if (pathname.startsWith("/asistencia")) {
    return {
      title: "Asistencia",
      subtitle: "Planilla mensual · Presente / Ausente y estadísticas",
      showBack: false,
      isManagement: false,
      dockId: "asistencia",
    };
  }
  if (pathname.startsWith("/seguimiento")) {
    return {
      title: "Seguimiento",
      subtitle: "Trabajo individualizado, entrevistas y alertas Decreto 67",
      showBack: false,
      isManagement: false,
      dockId: "seguimiento",
    };
  }
  if (pathname.startsWith("/notas")) {
    return {
      title: "Calificaciones",
      subtitle: "Planillas, resumen por curso y Decreto de Evaluación",
      showBack: false,
      isManagement: false,
      dockId: "notas",
    };
  }
  if (pathname.startsWith("/estadisticas")) {
    return {
      title: "Estadísticas",
      subtitle: "Rendimiento por asignatura, curso y repitencia",
      showBack: false,
      isManagement: false,
      dockId: "estadisticas",
    };
  }
  if (pathname.startsWith("/configuracion")) {
    return {
      title: "Gestión y Cuentas",
      subtitle: "Turso, cuentas por rol y vista previa",
      showBack: true,
      isManagement: true,
      dockId: "gestion",
    };
  }
  if (pathname.startsWith("/calendario")) {
    return {
      title: "Calendario Escolar",
      subtitle: "Inicio/término del año, días sin clases y cambios de actividades",
      showBack: true,
      isManagement: false,
      dockId: null,
    };
  }
  if (pathname.startsWith("/notificaciones")) {
    return {
      title: "Notificaciones y Avisos",
      subtitle: "Envíos inmediatos, programados y plantillas institucionales",
      showBack: true,
      isManagement: true,
      dockId: "gestion",
    };
  }
  if (pathname.startsWith("/reportes")) {
    return {
      title: "Descargas y Respaldo",
      subtitle: "PDF / Excel y copias de seguridad",
      showBack: false,
      isManagement: false,
      dockId: "reportes",
    };
  }
  if (pathname.startsWith("/privacidad")) {
    return {
      title: "Privacidad",
      subtitle: "Seguridad, cuentas y datos",
      showBack: true,
      isManagement: false,
      dockId: null,
    };
  }
  return {
    title: "Profesores",
    subtitle: "Docentes, jefaturas, roles y Educación Diferencial (PIE)",
    showBack: true,
    isManagement: true,
    dockId: "gestion",
  };
}

function formatSavedTime(iso: string | null, dbMode: DbMode, tursoConfigured: boolean): string {
  const storageLabel =
    dbMode === "turso" && tursoConfigured ? "Turso" : "SQLite/Local";
  if (!iso) return storageLabel;
  try {
    const t = new Date(iso).toLocaleTimeString("es-CL", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return `${storageLabel} · ${t}`;
  } catch {
    return storageLabel;
  }
}

export function AppShell({
  currentUser,
  dbMode,
  tursoConfigured,
  syncStatus,
  violationCount,
  lastSavedAt,
  notice,
  liveNotification,
  onDismissLiveNotification,
  onMarkLiveNotificationRead,
  activeView,
  activeTeacherName,
  notifications,
  calendarEvents,
  personalNotes,
  todayIso,
  onNotificationsChanged,
  onNotify,
  onResetView,
  onLogout,
  children,
}: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const meta = getRouteMeta(location.pathname, activeView.mode);
  const isRealAdmin = currentUser.role === "administrador";
  const isAdminView = activeView.mode === "administrador";
  const showAdminTechStatus = isRealAdmin && isAdminView;
  const canSeeSupport =
    activeView.mode === "administrador" ||
    activeView.mode === "coordinador_convivencia" ||
    activeView.mode === "profesor_jefe";
  const canSeeGrades =
    activeView.mode === "administrador" ||
    activeView.mode === "profesor_jefe" ||
    activeView.mode === "docente";
  const canSeeStats =
    activeView.mode !== "docente" && activeView.mode !== "inspector_piso";
  const visibleDockItems = DOCK_ITEMS.filter((item) =>
    item.roles.includes(activeView.mode)
  );

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  return (
    <div className="min-h-dvh bg-white text-[#111318] flex flex-col">
      {/* Top Editorial Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-black/[0.06] pt-[env(safe-area-inset-top,0px)]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {meta.showBack ? (
              <button
                type="button"
                onClick={() => navigate("/")}
                aria-label="Volver al inicio"
                className="h-9 w-9 rounded-full flex items-center justify-center text-[#111318] hover:bg-[#F3F4F6] transition-colors shrink-0 -ml-1"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            ) : (
              <Link
                to="/"
                aria-label="Inicio Intranet Liceo Guacolda"
                className="shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A5000E] rounded-md"
              >
                <GuacoldaCrest variant="shield" className="h-8 sm:h-9 w-auto" />
              </Link>
            )}
            <div className="min-w-0">
              <div className="flex items-baseline gap-2.5 min-w-0">
                <h1 className="font-display text-lg sm:text-2xl font-bold tracking-tight text-[#111318] leading-tight truncate">
                  {meta.title}
                </h1>
                <span className="hidden md:inline text-sm font-normal text-[#6B7280] truncate">
                  {meta.subtitle}
                </span>
              </div>
              <p className="md:hidden text-[11px] text-[#6B7280] truncate leading-tight mt-0.5">
                {location.pathname === "/" ? `Chol-Chol · ${meta.subtitle}` : "Intranet Liceo Guacolda"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {violationCount > 0 && isAdminView && (
              <button
                type="button"
                onClick={() => navigate("/horarios")}
                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FDF2F2] text-[#B91C1C] text-xs font-semibold hover:bg-[#FCE5E5] transition-colors whitespace-nowrap"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="tabular-nums">
                  {violationCount} conflicto{violationCount > 1 ? "s" : ""}
                </span>
              </button>
            )}

            <div className="hidden lg:block">
              <PWAInstallButton compact />
            </div>

            <NotificationBellDrawer
              notifications={notifications}
              calendarEvents={calendarEvents}
              personalNotes={personalNotes}
              todayIso={todayIso}
              showAdminShortcut={showAdminTechStatus}
              onNotificationsChanged={onNotificationsChanged}
              onNotify={onNotify}
            />

            {/* Institutional Menu Dropdown */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Abrir menú de usuario y navegación"
                className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-[#F3F4F6] text-[#111318] hover:bg-[#E5E7EB] flex items-center justify-center transition-colors shrink-0"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, scale: 0.96, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: -6 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                    className="absolute right-0 mt-2.5 w-72 max-w-[calc(100vw-24px)] max-h-[calc(100dvh-5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-y-auto overscroll-contain rounded-3xl bg-white border border-black/8 shadow-[0_20px_50px_rgba(17,19,24,0.14)] p-2 z-50 origin-top-right"
                  >
                    <div className="px-3.5 py-3 border-b border-black/6 mb-1.5 space-y-2">
                      <div className="flex items-center gap-3">
                        <GuacoldaCrest variant="shield" className="h-9 w-auto shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#111318] truncate">
                            {currentUser.name}
                          </p>
                          <p className="text-[11px] font-mono text-[#6B7280] truncate">
                            {currentUser.email}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#A5000E]">
                          {SYSTEM_ROLE_LABELS[activeView.mode]}
                        </span>
                        {showAdminTechStatus && (
                          <span className="inline-flex items-center gap-1 text-[#6B7280] font-mono tabular-nums">
                            <Database className="h-3 w-3" aria-hidden="true" />
                            {syncStatus === "saving"
                              ? "Guardando..."
                              : formatSavedTime(lastSavedAt, dbMode, tursoConfigured)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <Link
                        to="/asistencia"
                        role="menuitem"
                        className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                      >
                        <CalendarCheck className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
                        <span>Asistencia Mensual</span>
                      </Link>
                      {canSeeSupport && (
                        <Link
                          to="/seguimiento"
                          role="menuitem"
                          className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                        >
                          <HeartHandshake className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                          <span>Seguimiento Individualizado</span>
                        </Link>
                      )}
                      {canSeeGrades && (
                        <Link
                          to="/notas"
                          role="menuitem"
                          className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                        >
                          <ClipboardList className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                          <span>Calificaciones (Notas)</span>
                        </Link>
                      )}
                      {canSeeStats && (
                        <Link
                          to="/estadisticas"
                          role="menuitem"
                          className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                        >
                          <BarChart3 className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                          <span>Estadísticas</span>
                        </Link>
                      )}
                      <Link
                        to="/horarios"
                        role="menuitem"
                        className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                      >
                        <Calendar className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                        <span>Horarios</span>
                      </Link>
                      <Link
                        to="/calendario"
                        role="menuitem"
                        className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                      >
                        <CalendarDays className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
                        <span>Calendario Escolar</span>
                      </Link>
                      {showAdminTechStatus && (
                        <>
                          <Link
                            to="/horarios?panel=reglas"
                            role="menuitem"
                            className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                          >
                            <SlidersHorizontal className="h-4 w-4 text-[#0E4D64]" aria-hidden="true" />
                            <span>Reglas de Horario</span>
                          </Link>
                          <Link
                            to="/notificaciones"
                            role="menuitem"
                            className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                          >
                            <Bell className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
                            <span>Enviar Notificaciones</span>
                          </Link>
                          <Link
                            to="/configuracion"
                            role="menuitem"
                            className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                          >
                            <SlidersHorizontal className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
                            <span>Cuentas, Turso y Vista</span>
                          </Link>
                          <Link
                            to="/profesores"
                            role="menuitem"
                            className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                          >
                            <Users className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                            <span>Profesores</span>
                          </Link>
                          <Link
                            to="/asignaturas"
                            role="menuitem"
                            className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                          >
                            <BookOpen className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                            <span>Asignaturas y Plan</span>
                          </Link>
                          <Link
                            to="/jornada"
                            role="menuitem"
                            className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                          >
                            <Clock className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                            <span>Jornada Escolar</span>
                          </Link>
                          <Link
                            to="/reportes"
                            role="menuitem"
                            className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                          >
                            <Download className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                            <span>Descargas y Respaldo</span>
                          </Link>
                        </>
                      )}
                    </div>

                    <div className="lg:hidden mt-1.5 pt-1.5 border-t border-black/6 px-2">
                      <PWAInstallButton />
                    </div>

                    <div className="mt-1.5 pt-1.5 border-t border-black/6 space-y-0.5">
                      <Link
                        to="/privacidad"
                        role="menuitem"
                        className="flex items-center gap-3 px-3.5 py-2 rounded-2xl text-xs font-medium text-[#4B5563] hover:text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                      >
                        <ShieldCheck className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                        <span>Privacidad y Seguridad</span>
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={onLogout}
                        className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-semibold text-[#A5000E] hover:bg-[#FDF2F2] transition-colors"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        <span>Cerrar sesión</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Active Role Preview Banner (only when Admin is simulating another role) */}
        {isRealAdmin && activeView.mode !== "administrador" && (
          <div className="bg-[#FDF2F2] border-t border-[#FECACA]">
            <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#7F1D1D] min-w-0">
                <Eye className="h-3.5 w-3.5 shrink-0 text-[#A5000E]" aria-hidden="true" />
                <span className="truncate">
                  Vista previa activa:{" "}
                  <strong className="font-semibold">
                    {SYSTEM_ROLE_LABELS[activeView.mode]}
                  </strong>
                  {activeTeacherName ? ` · ${activeTeacherName}` : ""}
                </span>
              </div>
              <button
                type="button"
                onClick={onResetView}
                className="px-3 py-1 rounded-lg bg-[#A5000E] hover:bg-[#8C000C] text-white font-semibold text-[11px] transition-colors whitespace-nowrap shrink-0"
              >
                Volver a Administrador
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Real-Time Incoming Notification Card (never overwritten by subtle status notices) */}
      <AnimatePresence>
        {liveNotification && (
          <motion.aside
            role="alert"
            aria-live="assertive"
            initial={{ opacity: 0, y: -14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="fixed inset-x-3 sm:inset-x-auto sm:right-6 top-[calc(4.25rem+env(safe-area-inset-top,0px))] z-[60] sm:w-[360px] rounded-2xl bg-white border border-black/10 shadow-[0_20px_50px_rgba(17,19,24,0.18)] overflow-hidden"
          >
            <div className="p-3.5 sm:p-4 flex items-start gap-3">
              <div className="h-8 w-8 rounded-xl bg-[#FDF2F2] text-[#A5000E] flex items-center justify-center shrink-0 mt-0.5">
                <BellRing className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-bold text-[#111318] leading-snug">
                    {liveNotification.title}
                  </p>
                  <button
                    type="button"
                    onClick={onDismissLiveNotification}
                    aria-label="Cerrar notificación"
                    className="p-1.5 -m-1 rounded-lg text-[#9CA3AF] hover:text-[#111318] hover:bg-[#F3F4F6] transition-colors shrink-0"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="text-xs text-[#4B5563] leading-relaxed line-clamp-2">
                  {liveNotification.body}
                </p>
                <div className="pt-1 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium text-[#6B7280] truncate">
                    {NOTIFICATION_CATEGORY_LABELS[liveNotification.category]}
                  </span>
                  <button
                    type="button"
                    onClick={() => onMarkLiveNotificationRead(liveNotification.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A5000E] hover:underline shrink-0"
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    <span>Marcar leída</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Subtle Floating Toast Feedback */}
      <AnimatePresence>
        {notice && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-20 md:bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] sm:max-w-md rounded-full bg-[#111318] text-white px-5 py-2.5 text-xs font-medium shadow-[0_12px_32px_rgba(17,19,24,0.22)] text-center"
          >
            {notice}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-[1360px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-5 pb-10 min-w-0">
        {meta.isManagement && isRealAdmin && (
          <div className="mb-4">
            <nav
              aria-label="Secciones de gestión"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] overflow-x-auto max-w-full touch-scroll-x"
            >
              {MANAGEMENT_ROUTES.map((item) => {
                const Icon = item.icon;
                const active = item.path.includes("?")
                  ? `${location.pathname}${location.search}` === item.path
                  : location.pathname.startsWith(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? "text-white"
                        : "text-[#4B5563] hover:text-[#111318]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="mgmt-subtab-pill"
                        transition={{
                          type: "spring",
                          stiffness: 480,
                          damping: 36,
                        }}
                        className="absolute inset-0 rounded-lg bg-[#111318]"
                      />
                    )}
                    <Icon
                      className="relative z-10 h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="relative z-10">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        )}

        {children}
      </main>

      {/* Quiet Editorial Footer with bottom clearance for both mobile bar & tablet/desktop dock */}
      <footer className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-24 md:pb-28 border-t border-black/6 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left text-xs text-[#6B7280]">
        <p>
          Intranet Liceo Guacolda · Chol-Chol
          {showAdminTechStatus && (
            <>
              {" · "}
              <span className="font-mono tabular-nums">
                {formatSavedTime(lastSavedAt, dbMode, tursoConfigured)}
              </span>
            </>
          )}
        </p>
        <div className="flex items-center gap-3.5">
          {showAdminTechStatus && (
            <>
              <Link
                to="/reportes"
                className="hover:text-[#111318] transition-colors whitespace-nowrap"
              >
                Descargas PDF / Excel
              </Link>
              <span aria-hidden="true" className="text-black/15">
                ·
              </span>
            </>
          )}
          <Link
            to="/privacidad"
            className="hover:text-[#111318] transition-colors whitespace-nowrap"
          >
            Privacidad
          </Link>
        </div>
      </footer>

      {/* Mobile Edge-to-Edge Bottom Navigation Bar (< md / 768px) */}
      <nav
        aria-label="Navegación móvil"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-black/10 shadow-[0_-8px_24px_rgba(17,19,24,0.06)] pb-[max(0.45rem,env(safe-area-inset-bottom,0px))]"
      >
        <div className="flex items-stretch justify-around px-1 pt-1.5">
          {visibleDockItems.map((item) => {
            const Icon = item.icon;
            const active = meta.dockId === item.id;
            return (
              <Link
                key={item.id}
                to={item.path}
                aria-current={active ? "page" : undefined}
                className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl text-[10px] font-semibold transition-colors ${
                  active ? "text-[#A5000E]" : "text-[#6B7280] hover:text-[#111318]"
                }`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span className="truncate max-w-full leading-tight">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Tablet & Desktop Centered Floating Pill Dock (>= md / 768px) */}
      <nav
        aria-label="Navegación principal"
        className="hidden md:block fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)]"
      >
        <div className="flex items-center gap-0.5 lg:gap-1 p-1.5 rounded-full bg-[#F3F4F6]/95 backdrop-blur-md border border-black/8 shadow-[0_12px_36px_rgba(17,19,24,0.12)]">
          {visibleDockItems.map((item) => {
            const Icon = item.icon;
            const active = meta.dockId === item.id;
            return (
              <Link
                key={item.id}
                to={item.path}
                aria-current={active ? "page" : undefined}
                className={`relative inline-flex items-center gap-1.5 lg:gap-2 min-h-[40px] px-3.5 lg:px-5 py-2 rounded-full text-xs lg:text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? "text-white"
                    : "text-[#374151] hover:text-[#111318]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="dock-active-pill"
                    transition={{
                      type: "spring",
                      stiffness: 460,
                      damping: 34,
                    }}
                    className="absolute inset-0 rounded-full bg-[#111318]"
                  />
                )}
                <Icon
                  className="relative z-10 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span className="relative z-10">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
