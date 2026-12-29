export type DayOfWeek = "lunes" | "martes" | "miercoles" | "jueves" | "viernes";

export const DAYS_OF_WEEK: { id: DayOfWeek; label: string; short: string }[] = [
  { id: "lunes", label: "Lunes", short: "Lun" },
  { id: "martes", label: "Martes", short: "Mar" },
  { id: "miercoles", label: "Miércoles", short: "Mié" },
  { id: "jueves", label: "Jueves", short: "Jue" },
  { id: "viernes", label: "Viernes", short: "Vie" },
];

export type BlockKind = "class" | "break" | "lunch";

export interface DayBlockSchedule {
  startTime: string;
  endTime: string;
  enabled?: boolean;
  order?: number;
}

export interface TimeBlock {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  kind: BlockKind;
  pedagogicalHours: number;
  order: number;
  daySchedules?: Partial<Record<DayOfWeek, DayBlockSchedule>>;
}

export type SpecialtyType =
  | "plan_general"
  | "gastronomia_cocina"
  | "atencion_enfermeria"
  | "administracion_rrhh"
  | "atencion_parvulos";

export type TpSpecialtyType = Exclude<SpecialtyType, "plan_general">;

export const TP_SPECIALTIES: TpSpecialtyType[] = [
  "gastronomia_cocina",
  "atencion_enfermeria",
  "administracion_rrhh",
  "atencion_parvulos",
];

export const SPECIALTY_WORKSHOP_LABELS: Record<TpSpecialtyType, string> = {
  gastronomia_cocina: "Taller Gastronomía",
  atencion_enfermeria: "Sala Simulación Enfermería",
  administracion_rrhh: "Laboratorio Administración",
  atencion_parvulos: "Sala Taller Párvulos",
};

export const SPECIALTY_LABELS: Record<SpecialtyType, string> = {
  plan_general: "Plan General",
  gastronomia_cocina: "Gastronomía mención Cocina",
  atencion_enfermeria: "Atención de Enfermería mención Enfermería",
  administracion_rrhh: "Administración mención Recursos Humanos",
  atencion_parvulos: "Atención de Párvulos",
};

export function getAllowedSpecialtiesForGrade(
  grade: 1 | 2 | 3 | 4
): SpecialtyType[] {
  if (grade <= 2) return ["plan_general"];
  if (grade === 3)
    return ["gastronomia_cocina", "atencion_enfermeria", "atencion_parvulos"];
  return [
    "gastronomia_cocina",
    "atencion_enfermeria",
    "administracion_rrhh",
    "atencion_parvulos",
  ];
}

export type SubjectPlanType =
  | "plan_general"
  | "gastronomia_cocina"
  | "atencion_enfermeria"
  | "administracion_rrhh"
  | "atencion_parvulos"
  | "jefatura";

export const SUBJECT_PLAN_LABELS: Record<SubjectPlanType, string> = {
  plan_general: "Plan General",
  gastronomia_cocina: "Plan Diferenciado · Gastronomía",
  atencion_enfermeria: "Plan Diferenciado · Enfermería",
  administracion_rrhh: "Plan Diferenciado · Administración RR.HH.",
  atencion_parvulos: "Plan Diferenciado · Atención de Párvulos",
  jefatura: "Jefatura y Orientación",
};

export const SUBJECT_PLAN_SHORT_LABELS: Record<SubjectPlanType, string> = {
  plan_general: "Plan General",
  gastronomia_cocina: "Gastronomía",
  atencion_enfermeria: "Enfermería",
  administracion_rrhh: "Administración RR.HH.",
  atencion_parvulos: "Atención de Párvulos",
  jefatura: "Jefatura",
};

export const ASSIGNABLE_SUBJECT_PLANS: SubjectPlanType[] = [
  "plan_general",
  "gastronomia_cocina",
  "atencion_enfermeria",
  "administracion_rrhh",
  "atencion_parvulos",
];

export type JefaturaKind = "consejo_curso" | "orientacion";

export type SpecialtyContinuousVariant =
  | "continuous_only"
  | "morning_only"
  | "monday_morning_only"
  | "continuous_break_split"
  | "same_day_flexible";

export interface Subject {
  id: string;
  code: string;
  name: string;
  planTypes: SubjectPlanType[];
  jefaturaKind?: JefaturaKind;
  accentColor: string;
  supportRecommended?: boolean;
  curriculumRef?: string;
  usesSpecialtyWorkshop?: boolean;
  consecutiveHours?: boolean;
  preferAfternoon?: boolean;
  allHoursContinuous?: boolean;
  continuousVariant?: SpecialtyContinuousVariant;
  continuousSplitBeforeHours?: number;
  continuousSplitAfterHours?: number;
  isDualDivision?: boolean;
  divisionLabels?: [string, string];
}

export const DEFAULT_DUAL_DIVISION_LABELS: [string, string] = [
  "Artes Visuales",
  "Música",
];

export function isDualDivisionSubject(
  subject: Pick<Subject, "id" | "code" | "isDualDivision"> | undefined
): boolean {
  if (!subject) return false;
  if (typeof subject.isDualDivision === "boolean") {
    return subject.isDualDivision;
  }
  return subject.code?.trim().toUpperCase() === "ART" || subject.id === "sub-art";
}

export function getSubjectDivisionLabels(
  subject: Pick<Subject, "divisionLabels"> | undefined
): [string, string] {
  if (
    subject?.divisionLabels &&
    subject.divisionLabels.length === 2 &&
    subject.divisionLabels[0]?.trim() &&
    subject.divisionLabels[1]?.trim()
  ) {
    return [subject.divisionLabels[0].trim(), subject.divisionLabels[1].trim()];
  }
  return DEFAULT_DUAL_DIVISION_LABELS;
}

/**
 * Returns the configured division(s) a teacher imparts for a dual-division subject (e.g., Artes).
 * 0 = first division (Artes Visuales), 1 = second division (Música), "both" = both divisions.
 */
export function getTeacherSubjectDivision(
  teacher: Pick<Teacher, "subjectDivisions"> | undefined,
  subjectId: string
): 0 | 1 | "both" | undefined {
  const val = teacher?.subjectDivisions?.[subjectId];
  return val === 0 || val === 1 || val === "both" ? val : undefined;
}

export function getSubjectPlans(
  subject: Pick<Subject, "planTypes"> & { planType?: SubjectPlanType }
): SubjectPlanType[] {
  if (Array.isArray(subject.planTypes) && subject.planTypes.length > 0) {
    return subject.planTypes;
  }
  if (subject.planType) {
    return [subject.planType];
  }
  return ["plan_general"];
}

export function isSpecialtySubject(
  subject: Pick<Subject, "planTypes"> | undefined
): boolean {
  if (!subject) return false;
  const plans = getSubjectPlans(subject);
  return plans.some((p) => (TP_SPECIALTIES as string[]).includes(p));
}

export function subjectMatchesPlan(
  subject: Subject | undefined,
  plan: SubjectPlanType
): boolean {
  if (!subject) return false;
  return getSubjectPlans(subject).includes(plan);
}

export function formatSubjectPlans(subject: Subject): string {
  const plans = getSubjectPlans(subject);
  if (plans.length === 1) {
    return SUBJECT_PLAN_LABELS[plans[0]];
  }
  return plans.map((p) => SUBJECT_PLAN_SHORT_LABELS[p]).join(" · ");
}

export interface Course {
  id: string;
  name: string;
  grade: 1 | 2 | 3 | 4;
  section: string;
  specialty: SpecialtyType;
  room: string;
}

export type TeacherRole = "asignatura" | "diferencial";

export type SystemRole =
  | "docente"
  | "profesor_jefe"
  | "inspector_piso"
  | "inspector_general"
  | "coordinador_convivencia"
  | "administrador";

export const SYSTEM_ROLE_LABELS: Record<SystemRole, string> = {
  docente: "Docente",
  profesor_jefe: "Profesor Jefe",
  inspector_piso: "Inspector de Piso",
  inspector_general: "Inspector General",
  coordinador_convivencia: "Coord. Convivencia Educativa",
  administrador: "Administrador",
};

export type HoursRoundingPriority = "pedagogical" | "non_teaching";

export interface Teacher {
  id: string;
  name: string;
  email: string;
  role: TeacherRole;
  systemRole?: SystemRole;
  subjectIds: string[];
  subjectDivisions?: Record<string, 0 | 1 | "both">;
  courseIds: string[];
  homeroomCourseId: string | null;
  chronologicalHours?: number;
  lectivasHours?: number;
  piePedagogicalHours?: number;
  hoursRoundingPriority?: HoursRoundingPriority;
  maxWeeklyBlocks: number;
  availability: Record<DayOfWeek, string[]>;
  notes?: string;
}

export type SemesterNumber = 1 | 2;

export type GradePeriod = "s1" | "s2" | "anual";

export interface Student {
  id: string;
  courseId: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  nombres: string;
}

export interface GradeColumnConfig {
  count: number;
  lockedIndices: number[];
}

export interface CourseSubjectGradesConfig {
  courseId: string;
  subjectId: string;
  semesters: Record<SemesterNumber, GradeColumnConfig>;
}

export interface GradeRecord {
  studentId: string;
  courseId: string;
  subjectId: string;
  semester: SemesterNumber;
  slotIndex: number;
  value: number | null;
}

export interface GradebookData {
  students: Student[];
  columns: CourseSubjectGradesConfig[];
  grades: GradeRecord[];
  subjectOrderByCourse: Record<string, string[]>;
  subjectDivisions?: Record<string, Record<string, 0 | 1>>;
}

export type AttendanceStatus = "P" | "A";

export interface DailyAttendanceRecord {
  courseId: string;
  studentId: string;
  dateIso: string; // YYYY-MM-DD
  status: AttendanceStatus;
  recordedByUserId: string;
  recordedByName: string;
  updatedAt: string;
}

export type SupportActionType =
  | "entrevista_estudiante"
  | "entrevista_apoderado"
  | "entrevista_ambos"
  | "seguimiento_asistencia"
  | "seguimiento_academico"
  | "derivacion"
  | "otro";

export const SUPPORT_ACTION_TYPE_LABELS: Record<SupportActionType, string> = {
  entrevista_estudiante: "Entrevista Estudiante",
  entrevista_apoderado: "Entrevista Apoderado",
  entrevista_ambos: "Entrevista Estudiante y Apoderado",
  seguimiento_asistencia: "Seguimiento de Asistencia",
  seguimiento_academico: "Seguimiento Académico",
  derivacion: "Derivación",
  otro: "Otra acción",
};

export type SupportActionStatus = "pendiente" | "realizada";

export type SupportTriggerReason =
  | "riesgo_repitencia"
  | "inasistencia_alta"
  | "ambos"
  | "preventivo";

export const SUPPORT_TRIGGER_LABELS: Record<SupportTriggerReason, string> = {
  riesgo_repitencia: "Riesgo de repitencia",
  inasistencia_alta: "Asistencia bajo 85%",
  ambos: "Repitencia y bajo 85%",
  preventivo: "Acompañamiento preventivo",
};

export interface IndividualSupportAction {
  id: string;
  studentId: string;
  courseId: string;
  authorUserId: string;
  authorName: string;
  authorRole: SystemRole;
  actionType: SupportActionType;
  summary: string;
  triggerReason: SupportTriggerReason;
  scheduledDate: string; // YYYY-MM-DD
  status: SupportActionStatus;
  createdAt: string;
  updatedAt: string;
}

export type PersonalNoteColor =
  | "ivory"
  | "amber"
  | "sky"
  | "sage"
  | "lavender"
  | "crimson";

export interface PersonalNote {
  id: string;
  userId: string;
  title: string;
  content: string;
  color: PersonalNoteColor;
  dueDate: string | null;
  completed: boolean;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AcademicCalendarEventKind =
  | "sin_clases"
  | "cambio_actividades"
  | "hito"
  | "reunion";

export const ACADEMIC_EVENT_KIND_LABELS: Record<AcademicCalendarEventKind, string> = {
  sin_clases: "Sin clases / Feriado",
  cambio_actividades: "Cambio de actividades",
  hito: "Hito académico",
  reunion: "Reunión / Consejo",
};

export interface AcademicCalendarSettings {
  academicYear: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface AcademicCalendarEvent {
  id: string;
  academicYear: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  kind: AcademicCalendarEventKind;
  title: string;
  description: string;
  notifyAll: boolean;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export type NotificationCategory =
  | "evaluaciones"
  | "cambio_actividades"
  | "reunion"
  | "calendario"
  | "general";

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  evaluaciones: "Evaluaciones y notas",
  cambio_actividades: "Cambio de actividades",
  reunion: "Reunión / Consejo",
  calendario: "Calendario escolar",
  general: "Aviso institucional",
};

export type NotificationAudienceType = "all" | "roles" | "users";

export interface InstitutionalNotification {
  id: string;
  title: string;
  body: string;
  category: NotificationCategory;
  templateKey: string | null;
  audienceType: NotificationAudienceType;
  targetRoles: SystemRole[] | null;
  targetUserIds: string[] | null;
  scheduledFor: string;
  dispatched: boolean;
  dispatchedAt: string | null;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  isRead?: boolean;
  readAt?: string | null;
}

export interface ViewSimulationState {
  mode: SystemRole;
  activeTeacherId: string | null;
}

export interface CourseSubjectRequirement {
  courseId: string;
  subjectId: string;
  weeklyHours: number;
  preferredTeacherId?: string;
  secondaryTeacherId?: string;
  supportTeacherId?: string;
  room?: string;
  secondaryRoom?: string;
}

export interface ScheduleEntry {
  id: string;
  courseId: string;
  day: DayOfWeek;
  blockId: string;
  subjectId: string;
  teacherId: string;
  secondaryTeacherId?: string | null;
  supportTeacherId?: string | null;
  room?: string;
  secondaryRoom?: string;
}

export type ViolationCode =
  | "BLOCK_DISABLED_ON_DAY"
  | "TEACHER_UNAVAILABLE"
  | "TEACHER_CLASH"
  | "TEACHER_NOT_ASSIGNED_TO_COURSE"
  | "SECONDARY_TEACHER_UNAVAILABLE"
  | "SECONDARY_TEACHER_CLASH"
  | "SECONDARY_TEACHER_NOT_ASSIGNED_TO_COURSE"
  | "DUAL_DIVISION_SAME_TEACHER"
  | "DUAL_DIVISION_SAME_ROOM"
  | "SUPPORT_TEACHER_ROLE"
  | "SUPPORT_TEACHER_UNAVAILABLE"
  | "SUPPORT_TEACHER_CLASH"
  | "SUPPORT_TEACHER_NOT_ASSIGNED_TO_COURSE"
  | "SAME_SUBJECT_SAME_DAY"
  | "CONSECUTIVE_HOURS_SPLIT"
  | "SPECIALTY_TIME_WINDOW"
  | "WORKSHOP_CLASH"
  | "GASTRONOMIA_WORKSHOP_SAME_DAY"
  | "WORKSHOP_AFTERNOON_REQUIRED"
  | "HOMEROOM_CONSEJO_CONFLICT"
  | "WRONG_JEFATURA_GRADE"
  | "TEACHER_OVER_CAPACITY";

export interface RuleViolation {
  code: ViolationCode;
  severity: "error" | "warning";
  message: string;
  entryId?: string;
  courseId?: string;
  day?: DayOfWeek;
  blockId?: string;
  teacherId?: string;
}

export type JefaturaPairMode =
  | "adjacent_or_separate_days"
  | "separate_days_only"
  | "adjacent_same_day_only"
  | "flexible";

export type SchedulingRuleKey =
  | "teacherAvailability"
  | "teacherCourseAssignment"
  | "sameSubjectSameDay"
  | "consecutiveHours"
  | "specialtyContinuousRules"
  | "homeroomDaySeparation"
  | "jefaturaPairRule"
  | "specialtyWorkshopExclusivity"
  | "gastronomiaSameDaySeparation"
  | "dualDivisionDistinct"
  | "pieSupportConstraints"
  | "teacherCapacityWarning";

export interface SchedulingRulesConfig {
  enforceTeacherAvailability: boolean;
  enforceTeacherCourseAssignment: boolean;
  enforceSameSubjectSameDay: boolean;
  maxSameSubjectHoursPerDay: number;
  preventRecessSplit: boolean;
  enforceConsecutiveHours: boolean;
  enforceSpecialtyContinuousRules: boolean;
  enforceSpecialtyTimeWindows: boolean;
  enforceInnovacionBreakSplitPattern: boolean;
  enforceHomeroomDaySeparation: boolean;
  allowHomeroomMorningRegularAfternoonJefatura: boolean;
  allowHomeroomSameDayWhenMultiSubjectTP: boolean;
  jefaturaPairMode: JefaturaPairMode;
  enforceWorkshopExclusivity: boolean;
  enforceGastronomiaSameDaySeparation: boolean;
  enforceDualDivisionDistinct: boolean;
  enforcePieSupportConstraints: boolean;
  warnTeacherOverCapacity: boolean;
}

export type ScheduleBackupKind = "manual" | "auto";

export interface ScheduleBackupSummary {
  entriesCount: number;
  assignedPedagogicalHours: number;
  requiredPedagogicalHours: number;
  coursesWithEntries: number;
  conflictCount: number;
}

export interface ScheduleBackup {
  id: string;
  label: string;
  createdAt: string;
  kind: ScheduleBackupKind;
  createdBy?: string;
  entries: ScheduleEntry[];
  schedulingRules?: SchedulingRulesConfig;
  summary: ScheduleBackupSummary;
}

export interface SchoolData {
  institutionName: string;
  commune: string;
  academicYear: number;
  blocks: TimeBlock[];
  courses: Course[];
  subjects: Subject[];
  teachers: Teacher[];
  requirements: CourseSubjectRequirement[];
  entries: ScheduleEntry[];
  gradebook?: GradebookData;
  schedulingRules?: SchedulingRulesConfig;
  scheduleBackups?: ScheduleBackup[];
}

export interface NoulAnswer {
  type: "noul";
  noul: number;
  confidence: number;
}

export interface ChoiceAnswer {
  type: "choice";
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
}

export interface ScoreAnswer {
  type: "score";
  score: number;
  legend: Record<string, string>;
  probabilities: Record<string, number>;
  confidence: number;
}

export type DecisionAnswer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

export interface ScheduleDecisionEvaluation {
  answers: Record<string, DecisionAnswer>;
  rubrics: Record<string, string[]>;
  evaluatedAt: string;
}
