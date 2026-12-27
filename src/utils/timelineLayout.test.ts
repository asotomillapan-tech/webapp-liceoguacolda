import test from "node:test";
import assert from "node:assert/strict";
import { buildGuacoldaWeeklyScheduleBlocks } from "./schedulerRules";
import {
  computeDayTimelineLayout,
  computeTimelineBounds,
  formatMinuteAsClock,
} from "./timelineLayout";

test("timeline layout positions Monday late start and Friday early finish accurately against shared weekly clock bounds", () => {
  const blocks = buildGuacoldaWeeklyScheduleBlocks();
  const bounds = computeTimelineBounds(blocks, [
    "lunes",
    "martes",
    "miercoles",
    "jueves",
    "viernes",
  ]);

  // Earliest block starts at 08:15 -> rounded down to 08:00 (480)
  assert.equal(bounds.startMinute, 480);
  assert.equal(bounds.earliestBlockStart, 8 * 60 + 15);
  assert.equal(formatMinuteAsClock(bounds.startMinute), "08:00");
  assert.ok(bounds.endMinute >= 16 * 60 + 30);

  const pxPerMinute = 2;
  const lunes = computeDayTimelineLayout(blocks, "lunes", bounds, pxPerMinute);
  const martes = computeDayTimelineLayout(blocks, "martes", bounds, pxPerMinute);
  const viernes = computeDayTimelineLayout(blocks, "viernes", bounds, pxPerMinute);

  // Monday B1 starts later (09:55) than Tuesday B1 (08:15) -> visibly lower Y coordinate!
  const lunB1 = lunes.segments.find((s) => s.block.id === "b1")!;
  const marB1 = martes.segments.find((s) => s.block.id === "b1")!;
  assert.equal(lunB1.block.startTime, "09:55");
  assert.equal(marB1.block.startTime, "08:15");
  assert.equal(lunB1.topPx - marB1.topPx, 100 * pxPerMinute); // 100 minutes offset (08:15 -> 09:55)

  // Monday has leading gap 08:15–09:55; Tuesday has none
  assert.ok(lunes.leadingGap);
  assert.equal(lunes.leadingGap.startMinute, 8 * 60 + 15);
  assert.equal(lunes.leadingGap.endMinute, 9 * 60 + 55);
  assert.equal(martes.leadingGap, null);

  // Friday has trailing gap after dismissal (12:45)
  assert.ok(viernes.trailingGap);
  assert.equal(viernes.trailingGap.startMinute, 12 * 60 + 45);
});
