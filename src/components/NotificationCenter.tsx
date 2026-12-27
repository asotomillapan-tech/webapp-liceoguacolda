import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  Clock,
  Megaphone,
  Send,
  StickyNote,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  ACADEMIC_EVENT_KIND_LABELS,
  AcademicCalendarEvent,
  InstitutionalNotification,
  NOTIFICATION_CATEGORY_LABELS,
  NotificationAudienceType,
  NotificationCategory,
  PersonalNote,
  SYSTEM_ROLE_LABELS,
  SystemRole,
} from "../types/schedule";
import {
  AuthUser,
  createAdminNotificationApi,
  deleteAdminNotificationApi,
  fetchAdminNotifications,
  fetchAdminUsers,
  markAllNotificationsReadApi,
  markNotificationReadApi,
} from "../utils/api";
import {
  ADMIN_NOTIFICATION_TEMPLATES,
  BrowserNotificationPermissionState,
  enableDeviceNotificationsAndPush,
  getBrowserNotificationPermission,
  getCurrentPushSubscription,
  isNotificationSoundEnabled,
  isWebPushSupported,
  playNotificationChime,
  setNotificationSoundEnabled,
} from "../utils/browserNotifications";
import { formatShortDateEs, getLocalChileTodayIso } from "../utils/attendanceRules";

function addDaysIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatDateTimeEs(iso: string): string {
  try {
    return new Date(iso).toLocaleString("es-CL", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return iso;
  }
}

function getChileIsoDay(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Santiago",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(dt);
  } catch {
    return iso.slice(0, 10);
  }
}

interface NotificationBellDrawerProps {
  notifications: InstitutionalNotification[];
  calendarEvents: AcademicCalendarEvent[];
  personalNotes: PersonalNote[];
  todayIso?: string;
  showAdminShortcut: boolean;
  onNotificationsChanged: (next: InstitutionalNotification[]) => void;
  onNotify: (msg: string) => void;
}

type BellFilter = "todas" | "avisos" | "agenda";

export function NotificationBellDrawer({
  notifications,
  calendarEvents,
  personalNotes,
  todayIso,
  showAdminShortcut,
  onNotificationsChanged,
  onNotify,
}: NotificationBellDrawerProps) {
  const navigate = useNavigate();
  const effectiveToday = todayIso || getLocalChileTodayIso();
  const nextWeekIso = useMemo(() => addDaysIso(effectiveToday, 7), [effectiveToday]);
  const next3DaysIso = useMemo(() => addDaysIso(effectiveToday, 3), [effectiveToday]);

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<BellFilter>("todas");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [permission, setPermission] = useState<BrowserNotificationPermissionState>(
    () => getBrowserNotificationPermission()
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [activatingPush, setActivatingPush] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    isNotificationSoundEnabled()
  );
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(max-width: 639px)").matches
      : false
  );
  const drawerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!open) {
      setExpandedId(null);
      return;
    }
    setPermission(getBrowserNotificationPermission());
    void getCurrentPushSubscription().then((sub) => {
      setPushSubscribed(Boolean(sub));
    });
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (drawerRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const upcomingCalendarAlerts = useMemo(
    () =>
      calendarEvents
        .filter(
          (ev) =>
            ev.notifyAll &&
            ev.endDate >= effectiveToday &&
            ev.startDate <= nextWeekIso
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [calendarEvents, effectiveToday, nextWeekIso]
  );

  const duePersonalNotes = useMemo(
    () =>
      personalNotes
        .filter(
          (n) =>
            !n.completed &&
            Boolean(n.dueDate) &&
            n.dueDate! <= next3DaysIso
        )
        .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "")),
    [personalNotes, next3DaysIso]
  );

  const unreadInstitutionalCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const { todayNotifications, earlierNotifications } = useMemo(() => {
    const todayList: InstitutionalNotification[] = [];
    const earlierList: InstitutionalNotification[] = [];
    for (const item of notifications) {
      const refIso = item.dispatchedAt || item.scheduledFor;
      if (getChileIsoDay(refIso) >= effectiveToday) {
        todayList.push(item);
      } else {
        earlierList.push(item);
      }
    }
    return { todayNotifications: todayList, earlierNotifications: earlierList };
  }, [notifications, effectiveToday]);

  const todayAlertsCount = useMemo(() => {
    const todayNotes = duePersonalNotes.filter(
      (n) => n.dueDate && n.dueDate <= effectiveToday
    ).length;
    const todayCal = upcomingCalendarAlerts.filter(
      (ev) => ev.startDate <= effectiveToday && ev.endDate >= effectiveToday
    ).length;
    return unreadInstitutionalCount + todayNotes + todayCal;
  }, [unreadInstitutionalCount, duePersonalNotes, upcomingCalendarAlerts, effectiveToday]);

  const handleEnableBrowserAlerts = async () => {
    setActivatingPush(true);
    try {
      const res = await enableDeviceNotificationsAndPush();
      setPermission(res.permission);
      setPushSubscribed(res.webPushActive);
      if (res.permission === "granted") {
        playNotificationChime();
        if (res.webPushActive) {
          onNotify(
            "Notificaciones activadas en este dispositivo (llegarán incluso con la app cerrada)."
          );
        } else {
          onNotify(
            res.error ||
              "Alertas activadas mientras la aplicación está abierta."
          );
        }
      } else if (res.permission === "denied") {
        onNotify(
          "Permiso bloqueado en el navegador. Puedes habilitarlo en la configuración del sitio."
        );
      }
    } finally {
      setActivatingPush(false);
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) {
      playNotificationChime({ force: true });
    }
  };

  const handleSelectNotification = async (item: InstitutionalNotification) => {
    setExpandedId((cur) => (cur === item.id ? null : item.id));
    if (!item.isRead) {
      await handleMarkRead(item.id);
    }
  };

  const handleMarkRead = async (id: string) => {
    onNotificationsChanged(
      notifications.map((n) =>
        n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n
      )
    );
    await markNotificationReadApi(id).catch(() => {});
  };

  const handleMarkAllRead = async () => {
    const nowIso = new Date().toISOString();
    onNotificationsChanged(
      notifications.map((n) => ({ ...n, isRead: true, readAt: n.readAt ?? nowIso }))
    );
    await markAllNotificationsReadApi().catch(() => {});
  };

  const overlayContent = (
    <AnimatePresence>
      {open && (
        <>
          {/* Mobile backdrop rendered at body level so header backdrop-blur never traps fixed positioning */}
          {isMobile && (
            <motion.div
              key="notif-backdrop"
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 bg-black/30 z-[60]"
            />
          )}

          <motion.div
            key="notif-panel"
            ref={panelRef}
            role="dialog"
            aria-label="Centro de notificaciones"
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className={
              isMobile
                ? "fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top,0px))] max-h-[calc(100dvh-5rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] flex flex-col rounded-2xl bg-white border border-black/8 shadow-[0_20px_50px_rgba(17,19,24,0.22)] overflow-hidden z-[70] origin-top"
                : "absolute right-0 mt-2.5 w-[360px] max-h-[540px] flex flex-col rounded-3xl bg-white border border-black/8 shadow-[0_20px_50px_rgba(17,19,24,0.18)] overflow-hidden z-50 origin-top-right"
            }
          >
              {/* Compact Header with integrated Sound toggle & Mobile Close */}
              <div className="px-4 py-3 border-b border-black/6 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="font-display text-sm font-bold text-[#111318] truncate">
                    Notificaciones
                  </h2>
                  <button
                    type="button"
                    onClick={handleToggleSound}
                    aria-label={
                      soundEnabled
                        ? "Silenciar sonido de notificaciones"
                        : "Activar sonido de notificaciones"
                    }
                    title={soundEnabled ? "Sonido activado" : "Sonido silenciado"}
                    className="h-7 w-7 rounded-full bg-[#F3F4F6] hover:bg-[#E5E7EB] flex items-center justify-center transition-colors shrink-0"
                  >
                    {soundEnabled ? (
                      <Volume2 className="h-3.5 w-3.5 text-[#A5000E]" aria-hidden="true" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5 text-[#9CA3AF]" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {unreadInstitutionalCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A5000E] hover:underline whitespace-nowrap px-1.5 py-1"
                    >
                      <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Leídas</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Cerrar notificaciones"
                    className="sm:hidden h-8 w-8 rounded-full bg-[#F3F4F6] text-[#4B5563] hover:text-[#111318] flex items-center justify-center"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Action-only Push Activation Strip (hidden once active) */}
              {(permission === "default" ||
                (permission === "granted" &&
                  !pushSubscribed &&
                  isWebPushSupported())) && (
                <div className="px-4 py-2 bg-[#F6F7F9] border-b border-black/6 flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11px] text-[#374151] leading-snug">
                    Activar alertas en tu dispositivo
                  </span>
                  <button
                    type="button"
                    disabled={activatingPush}
                    onClick={() => void handleEnableBrowserAlerts()}
                    className="px-2.5 py-1 rounded-lg bg-[#111318] text-white text-[11px] font-semibold hover:bg-[#262932] whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {activatingPush ? "Activando..." : "Activar"}
                  </button>
                </div>
              )}

              {/* Simplified 3-Tab Filter */}
              <div className="px-3 pt-2.5 pb-1 shrink-0">
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F3F4F6] text-[11px]">
                  {(
                    [
                      { id: "todas", label: "Todas" },
                      { id: "avisos", label: "Avisos" },
                      { id: "agenda", label: "Agenda" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setFilter(t.id)}
                      className={`py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                        filter === t.id
                          ? "bg-white text-[#111318] shadow-xs"
                          : "text-[#6B7280] hover:text-[#111318]"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable Feed */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2 py-2 space-y-2.5">
                {(filter === "todas" || filter === "avisos") &&
                  todayNotifications.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2.5 pt-0.5 flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#6B7280]">
                          Hoy
                        </span>
                        <span className="font-mono tabular-nums text-[10px] text-[#9CA3AF]">
                          {todayNotifications.length}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {todayNotifications.map((item) => {
                          const expanded = expandedId === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => void handleSelectNotification(item)}
                              className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors ${
                                !item.isRead
                                  ? "bg-[#FDF2F2]/75 ring-1 ring-inset ring-[#FECACA]/70 hover:bg-[#FDF2F2]"
                                  : "hover:bg-[#F6F7F9]"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p
                                  className={`text-xs leading-snug ${
                                    !item.isRead
                                      ? "font-bold text-[#111318]"
                                      : "font-semibold text-[#374151]"
                                  }`}
                                >
                                  {!item.isRead && (
                                    <span className="text-[#A5000E]">Nueva · </span>
                                  )}
                                  {item.title}
                                </p>
                                <span className="font-mono tabular-nums text-[10px] text-[#6B7280] shrink-0 pt-0.5">
                                  {formatDateTimeEs(
                                    item.dispatchedAt || item.scheduledFor
                                  )}
                                </span>
                              </div>
                              <p
                                className={`text-[11px] text-[#4B5563] mt-0.5 leading-relaxed ${
                                  expanded ? "" : "line-clamp-2"
                                }`}
                              >
                                {item.body}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {(filter === "todas" || filter === "avisos") &&
                  earlierNotifications.length > 0 && (
                    <div className="space-y-1">
                      <div className="px-2.5 pt-1 flex items-center justify-between border-t border-black/6">
                        <span className="text-[11px] font-semibold text-[#6B7280]">
                          Anteriores
                        </span>
                        <span className="font-mono tabular-nums text-[10px] text-[#9CA3AF]">
                          {earlierNotifications.length}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {earlierNotifications.map((item) => {
                          const expanded = expandedId === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => void handleSelectNotification(item)}
                              className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors ${
                                !item.isRead
                                  ? "bg-[#FDF2F2]/70 ring-1 ring-inset ring-[#FECACA]/60 hover:bg-[#FDF2F2]"
                                  : "hover:bg-[#F6F7F9]"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p
                                  className={`text-xs leading-snug ${
                                    !item.isRead
                                      ? "font-bold text-[#111318]"
                                      : "font-medium text-[#374151]"
                                  }`}
                                >
                                  {!item.isRead && (
                                    <span className="text-[#A5000E]">Nueva · </span>
                                  )}
                                  {item.title}
                                </p>
                                <span className="font-mono tabular-nums text-[10px] text-[#6B7280] shrink-0 pt-0.5">
                                  {formatDateTimeEs(
                                    item.dispatchedAt || item.scheduledFor
                                  )}
                                </span>
                              </div>
                              <p
                                className={`text-[11px] text-[#4B5563] mt-0.5 leading-relaxed ${
                                  expanded ? "" : "line-clamp-2"
                                }`}
                              >
                                {item.body}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* Unified Agenda Section (Calendar + Personal Notes) */}
                {(filter === "todas" || filter === "agenda") &&
                  (upcomingCalendarAlerts.length > 0 ||
                    duePersonalNotes.length > 0) && (
                    <div className="space-y-1">
                      {filter === "todas" && (
                        <div className="px-2.5 pt-1 flex items-center justify-between border-t border-black/6">
                          <span className="text-[11px] font-semibold text-[#6B7280]">
                            Agenda próxima
                          </span>
                          <span className="font-mono tabular-nums text-[10px] text-[#9CA3AF]">
                            {upcomingCalendarAlerts.length + duePersonalNotes.length}
                          </span>
                        </div>
                      )}
                      <div className="space-y-1">
                        {upcomingCalendarAlerts.map((ev) => (
                          <button
                            key={`cal-${ev.id}`}
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              navigate(
                                `/calendario?date=${encodeURIComponent(ev.startDate)}`
                              );
                            }}
                            className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[#F6F7F9] transition-colors"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111318] min-w-0">
                                <CalendarDays
                                  className="h-3.5 w-3.5 text-[#92400E] shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="truncate">{ev.title}</span>
                              </span>
                              <span className="font-mono tabular-nums text-[10px] font-semibold text-[#6B7280] shrink-0 pt-0.5">
                                {ev.startDate <= effectiveToday
                                  ? "Hoy"
                                  : formatShortDateEs(ev.startDate)}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#6B7280] mt-0.5 truncate">
                              {ACADEMIC_EVENT_KIND_LABELS[ev.kind]}
                              {ev.description ? ` · ${ev.description}` : ""}
                            </p>
                          </button>
                        ))}

                        {duePersonalNotes.map((note) => {
                          const isOverdue = Boolean(
                            note.dueDate && note.dueDate < effectiveToday
                          );
                          const isToday = note.dueDate === effectiveToday;
                          return (
                            <button
                              key={`note-${note.id}`}
                              type="button"
                              onClick={() => {
                                setOpen(false);
                                navigate("/?panel=notas");
                              }}
                              className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[#F6F7F9] transition-colors"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111318] min-w-0">
                                  <StickyNote
                                    className="h-3.5 w-3.5 text-[#4B5563] shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{note.title}</span>
                                </span>
                                <span
                                  className={`font-mono tabular-nums text-[10px] font-semibold shrink-0 pt-0.5 ${
                                    isOverdue
                                      ? "text-[#A5000E]"
                                      : isToday
                                        ? "text-[#B45309]"
                                        : "text-[#6B7280]"
                                  }`}
                                >
                                  {isOverdue
                                    ? `Vencido · ${formatShortDateEs(note.dueDate!)}`
                                    : isToday
                                      ? "Hoy"
                                      : formatShortDateEs(note.dueDate!)}
                                </span>
                              </div>
                              {note.content && (
                                <p className="text-[11px] text-[#6B7280] mt-0.5 truncate">
                                  {note.content}
                                </p>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* Empty state */}
                {((filter === "todas" &&
                  notifications.length === 0 &&
                  upcomingCalendarAlerts.length === 0 &&
                  duePersonalNotes.length === 0) ||
                  (filter === "avisos" && notifications.length === 0) ||
                  (filter === "agenda" &&
                    upcomingCalendarAlerts.length === 0 &&
                    duePersonalNotes.length === 0)) && (
                  <div className="px-4 py-8 text-center text-xs text-[#6B7280]">
                    No tienes notificaciones pendientes.
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="px-3.5 py-2.5 bg-[#F6F7F9] border-t border-black/6 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    navigate("/calendario");
                  }}
                  className="text-xs font-semibold text-[#4B5563] hover:text-[#111318] py-1"
                >
                  Ver calendario
                </button>
                {showAdminShortcut && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate("/notificaciones");
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-white text-[11px] font-semibold whitespace-nowrap"
                  >
                    <Megaphone className="h-3 w-3" aria-hidden="true" />
                    <span>Enviar aviso</span>
                  </button>
                )}
              </div>
            </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative" ref={drawerRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          todayAlertsCount > 0
            ? `Notificaciones (${todayAlertsCount} pendientes)`
            : "Notificaciones"
        }
        className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-[#F3F4F6] text-[#111318] hover:bg-[#E5E7EB] flex items-center justify-center transition-colors shrink-0"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {todayAlertsCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#A5000E] text-white font-mono tabular-nums text-[10px] font-bold flex items-center justify-center leading-none">
            {todayAlertsCount > 9 ? "9+" : todayAlertsCount}
          </span>
        )}
      </button>

      {isMobile && typeof document !== "undefined"
        ? createPortal(overlayContent, document.body)
        : overlayContent}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Admin Notifications Composer & Scheduler Page (/notificaciones)
// ---------------------------------------------------------------------------
interface AdminNotificationsViewProps {
  onNotify: (msg: string) => void;
}

const ALL_ROLES: SystemRole[] = [
  "administrador",
  "inspector_general",
  "inspector_piso",
  "coordinador_convivencia",
  "profesor_jefe",
  "docente",
];

function getDefaultScheduleInput(): string {
  const dt = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export function AdminNotificationsView({ onNotify }: AdminNotificationsViewProps) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [history, setHistory] = useState<InstitutionalNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [historyTab, setHistoryTab] = useState<"todas" | "programadas" | "enviadas">("todas");

  // Composer state
  const [templateKey, setTemplateKey] = useState<string | null>(null);
  const [category, setCategory] = useState<NotificationCategory>("general");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audienceType, setAudienceType] = useState<NotificationAudienceType>("all");
  const [selectedRoles, setSelectedRoles] = useState<SystemRole[]>([
    "docente",
    "profesor_jefe",
  ]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [sendMode, setSendMode] = useState<"now" | "scheduled">("now");
  const [scheduledLocal, setScheduledLocal] = useState<string>(() =>
    getDefaultScheduleInput()
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [userList, notifList] = await Promise.all([
        fetchAdminUsers(),
        fetchAdminNotifications(),
      ]);
      setUsers(userList.filter((u) => u.active));
      setHistory(notifList);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudieron cargar los avisos institucionales."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const applyTemplate = (tpl: (typeof ADMIN_NOTIFICATION_TEMPLATES)[number]) => {
    setTemplateKey(tpl.key);
    setCategory(tpl.category);
    setTitle(tpl.title);
    setBody(tpl.body);
    setError(null);
  };

  const toggleRole = (role: SystemRole) => {
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const toggleUser = (id: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        SYSTEM_ROLE_LABELS[u.role].toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const filteredHistory = useMemo(() => {
    if (historyTab === "programadas") {
      return history.filter((n) => !n.dispatched);
    }
    if (historyTab === "enviadas") {
      return history.filter((n) => n.dispatched);
    }
    return history;
  }, [history, historyTab]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (title.trim().length < 2 || body.trim().length < 2) {
      setError("Completa el título y el mensaje antes de enviar.");
      return;
    }
    if (audienceType === "roles" && selectedRoles.length === 0) {
      setError("Selecciona al menos un rol destinatario.");
      return;
    }
    if (audienceType === "users" && selectedUserIds.length === 0) {
      setError("Selecciona al menos una cuenta destinataria.");
      return;
    }

    let scheduledForIso: string | null = null;
    if (sendMode === "scheduled") {
      const parsed = new Date(scheduledLocal);
      if (Number.isNaN(parsed.getTime())) {
        setError("Selecciona una fecha y hora válida para programar.");
        return;
      }
      if (parsed.getTime() <= Date.now()) {
        setError(
          "La fecha y hora programada debe ser posterior al momento actual."
        );
        return;
      }
      scheduledForIso = parsed.toISOString();
    }

    setSubmitting(true);
    try {
      const created = await createAdminNotificationApi({
        title: title.trim(),
        body: body.trim(),
        category,
        templateKey,
        audienceType,
        targetRoles: audienceType === "roles" ? selectedRoles : null,
        targetUserIds: audienceType === "users" ? selectedUserIds : null,
        scheduledFor: scheduledForIso,
      });
      setHistory((prev) => [created, ...prev.filter((x) => x.id !== created.id)]);
      setTitle("");
      setBody("");
      setTemplateKey(null);
      onNotify(
        created.dispatched
          ? "Notificación enviada en tiempo real a las cuentas seleccionadas."
          : `Notificación programada para ${formatDateTimeEs(created.scheduledFor)}.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo enviar la notificación."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item: InstitutionalNotification) => {
    const prev = history;
    setHistory((cur) => cur.filter((x) => x.id !== item.id));
    try {
      await deleteAdminNotificationApi(item.id);
      onNotify(
        item.dispatched
          ? "Notificación eliminada del historial."
          : "Notificación programada cancelada."
      );
    } catch (err) {
      setHistory(prev);
      onNotify(
        err instanceof Error
          ? err.message
          : "No se pudo eliminar la notificación."
      );
    }
  };

  const formatAudienceSummary = (n: InstitutionalNotification): string => {
    if (n.audienceType === "all") return "Todas las cuentas";
    if (n.audienceType === "roles" && n.targetRoles) {
      return n.targetRoles.map((r) => SYSTEM_ROLE_LABELS[r]).join(", ");
    }
    if (n.audienceType === "users" && n.targetUserIds) {
      const names = n.targetUserIds
        .map((id) => users.find((u) => u.id === id)?.name)
        .filter(Boolean);
      if (names.length > 0 && names.length <= 3) return names.join(", ");
      return `${n.targetUserIds.length} cuenta${n.targetUserIds.length === 1 ? "" : "s"}`;
    }
    return "Destinatarios";
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Broadcast & Schedule Composer */}
      <section className="lg:col-span-7 rounded-[24px] bg-white border border-black/8 p-5 space-y-5">
        <div>
          <h2 className="font-display text-lg font-bold text-[#111318]">
            Enviar o programar notificaciones
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Los avisos llegan en tiempo real dentro de la Intranet y como alerta web/app a los usuarios destinatarios.
          </p>
        </div>

        {/* Preset Templates */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#111318]">
            Plantillas rápidas (opcional)
          </p>
          <div className="flex flex-wrap gap-2">
            {ADMIN_NOTIFICATION_TEMPLATES.map((tpl) => {
              const active = templateKey === tpl.key;
              return (
                <button
                  key={tpl.key}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                    active
                      ? "bg-[#111318] text-white border-[#111318]"
                      : "bg-[#F6F7F9] text-[#374151] border-black/8 hover:bg-[#ECEEF2]"
                  }`}
                >
                  {tpl.label}
                </button>
              );
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-3.5 py-2.5 text-[#991B1B] font-medium flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label htmlFor="ntf-title" className="font-semibold text-[#111318] block">
                Título del aviso
              </label>
              <input
                id="ntf-title"
                type="text"
                required
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej: Recordatorio entrega de notas, Reunión miércoles..."
                className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="ntf-category" className="font-semibold text-[#111318] block">
                Categoría
              </label>
              <select
                id="ntf-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as NotificationCategory)}
                className="w-full min-h-[40px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs font-medium text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
              >
                {(
                  Object.keys(NOTIFICATION_CATEGORY_LABELS) as NotificationCategory[]
                ).map((k) => (
                  <option key={k} value={k}>
                    {NOTIFICATION_CATEGORY_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="ntf-body" className="font-semibold text-[#111318] block">
              Mensaje
            </label>
            <textarea
              id="ntf-body"
              rows={3}
              required
              maxLength={1200}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Escribe el detalle de la notificación o edita la plantilla seleccionada..."
              className="w-full rounded-xl bg-[#F6F7F9] border border-black/10 p-3 text-xs text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none resize-none"
            />
          </div>

          {/* Audience Selector */}
          <div className="space-y-2.5 pt-1">
            <span className="font-semibold text-[#111318] block">
              Destinatarios
            </span>
            <div className="flex flex-wrap sm:inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6]">
              {(
                [
                  { id: "all", label: "Todas las cuentas" },
                  { id: "roles", label: "Por rol" },
                  { id: "users", label: "Cuentas específicas" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAudienceType(opt.id)}
                  className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    audienceType === opt.id
                      ? "bg-white text-[#111318] shadow-xs"
                      : "text-[#6B7280] hover:text-[#111318]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {audienceType === "roles" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {ALL_ROLES.map((role) => {
                  const checked = selectedRoles.includes(role);
                  return (
                    <label
                      key={role}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition-colors ${
                        checked
                          ? "bg-[#FDF2F2]/70 border-[#FCA5A5] text-[#111318]"
                          : "bg-[#F6F7F9] border-black/8 text-[#4B5563]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRole(role)}
                        className="h-4 w-4 accent-[#A5000E]"
                      />
                      <span className="font-medium">{SYSTEM_ROLE_LABELS[role]}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {audienceType === "users" && (
              <div className="rounded-2xl border border-black/10 p-3 space-y-2.5 bg-[#F9FAFB]">
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Buscar cuenta por nombre, correo o rol..."
                  className="w-full min-h-[36px] rounded-xl bg-white border border-black/10 px-3 text-xs text-[#111318] focus:border-[#111318] focus:outline-none"
                />
                <div className="max-h-[180px] overflow-y-auto divide-y divide-black/6 bg-white rounded-xl border border-black/8">
                  {filteredUsers.map((u) => {
                    const checked = selectedUserIds.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer hover:bg-[#F6F7F9]"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleUser(u.id)}
                            className="h-4 w-4 accent-[#A5000E] shrink-0"
                          />
                          <span className="min-w-0">
                            <span className="font-semibold text-[#111318] block truncate">
                              {u.name}
                            </span>
                            <span className="text-[11px] text-[#6B7280] block truncate">
                              {SYSTEM_ROLE_LABELS[u.role]} · {u.email}
                            </span>
                          </span>
                        </span>
                        {checked && (
                          <Check className="h-3.5 w-3.5 text-[#A5000E] shrink-0" aria-hidden="true" />
                        )}
                      </label>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <p className="p-3 text-center text-[#6B7280]">
                      No se encontraron cuentas.
                    </p>
                  )}
                </div>
                <p className="text-[11px] text-[#6B7280] font-mono tabular-nums">
                  {selectedUserIds.length} cuenta{selectedUserIds.length === 1 ? "" : "s"} seleccionada{selectedUserIds.length === 1 ? "" : "s"}
                </p>
              </div>
            )}
          </div>

          {/* Timing: Immediate vs Scheduled */}
          <div className="space-y-2.5 pt-1">
            <span className="font-semibold text-[#111318] block">
              Momento de envío
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap sm:inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6] w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setSendMode("now")}
                  className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    sendMode === "now"
                      ? "bg-white text-[#111318] shadow-xs"
                      : "text-[#6B7280] hover:text-[#111318]"
                  }`}
                >
                  Enviar ahora
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSendMode("scheduled");
                    const currentParsed = new Date(scheduledLocal);
                    if (
                      Number.isNaN(currentParsed.getTime()) ||
                      currentParsed.getTime() <= Date.now()
                    ) {
                      setScheduledLocal(getDefaultScheduleInput());
                    }
                  }}
                  className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    sendMode === "scheduled"
                      ? "bg-white text-[#111318] shadow-xs"
                      : "text-[#6B7280] hover:text-[#111318]"
                  }`}
                >
                  Programar fecha y hora
                </button>
              </div>

              {sendMode === "scheduled" && (
                <input
                  type="datetime-local"
                  required
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="w-full sm:w-auto min-h-[38px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3 text-xs font-mono tabular-nums text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none"
                />
              )}
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#A5000E] hover:bg-[#8C000C] text-white text-xs font-semibold transition-colors disabled:opacity-60"
            >
              {sendMode === "scheduled" ? (
                <Clock className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {submitting
                  ? "Procesando..."
                  : sendMode === "scheduled"
                    ? "Programar notificación"
                    : "Enviar notificación ahora"}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* Right: Scheduled & Sent History */}
      <section className="lg:col-span-5 rounded-2xl sm:rounded-[24px] bg-white border border-black/8 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#111318]">
            Historial y programación
          </h3>
          <span className="font-mono tabular-nums text-xs text-[#6B7280]">
            {filteredHistory.length}
          </span>
        </div>

        <div className="flex sm:inline-flex items-center gap-1 p-1 rounded-xl bg-[#F3F4F6]">
          {(
            [
              { id: "todas", label: "Todas" },
              { id: "programadas", label: "Programadas" },
              { id: "enviadas", label: "Enviadas" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setHistoryTab(t.id)}
              className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                historyTab === t.id
                  ? "bg-white text-[#111318] shadow-xs"
                  : "text-[#6B7280] hover:text-[#111318]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="text-xs text-[#6B7280] py-6 text-center">
            Cargando notificaciones...
          </p>
        ) : filteredHistory.length === 0 ? (
          <div className="rounded-2xl bg-[#F6F7F9] border border-dashed border-black/10 px-4 py-8 text-center space-y-1.5">
            <Megaphone className="h-5 w-5 mx-auto text-[#9CA3AF]" aria-hidden="true" />
            <p className="text-xs text-[#6B7280]">
              No hay notificaciones en esta vista.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/6 max-h-[540px] overflow-y-auto pr-1">
            {filteredHistory.map((item) => (
              <div key={item.id} className="py-3 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-[11px]">
                      <span
                        className={`font-semibold ${
                          item.dispatched ? "text-[#15803D]" : "text-[#B45309]"
                        }`}
                      >
                        {item.dispatched ? "Enviada" : "Programada"}
                      </span>
                      <span aria-hidden="true" className="text-[#9CA3AF]">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-[#6B7280]">
                        {formatDateTimeEs(
                          item.dispatchedAt || item.scheduledFor
                        )}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-[#111318] mt-0.5">
                      {item.title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item)}
                    aria-label={
                      item.dispatched
                        ? `Eliminar ${item.title}`
                        : `Cancelar ${item.title}`
                    }
                    className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#A5000E] hover:bg-[#FDF2F2] shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="text-[11px] text-[#4B5563] leading-relaxed">
                  {item.body}
                </p>
                <p className="text-[11px] text-[#6B7280] inline-flex items-center gap-1">
                  <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{formatAudienceSummary(item)}</span>
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
