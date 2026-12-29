import { useMemo } from "react";
import {
  Course,
  DAYS_OF_WEEK,
  DayOfWeek,
  ScheduleEntry,
  SchoolData,
  Subject,
  Teacher,
  TimeBlock,
  getSubjectDivisionLabels,
  isDualDivisionSubject,
} from "../types/schedule";
import { getDayTimeSpan, isTeacherAvailable } from "../utils/schedulerRules";
import {
  computeDayTimelineLayout,
  computeTimelineBounds,
  formatMinuteAsClock,
} from "../utils/timelineLayout";

interface BaseProps {
  data: SchoolData;
  visibleDays?: Array<{ id: DayOfWeek; label: string; short: string }>;
  pxPerMinute?: number;
}

interface ScheduleModeProps extends BaseProps {
  mode: "schedule";
  teacher: Teacher;
  entryMap: Map<string, ScheduleEntry>;
  courseMap: Map<string, Course>;
  subjectMap: Map<string, Subject>;
  onSelectClassBlock?: (day: DayOfWeek, block: TimeBlock) => void;
  interactive?: boolean;
}

interface CourseModeProps extends BaseProps {
  mode: "course";
  course: Course;
  entryMap: Map<string, ScheduleEntry>;
  subjectMap: Map<string, Subject>;
  teacherMap: Map<string, Teacher>;
  violationEntryIds?: Set<string>;
  onSelectClassBlock?: (day: DayOfWeek, block: TimeBlock) => void;
  interactive?: boolean;
}

interface AvailabilityModeProps extends BaseProps {
  mode: "availability";
  teacher: Teacher;
  onToggleBlock: (day: DayOfWeek, blockId: string) => void;
  onSetDayAvailability?: (
    day: DayOfWeek,
    preset: "all" | "morning" | "afternoon" | "none"
  ) => void;
}

export type TeacherHourlyTimelineProps =
  | ScheduleModeProps
  | CourseModeProps
  | AvailabilityModeProps;

export function TeacherHourlyTimeline(props: TeacherHourlyTimelineProps) {
  const { data, mode } = props;
  const visibleDays = props.visibleDays ?? DAYS_OF_WEEK;
  const pxPerMinute =
    props.pxPerMinute ?? (mode === "availability" ? 1.45 : mode === "course" ? 1.85 : 1.75);

  const visibleDayIds = useMemo(
    () => visibleDays.map((d) => d.id),
    [visibleDays]
  );

  const bounds = useMemo(
    () => computeTimelineBounds(data.blocks, visibleDayIds),
    [data.blocks, visibleDayIds]
  );

  const totalHeightPx = Math.max(240, bounds.totalMinutes * pxPerMinute);

  const halfHourMarks = useMemo(() => {
    const marks: number[] = [];
    const firstHalf = Math.ceil(bounds.startMinute / 30) * 30;
    for (let m = firstHalf; m <= bounds.endMinute; m += 30) {
      if (m % 60 !== 0) marks.push(m);
    }
    return marks;
  }, [bounds]);

  const dayLayouts = useMemo(
    () =>
      visibleDays.map((d) => ({
        dayInfo: d,
        span: getDayTimeSpan(data.blocks, d.id),
        layout: computeDayTimelineLayout(data.blocks, d.id, bounds, pxPerMinute),
      })),
    [visibleDays, data.blocks, bounds, pxPerMinute]
  );

  const isSingleDay = visibleDays.length === 1;
  const minGridWidthClass = isSingleDay
    ? "min-w-full"
    : mode === "availability"
      ? "min-w-[820px]"
      : "min-w-[840px]";

  const baseBlockMap = useMemo(
    () => new Map(data.blocks.map((b) => [b.id, b])),
    [data.blocks]
  );

  return (
    <div className="overflow-x-auto touch-scroll-x rounded-2xl border border-black/8 bg-white">
      <div className={minGridWidthClass}>
        {/* Header Row with Day Name & Real Daily Time Span */}
        <div
          className="grid border-b border-black/8 bg-[#FAFAFB]"
          style={{
            gridTemplateColumns: `64px repeat(${visibleDays.length}, minmax(0, 1fr))`,
          }}
        >
          <div className="sticky left-0 z-20 bg-[#FAFAFB] border-r border-black/6 px-2 py-2.5 flex items-end justify-end">
            <span className="font-mono text-[10px] font-semibold text-[#9CA3AF]">
              Hora
            </span>
          </div>

          {dayLayouts.map(({ dayInfo, span }) => (
            <div
              key={dayInfo.id}
              className="px-2.5 py-2.5 border-l border-dashed border-black/8 text-center space-y-1 min-w-0"
            >
              <div>
                <p className="text-xs sm:text-sm font-bold text-[#111318] leading-tight">
                  {dayInfo.label}
                </p>
                <p className="font-mono text-[10px] font-medium text-[#6B7280] tabular-nums mt-0.5">
                  {span
                    ? `${span.startTime} – ${span.endTime}`
                    : "Sin jornada"}
                </p>
              </div>

              {mode === "availability" && props.onSetDayAvailability && (
                <div className="inline-flex flex-wrap items-center justify-center gap-1 pt-0.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() =>
                      props.onSetDayAvailability!(dayInfo.id, "all")
                    }
                    className="px-1.5 py-0.5 rounded font-semibold text-[#0E4D64] hover:bg-[#EDF5F7]"
                  >
                    Todo
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      props.onSetDayAvailability!(dayInfo.id, "morning")
                    }
                    className="px-1.5 py-0.5 rounded font-medium text-[#4B5563] hover:bg-black/5"
                  >
                    Mañ.
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      props.onSetDayAvailability!(dayInfo.id, "afternoon")
                    }
                    className="px-1.5 py-0.5 rounded font-medium text-[#4B5563] hover:bg-black/5"
                  >
                    Tarde
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      props.onSetDayAvailability!(dayInfo.id, "none")
                    }
                    className="px-1.5 py-0.5 rounded font-medium text-[#9CA3AF] hover:text-red-700 hover:bg-red-50"
                  >
                    Ning.
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Time-Proportional Timeline Body */}
        <div
          className="grid relative"
          style={{
            gridTemplateColumns: `64px repeat(${visibleDays.length}, minmax(0, 1fr))`,
            height: `${totalHeightPx}px`,
          }}
        >
          {/* Sticky Left Clock Axis */}
          <div className="sticky left-0 z-20 bg-white border-r border-black/8 select-none">
            {bounds.hourMarks.map((minute) => {
              const top = (minute - bounds.startMinute) * pxPerMinute;
              const isBottomEdge = minute >= bounds.endMinute - 4;
              return (
                <div
                  key={`hour-${minute}`}
                  className="absolute right-2 flex items-center"
                  style={{
                    top: `${top}px`,
                    transform: isBottomEdge
                      ? "translateY(-100%)"
                      : top <= 4
                        ? "translateY(2px)"
                        : "translateY(-50%)",
                  }}
                >
                  <span className="font-mono text-[11px] font-semibold text-[#6B7280] tabular-nums bg-white px-0.5">
                    {formatMinuteAsClock(minute)}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Day Columns */}
          {dayLayouts.map(({ dayInfo, layout }) => (
            <div
              key={`col-${dayInfo.id}`}
              className="relative border-l border-dashed border-black/8 min-w-0"
            >
              {/* Shared Full-Hour Gridlines */}
              {bounds.hourMarks.map((minute) => {
                const top = (minute - bounds.startMinute) * pxPerMinute;
                return (
                  <div
                    key={`line-h-${dayInfo.id}-${minute}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 border-t border-black/[0.08]"
                    style={{ top: `${top}px` }}
                  />
                );
              })}

              {/* Subtle Half-Hour Gridlines */}
              {halfHourMarks.map((minute) => {
                const top = (minute - bounds.startMinute) * pxPerMinute;
                return (
                  <div
                    key={`line-hh-${dayInfo.id}-${minute}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 border-t border-dashed border-black/[0.04]"
                    style={{ top: `${top}px` }}
                  />
                );
              })}

              {/* Empty Day Fallback */}
              {layout.segments.length === 0 && (
                <div className="absolute inset-2 rounded-2xl bg-diagonal-hatch border border-dashed border-black/10 flex items-center justify-center p-3 text-center">
                  <span className="text-[11px] font-medium text-[#9CA3AF]">
                    Sin jornada configurada
                  </span>
                </div>
              )}

              {/* Leading Inactive Span (e.g., Monday before 09:55) */}
              {layout.leadingGap && layout.leadingGap.heightPx >= 18 && (
                <div
                  aria-label={`${dayInfo.label}: sin clases entre ${formatMinuteAsClock(
                    layout.leadingGap.startMinute
                  )} y ${formatMinuteAsClock(layout.leadingGap.endMinute)}`}
                  className="absolute inset-x-1 rounded-xl bg-slate-50/90 border border-dashed border-slate-200 flex flex-col items-center justify-center px-2 text-center overflow-hidden"
                  style={{
                    top: `${layout.leadingGap.topPx + 2}px`,
                    height: `${Math.max(14, layout.leadingGap.heightPx - 4)}px`,
                  }}
                >
                  <span className="text-[10px] font-semibold text-slate-500 leading-tight">
                    Sin jornada
                  </span>
                  {layout.leadingGap.heightPx >= 44 && (
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums mt-0.5">
                      {formatMinuteAsClock(layout.leadingGap.startMinute)}–
                      {formatMinuteAsClock(layout.leadingGap.endMinute)}
                    </span>
                  )}
                  {layout.leadingGap.heightPx >= 66 && (
                    <span className="text-[10px] font-medium text-slate-500 mt-1">
                      Inicio {formatMinuteAsClock(layout.leadingGap.endMinute)}
                    </span>
                  )}
                </div>
              )}

              {/* Trailing Inactive Span (e.g., Friday after 12:45) */}
              {layout.trailingGap && layout.trailingGap.heightPx >= 18 && (
                <div
                  aria-label={`${dayInfo.label}: jornada finalizada a las ${formatMinuteAsClock(
                    layout.trailingGap.startMinute
                  )}`}
                  className="absolute inset-x-1 rounded-xl bg-slate-50/80 border border-dashed border-slate-200/80 flex flex-col items-center justify-center px-2 text-center overflow-hidden"
                  style={{
                    top: `${layout.trailingGap.topPx + 2}px`,
                    height: `${Math.max(14, layout.trailingGap.heightPx - 4)}px`,
                  }}
                >
                  <span className="text-[10px] font-semibold text-slate-400 leading-tight">
                    Salida {formatMinuteAsClock(layout.trailingGap.startMinute)}
                  </span>
                  {layout.trailingGap.heightPx >= 46 && (
                    <span className="font-mono text-[10px] text-slate-400/90 tabular-nums mt-0.5">
                      {formatMinuteAsClock(layout.trailingGap.startMinute)}–
                      {formatMinuteAsClock(layout.trailingGap.endMinute)}
                    </span>
                  )}
                </div>
              )}

              {/* Positioned Blocks (Class, Break, Lunch) */}
              {layout.segments.map((seg) => {
                const { block, topPx, heightPx } = seg;
                const boxStyle = {
                  top: `${topPx + 1}px`,
                  height: `${Math.max(14, heightPx - 2)}px`,
                };

                // Break or Lunch Block
                if (block.kind !== "class") {
                  const isLunch = block.kind === "lunch";
                  const compact = heightPx < 30;
                  return (
                    <div
                      key={`${dayInfo.id}-${block.id}`}
                      style={boxStyle}
                      title={`${block.label} (${block.startTime} – ${block.endTime})`}
                      className={`absolute inset-x-1 rounded-lg border overflow-hidden flex items-center ${
                        isLunch
                          ? "flex-col justify-center px-2 text-center bg-amber-50/75 border-amber-200/70"
                          : compact
                            ? "justify-between gap-1 px-2 bg-diagonal-hatch border-black/[0.06]"
                            : "justify-between gap-1 px-2.5 bg-diagonal-hatch border-black/[0.06]"
                      }`}
                    >
                      <span
                        className={`truncate font-semibold ${
                          isLunch
                            ? "text-[11px] text-amber-900/75"
                            : compact
                              ? "text-[9px] leading-none text-[#6B7280]"
                              : "text-[10px] text-[#6B7280]"
                        }`}
                      >
                        {isLunch ? "Almuerzo" : block.label}
                      </span>
                      <span
                        className={`font-mono tabular-nums shrink-0 ${
                          isLunch
                            ? "text-[10px] text-amber-800/70 mt-0.5"
                            : compact
                              ? "text-[9px] leading-none text-[#9CA3AF]"
                              : "text-[10px] text-[#9CA3AF]"
                        }`}
                      >
                        {block.startTime}–{block.endTime}
                      </span>
                    </div>
                  );
                }

                // Class Block — Course Mode
                if (props.mode === "course") {
                  const entry = props.entryMap.get(`${dayInfo.id}|${block.id}`);
                  const subject = entry
                    ? props.subjectMap.get(entry.subjectId)
                    : undefined;
                  const primaryTeacher = entry
                    ? props.teacherMap.get(entry.teacherId)
                    : undefined;
                  const secondaryTeacher = entry?.secondaryTeacherId
                    ? props.teacherMap.get(entry.secondaryTeacherId)
                    : undefined;
                  const supportTeacher = entry?.supportTeacherId
                    ? props.teacherMap.get(entry.supportTeacherId)
                    : undefined;
                  const hasError = entry
                    ? Boolean(props.violationEntryIds?.has(entry.id))
                    : false;
                  const isDual = isDualDivisionSubject(subject);
                  const [div1Label, div2Label] = getSubjectDivisionLabels(subject);
                  const baseBlock = baseBlockMap.get(block.id) ?? block;
                  const canClick =
                    Boolean(props.interactive) &&
                    Boolean(props.onSelectClassBlock);

                  if (entry && subject) {
                    const cardContent = (
                      <>
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1.5 bottom-1.5 w-[3.5px] rounded-r-full"
                          style={{
                            backgroundColor: hasError
                              ? "#DC2626"
                              : subject.accentColor,
                          }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono text-[10px] text-[#6B7280] tabular-nums truncate">
                              {block.startTime}–{block.endTime}
                            </span>
                            <span className="font-mono text-[10px] font-bold text-[#525866] shrink-0">
                              {subject.code}
                            </span>
                          </div>
                          {isDual ? (
                            <div className="mt-0.5 space-y-0.5">
                              <div className="flex items-center justify-between gap-1 text-[10.5px] leading-tight">
                                <span className="font-bold text-[#111318] truncate">
                                  {div1Label}
                                </span>
                                {entry.room && (
                                  <span className="text-[9.5px] text-[#6B7280] truncate max-w-[44%]">
                                    {entry.room}
                                  </span>
                                )}
                              </div>
                              {heightPx >= 56 && primaryTeacher && (
                                <p className="text-[9.5px] text-[#4B5563] truncate leading-tight">
                                  {primaryTeacher.name}
                                </p>
                              )}
                              <div className="border-t border-dashed border-black/12 pt-0.5 flex items-center justify-between gap-1 text-[10.5px] leading-tight">
                                <span className="font-bold text-[#111318] truncate">
                                  {div2Label}
                                </span>
                                {entry.secondaryRoom && (
                                  <span className="text-[9.5px] text-[#6B7280] truncate max-w-[44%]">
                                    {entry.secondaryRoom}
                                  </span>
                                )}
                              </div>
                              {heightPx >= 68 && (
                                <p className="text-[9.5px] text-[#4B5563] truncate leading-tight">
                                  {secondaryTeacher?.name ?? "Sin 2° prof."}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="font-display text-[12px] sm:text-[13px] font-bold text-[#111318] leading-snug mt-0.5 line-clamp-2">
                              {subject.name}
                            </p>
                          )}
                        </div>
                        {!isDual && heightPx >= 58 && (
                          <div className="space-y-0.5 mt-0.5 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-medium text-[#4B5563] truncate">
                                {primaryTeacher?.name ?? entry.teacherId}
                              </span>
                              {entry.room && heightPx >= 70 && (
                                <span className="text-[9.5px] text-[#6B7280] truncate max-w-[42%]">
                                  {entry.room}
                                </span>
                              )}
                            </div>
                            {supportTeacher && heightPx >= 78 && (
                              <p className="text-[9.5px] font-semibold text-[#92400E] truncate">
                                PIE: {supportTeacher.name}
                              </p>
                            )}
                          </div>
                        )}
                      </>
                    );

                    const cardClasses = `absolute inset-x-1 rounded-xl overflow-hidden pl-3.5 pr-2 py-1.5 text-left flex flex-col justify-between transition-colors shadow-[0_1px_2px_rgba(0,0,0,0.03)] border ${
                      hasError
                        ? "bg-[#FDF2F2] border-[#FCA5A5]"
                        : isDual
                          ? "bg-[#FBF7F8] border-[#A5000E]/18"
                          : "bg-[#F7F8FA] border-black/[0.06]"
                    } ${canClick ? (hasError ? "hover:bg-[#FEECEC]" : "hover:bg-[#EFF1F5]") : ""}`;

                    if (canClick) {
                      return (
                        <button
                          key={`${dayInfo.id}-${block.id}`}
                          type="button"
                          style={boxStyle}
                          onClick={() =>
                            props.onSelectClassBlock?.(dayInfo.id, baseBlock)
                          }
                          aria-label={`Editar ${subject.name} el ${dayInfo.label} de ${block.startTime} a ${block.endTime}`}
                          className={cardClasses}
                        >
                          {cardContent}
                        </button>
                      );
                    }
                    return (
                      <div
                        key={`${dayInfo.id}-${block.id}`}
                        style={boxStyle}
                        className={cardClasses}
                      >
                        {cardContent}
                      </div>
                    );
                  }

                  // Empty slot in Course mode
                  if (canClick) {
                    return (
                      <button
                        key={`${dayInfo.id}-${block.id}`}
                        type="button"
                        style={boxStyle}
                        onClick={() =>
                          props.onSelectClassBlock?.(dayInfo.id, baseBlock)
                        }
                        aria-label={`Asignar clase el ${dayInfo.label} de ${block.startTime} a ${block.endTime}`}
                        className="absolute inset-x-1 rounded-xl border border-dashed border-black/10 hover:border-black/25 hover:bg-[#F7F8FA] px-2 py-1 flex flex-col items-center justify-center text-center text-[#9CA3AF] hover:text-[#4B5563] transition-colors overflow-hidden"
                      >
                        <span className="font-mono text-[10px] tabular-nums opacity-80">
                          {block.startTime}–{block.endTime}
                        </span>
                        <span className="text-[10.5px] font-medium mt-0.5">
                          + Asignar
                        </span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={`${dayInfo.id}-${block.id}`}
                      style={boxStyle}
                      className="absolute inset-x-1 rounded-xl border border-dashed border-black/[0.06] bg-[#FAFAFB] px-2 py-1 flex flex-col items-center justify-center text-center text-[#9CA3AF] overflow-hidden"
                    >
                      <span className="font-mono text-[10px] tabular-nums opacity-75">
                        {block.startTime}–{block.endTime}
                      </span>
                      <span className="text-[10px] font-medium mt-0.5">
                        Libre
                      </span>
                    </div>
                  );
                }

                // Class Block — Availability Editor Mode
                if (props.mode === "availability") {
                  const available = isTeacherAvailable(
                    props.teacher,
                    dayInfo.id,
                    block.id
                  );
                  return (
                    <button
                      key={`${dayInfo.id}-${block.id}`}
                      type="button"
                      onClick={() => props.onToggleBlock(dayInfo.id, block.id)}
                      aria-pressed={available}
                      aria-label={`${dayInfo.label} ${block.label} (${block.startTime}–${block.endTime}): ${
                        available ? "disponible" : "no disponible"
                      }`}
                      style={boxStyle}
                      className={`absolute inset-x-1 rounded-xl border px-2.5 py-1.5 text-left transition-colors overflow-hidden flex flex-col justify-between ${
                        available
                          ? "bg-[#EDF5F7] border-[#0E4D64]/45 text-[#0E4D64] hover:bg-[#E1EFF3]"
                          : "bg-slate-100/90 border-slate-200 text-slate-500 hover:bg-slate-200/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold truncate">
                          {block.label}
                        </span>
                        <span
                          className={`text-[10px] font-bold shrink-0 ${
                            available ? "text-[#0E4D64]" : "text-slate-400"
                          }`}
                        >
                          {available ? "Asiste" : "No"}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] tabular-nums opacity-80">
                        {block.startTime}–{block.endTime}
                      </span>
                    </button>
                  );
                }

                // Class Block — Schedule Mode (Teacher)
                const entry = props.entryMap.get(`${dayInfo.id}|${block.id}`);
                const course = entry
                  ? props.courseMap.get(entry.courseId)
                  : undefined;
                const subject = entry
                  ? props.subjectMap.get(entry.subjectId)
                  : undefined;
                const isPieMode = entry?.supportTeacherId === props.teacher.id;
                const isDual = isDualDivisionSubject(subject);
                const [div1Label, div2Label] = getSubjectDivisionLabels(subject);
                const isSecondaryDivision =
                  isDual && entry?.secondaryTeacherId === props.teacher.id;
                const divisionRoom = isSecondaryDivision
                  ? entry?.secondaryRoom || entry?.room
                  : entry?.room;
                const divisionLabel = isDual
                  ? isSecondaryDivision
                    ? div2Label
                    : div1Label
                  : null;
                const available = isTeacherAvailable(
                  props.teacher,
                  dayInfo.id,
                  block.id
                );
                const baseBlock = baseBlockMap.get(block.id) ?? block;

                if (entry && course && subject) {
                  const canClick =
                    Boolean(props.interactive) &&
                    Boolean(props.onSelectClassBlock);
                  const content = (
                    <>
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3.5px] rounded-r-full"
                        style={{
                          backgroundColor: isPieMode
                            ? "#D97706"
                            : subject.accentColor,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] text-[#6B7280] tabular-nums truncate">
                            {block.startTime}–{block.endTime}
                          </span>
                          <span className="font-mono text-[10px] font-bold text-[#111318] shrink-0">
                            {course.name}
                          </span>
                        </div>
                        <p className="font-display text-[12px] sm:text-[13px] font-bold text-[#111318] leading-snug mt-0.5 line-clamp-2">
                          {divisionLabel ?? subject.name}
                        </p>
                      </div>
                      {heightPx >= 64 && (
                        <div className="flex items-center justify-between gap-1 mt-1">
                          <span
                            className={`text-[10px] font-semibold truncate ${
                              isPieMode ? "text-[#92400E]" : "text-[#6B7280]"
                            }`}
                          >
                            {isPieMode
                              ? "Apoyo PIE"
                              : divisionLabel
                                ? `Div. ${isSecondaryDivision ? "2" : "1"}`
                                : "Titular"}
                          </span>
                          {divisionRoom && heightPx >= 72 && (
                            <span className="text-[10px] text-[#4B5563] truncate max-w-[52%]">
                              {divisionRoom}
                            </span>
                          )}
                        </div>
                      )}
                    </>
                  );

                  if (canClick) {
                    return (
                      <button
                        key={`${dayInfo.id}-${block.id}`}
                        type="button"
                        style={boxStyle}
                        onClick={() =>
                          props.onSelectClassBlock?.(dayInfo.id, baseBlock)
                        }
                        aria-label={`Ver o editar ${course.name} ${subject.name} el ${dayInfo.label} de ${block.startTime} a ${block.endTime}`}
                        className={`absolute inset-x-1 rounded-xl overflow-hidden pl-3.5 pr-2.5 py-1.5 text-left flex flex-col justify-between transition-colors shadow-[0_1px_2px_rgba(0,0,0,0.03)] border border-black/[0.06] ${
                          isPieMode
                            ? "bg-[#FEF3C7]/75 hover:bg-[#FEF3C7]"
                            : "bg-[#F7F8FA] hover:bg-[#EFF1F5]"
                        }`}
                      >
                        {content}
                      </button>
                    );
                  }

                  return (
                    <div
                      key={`${dayInfo.id}-${block.id}`}
                      style={boxStyle}
                      className={`absolute inset-x-1 rounded-xl overflow-hidden pl-3.5 pr-2.5 py-1.5 text-left flex flex-col justify-between border border-black/[0.06] ${
                        isPieMode ? "bg-[#FEF3C7]/75" : "bg-[#F7F8FA]"
                      }`}
                    >
                      {content}
                    </div>
                  );
                }

                return (
                  <div
                    key={`${dayInfo.id}-${block.id}`}
                    style={boxStyle}
                    className={`absolute inset-x-1 rounded-xl px-2 py-1.5 flex flex-col items-center justify-center text-center overflow-hidden border ${
                      available
                        ? "bg-[#DCFCE7]/35 border-[#86EFAC]/40 text-[#14532D]"
                        : "bg-diagonal-hatch border-black/[0.05] text-[#9CA3AF]"
                    }`}
                  >
                    <span className="font-mono text-[10px] opacity-80 tabular-nums">
                      {block.startTime}–{block.endTime}
                    </span>
                    <span className="text-[11px] font-semibold leading-tight mt-0.5">
                      {available ? "Disponible" : "No asiste"}
                    </span>
                    {heightPx >= 72 && (
                      <span className="text-[10px] opacity-70 mt-0.5">
                        {block.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
