import { Temporal } from "@js-temporal/polyfill";

export type WeeklyAvailabilityRule = {
  weekday: number;
  localStart: string;
  localEnd: string;
  effectiveFrom?: string | null;
  effectiveUntil?: string | null;
};

export type AbsoluteInterval = { startsAt: string | Date; endsAt: string | Date };
export type Slot = { startsAt: string; endsAt: string };

type GenerateSlotsInput = {
  fromDate: string;
  throughDate: string;
  timezone: string;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  stepMinutes?: number;
  rules: readonly WeeklyAvailabilityRule[];
  overrides: readonly (AbsoluteInterval & { available: boolean })[];
  busy: readonly AbsoluteInterval[];
};

type EpochRange = { start: number; end: number };

function epoch(value: string | Date): number {
  return value instanceof Date ? value.getTime() : Temporal.Instant.from(value).epochMilliseconds;
}

function localBoundary(date: Temporal.PlainDate, localTime: string, timezone: string, edge: "start" | "end"): number {
  const time = localTime.length === 5 ? `${localTime}:00` : localTime;
  const local = Temporal.PlainDateTime.from(`${date.toString()}T${time}`);
  const zdt = local.toZonedDateTime(timezone, { disambiguation: edge === "start" ? "compatible" : "later" });
  return zdt.epochMilliseconds;
}

function mergeRanges(ranges: EpochRange[]): EpochRange[] {
  const sorted = ranges.filter((range) => range.start < range.end).sort((a, b) => a.start - b.start);
  const merged: EpochRange[] = [];
  for (const current of sorted) {
    const previous = merged.at(-1);
    if (!previous || current.start > previous.end) merged.push({ ...current });
    else previous.end = Math.max(previous.end, current.end);
  }
  return merged;
}

function overlaps(range: EpochRange, blockers: readonly EpochRange[]): boolean {
  return blockers.some((blocker) => range.start < blocker.end && blocker.start < range.end);
}

export function generateSlots(input: GenerateSlotsInput): Slot[] {
  const startDate = Temporal.PlainDate.from(input.fromDate);
  const endDate = Temporal.PlainDate.from(input.throughDate);
  if (Temporal.PlainDate.compare(endDate, startDate) < 0) throw new RangeError("Date range is reversed.");
  // A 31-day customer-local request can span 32 provider-local calendar dates after timezone conversion.
  if (endDate.since(startDate).days > 31) throw new RangeError("Availability queries are limited to 32 provider-local dates.");
  if (input.durationMinutes < 5 || input.durationMinutes > 1440) throw new RangeError("Invalid service duration.");

  // Validate the timezone before doing any work; Temporal rejects unknown IANA names.
  Temporal.Now.zonedDateTimeISO(input.timezone);
  const requestedStart = localBoundary(startDate, "00:00", input.timezone, "start");
  const requestedEnd = localBoundary(endDate.add({ days: 1 }), "00:00", input.timezone, "start");
  const windows: EpochRange[] = [];

  for (let date = startDate; Temporal.PlainDate.compare(date, endDate) <= 0; date = date.add({ days: 1 })) {
    for (const rule of input.rules) {
      if (rule.weekday !== date.dayOfWeek % 7) continue; // PostgreSQL/JS: Sunday is 0.
      if (rule.effectiveFrom && Temporal.PlainDate.compare(date, Temporal.PlainDate.from(rule.effectiveFrom)) < 0) continue;
      if (rule.effectiveUntil && Temporal.PlainDate.compare(date, Temporal.PlainDate.from(rule.effectiveUntil)) > 0) continue;

      const start = localBoundary(date, rule.localStart, input.timezone, "start");
      const end = localBoundary(date, rule.localEnd, input.timezone, "end");
      if (start < end) windows.push({ start, end });
    }
  }

  const additions = input.overrides.filter((override) => override.available).map((override) => ({
    start: Math.max(requestedStart, epoch(override.startsAt)),
    end: Math.min(requestedEnd, epoch(override.endsAt)),
  })).filter((range) => range.start < range.end);
  const openWindows = mergeRanges([...windows, ...additions]);
  const blockedOverrides = input.overrides.filter((override) => !override.available).map((override) => ({
    start: epoch(override.startsAt),
    end: epoch(override.endsAt),
  }));
  const busy = input.busy.map((interval) => ({ start: epoch(interval.startsAt), end: epoch(interval.endsAt) }));
  const blockers = mergeRanges([...blockedOverrides, ...busy]);
  const stepMinutes = input.stepMinutes ?? 15;
  if (stepMinutes < 5 || stepMinutes > 60) throw new RangeError("Invalid slot interval.");

  const slots = new Map<string, Slot>();
  for (const window of openWindows) {
    for (let start = window.start; ; start += stepMinutes * 60_000) {
      const end = start + input.durationMinutes * 60_000;
      if (end + input.bufferAfterMinutes * 60_000 > window.end) break;
      const occupied = {
        start: start - input.bufferBeforeMinutes * 60_000,
        end: end + input.bufferAfterMinutes * 60_000,
      };
      if (occupied.start < window.start || overlaps(occupied, blockers)) continue;

      const startsAt = Temporal.Instant.fromEpochMilliseconds(start).toString();
      const endsAt = Temporal.Instant.fromEpochMilliseconds(end).toString();
      slots.set(startsAt, { startsAt, endsAt });
    }
  }

  return [...slots.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export function instantForDateStart(date: string, timezone: string): Date {
  const day = Temporal.PlainDate.from(date);
  return new Date(localBoundary(day, "00:00", timezone, "start"));
}

export function instantAfterDateEnd(date: string, timezone: string): Date {
  const nextDay = Temporal.PlainDate.from(date).add({ days: 1 });
  return new Date(localBoundary(nextDay, "00:00", timezone, "start"));
}
