import { ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Calendar,
  ChevronLeft,
  ClipboardList,
  Clock,
  Download,
  Eye,
  LayoutGrid,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { SYSTEM_ROLE_LABELS, ViewSimulationState } from "../types/schedule";
import { OfflineIndicator, PWAInstallButton } from "./PWAInstallButton";
import { GuacoldaCrest } from "./GuacoldaCrest";

interface AppShellProps {
  violationCount: number;
  lastSavedAt: string | null;
  notice: string | null;
  activeView: ViewSimulationState;
  activeTeacherName: string | null;
  onResetView: () => void;
  children: ReactNode;
}

const MANAGEMENT_ROUTES = [
  { path: "/profesores", label: "Profesores", icon: Users },
  { path: "/asignaturas", label: "Asignaturas y Plan", icon: BookOpen },
  { path: "/jornada", label: "Jornada Escolar", icon: Clock },
  { path: "/configuracion", label: "Vista", icon: Eye },
] as const;

type DockId = "resumen" | "horarios" | "notas" | "estadisticas" | "gestion" | "reportes";

const DOCK_ITEMS: ReadonlyArray<{
  id: DockId;
  path: string;
  label: string;
  icon: typeof LayoutGrid;
  adminOnly?: boolean;
  hideForDocente?: boolean;
}> = [
  { id: "resumen", path: "/", label: "Resumen", icon: LayoutGrid },
  { id: "horarios", path: "/horarios", label: "Horarios", icon: Calendar },
  { id: "notas", path: "/notas", label: "Notas", icon: ClipboardList },
  {
    id: "estadisticas",
    path: "/estadisticas",
    label: "Estadísticas",
    icon: BarChart3,
    hideForDocente: true,
  },
  {
    id: "gestion",
    path: "/configuracion",
    label: "Gestión",
    icon: SlidersHorizontal,
    adminOnly: true,
  },
  {
    id: "reportes",
    path: "/reportes",
    label: "Descargas",
    icon: Download,
    adminOnly: true,
  },
];

function getRouteMeta(pathname: string): {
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
      title: "Resumen",
      subtitle: `${formattedDate} · Liceo TP Guacolda`,
      showBack: false,
      isManagement: false,
      dockId: "resumen",
    };
  }
  if (pathname.startsWith("/horarios")) {
    return {
      title: "Horarios",
      subtitle: "Plan Oficial 42 hrs · Por Curso y Por Profesor",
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
  if (pathname.startsWith("/notas")) {
    return {
      title: "Calificaciones",
      subtitle: "Planillas por asignatura, resumen por curso y Decreto de Evaluación",
      showBack: false,
      isManagement: false,
      dockId: "notas",
    };
  }
  if (pathname.startsWith("/estadisticas")) {
    return {
      title: "Estadísticas",
      subtitle: "Rendimiento por asignatura, curso y riesgo de repitencia",
      showBack: false,
      isManagement: false,
      dockId: "estadisticas",
    };
  }
  if (pathname.startsWith("/configuracion")) {
    return {
      title: "Configuración",
      subtitle: "Vista de roles (modo de prueba) y permisos",
      showBack: true,
      isManagement: true,
      dockId: "gestion",
    };
  }
  if (pathname.startsWith("/reportes")) {
    return {
      title: "Descargas y Respaldo",
      subtitle: "Horarios y respaldos locales (PDF / Excel)",
      showBack: false,
      isManagement: false,
      dockId: "reportes",
    };
  }
  if (pathname.startsWith("/privacidad")) {
    return {
      title: "Privacidad",
      subtitle: "Política de uso abierto y almacenamiento local",
      showBack: true,
      isManagement: false,
      dockId: null,
    };
  }
  return {
    title: "Profesores",
    subtitle: "Docentes de asignatura, jefaturas, roles y Educación Diferencial (PIE)",
    showBack: true,
    isManagement: true,
    dockId: "gestion",
  };
}

function formatSavedTime(iso: string | null): string {
  if (!iso) return "Caché local activo";
  try {
    const t = new Date(iso).toLocaleTimeString("es-CL", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return `Guardado local · ${t}`;
  } catch {
    return "Caché local activo";
  }
}

export function AppShell({
  violationCount,
  lastSavedAt,
  notice,
  activeView,
  activeTeacherName,
  onResetView,
  children,
}: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const meta = getRouteMeta(location.pathname);
  const isAdmin = activeView.mode === "administrador";
  const visibleDockItems = DOCK_ITEMS.filter((item) => {
    if (item.adminOnly && !isAdmin) return false;
    if (item.hideForDocente && activeView.mode === "docente") return false;
    return true;
  });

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
    <div className="min-h-screen bg-white text-[#111318] flex flex-col">
      {/* Top Editorial Header */}
      <header className="sticky top-0 z-40 bg-white/92 backdrop-blur-md safe-pt">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {meta.showBack ? (
              <button
                type="button"
                onClick={() => navigate("/")}
                aria-label="Volver al resumen"
                className="h-9 w-9 rounded-full flex items-center justify-center text-[#111318] hover:bg-[#F3F4F6] transition-colors shrink-0 -ml-1.5"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            ) : (
              <Link
                to="/"
                aria-label="Inicio Liceo TP Guacolda"
                className="shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A5000E] rounded-md"
              >
                <GuacoldaCrest variant="shield" className="h-9 sm:h-10 w-auto" />
              </Link>
            )}
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
              <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#111318] leading-tight truncate">
                {meta.title}
              </h1>
              <span className="text-sm sm:text-base font-normal text-[#9CA3AF] truncate">
                {meta.subtitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {violationCount > 0 && (
              <button
                type="button"
                onClick={() => navigate("/horarios")}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FDF2F2] text-[#B91C1C] text-xs font-semibold hover:bg-[#FCE5E5] transition-colors whitespace-nowrap"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {violationCount} conflicto{violationCount > 1 ? "s" : ""} horario
                </span>
              </button>
            )}

            <div className="hidden md:block">
              <PWAInstallButton compact />
            </div>

            {/* Institutional Menu Dropdown */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Abrir menú de secciones y privacidad"
                className="relative h-10 w-10 rounded-full bg-[#F3F4F6] text-[#111318] hover:bg-[#E5E7EB] flex items-center justify-center transition-colors shrink-0"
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
                    className="absolute right-0 mt-2.5 w-64 rounded-3xl bg-white border border-black/8 shadow-[0_20px_50px_rgba(17,19,24,0.14)] p-2 z-50 origin-top-right"
                  >
                    <div className="px-3.5 py-2.5 border-b border-black/6 mb-1.5 flex items-center gap-3">
                      <GuacoldaCrest variant="shield" className="h-10 w-auto shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#111318] truncate">
                          Liceo TP Guacolda
                        </p>
                        <p className="text-xs text-[#6B7280] truncate mt-0.5">
                          Chol-Chol · Uso abierto
                        </p>
                        <p className="text-[11px] font-mono text-[#6B7280] mt-0.5 tabular-nums">
                          {formatSavedTime(lastSavedAt)}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <Link
                        to="/notas"
                        role="menuitem"
                        className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                      >
                        <ClipboardList className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                        <span>Calificaciones (Notas)</span>
                      </Link>
                      {activeView.mode !== "docente" && (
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
                        to="/configuracion"
                        role="menuitem"
                        className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                      >
                        <Eye className="h-4 w-4 text-[#A5000E]" aria-hidden="true" />
                        <span>Vista (Cambiar rol)</span>
                      </Link>
                      {isAdmin && (
                        <>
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

                    <div className="mt-1.5 pt-1.5 border-t border-black/6">
                      <Link
                        to="/privacidad"
                        role="menuitem"
                        className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium text-[#4B5563] hover:text-[#111318] hover:bg-[#F3F4F6] transition-colors"
                      >
                        <ShieldCheck className="h-4 w-4 text-[#6B7280]" aria-hidden="true" />
                        <span>Política de Privacidad</span>
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Sub-navigation strip when inside Management routes */}
        {meta.isManagement && (
          <div className="max-w-[1360px] mx-auto px-4 sm:px-8 pb-3">
            <nav
              aria-label="Secciones de gestión"
              className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#F3F4F6] overflow-x-auto max-w-full touch-scroll-x"
            >
              {MANAGEMENT_ROUTES.map((item) => {
                const Icon = item.icon;
                const active = location.pathname.startsWith(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`relative inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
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
                        className="absolute inset-0 rounded-xl bg-[#111318]"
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

        {/* Active Role Preview Banner (Trial Mode) */}
        {activeView.mode !== "administrador" && (
          <div className="bg-[#FDF2F2] border-y border-[#FECACA]">
            <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#7F1D1D]">
                <Eye className="h-3.5 w-3.5 shrink-0 text-[#A5000E]" aria-hidden="true" />
                <span>
                  Vista de prueba activa:{" "}
                  <strong className="font-semibold">
                    {SYSTEM_ROLE_LABELS[activeView.mode]}
                  </strong>
                  {activeTeacherName ? ` · ${activeTeacherName}` : ""}
                </span>
              </div>
              <button
                type="button"
                onClick={onResetView}
                className="px-3 py-1 rounded-lg bg-[#A5000E] hover:bg-[#8C000C] text-white font-semibold text-[11px] transition-colors whitespace-nowrap"
              >
                Volver a Administrador
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Subtle Floating Toast Feedback positioned cleanly above bottom dock */}
      <AnimatePresence>
        {notice && (
          <motion.div
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] sm:max-w-md rounded-full bg-[#111318] text-white px-5 py-2.5 text-xs font-medium shadow-[0_12px_32px_rgba(17,19,24,0.22)] text-center"
          >
            {notice}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-8 pt-2 pb-10">
        {children}
      </main>

      {/* Quiet Editorial Footer with Privacy Policy Link */}
      <footer className="w-full max-w-[1360px] mx-auto px-4 sm:px-8 pt-4 pb-28 border-t border-black/6 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B7280]">
        <p>
          Liceo Intercultural Técnico Profesional Guacolda · Chol-Chol ·{" "}
          <span className="font-mono tabular-nums">
            {formatSavedTime(lastSavedAt)}
          </span>
        </p>
        <div className="flex items-center gap-4">
          <Link
            to="/reportes"
            className="hover:text-[#111318] transition-colors whitespace-nowrap"
          >
            Descargas PDF / Excel
          </Link>
          <span aria-hidden="true" className="text-black/15">
            ·
          </span>
          <Link
            to="/privacidad"
            className="hover:text-[#111318] transition-colors whitespace-nowrap"
          >
            Política de Privacidad
          </Link>
        </div>
      </footer>

      {/* Centered Floating Bottom Pill Dock */}
      <nav
        aria-label="Navegación principal"
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 safe-pb max-w-[calc(100vw-16px)]"
      >
        <div className="flex items-center gap-0.5 sm:gap-1 p-1 sm:p-1.5 rounded-full bg-[#F3F4F6]/95 backdrop-blur-md border border-black/8 shadow-[0_12px_36px_rgba(17,19,24,0.12)]">
          {visibleDockItems.map((item) => {
            const Icon = item.icon;
            const active = meta.dockId === item.id;
            return (
              <Link
                key={item.id}
                to={item.path}
                aria-current={active ? "page" : undefined}
                className={`relative inline-flex items-center gap-1 sm:gap-2 min-h-[38px] px-2.5 sm:px-5 py-2 sm:py-2.5 rounded-full text-[11px] sm:text-sm font-semibold transition-colors whitespace-nowrap ${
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
                  className="relative z-10 h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0"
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
