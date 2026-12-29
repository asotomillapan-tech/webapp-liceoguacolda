import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  AcademicCalendarEvent,
  AcademicCalendarSettings,
  Course,
  CourseSubjectRequirement,
  DAYS_OF_WEEK,
  DailyAttendanceRecord,
  IndividualSupportAction,
  InstitutionalNotification,
  PersonalNote,
  ScheduleEntry,
  SchedulingRulesConfig,
  SchoolData,
  SemesterNumber,
  Student,
  Subject,
  Teacher,
  TimeBlock,
  ViewSimulationState,
  getSubjectPlans,
} from "./types/schedule";
import {
  LocalSnapshot,
  createLocalSnapshot,
  deleteLocalSnapshot,
  getLastSavedAt,
  hydrateSchoolDataFromLocalDB,
  loadLocalSnapshots,
  loadSchoolData,
  loadViewSimulation,
  normalizeSchoolData,
  parseSchoolDataBackupJson,
  requestPersistentStorage,
  resetSchoolData,
  saveSchoolData,
  saveViewSimulation,
} from "./utils/storage";
import {
  AdminBulkDeleteResponse,
  AuthStatusResponse,
  AuthUser,
  DbMode,
  fetchAcademicCalendar,
  fetchAttendanceMeta,
  fetchAttendanceRecords,
  fetchAuthStatus,
  fetchPersonalNotes,
  fetchRemoteSchoolData,
  fetchSupportActions,
  fetchUserNotifications,
  getAuthToken,
  logoutSession,
  restoreRememberedSession,
  saveRemoteGradeMutation,
  saveRemoteSchoolData,
  setAuthToken,
  updateSupportActionApi,
} from "./utils/api";
import {
  appendScheduleBackup,
  createScheduleBackup,
  deleteScheduleBackup,
  restoreScheduleBackup,
} from "./utils/scheduleBackups";
import {
  type RealtimeServerEvent,
  connectRealtimeClient,
} from "./utils/realtimeClient";
import {
  hasNotifiedKey,
  markNotifiedKey,
  playNotificationChime,
  showWebOrAppNotification,
  syncExistingPushSubscription,
  unlockNotificationAudio,
} from "./utils/browserNotifications";
import { markNotificationReadApi } from "./utils/api";
import { getLocalChileTodayIso } from "./utils/attendanceRules";
import {
  MissingHourFixAction,
  addCourseToSchoolData,
  applyMissingHourFix,
  autoGenerateSchedule,
  deleteCourseFromSchoolData,
  getClassBlocksForDay,
  getDefaultRoomForSubject,
  syncTeachersAvailabilityWithBlocks,
  updateCourseInSchoolData,
  validateFullSchedule,
} from "./utils/schedulerRules";
import {
  addGradeColumn,
  bulkAddStudentsToGradebook,
  deleteStudentFromGradebook,
  getGradebook,
  moveCourseSubjectInOrder,
  removeLastEmptyGradeColumn,
  resetCourseSubjectOrder,
  setStudentDivision,
  splitCourseStudentsEvenly,
  toggleGradeColumnLock,
  upsertGradeValue,
  upsertStudentInGradebook,
} from "./utils/gradesRules";
import { AppShell } from "./components/AppShell";
import { LoginView } from "./components/LoginView";
import { OverviewView } from "./components/OverviewView";

const TimetableView = lazy(() =>
  import("./components/TimetableView").then((m) => ({
    default: m.TimetableView,
  }))
);
const TeachersView = lazy(() =>
  import("./components/TeachersView").then((m) => ({
    default: m.TeachersView,
  }))
);
const SubjectsView = lazy(() =>
  import("./components/SubjectsView").then((m) => ({
    default: m.SubjectsView,
  }))
);
const BellScheduleView = lazy(() =>
  import("./components/BellScheduleView").then((m) => ({
    default: m.BellScheduleView,
  }))
);
const AuditReportsView = lazy(() =>
  import("./components/AuditReportsView").then((m) => ({
    default: m.AuditReportsView,
  }))
);
const PrivacyPolicyView = lazy(() =>
  import("./components/PrivacyPolicyView").then((m) => ({
    default: m.PrivacyPolicyView,
  }))
);
const GradesView = lazy(() =>
  import("./components/GradesView").then((m) => ({
    default: m.GradesView,
  }))
);
const StatisticsView = lazy(() =>
  import("./components/StatisticsView").then((m) => ({
    default: m.StatisticsView,
  }))
);
const SettingsView = lazy(() =>
  import("./components/SettingsView").then((m) => ({
    default: m.SettingsView,
  }))
);
const AttendanceView = lazy(() =>
  import("./components/AttendanceView").then((m) => ({
    default: m.AttendanceView,
  }))
);
const SupportHistoryView = lazy(() =>
  import("./components/SupportHistoryView").then((m) => ({
    default: m.SupportHistoryView,
  }))
);
const AcademicCalendarView = lazy(() =>
  import("./components/AcademicCalendarView").then((m) => ({
    default: m.AcademicCalendarView,
  }))
);
const AdminNotificationsView = lazy(() =>
  import("./components/NotificationCenter").then((m) => ({
    default: m.AdminNotificationsView,
  }))
);

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-3xl bg-[#F6F7F9] px-6 py-12 text-center text-xs font-medium text-[#6B7280]"
    >
      Cargando vista...
    </div>
  );
}

export default function App() {
  const location = useLocation();

  // Auth & Database state
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [authStatusError, setAuthStatusError] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [dbMode, setDbMode] = useState<DbMode>("local-libsql");
  const [tursoConfigured, setTursoConfigured] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [data, setData] = useState<SchoolData>(() => loadSchoolData());
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(() =>
    getLastSavedAt()
  );
  const [snapshots, setSnapshots] = useState<LocalSnapshot[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [isGeneratingSchedule, setIsGeneratingSchedule] = useState(false);
  const [adminSimulatedView, setAdminSimulatedView] = useState<ViewSimulationState>(() =>
    loadViewSimulation()
  );
  const [attendanceRecords, setAttendanceRecords] = useState<DailyAttendanceRecord[]>([]);
  const [attendanceTodayIso, setAttendanceTodayIso] = useState<string>(() =>
    getLocalChileTodayIso()
  );
  const [supportActions, setSupportActions] = useState<IndividualSupportAction[]>([]);
  const [personalNotes, setPersonalNotes] = useState<PersonalNote[]>([]);
  const [academicCalendar, setAcademicCalendar] = useState<{
    settings: AcademicCalendarSettings;
    events: AcademicCalendarEvent[];
  }>(() => {
    const year = new Date().getFullYear();
    return {
      settings: {
        academicYear: year,
        startDate: `${year}-03-04`,
        endDate: `${year}-12-11`,
        updatedAt: "",
        updatedBy: null,
        updatedByName: null,
      },
      events: [],
    };
  });
  const [userNotifications, setUserNotifications] = useState<
    InstitutionalNotification[]
  >([]);
  const [liveNotification, setLiveNotification] =
    useState<InstitutionalNotification | null>(null);
  const [remoteDataReady, setRemoteDataReady] = useState(false);

  const isFirstMountRef = useRef(true);
  const remoteLoadedRef = useRef(false);
  const schoolVersionRef = useRef(0);
  const skipNextRemotePushRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const liveNotifTimerRef = useRef<number | null>(null);
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const notificationsHydratedRef = useRef(false);
  const dataRef = useRef(data);
  dataRef.current = data;

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 4500);
  }, []);

  const dismissLiveNotification = useCallback(() => {
    if (liveNotifTimerRef.current !== null) {
      window.clearTimeout(liveNotifTimerRef.current);
      liveNotifTimerRef.current = null;
    }
    setLiveNotification(null);
  }, []);

  const triggerIncomingNotificationAlert = useCallback(
    (notification: InstitutionalNotification) => {
      if (seenNotificationIdsRef.current.has(notification.id)) return;
      seenNotificationIdsRef.current.add(notification.id);

      setUserNotifications((prev) =>
        prev.some((n) => n.id === notification.id)
          ? prev
          : [notification, ...prev]
      );

      setLiveNotification(notification);
      if (liveNotifTimerRef.current !== null) {
        window.clearTimeout(liveNotifTimerRef.current);
      }
      liveNotifTimerRef.current = window.setTimeout(() => {
        setLiveNotification(null);
        liveNotifTimerRef.current = null;
      }, 9500);

      playNotificationChime();
      void showWebOrAppNotification({
        title: notification.title,
        body: notification.body,
        tag: `guacolda-notif-${notification.id}`,
      });
    },
    []
  );

  const handleMarkLiveNotificationRead = useCallback(
    (id: string) => {
      setUserNotifications((prev) =>
        prev.map((n) =>
          n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n
        )
      );
      dismissLiveNotification();
      void markNotificationReadApi(id).catch(() => {});
    },
    [dismissLiveNotification]
  );

  // Unlock Web Audio on first user interaction so incoming real-time notifications play their chime reliably
  useEffect(() => {
    const unlock = () => {
      unlockNotificationAudio();
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (liveNotifTimerRef.current !== null) {
        window.clearTimeout(liveNotifTimerRef.current);
      }
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const loadAuthStatus = useCallback(async () => {
    setAuthChecking(true);
    setAuthStatusError(null);
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
      setDbMode(status.dbMode);
      setTursoConfigured(status.tursoConfigured);

      // Restore remembered session securely from HttpOnly cookie if present
      if (!status.needsAdminSetup && !getAuthToken()) {
        const restored = await restoreRememberedSession().catch(() => ({
          authenticated: false as const,
        }));
        if (restored.authenticated && restored.token && restored.user) {
          setAuthToken(restored.token);
          setCurrentUser(restored.user);
        }
      }
    } catch (err) {
      setAuthStatusError(
        err instanceof Error
          ? err.message
          : "No se pudo verificar el estado de la base de datos."
      );
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    void loadAuthStatus();
  }, [loadAuthStatus]);

  // Hydrate local IndexedDB + snapshots (only before authenticated non-admin scoped load)
  useEffect(() => {
    requestPersistentStorage();
    void loadLocalSnapshots().then(setSnapshots);
    void hydrateSchoolDataFromLocalDB().then((env) => {
      if (remoteLoadedRef.current) return;
      const localTs = getLastSavedAt();
      if (
        env &&
        (!localTs ||
          Number.isNaN(Date.parse(localTs)) ||
          Date.parse(env.savedAt) > Date.parse(localTs))
      ) {
        setData(env.data);
        setLastSavedAt(env.savedAt);
      }
    });
  }, []);

  const pullFromRemote = useCallback(
    async (
      user: AuthUser,
      seedIfEmpty: boolean,
      options?: { sinceVersion?: number; fresh?: boolean }
    ) => {
      try {
        const res = await fetchRemoteSchoolData(options);
        setDbMode(res.dbMode);
        setTursoConfigured(res.tursoConfigured);

        if (res.unchanged) {
          if (res.version > schoolVersionRef.current) {
            schoolVersionRef.current = res.version;
          }
          if (res.updatedAt) {
            setLastSyncedAt(res.updatedAt);
          }
          remoteLoadedRef.current = true;
          setRemoteDataReady(true);
          return;
        }

        if (res.data) {
          const normalized = normalizeSchoolData(res.data, {
            allowEmptyCourses: true,
          });
          if (normalized) {
            skipNextRemotePushRef.current = true;
            schoolVersionRef.current = res.version;
            setData(normalized);
            if (user.role === "administrador") {
              const savedAt = saveSchoolData(normalized);
              setLastSavedAt(res.updatedAt || savedAt);
            } else {
              setLastSavedAt(res.updatedAt);
            }
            setLastSyncedAt(res.updatedAt);
            setSyncStatus("saved");
            setSyncMessage(null);
          }
        } else if (seedIfEmpty && user.role === "administrador") {
          setSyncStatus("saving");
          const saved = await saveRemoteSchoolData(dataRef.current);
          schoolVersionRef.current = saved.version;
          setLastSyncedAt(saved.updatedAt);
          setLastSavedAt(saved.updatedAt);
          setSyncStatus("saved");
          setSyncMessage("Datos iniciales cargados en la base de datos.");
        }
        remoteLoadedRef.current = true;
        setRemoteDataReady(true);
      } catch (err) {
        setSyncStatus("error");
        setSyncMessage(
          err instanceof Error
            ? err.message
            : "No se pudo leer la base de datos remota."
        );
        setRemoteDataReady(true);
      }
    },
    []
  );

  const pullAttendanceAndSupport = useCallback(async (user: AuthUser) => {
    try {
      const meta = await fetchAttendanceMeta();
      if (meta.todayIso) {
        setAttendanceTodayIso(meta.todayIso);
      }
      const attRes = await fetchAttendanceRecords();
      setAttendanceRecords(attRes.records);
      if (attRes.todayIso) {
        setAttendanceTodayIso(attRes.todayIso);
      }
    } catch {
      // Keep prior attendance list if temporary network error
    }

    try {
      const notes = await fetchPersonalNotes();
      setPersonalNotes(notes);
    } catch {
      // Keep prior personal notes if temporary network error
    }

    try {
      const cal = await fetchAcademicCalendar(dataRef.current.academicYear);
      setAcademicCalendar(cal);
    } catch {
      // Keep prior academic calendar if temporary network error
    }

    try {
      const notifs = await fetchUserNotifications();
      if (!notificationsHydratedRef.current) {
        seenNotificationIdsRef.current = new Set(notifs.map((n) => n.id));
        notificationsHydratedRef.current = true;
        setUserNotifications(notifs);
      } else {
        const newlyArrived = notifs.filter(
          (n) => !seenNotificationIdsRef.current.has(n.id)
        );
        setUserNotifications(notifs);
        if (newlyArrived.length > 0) {
          for (const n of newlyArrived.slice().reverse()) {
            triggerIncomingNotificationAlert(n);
          }
        }
      }
    } catch {
      // Keep prior notifications if temporary network error
    }

    const canFetchSupport =
      user.role === "administrador" ||
      user.role === "coordinador_convivencia" ||
      user.role === "profesor_jefe";
    if (!canFetchSupport) {
      setSupportActions([]);
      return;
    }
    try {
      const actions = await fetchSupportActions();
      setSupportActions(actions);
    } catch {
      // Keep prior support actions if temporary network error
    }
  }, []);

  const autoHydratedUserIdRef = useRef<string | null>(null);

  const handleAuthenticated = useCallback(
    (user: AuthUser) => {
      autoHydratedUserIdRef.current = user.id;
      schoolVersionRef.current = 0;
      remoteLoadedRef.current = false;
      setRemoteDataReady(user.role === "administrador");
      setCurrentUser(user);
      void pullFromRemote(user, true);
      void pullAttendanceAndSupport(user);
    },
    [pullFromRemote, pullAttendanceAndSupport]
  );

  // Trigger initial remote hydrate if currentUser was auto-restored from HttpOnly cookie
  useEffect(() => {
    if (!currentUser) {
      autoHydratedUserIdRef.current = null;
      return;
    }
    if (autoHydratedUserIdRef.current === currentUser.id) return;
    autoHydratedUserIdRef.current = currentUser.id;
    if (!remoteLoadedRef.current) {
      setRemoteDataReady(currentUser.role === "administrador");
      void pullFromRemote(currentUser, true);
      void pullAttendanceAndSupport(currentUser);
    }
  }, [currentUser, pullFromRemote, pullAttendanceAndSupport]);

  const handleLogout = useCallback(async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    await logoutSession();
    setCurrentUser(null);
    autoHydratedUserIdRef.current = null;
    remoteLoadedRef.current = false;
    notificationsHydratedRef.current = false;
    seenNotificationIdsRef.current = new Set();
    schoolVersionRef.current = 0;
    setRemoteDataReady(false);
    setAttendanceRecords([]);
    setSupportActions([]);
    setPersonalNotes([]);
    setUserNotifications([]);
    dismissLiveNotification();
    setSyncMessage(null);
    setSyncStatus("idle");
    void loadAuthStatus();
  }, [loadAuthStatus, dismissLiveNotification]);

  // Silently keep existing granted Web Push subscription bound to the active user account
  useEffect(() => {
    if (!currentUser) return;
    void syncExistingPushSubscription();
  }, [currentUser?.id]);

  // Resilient live notification sync (guarantees instant delivery even across Cloud Run multi-instance or proxy WS drops)
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;

    const syncNotificationsNow = async () => {
      if (cancelled) return;
      try {
        const latest = await fetchUserNotifications();
        if (cancelled) return;
        if (!notificationsHydratedRef.current) {
          seenNotificationIdsRef.current = new Set(latest.map((n) => n.id));
          notificationsHydratedRef.current = true;
          setUserNotifications(latest);
          return;
        }
        const newlyArrived = latest.filter(
          (n) => !seenNotificationIdsRef.current.has(n.id)
        );
        setUserNotifications(latest);
        if (newlyArrived.length > 0) {
          for (const n of newlyArrived.slice().reverse()) {
            triggerIncomingNotificationAlert(n);
          }
        }
      } catch {
        // Ignore transient network hiccups
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncNotificationsNow();
      }
    }, 4500);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void syncNotificationsNow();
      }
    };

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "guacolda:push-received") {
        void syncNotificationsNow();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
    };
  }, [currentUser?.id, triggerIncomingNotificationAlert]);

  // Web/App (PWA) Notification watcher for each user's due personal notes & today's academic calendar events
  useEffect(() => {
    if (!currentUser) return;
    const today = attendanceTodayIso;
    let playedLocalReminderChime = false;

    for (const note of personalNotes) {
      if (note.completed || !note.dueDate || note.dueDate !== today) continue;
      const key = `note:${currentUser.id}:${note.id}`;
      if (!hasNotifiedKey(key, today)) {
        markNotifiedKey(key, today);
        if (!playedLocalReminderChime) {
          playNotificationChime();
          playedLocalReminderChime = true;
        }
        void showWebOrAppNotification({
          title: `Recordatorio hoy: ${note.title}`,
          body: note.content || "Tienes una nota programada para hoy en Intranet Liceo Guacolda.",
          tag: `guacolda-note-${note.id}`,
        });
      }
    }

    for (const ev of academicCalendar.events) {
      if (!ev.notifyAll) continue;
      if (ev.startDate <= today && ev.endDate >= today) {
        const key = `cal:${currentUser.id}:${ev.id}`;
        if (!hasNotifiedKey(key, today)) {
          markNotifiedKey(key, today);
          if (!playedLocalReminderChime) {
            playNotificationChime();
            playedLocalReminderChime = true;
          }
          void showWebOrAppNotification({
            title: `Calendario Escolar: ${ev.title}`,
            body:
              ev.description ||
              "Actividad o modificación vigente hoy en el Calendario Escolar del Liceo Guacolda.",
            tag: `guacolda-cal-${ev.id}`,
          });
        }
      }
    }
  }, [currentUser, personalNotes, academicCalendar.events, attendanceTodayIso]);

  // Real-Time WebSocket synchronization across all connected users
  useEffect(() => {
    if (!currentUser) return;
    const activeUser = currentUser;

    const handleRealtimeEvent = (evt: RealtimeServerEvent) => {
      switch (evt.type) {
        case "auth:ok": {
          if (
            remoteLoadedRef.current &&
            evt.schoolVersion > schoolVersionRef.current
          ) {
            void pullFromRemote(activeUser, false, {
              sinceVersion: schoolVersionRef.current,
            });
          }
          break;
        }
        case "school:updated": {
          if (evt.version <= schoolVersionRef.current) return;
          void pullFromRemote(activeUser, false, {
            sinceVersion: schoolVersionRef.current,
          });
          break;
        }
        case "grade:updated": {
          if (evt.version > schoolVersionRef.current) {
            schoolVersionRef.current = evt.version;
          }
          setLastSyncedAt(evt.updatedAt);
          skipNextRemotePushRef.current = true;
          setData((prev) => {
            const gb = getGradebook(prev);
            if (
              evt.action === "set_grade" &&
              typeof evt.studentId === "string" &&
              typeof evt.slotIndex === "number"
            ) {
              return {
                ...prev,
                gradebook: upsertGradeValue(gb, {
                  studentId: evt.studentId,
                  courseId: evt.courseId,
                  subjectId: evt.subjectId,
                  semester: evt.semester,
                  slotIndex: evt.slotIndex,
                  value: evt.value ?? null,
                }),
              };
            }
            if (evt.action === "add_column") {
              return {
                ...prev,
                gradebook: addGradeColumn(
                  gb,
                  evt.courseId,
                  evt.subjectId,
                  evt.semester
                ),
              };
            }
            if (evt.action === "remove_column") {
              const res = removeLastEmptyGradeColumn(
                gb,
                evt.courseId,
                evt.subjectId,
                evt.semester
              );
              return res.removed ? { ...prev, gradebook: res.gradebook } : prev;
            }
            if (
              evt.action === "toggle_lock" &&
              typeof evt.slotIndex === "number"
            ) {
              return {
                ...prev,
                gradebook: toggleGradeColumnLock(
                  gb,
                  evt.courseId,
                  evt.subjectId,
                  evt.semester,
                  evt.slotIndex
                ),
              };
            }
            return prev;
          });
          break;
        }
        case "attendance:updated": {
          setAttendanceRecords((prev) => {
            const deltaKeys = new Set(
              evt.entries.map(
                (entry) => `${evt.courseId}|${entry.studentId}|${entry.dateIso}`
              )
            );
            const remaining = prev.filter(
              (rec) =>
                !deltaKeys.has(`${rec.courseId}|${rec.studentId}|${rec.dateIso}`)
            );
            const additions: DailyAttendanceRecord[] = [];
            for (const entry of evt.entries) {
              if (entry.status === "P" || entry.status === "A") {
                additions.push({
                  courseId: evt.courseId,
                  studentId: entry.studentId,
                  dateIso: entry.dateIso,
                  status: entry.status,
                  recordedByUserId: evt.recordedByUserId,
                  recordedByName: evt.recordedByName,
                  updatedAt: evt.updatedAt,
                });
              }
            }
            return [...remaining, ...additions];
          });
          break;
        }
        case "support:created": {
          setSupportActions((prev) => {
            if (prev.some((item) => item.id === evt.action.id)) {
              return prev.map((item) =>
                item.id === evt.action.id ? evt.action : item
              );
            }
            return [evt.action, ...prev];
          });
          break;
        }
        case "support:updated": {
          setSupportActions((prev) =>
            prev.some((item) => item.id === evt.action.id)
              ? prev.map((item) =>
                  item.id === evt.action.id ? evt.action : item
                )
              : [evt.action, ...prev]
          );
          break;
        }
        case "support:deleted": {
          setSupportActions((prev) =>
            prev.filter((item) => item.id !== evt.id)
          );
          break;
        }
        case "note:created": {
          setPersonalNotes((prev) =>
            prev.some((n) => n.id === evt.note.id)
              ? prev.map((n) => (n.id === evt.note.id ? evt.note : n))
              : [evt.note, ...prev]
          );
          break;
        }
        case "note:updated": {
          setPersonalNotes((prev) =>
            prev.some((n) => n.id === evt.note.id)
              ? prev.map((n) => (n.id === evt.note.id ? evt.note : n))
              : [evt.note, ...prev]
          );
          break;
        }
        case "note:deleted": {
          setPersonalNotes((prev) => prev.filter((n) => n.id !== evt.id));
          break;
        }
        case "calendar:updated": {
          void fetchAcademicCalendar(evt.academicYear)
            .then(setAcademicCalendar)
            .catch(() => {
              // Ignore transient error
            });
          break;
        }
        case "notification:received": {
          triggerIncomingNotificationAlert(evt.notification);
          break;
        }
        case "notification:deleted": {
          seenNotificationIdsRef.current.delete(evt.id);
          setUserNotifications((prev) => prev.filter((n) => n.id !== evt.id));
          setLiveNotification((cur) => (cur?.id === evt.id ? null : cur));
          break;
        }
        case "user:updated": {
          setCurrentUser(evt.user);
          schoolVersionRef.current = 0;
          void pullFromRemote(evt.user, false, { fresh: true });
          void pullAttendanceAndSupport(evt.user);
          showNotice("Tus permisos de cuenta fueron actualizados en tiempo real.");
          break;
        }
        case "session:revoked": {
          showNotice("Tu sesión fue cerrada por Administración.");
          void handleLogout();
          break;
        }
      }
    };

    const handle = connectRealtimeClient({
      getToken: getAuthToken,
      onEvent: handleRealtimeEvent,
      onReconnect: () => {
        void pullFromRemote(activeUser, false, {
          sinceVersion: schoolVersionRef.current,
        });
        void pullAttendanceAndSupport(activeUser);
      },
    });

    return () => {
      handle.disconnect();
    };
  }, [
    currentUser?.id,
    pullFromRemote,
    pullAttendanceAndSupport,
    handleLogout,
    showNotice,
    triggerIncomingNotificationAlert,
  ]);

  // Persist structural changes locally (Admin only) & debounce full sync to Turso for Administrators
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }

    if (currentUser?.role === "administrador") {
      const saved = saveSchoolData(data);
      setLastSavedAt(saved);
    }

    if (skipNextRemotePushRef.current) {
      skipNextRemotePushRef.current = false;
      return;
    }

    if (!currentUser || !remoteLoadedRef.current) return;
    if (currentUser.role !== "administrador") return;

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    setSyncStatus("saving");
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void saveRemoteSchoolData(dataRef.current)
        .then((res) => {
          schoolVersionRef.current = res.version;
          setDbMode(res.dbMode);
          setTursoConfigured(res.tursoConfigured);
          setLastSyncedAt(res.updatedAt);
          setSyncStatus("saved");
          setSyncMessage(null);
        })
        .catch((err) => {
          setSyncStatus("error");
          setSyncMessage(
            err instanceof Error
              ? err.message
              : "No se pudo sincronizar con la base de datos."
          );
        });
    }, 650);
  }, [data, currentUser]);

  const handleSyncNow = useCallback(() => {
    if (!currentUser || currentUser.role !== "administrador") return;
    setSyncStatus("saving");
    setSyncMessage(null);
    void saveRemoteSchoolData(dataRef.current)
      .then((res) => {
        schoolVersionRef.current = res.version;
        setDbMode(res.dbMode);
        setTursoConfigured(res.tursoConfigured);
        setLastSyncedAt(res.updatedAt);
        setSyncStatus("saved");
        setSyncMessage("Sincronización completada.");
        showNotice(
          res.tursoConfigured
            ? "Datos guardados en Turso Cloud."
            : "Datos guardados en la base SQLite local."
        );
      })
      .catch((err) => {
        setSyncStatus("error");
        const msg =
          err instanceof Error ? err.message : "Error al guardar en la base de datos.";
        setSyncMessage(msg);
        showNotice(msg);
      });
  }, [currentUser, showNotice]);

  const handleReloadRemote = useCallback(() => {
    if (!currentUser) return;
    schoolVersionRef.current = 0;
    void Promise.all([
      pullFromRemote(currentUser, false, { fresh: true }),
      pullAttendanceAndSupport(currentUser),
    ]).then(() => {
      showNotice("Datos actualizados desde la base de datos.");
    });
  }, [currentUser, pullFromRemote, pullAttendanceAndSupport, showNotice]);

  const handleAdminBulkDeleted = useCallback(
    (res: AdminBulkDeleteResponse) => {
      const normalized = normalizeSchoolData(res.data, {
        allowEmptyCourses: true,
      });
      if (normalized) {
        skipNextRemotePushRef.current = true;
        schoolVersionRef.current = Math.max(
          schoolVersionRef.current,
          res.version
        );
        setData(normalized);
        saveSchoolData(normalized);
        setLastSyncedAt(res.updatedAt);
        setLastSavedAt(res.updatedAt);
        setSyncStatus("saved");
      }
      if (
        currentUser &&
        (res.relatedAttendanceDeleted > 0 || res.relatedSupportDeleted > 0)
      ) {
        void pullAttendanceAndSupport(currentUser);
      }
      const label =
        res.impact.entityType === "teachers"
          ? "profesores"
          : res.impact.entityType === "students"
            ? "alumnos"
            : "cursos";
      showNotice(
        `Limpieza masiva completada: ${res.deletedIds.length} ${label} eliminados.`
      );
    },
    [currentUser, pullAttendanceAndSupport, showNotice]
  );

  const handleToggleReminderStatus = useCallback(
    (action: IndividualSupportAction) => {
      const nextStatus = action.status === "pendiente" ? "realizada" : "pendiente";
      void updateSupportActionApi(action.id, { status: nextStatus })
        .then((updated) => {
          setSupportActions((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item))
          );
          showNotice(
            nextStatus === "realizada"
              ? "Recordatorio marcado como realizado."
              : "Recordatorio marcado como pendiente."
          );
        })
        .catch((err) => {
          showNotice(
            err instanceof Error
              ? err.message
              : "No se pudo actualizar el recordatorio."
          );
        });
    },
    [showNotice]
  );

  // Effective view role: Real non-admins are locked strictly to their account role
  const effectiveView: ViewSimulationState = useMemo(() => {
    if (!currentUser) {
      return { mode: "docente", activeTeacherId: null };
    }
    if (currentUser.role === "administrador") {
      return adminSimulatedView;
    }
    return {
      mode: currentUser.role,
      activeTeacherId: currentUser.linkedTeacherId,
    };
  }, [currentUser, adminSimulatedView]);

  const handleChangeView = useCallback(
    (next: ViewSimulationState) => {
      if (currentUser?.role !== "administrador") return;
      setAdminSimulatedView(next);
      saveViewSimulation(next);
    },
    [currentUser]
  );

  const activeTeacherName = useMemo(() => {
    if (!effectiveView.activeTeacherId) return null;
    return data.teachers.find((t) => t.id === effectiveView.activeTeacherId)?.name ?? null;
  }, [data.teachers, effectiveView.activeTeacherId]);

  const allViolations = useMemo(() => validateFullSchedule(data), [data]);
  const hardViolations = useMemo(
    () => allViolations.filter((v) => v.severity === "error"),
    [allViolations]
  );

  // Timetable & School Management Handlers
  const handleSaveEntry = (entry: ScheduleEntry) => {
    setData((prev) => {
      const filtered = prev.entries.filter(
        (e) =>
          e.id !== entry.id &&
          !(
            e.courseId === entry.courseId &&
            e.day === entry.day &&
            e.blockId === entry.blockId
          )
      );
      return { ...prev, entries: [...filtered, entry] };
    });
    showNotice("Bloque horario actualizado.");
  };

  const handleDeleteEntry = (entryId: string) => {
    setData((prev) => ({
      ...prev,
      entries: prev.entries.filter((e) => e.id !== entryId),
    }));
    showNotice("Bloque liberado del horario.");
  };

  const handleAutoGenerate = (mode: "fill" | "rebuild") => {
    if (isGeneratingSchedule) return;
    setIsGeneratingSchedule(true);
    window.setTimeout(() => {
      try {
        const snapshot = dataRef.current;
        const res = autoGenerateSchedule(snapshot, {
          keepExisting: mode === "fill",
        });
        const actorName = currentUser?.name;
        setData((prev) => {
          const nextBackups =
            prev.entries.length > 0
              ? appendScheduleBackup(
                  prev.scheduleBackups,
                  createScheduleBackup(prev, {
                    kind: "auto",
                    label:
                      mode === "rebuild"
                        ? "Respaldo automático antes de reorganizar"
                        : "Respaldo automático antes de completar pendientes",
                    createdBy: actorName,
                  })
                )
              : prev.scheduleBackups;
          return {
            ...prev,
            entries: res.entries,
            ...(nextBackups ? { scheduleBackups: nextBackups } : {}),
          };
        });
        const attemptsCount = res.attempts ?? 1;
        if (res.unplacedCount === 0) {
          const retrySuffix =
            attemptsCount > 1 ? ` tras ${attemptsCount} intentos` : "";
          showNotice(
            mode === "rebuild"
              ? `Horario reorganizado completamente (${res.entries.length} bloques sin conflictos${retrySuffix}). Se guardó una copia automática del horario anterior.`
              : `Se completaron ${res.placedCount} bloques pendientes sin conflictos${retrySuffix}.`
          );
        } else {
          showNotice(
            mode === "fill"
              ? `Se asignaron ${res.placedCount} bloques tras ${attemptsCount} intentos. Quedaron ${res.unplacedCount} sin asignar; prueba Reorganizar o revisa el motivo y las sugerencias en Horarios.`
              : `Se asignaron ${res.placedCount} bloques tras ${attemptsCount} intentos de reorganización. Quedaron ${res.unplacedCount} sin asignar; puedes volver a la copia anterior desde Respaldos.`
          );
        }
      } finally {
        setIsGeneratingSchedule(false);
      }
    }, 20);
  };

  const handleApplyMissingHourFix = (action: MissingHourFixAction) => {
    const errorSignature = (v: {
      code: string;
      courseId?: string;
      teacherId?: string;
      day?: string;
      blockId?: string;
    }) =>
      `${v.code}|${v.courseId ?? ""}|${v.teacherId ?? ""}|${v.day ?? ""}|${v.blockId ?? ""}`;

    let applied = false;
    setData((prev) => {
      const blockHours = new Map(
        prev.blocks.map((b) => [b.id, b.pedagogicalHours])
      );
      const baselineTotal = prev.entries.reduce(
        (sum, e) => sum + (blockHours.get(e.blockId) ?? 2),
        0
      );
      const baselineErrors = validateFullSchedule(prev).filter(
        (v) => v.severity === "error"
      );
      const baselineSigs = new Set(baselineErrors.map(errorSignature));
      const nextData = applyMissingHourFix(prev, action);
      const nextTotal = nextData.entries.reduce(
        (sum, e) => sum + (blockHours.get(e.blockId) ?? 2),
        0
      );
      if (nextTotal <= baselineTotal) {
        return prev;
      }
      const nextErrors = validateFullSchedule(nextData).filter(
        (v) => v.severity === "error"
      );
      if (nextErrors.length > baselineErrors.length) {
        return prev;
      }
      if (nextErrors.some((err) => !baselineSigs.has(errorSignature(err)))) {
        return prev;
      }
      applied = true;
      return nextData;
    });

    if (applied) {
      showNotice(`Cambio aplicado sin conflictos: ${action.description}`);
    } else {
      showNotice(
        "El horario cambió y esta sugerencia generaría un conflicto. Revisa la nueva sugerencia actualizada."
      );
    }
  };

  const handleUpdateSchedulingRules = (nextRules: SchedulingRulesConfig) => {
    setData((prev) => ({
      ...prev,
      schedulingRules: nextRules,
    }));
    showNotice(
      "Reglas de horario actualizadas. Puedes presionar Reorganizar para aplicarlas."
    );
  };

  const handleClearCourse = (courseId: string) => {
    const course = dataRef.current.courses.find((c) => c.id === courseId);
    const courseName = course?.name ?? courseId;
    const actorName = currentUser?.name;
    setData((prev) => {
      const hasEntriesForCourse = prev.entries.some(
        (e) => e.courseId === courseId
      );
      const nextBackups = hasEntriesForCourse
        ? appendScheduleBackup(
            prev.scheduleBackups,
            createScheduleBackup(prev, {
              kind: "auto",
              label: `Respaldo automático antes de limpiar ${courseName}`,
              createdBy: actorName,
            })
          )
        : prev.scheduleBackups;
      return {
        ...prev,
        entries: prev.entries.filter((e) => e.courseId !== courseId),
        ...(nextBackups ? { scheduleBackups: nextBackups } : {}),
      };
    });
    showNotice(
      `Se limpió el horario de ${courseName}. Se guardó una copia automática en Respaldos.`
    );
  };

  const handleCreateScheduleBackup = (label?: string) => {
    const actorName = currentUser?.name;
    const created = createScheduleBackup(dataRef.current, {
      kind: "manual",
      label,
      createdBy: actorName,
    });
    setData((prev) => ({
      ...prev,
      scheduleBackups: appendScheduleBackup(prev.scheduleBackups, created),
    }));
    showNotice(`Copia de seguridad guardada: "${created.label}".`);
  };

  const handleRestoreScheduleBackup = (
    backupId: string,
    options?: { restoreRules?: boolean }
  ) => {
    const actorName = currentUser?.name;
    const result = restoreScheduleBackup(dataRef.current, backupId, {
      restoreRules: options?.restoreRules ?? true,
      createdBy: actorName,
    });
    if (!result) {
      showNotice("No se encontró la copia de seguridad seleccionada.");
      return;
    }
    setData(result.data);
    const orphanNote =
      result.droppedOrphanCount > 0
        ? ` (${result.droppedOrphanCount} bloque(s) omitidos por cursos/docentes eliminados)`
        : "";
    showNotice(
      `Horario restaurado desde "${result.backup.label}" (${result.restoredCount} bloques)${orphanNote}.`
    );
  };

  const handleDeleteScheduleBackup = (backupId: string) => {
    setData((prev) => deleteScheduleBackup(prev, backupId));
    showNotice("Copia de seguridad eliminada.");
  };

  const handleSaveTeacher = (teacher: Teacher) => {
    const syncedCourseIds =
      teacher.role === "asignatura" &&
      teacher.homeroomCourseId &&
      teacher.courseIds.length > 0 &&
      !teacher.courseIds.includes(teacher.homeroomCourseId)
        ? [...teacher.courseIds, teacher.homeroomCourseId]
        : [...teacher.courseIds];

    const finalTeacher: Teacher = {
      ...teacher,
      courseIds: syncedCourseIds,
    };

    setData((prev) => {
      const normalized = prev.teachers.map((t) => {
        if (
          finalTeacher.homeroomCourseId &&
          t.id !== finalTeacher.id &&
          t.homeroomCourseId === finalTeacher.homeroomCourseId
        ) {
          return { ...t, homeroomCourseId: null };
        }
        return t;
      });
      const exists = normalized.some((t) => t.id === finalTeacher.id);
      const nextTeachers = exists
        ? normalized.map((t) => (t.id === finalTeacher.id ? finalTeacher : t))
        : [...normalized, finalTeacher];

      return { ...prev, teachers: nextTeachers };
    });
    showNotice(`Perfil de ${finalTeacher.name} guardado.`);
  };

  const handleDeleteTeacher = (teacherId: string) => {
    setData((prev) => ({
      ...prev,
      teachers: prev.teachers.filter((t) => t.id !== teacherId),
      entries: prev.entries
        .filter((e) => e.teacherId !== teacherId)
        .map((e) =>
          e.supportTeacherId === teacherId
            ? { ...e, supportTeacherId: null }
            : e
        ),
      requirements: prev.requirements.map((r) => ({
        ...r,
        preferredTeacherId:
          r.preferredTeacherId === teacherId ? undefined : r.preferredTeacherId,
        supportTeacherId:
          r.supportTeacherId === teacherId ? undefined : r.supportTeacherId,
      })),
    }));
    showNotice("Docente eliminado del registro.");
  };

  const handleAddSubject = (
    subject: Subject,
    options?: { autoIntegrateCourses?: boolean; defaultHours?: number }
  ) => {
    setData((prev) => {
      const nextReqs = [...prev.requirements];
      if (options?.autoIntegrateCourses) {
        const plans = getSubjectPlans(subject);
        const matchingCourses = prev.courses.filter(
          (c) => plans.includes("plan_general") || plans.includes(c.specialty)
        );
        for (const course of matchingCourses) {
          const already = nextReqs.some(
            (r) => r.courseId === course.id && r.subjectId === subject.id
          );
          if (!already) {
            nextReqs.push({
              courseId: course.id,
              subjectId: subject.id,
              weeklyHours: options.defaultHours ?? 2,
            });
          }
        }
      }
      return {
        ...prev,
        subjects: [...prev.subjects, subject],
        requirements: nextReqs,
      };
    });
    showNotice(
      options?.autoIntegrateCourses
        ? `Asignatura "${subject.name}" creada e integrada.`
        : `Asignatura "${subject.name}" agregada al catálogo.`
    );
  };

  const handleUpdateSubject = (updated: Subject) => {
    setData((prev) => {
      const prevSubject = prev.subjects.find((s) => s.id === updated.id);
      const workshopChanged =
        prevSubject?.usesSpecialtyWorkshop !== updated.usesSpecialtyWorkshop;
      return {
        ...prev,
        subjects: prev.subjects.map((s) => (s.id === updated.id ? updated : s)),
        entries: workshopChanged
          ? prev.entries.map((e) => {
              if (e.subjectId !== updated.id) return e;
              const course = prev.courses.find((c) => c.id === e.courseId);
              if (!course) return e;
              const prevDefaultRoom = getDefaultRoomForSubject(
                prevSubject,
                course
              );
              if (!e.room || e.room === prevDefaultRoom || e.room === course.room) {
                return {
                  ...e,
                  room: getDefaultRoomForSubject(updated, course),
                };
              }
              return e;
            })
          : prev.entries,
      };
    });
    showNotice(`Asignatura "${updated.name}" actualizada.`);
  };

  const handleDeleteSubject = (subjectId: string) => {
    setData((prev) => ({
      ...prev,
      subjects: prev.subjects.filter((s) => s.id !== subjectId),
      requirements: prev.requirements.filter((r) => r.subjectId !== subjectId),
      entries: prev.entries.filter((e) => e.subjectId !== subjectId),
      teachers: prev.teachers.map((t) => ({
        ...t,
        subjectIds: t.subjectIds.filter((id) => id !== subjectId),
      })),
    }));
    showNotice("Asignatura eliminada del catálogo.");
  };

  const handleUpdateRequirement = (req: CourseSubjectRequirement) => {
    setData((prev) => {
      const exists = prev.requirements.some(
        (r) => r.courseId === req.courseId && r.subjectId === req.subjectId
      );
      const nextReqs = exists
        ? prev.requirements.map((r) =>
            r.courseId === req.courseId && r.subjectId === req.subjectId
              ? req
              : r
          )
        : [...prev.requirements, req];
      return { ...prev, requirements: nextReqs };
    });
  };

  const handleRemoveRequirement = (courseId: string, subjectId: string) => {
    setData((prev) => ({
      ...prev,
      requirements: prev.requirements.filter(
        (r) => !(r.courseId === courseId && r.subjectId === subjectId)
      ),
    }));
  };

  const handleAddCourse = (course: {
    grade: Course["grade"];
    section: string;
    specialty: Course["specialty"];
    room: string;
  }): { ok: true; id: string } | { ok: false; error: string } => {
    const result = addCourseToSchoolData(dataRef.current, course);
    if (result.ok === false) {
      showNotice(result.error);
      return result;
    }
    setData(result.data);
    showNotice(`Curso ${result.course.name} creado con plan base oficial.`);
    return { ok: true, id: result.course.id };
  };

  const handleUpdateCourse = (
    updated: Course
  ): { ok: true; id: string } | { ok: false; error: string } => {
    const result = updateCourseInSchoolData(dataRef.current, updated);
    if (result.ok === false) {
      showNotice(result.error);
      return result;
    }
    setData(result.data);
    showNotice(`Datos de ${result.course.name} actualizados.`);
    return { ok: true, id: result.course.id };
  };

  const handleDeleteCourse = (courseId: string): boolean => {
    const current = dataRef.current;
    const target = current.courses.find((c) => c.id === courseId);
    if (!target) return false;
    if (current.courses.length <= 1) {
      showNotice("Debe mantenerse al menos un curso en el establecimiento.");
      return false;
    }
    setData((prev) => deleteCourseFromSchoolData(prev, courseId) ?? prev);
    showNotice(`Curso ${target.name} eliminado.`);
    return true;
  };

  const handleUpdateBlocks = (nextBlocks: TimeBlock[]) => {
    setData((prev) => {
      const nextClassSetByDay = new Map(
        DAYS_OF_WEEK.map((d) => [
          d.id,
          new Set(getClassBlocksForDay(nextBlocks, d.id).map((b) => b.id)),
        ])
      );
      const nextTeachers = syncTeachersAvailabilityWithBlocks(
        prev.blocks,
        nextBlocks,
        prev.teachers
      );
      const nextEntries = prev.entries.filter((e) =>
        (nextClassSetByDay.get(e.day) ?? new Set<string>()).has(e.blockId)
      );

      return {
        ...prev,
        blocks: nextBlocks,
        teachers: nextTeachers,
        entries: nextEntries,
      };
    });
  };

  const handleResetDemoData = () => {
    const fresh = resetSchoolData();
    setData(fresh);
    showNotice("Se restauró el Plan de Estudio oficial (42 hrs/sem).");
  };

  const handleCreateLocalSnapshot = async (name: string) => {
    const next = await createLocalSnapshot(name, data);
    setSnapshots(next);
    showNotice(`Copia "${next[0]?.name ?? "Respaldo"}" guardada.`);
  };

  const handleRestoreLocalSnapshot = (snapshotId: string) => {
    const found = snapshots.find((s) => s.id === snapshotId);
    if (!found) return;
    const normalized = normalizeSchoolData(found.data);
    if (!normalized) {
      showNotice("No se pudo restaurar la copia seleccionada.");
      return;
    }
    setData(normalized);
    showNotice(`Copia "${found.name}" restaurada correctamente.`);
  };

  const handleDeleteLocalSnapshot = async (snapshotId: string) => {
    const next = await deleteLocalSnapshot(snapshotId);
    setSnapshots(next);
    showNotice("Copia local eliminada.");
  };

  const handleImportJsonBackup = (jsonText: string): boolean => {
    const parsed = parseSchoolDataBackupJson(jsonText);
    if (!parsed) {
      showNotice("El archivo JSON no tiene un formato válido.");
      return false;
    }
    setData(parsed);
    showNotice(
      `Respaldo JSON importado (${parsed.courses.length} cursos, ${parsed.entries.length} bloques).`
    );
    return true;
  };

  // Gradebook & Student Roster Handlers (ALL roles use granular /api/grades for fast writes + live broadcast)
  const handleSetGrade = (
    studentId: string,
    courseId: string,
    subjectId: string,
    semester: SemesterNumber,
    slotIndex: number,
    value: number | null
  ) => {
    skipNextRemotePushRef.current = true;
    setData((prev) => ({
      ...prev,
      gradebook: upsertGradeValue(getGradebook(prev), {
        studentId,
        courseId,
        subjectId,
        semester,
        slotIndex,
        value,
      }),
    }));

    if (currentUser) {
      setSyncStatus("saving");
      void saveRemoteGradeMutation({
        action: "set_grade",
        studentId,
        courseId,
        subjectId,
        semester,
        slotIndex,
        value,
      })
        .then((res) => {
          schoolVersionRef.current = Math.max(
            schoolVersionRef.current,
            res.version
          );
          setLastSyncedAt(res.updatedAt);
          setSyncStatus("saved");
        })
        .catch((err) => {
          setSyncStatus("error");
          showNotice(
            err instanceof Error ? err.message : "No se pudo guardar la nota en el servidor."
          );
          if (currentUser) {
            void pullFromRemote(currentUser, false, { fresh: true });
          }
        });
    }
  };

  const handleAddGradeColumn = (
    courseId: string,
    subjectId: string,
    semester: SemesterNumber
  ) => {
    skipNextRemotePushRef.current = true;
    setData((prev) => ({
      ...prev,
      gradebook: addGradeColumn(getGradebook(prev), courseId, subjectId, semester),
    }));
    if (currentUser) {
      void saveRemoteGradeMutation({
        action: "add_column",
        courseId,
        subjectId,
        semester,
      })
        .then((res) => {
          schoolVersionRef.current = Math.max(
            schoolVersionRef.current,
            res.version
          );
          setLastSyncedAt(res.updatedAt);
        })
        .catch((err) => {
          showNotice(
            err instanceof Error ? err.message : "No se pudo agregar la columna en el servidor."
          );
        });
    }
    showNotice("Nueva columna de nota agregada.");
  };

  const handleRemoveLastEmptyColumn = (
    courseId: string,
    subjectId: string,
    semester: SemesterNumber
  ) => {
    const check = removeLastEmptyGradeColumn(
      getGradebook(dataRef.current),
      courseId,
      subjectId,
      semester
    );
    if (!check.removed) {
      showNotice("No se puede quitar la última columna si tiene notas o es Nota 1.");
      return;
    }
    skipNextRemotePushRef.current = true;
    setData((prev) => ({ ...prev, gradebook: check.gradebook }));
    if (currentUser) {
      void saveRemoteGradeMutation({
        action: "remove_column",
        courseId,
        subjectId,
        semester,
      })
        .then((res) => {
          schoolVersionRef.current = Math.max(
            schoolVersionRef.current,
            res.version
          );
          setLastSyncedAt(res.updatedAt);
        })
        .catch((err) => {
          showNotice(
            err instanceof Error ? err.message : "No se pudo quitar la columna."
          );
        });
    }
    showNotice("Última columna vacía eliminada.");
  };

  const handleToggleColumnLock = (
    courseId: string,
    subjectId: string,
    semester: SemesterNumber,
    slotIndex: number
  ) => {
    skipNextRemotePushRef.current = true;
    setData((prev) => ({
      ...prev,
      gradebook: toggleGradeColumnLock(
        getGradebook(prev),
        courseId,
        subjectId,
        semester,
        slotIndex
      ),
    }));
    if (currentUser) {
      void saveRemoteGradeMutation({
        action: "toggle_lock",
        courseId,
        subjectId,
        semester,
        slotIndex,
      })
        .then((res) => {
          schoolVersionRef.current = Math.max(
            schoolVersionRef.current,
            res.version
          );
          setLastSyncedAt(res.updatedAt);
        })
        .catch((err) => {
          showNotice(
            err instanceof Error ? err.message : "No se pudo actualizar el bloqueo."
          );
        });
    }
    showNotice(`Estado de bloqueo de Nota ${slotIndex + 1} actualizado.`);
  };

  const handleMoveCourseSubject = (
    courseId: string,
    subjectId: string,
    direction: "up" | "down"
  ) => {
    setData((prev) => ({
      ...prev,
      gradebook: moveCourseSubjectInOrder(prev, courseId, subjectId, direction),
    }));
  };

  const handleResetCourseSubjectOrder = (courseId: string) => {
    setData((prev) => ({
      ...prev,
      gradebook: resetCourseSubjectOrder(getGradebook(prev), courseId),
    }));
    showNotice("Orden restablecido (Plan Común primero, Especialidad TP después).");
  };

  const handleSaveStudent = (student: Student) => {
    setData((prev) => ({
      ...prev,
      gradebook: upsertStudentInGradebook(getGradebook(prev), student),
    }));
    showNotice("Estudiante guardado en la nómina.");
  };

  const handleDeleteStudent = (studentId: string) => {
    setData((prev) => ({
      ...prev,
      gradebook: deleteStudentFromGradebook(getGradebook(prev), studentId),
    }));
    showNotice("Estudiante eliminado de la nómina.");
  };

  const handleBulkAddStudents = (
    courseId: string,
    parsed: Array<{ apellidoPaterno: string; apellidoMaterno: string; nombres: string }>
  ) => {
    const res = bulkAddStudentsToGradebook(getGradebook(dataRef.current), courseId, parsed);
    setData((prev) => ({ ...prev, gradebook: res.gradebook }));
    showNotice(
      `Importados ${res.addedCount} estudiantes${
        res.skippedCount > 0 ? ` (${res.skippedCount} duplicados omitidos)` : ""
      }.`
    );
  };

  const handleSetStudentDivision = (
    courseId: string,
    subjectId: string,
    studentId: string,
    division: 0 | 1 | null
  ) => {
    setData((prev) => ({
      ...prev,
      gradebook: setStudentDivision(
        getGradebook(prev),
        courseId,
        subjectId,
        studentId,
        division
      ),
    }));
  };

  const handleSplitCourseEvenly = (courseId: string, subjectId: string) => {
    setData((prev) => ({
      ...prev,
      gradebook: splitCourseStudentsEvenly(getGradebook(prev), courseId, subjectId),
    }));
    showNotice("Curso dividido mitad y mitad entre las dos divisiones.");
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6">
        <div
          role="status"
          aria-live="polite"
          className="text-sm font-medium text-[#6B7280]"
        >
          Iniciando Intranet Liceo Guacolda...
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginView
        authStatus={authStatus}
        statusError={authStatusError}
        onAuthenticated={handleAuthenticated}
        onRetryStatus={() => void loadAuthStatus()}
      />
    );
  }

  if (!remoteDataReady && currentUser.role !== "administrador") {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6">
        <div
          role="status"
          aria-live="polite"
          className="text-sm font-medium text-[#6B7280]"
        >
          Cargando tus cursos y horarios...
        </div>
      </div>
    );
  }

  const isRealAdmin = currentUser.role === "administrador";
  const canViewSupport =
    effectiveView.mode === "administrador" ||
    effectiveView.mode === "coordinador_convivencia" ||
    effectiveView.mode === "profesor_jefe";
  const canViewGrades =
    effectiveView.mode === "administrador" ||
    effectiveView.mode === "profesor_jefe" ||
    effectiveView.mode === "docente";
  const canViewStats =
    effectiveView.mode !== "docente" && effectiveView.mode !== "inspector_piso";

  return (
    <AppShell
      currentUser={currentUser}
      dbMode={dbMode}
      tursoConfigured={tursoConfigured}
      syncStatus={syncStatus}
      violationCount={hardViolations.length}
      lastSavedAt={lastSyncedAt || lastSavedAt}
      notice={notice}
      liveNotification={liveNotification}
      onDismissLiveNotification={dismissLiveNotification}
      onMarkLiveNotificationRead={handleMarkLiveNotificationRead}
      activeView={effectiveView}
      activeTeacherName={activeTeacherName}
      notifications={userNotifications}
      calendarEvents={academicCalendar.events}
      personalNotes={personalNotes}
      todayIso={attendanceTodayIso}
      onNotificationsChanged={setUserNotifications}
      onNotify={showNotice}
      onResetView={() =>
        handleChangeView({ mode: "administrador", activeTeacherId: null })
      }
      onLogout={() => void handleLogout()}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes location={location}>
              <Route
                path="/"
                element={
                  <OverviewView
                    data={data}
                    currentUser={currentUser}
                    activeView={effectiveView}
                    lastSavedAt={lastSyncedAt || lastSavedAt}
                    tursoConfigured={tursoConfigured}
                    attendanceRecords={attendanceRecords}
                    supportActions={supportActions}
                    personalNotes={personalNotes}
                    calendarSettings={academicCalendar.settings}
                    calendarEvents={academicCalendar.events}
                    todayIso={attendanceTodayIso}
                    onPersonalNotesChanged={setPersonalNotes}
                    onToggleReminderStatus={handleToggleReminderStatus}
                    onNotify={showNotice}
                  />
                }
              />
              <Route
                path="/horarios"
                element={
                  <TimetableView
                    data={data}
                    violations={allViolations}
                    activeView={effectiveView}
                    assignedCourseIds={
                      currentUser.role === "administrador"
                        ? null
                        : currentUser.assignedCourseIds
                    }
                    onSaveEntry={handleSaveEntry}
                    onDeleteEntry={handleDeleteEntry}
                    onAutoGenerate={handleAutoGenerate}
                    isGenerating={isGeneratingSchedule}
                    onApplyMissingHourFix={handleApplyMissingHourFix}
                    onUpdateSchedulingRules={handleUpdateSchedulingRules}
                    onCreateBackup={handleCreateScheduleBackup}
                    onRestoreBackup={handleRestoreScheduleBackup}
                    onDeleteBackup={handleDeleteScheduleBackup}
                    onClearCourse={handleClearCourse}
                  />
                }
              />
              <Route
                path="/asistencia"
                element={
                  <AttendanceView
                    data={data}
                    currentUser={currentUser}
                    activeView={effectiveView}
                    attendanceRecords={attendanceRecords}
                    todayIso={attendanceTodayIso}
                    onRecordsChanged={setAttendanceRecords}
                    onNotify={showNotice}
                  />
                }
              />
              <Route
                path="/seguimiento"
                element={
                  canViewSupport ? (
                    <SupportHistoryView
                      data={data}
                      currentUser={currentUser}
                      activeView={effectiveView}
                      attendanceRecords={attendanceRecords}
                      supportActions={supportActions}
                      todayIso={attendanceTodayIso}
                      onActionsChanged={setSupportActions}
                      onNotify={showNotice}
                    />
                  ) : (
                    <Navigate to="/" replace />
                  )
                }
              />
              <Route
                path="/notas"
                element={
                  canViewGrades ? (
                    <GradesView
                      data={data}
                      activeView={effectiveView}
                      attendanceRecords={attendanceRecords}
                      todayIso={attendanceTodayIso}
                      onSetGrade={handleSetGrade}
                      onAddColumn={handleAddGradeColumn}
                      onRemoveLastEmptyColumn={handleRemoveLastEmptyColumn}
                      onToggleColumnLock={handleToggleColumnLock}
                      onMoveCourseSubject={handleMoveCourseSubject}
                      onResetCourseSubjectOrder={handleResetCourseSubjectOrder}
                      onSaveStudent={handleSaveStudent}
                      onDeleteStudent={handleDeleteStudent}
                      onBulkAddStudents={handleBulkAddStudents}
                      onSetStudentDivision={handleSetStudentDivision}
                      onSplitCourseEvenly={handleSplitCourseEvenly}
                    />
                  ) : (
                    <Navigate to="/asistencia" replace />
                  )
                }
              />
              <Route
                path="/estadisticas"
                element={
                  canViewStats ? (
                    <StatisticsView
                      data={data}
                      activeView={effectiveView}
                      attendanceRecords={attendanceRecords}
                      todayIso={attendanceTodayIso}
                    />
                  ) : (
                    <Navigate to="/" replace />
                  )
                }
              />
              <Route
                path="/calendario"
                element={
                  <AcademicCalendarView
                    settings={academicCalendar.settings}
                    events={academicCalendar.events}
                    canEdit={isRealAdmin && effectiveView.mode === "administrador"}
                    todayIso={attendanceTodayIso}
                    onCalendarChanged={setAcademicCalendar}
                    onNotify={showNotice}
                  />
                }
              />
              <Route
                path="/notificaciones"
                element={
                  isRealAdmin ? (
                    <AdminNotificationsView onNotify={showNotice} />
                  ) : (
                    <Navigate to="/" replace />
                  )
                }
              />
              <Route
                path="/configuracion"
                element={
                  isRealAdmin ? (
                    <SettingsView
                      data={data}
                      currentUser={currentUser}
                      dbMode={dbMode}
                      tursoConfigured={tursoConfigured}
                      syncStatus={syncStatus}
                      syncMessage={syncMessage}
                      lastSyncedAt={lastSyncedAt}
                      onSyncNow={handleSyncNow}
                      onReloadRemote={handleReloadRemote}
                      activeView={effectiveView}
                      onChangeView={handleChangeView}
                      onSaveTeacher={handleSaveTeacher}
                      onBulkDeleted={handleAdminBulkDeleted}
                    />
                  ) : (
                    <Navigate to="/" replace />
                  )
                }
              />
              <Route
                path="/profesores"
                element={
                  isRealAdmin ? (
                    <TeachersView
                      data={data}
                      onSaveTeacher={handleSaveTeacher}
                      onDeleteTeacher={handleDeleteTeacher}
                    />
                  ) : (
                    <Navigate to="/" replace />
                  )
                }
              />
              <Route
                path="/asignaturas"
                element={
                  isRealAdmin ? (
                    <SubjectsView
                      data={data}
                      onAddSubject={handleAddSubject}
                      onUpdateSubject={handleUpdateSubject}
                      onDeleteSubject={handleDeleteSubject}
                      onUpdateRequirement={handleUpdateRequirement}
                      onRemoveRequirement={handleRemoveRequirement}
                      onAddCourse={handleAddCourse}
                      onUpdateCourse={handleUpdateCourse}
                      onDeleteCourse={handleDeleteCourse}
                    />
                  ) : (
                    <Navigate to="/" replace />
                  )
                }
              />
              <Route
                path="/jornada"
                element={
                  isRealAdmin ? (
                    <BellScheduleView
                      data={data}
                      onUpdateBlocks={handleUpdateBlocks}
                    />
                  ) : (
                    <Navigate to="/" replace />
                  )
                }
              />
              <Route
                path="/reportes"
                element={
                  isRealAdmin ? (
                    <AuditReportsView
                      data={data}
                      violations={allViolations}
                      lastSavedAt={lastSyncedAt || lastSavedAt}
                      snapshots={snapshots}
                      onCreateSnapshot={handleCreateLocalSnapshot}
                      onRestoreSnapshot={handleRestoreLocalSnapshot}
                      onDeleteSnapshot={handleDeleteLocalSnapshot}
                      onImportJson={handleImportJsonBackup}
                      onResetDemoData={handleResetDemoData}
                    />
                  ) : (
                    <Navigate to="/" replace />
                  )
                }
              />
              <Route path="/privacidad" element={<PrivacyPolicyView />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </motion.div>
      </AnimatePresence>
    </AppShell>
  );
}
