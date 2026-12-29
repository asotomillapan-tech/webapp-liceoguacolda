import { DayOfWeek, TimeBlock } from "../types/schedule";
import { getSortedBlocksForDay, parseTimeToMinutes } from "./schedulerRules";

export interface TimelineBounds {
  startMinute: number;
  endMinute: number;
  totalMinutes: number;
  hourMarks: number[];
  earliestBlockStart: number | null;
  latestBlockEnd: number | null;
}

export interface TimelineSegment {
  block: TimeBlock;
  startMinute: number;
  endMinute: number;
  durationMinutes: number;
  topPx: number;
  heightPx: number;
}

export interface DayTimelineLayout {
  day: DayOfWeek;
  segments: TimelineSegment[];
  firstStartMinute: number | null;
  lastEndMinute: number | null;
  leadingGap: {
    startMinute: number;
    endMinute: number;
    topPx: number;
    heightPx: number;
  } | null;
  trailingGap: {
    startMinute: number;
    endMinute: number;
    topPx: number;
    heightPx: number;
  } | null;
}

export function formatMinuteAsClock(totalMinutes: number): string {
  const clamped = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

/**
 * Computes a shared clock-time axis spanning all visible days,
 * reading strictly from existing saved blocks without mutating them.
 */
export function computeTimelineBounds(
  blocks: TimeBlock[],
  days: DayOfWeek[]
): TimelineBounds {
  let minStart = Infinity;
  let maxEnd = -Infinity;

  for (const day of days) {
    const dayBlocks = getSortedBlocksForDay(blocks, day);
    for (const block of dayBlocks) {
      const start = parseTimeToMinutes(block.startTime);
      const end = parseTimeToMinutes(block.endTime);
      if (start !== null && end !== null && end > start) {
        if (start < minStart) minStart = start;
        if (end > maxEnd) maxEnd = end;
      }
    }
  }

  if (!Number.isFinite(minStart) || !Number.isFinite(maxEnd) || maxEnd <= minStart) {
    const startMinute = 8 * 60;
    const endMinute = 17 * 60;
    const hourMarks: number[] = [];
    for (let m = startMinute; m <= endMinute; m += 60) {
      hourMarks.push(m);
    }
    return {
      startMinute,
      endMinute,
      totalMinutes: endMinute - startMinute,
      hourMarks,
      earliestBlockStart: null,
      latestBlockEnd: null,
    };
  }

  // Frame cleanly to full hour at top and next 30-min boundary at bottom
  const startMinute = Math.floor(minStart / 60) * 60;
  const endMinute = Math.ceil(maxEnd / 30) * 30;
  const safeEnd = Math.max(startMinute + 60, endMinute);

  const hourMarks: number[] = [];
  const firstFullHour = Math.ceil(startMinute / 60) * 60;
  for (let m = firstFullHour; m <= safeEnd; m += 60) {
    hourMarks.push(m);
  }

  return {
    startMinute,
    endMinute: safeEnd,
    totalMinutes: safeEnd - startMinute,
    hourMarks,
    earliestBlockStart: minStart,
    latestBlockEnd: maxEnd,
  };
}

/**
 * Computes exact vertical coordinates for every enabled block on a given day,
 * plus leading/trailing inactive spans relative to the shared week bounds.
 */
export function computeDayTimelineLayout(
  blocks: TimeBlock[],
  day: DayOfWeek,
  bounds: TimelineBounds,
  pxPerMinute: number
): DayTimelineLayout {
  const dayBlocks = getSortedBlocksForDay(blocks, day);
  const segments: TimelineSegment[] = [];
  let firstStart: number | null = null;
  let lastEnd: number | null = null;

  for (const block of dayBlocks) {
    const start = parseTimeToMinutes(block.startTime);
    const end = parseTimeToMinutes(block.endTime);
    if (start === null || end === null || end <= start) continue;

    if (firstStart === null || start < firstStart) firstStart = start;
    if (lastEnd === null || end > lastEnd) lastEnd = end;

    segments.push({
      block,
      startMinute: start,
      endMinute: end,
      durationMinutes: end - start,
      topPx: (start - bounds.startMinute) * pxPerMinute,
      heightPx: Math.max(14, (end - start) * pxPerMinute),
    });
  }

  let leadingGap: DayTimelineLayout["leadingGap"] = null;
  if (
    firstStart !== null &&
    bounds.earliestBlockStart !== null &&
    firstStart > bounds.earliestBlockStart
  ) {
    const gapStart = bounds.earliestBlockStart;
    leadingGap = {
      startMinute: gapStart,
      endMinute: firstStart,
      topPx: (gapStart - bounds.startMinute) * pxPerMinute,
      heightPx: (firstStart - gapStart) * pxPerMinute,
    };
  }

  let trailingGap: DayTimelineLayout["trailingGap"] = null;
  if (
    lastEnd !== null &&
    bounds.latestBlockEnd !== null &&
    lastEnd < bounds.latestBlockEnd
  ) {
    const gapEnd = bounds.latestBlockEnd;
    trailingGap = {
      startMinute: lastEnd,
      endMinute: gapEnd,
      topPx: (lastEnd - bounds.startMinute) * pxPerMinute,
      heightPx: (gapEnd - lastEnd) * pxPerMinute,
    };
  }

  return {
    day,
    segments,
    firstStartMinute: firstStart,
    lastEndMinute: lastEnd,
    leadingGap,
    trailingGap,
  };
}

export interface HourlyMatrixInterval {
  startMinute: number;
  endMinute: number;
  startTime: string;
  endTime: string;
  label: string;
}

export interface DayIntervalPlacement {
  block: TimeBlock;
  startMinute: number;
  endMinute: number;
  isStart: boolean;
  isEnd: boolean;
}

/**
 * Builds ordered, non-overlapping chronological clock intervals spanning all
 * enabled blocks across the requested days (read-only from saved bell schedule).
 */
export function buildHourlyMatrixIntervals(
  blocks: TimeBlock[],
  days: DayOfWeek[]
): HourlyMatrixInterval[] {
  const boundarySet = new Set<number>();

  for (const day of days) {
    const dayBlocks = getSortedBlocksForDay(blocks, day);
    for (const block of dayBlocks) {
      const start = parseTimeToMinutes(block.startTime);
      const end = parseTimeToMinutes(block.endTime);
      if (start !== null && end !== null && end > start) {
        boundarySet.add(start);
        boundarySet.add(end);
      }
    }
  }

  const sorted = Array.from(boundarySet).sort((a, b) => a - b);
  const intervals: HourlyMatrixInterval[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const startMinute = sorted[i];
    const endMinute = sorted[i + 1];
    if (endMinute <= startMinute) continue;
    const startTime = formatMinuteAsClock(startMinute);
    const endTime = formatMinuteAsClock(endMinute);
    intervals.push({
      startMinute,
      endMinute,
      startTime,
      endTime,
      label: `${startTime} - ${endTime}`,
    });
  }
  return intervals;
}

/**
 * Finds the enabled block on a given day covering the interval [startMinute, endMinute].
 */
export function findDayBlockAtInterval(
  blocks: TimeBlock[],
  day: DayOfWeek,
  startMinute: number,
  endMinute: number
): DayIntervalPlacement | null {
  const dayBlocks = getSortedBlocksForDay(blocks, day);
  for (const block of dayBlocks) {
    const bStart = parseTimeToMinutes(block.startTime);
    const bEnd = parseTimeToMinutes(block.endTime);
    if (bStart === null || bEnd === null || bEnd <= bStart) continue;
    if (bStart <= startMinute && bEnd >= endMinute) {
      return {
        block,
        startMinute: bStart,
        endMinute: bEnd,
        isStart: bStart === startMinute,
        isEnd: bEnd === endMinute,
      };
    }
  }
  return null;
}

