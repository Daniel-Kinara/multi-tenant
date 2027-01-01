import { Temporal } from "@js-temporal/polyfill";
import { and, eq, gt, inArray, lt, or } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import {
  availabilityOverride,
  availabilityRule,
  booking,
  calendarBusyInterval,
  organization,
  service,
  staff,
  staffService,
} from "@/db/schema";
import { generateSlots } from "@/lib/availability/engine";
import { rateLimitResponse } from "@/lib/rate-limit";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { isSupportedTimeZone, KENYA_TIME_ZONE } from "@/lib/timezone";
import { tenantSlugSchema } from "@/lib/validation/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  service: z.string().trim().min(1).max(80).regex(/^[a-z0-9-]+$/),
  from: z.string().date(),
  through: z.string().date(),
  timezone: z.string().trim().min(1).max(64).optional(),
  staffId: z.string().uuid().optional(),
});

type RouteContext = { params: Promise<{ tenantSlug: string }> };

export async function GET(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const limited = await rateLimitResponse(request, "availability", 60, 60);
  if (limited) return NextResponse.json(await limited.json(), { status: 429, headers: limited.headers });

  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Invalid availability query." }, { status: 400 });

  const slugResult = tenantSlugSchema.safeParse((await context.params).tenantSlug);
  if (!slugResult.success) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  const organizationId = await resolveActiveTenant(slugResult.data);
  if (!organizationId) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });

  const customerTimezone = parsed.data.timezone ?? KENYA_TIME_ZONE;
  if (!isSupportedTimeZone(customerTimezone)) {
    return NextResponse.json({ error: "Kenyan bookings use the Africa/Nairobi timezone." }, { status: 400 });
  }

  const today = Temporal.Now.zonedDateTimeISO(customerTimezone).toPlainDate();
  const fromDate = Temporal.PlainDate.from(parsed.data.from);
  const throughDate = Temporal.PlainDate.from(parsed.data.through);
  const requestedDays = throughDate.since(fromDate).days;
  if (requestedDays < 0 || requestedDays > 30) {
    return NextResponse.json({ error: "Choose a date range of up to 31 days." }, { status: 400 });
  }
  if (Temporal.PlainDate.compare(fromDate, today) < 0 || Temporal.PlainDate.compare(throughDate, today.add({ days: 90 })) > 0) {
    return NextResponse.json({ error: "Availability can be requested for today through the next 90 days." }, { status: 400 });
  }
  const customerRangeStart = fromDate.toZonedDateTime({ timeZone: customerTimezone, plainTime: "00:00" }).toInstant();
  const customerRangeEnd = throughDate.add({ days: 1 }).toZonedDateTime({ timeZone: customerTimezone, plainTime: "00:00" }).toInstant();

  try {
    const result = await withTenant(organizationId, async (transaction) => {
      const [tenant] = await transaction
        .select({ timezone: organization.defaultTimezone })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .limit(1);
      const [selectedService] = await transaction
        .select({
          id: service.id,
          name: service.name,
          durationMinutes: service.durationMinutes,
          bufferBeforeMinutes: service.bufferBeforeMinutes,
          bufferAfterMinutes: service.bufferAfterMinutes,
          priceMinor: service.priceMinor,
          currency: service.currency,
          depositType: service.depositType,
          depositValue: service.depositValue,
        })
        .from(service)
        .where(and(eq(service.organizationId, organizationId), eq(service.slug, parsed.data.service), eq(service.active, true)))
        .limit(1);

      if (!tenant || !selectedService) return null;
      const assignedStaff = await transaction
        .select({ id: staff.id, name: staff.displayName, timezone: staff.timezone })
        .from(staffService)
        .innerJoin(staff, eq(staffService.staffId, staff.id))
        .where(and(
          eq(staffService.organizationId, organizationId),
          eq(staffService.serviceId, selectedService.id),
          eq(staff.active, true),
          ...(parsed.data.staffId ? [eq(staff.id, parsed.data.staffId)] : []),
        ));

      if (assignedStaff.length === 0) return { service: selectedService, timezone: tenant.timezone, slots: [] };

      const broadStart = new Date(`${parsed.data.from}T00:00:00.000Z`);
      broadStart.setUTCDate(broadStart.getUTCDate() - 1);
      const broadEnd = new Date(`${parsed.data.through}T00:00:00.000Z`);
      broadEnd.setUTCDate(broadEnd.getUTCDate() + 2);
      const staffIds = assignedStaff.map((person) => person.id);
      const [rules, overrides, calendarBusy, booked] = await Promise.all([
        transaction.select().from(availabilityRule).where(inArray(availabilityRule.staffId, staffIds)),
        transaction.select().from(availabilityOverride).where(and(
          inArray(availabilityOverride.staffId, staffIds),
          lt(availabilityOverride.startsAt, broadEnd),
          gt(availabilityOverride.endsAt, broadStart),
        )),
        transaction.select({ staffId: calendarBusyInterval.staffId, startsAt: calendarBusyInterval.startsAt, endsAt: calendarBusyInterval.endsAt })
          .from(calendarBusyInterval).where(and(
            inArray(calendarBusyInterval.staffId, staffIds),
            lt(calendarBusyInterval.startsAt, broadEnd),
            gt(calendarBusyInterval.endsAt, broadStart),
          )),
        transaction.select({
          staffId: booking.staffId,
          startsAt: booking.occupiedStartsAt,
          endsAt: booking.occupiedEndsAt,
        }).from(booking).innerJoin(service, eq(booking.serviceId, service.id)).where(and(
          inArray(booking.staffId, staffIds),
          inArray(booking.status, ["HELD", "PENDING_DEPOSIT", "CONFIRMED"]),
          lt(booking.occupiedStartsAt, broadEnd),
          gt(booking.occupiedEndsAt, broadStart),
          or(eq(booking.status, "CONFIRMED"), gt(booking.holdExpiresAt, new Date())),
        )),
      ]);

      const slotsByStart = new Map<string, { startsAt: string; endsAt: string; staffIds: string[] }>();
      for (const person of assignedStaff) {
        const staffRules = rules.filter((rule) => rule.staffId === person.id).map((rule) => ({
          weekday: rule.weekday,
          localStart: rule.localStart,
          localEnd: rule.localEnd,
          effectiveFrom: rule.effectiveFrom,
          effectiveUntil: rule.effectiveUntil,
        }));
        const staffOverrides = overrides.filter((override) => override.staffId === person.id);
        const staffBusy = [
          ...calendarBusy.filter((interval) => interval.staffId === person.id),
          ...booked.filter((interval) => interval.staffId === person.id),
        ];
        const providerFrom = customerRangeStart.toZonedDateTimeISO(person.timezone).toPlainDate();
        const providerThrough = customerRangeEnd.subtract({ milliseconds: 1 }).toZonedDateTimeISO(person.timezone).toPlainDate();
        const slots = generateSlots({
          fromDate: providerFrom.toString(),
          throughDate: providerThrough.toString(),
          timezone: person.timezone,
          durationMinutes: selectedService.durationMinutes,
          bufferBeforeMinutes: selectedService.bufferBeforeMinutes,
          bufferAfterMinutes: selectedService.bufferAfterMinutes,
          rules: staffRules,
          overrides: staffOverrides,
          busy: staffBusy,
        });

        for (const slot of slots) {
          const slotInstant = Temporal.Instant.from(slot.startsAt);
          if (Temporal.Instant.compare(slotInstant, customerRangeStart) < 0 || Temporal.Instant.compare(slotInstant, customerRangeEnd) >= 0) continue;
          const current = slotsByStart.get(slot.startsAt);
          if (current) current.staffIds.push(person.id);
          else slotsByStart.set(slot.startsAt, { ...slot, staffIds: [person.id] });
        }
      }

      const slots = [...slotsByStart.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((slot) => ({
        ...slot,
        customerLocalStart: Temporal.Instant.from(slot.startsAt).toZonedDateTimeISO(customerTimezone).toString(),
      }));

      return {
        service: selectedService,
        timezone: tenant.timezone,
        slots: slots.filter((slot) => new Date(slot.startsAt).getTime() > Date.now()),
      };
    });

    if (!result) return NextResponse.json({ error: "Service not found." }, { status: 404 });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Availability is temporarily unavailable." }, { status: 503 });
  }
}
