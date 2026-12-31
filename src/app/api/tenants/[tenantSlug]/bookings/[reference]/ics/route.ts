import { and, eq } from "drizzle-orm";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { booking } from "@/db/schema";
import { rateLimitResponse } from "@/lib/rate-limit";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { tenantSlugSchema } from "@/lib/validation/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ tenantSlug: string; reference: string }> };

function matches(token: string, hash: string): boolean {
  const actual = createHash("sha256").update(token).digest();
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function escapeIcs(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll(/\r?\n/g, "\\n");
}

function utcStamp(date: Date): string { return date.toISOString().replaceAll("-", "").replaceAll(":", "").replace(/\.\d{3}Z$/, "Z"); }

export async function GET(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const limited = await rateLimitResponse(request, "booking-portal-read", 20, 60);
  if (limited) return NextResponse.json(await limited.json(), { status: 429, headers: limited.headers });
  const { tenantSlug, reference } = await context.params;
  const slug = tenantSlugSchema.safeParse(tenantSlug);
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (!slug.success || token.length < 32) return NextResponse.json({ error: "Booking link is invalid." }, { status: 404 });
  const organizationId = await resolveActiveTenant(slug.data);
  if (!organizationId) return NextResponse.json({ error: "Booking link is invalid." }, { status: 404 });
  const item = await withTenant(organizationId, async (transaction) => {
    const [result] = await transaction.select({ reference: booking.reference, serviceName: booking.serviceNameSnapshot,
      customerName: booking.customerName, startsAt: booking.startsAt, endsAt: booking.endsAt,
      status: booking.status, accessTokenHash: booking.accessTokenHash })
      .from(booking).where(and(eq(booking.organizationId, organizationId), eq(booking.reference, reference))).limit(1);
    return result;
  });
  if (!item || !matches(token, item.accessTokenHash) || item.status === "CANCELLED") return NextResponse.json({ error: "Booking link is invalid." }, { status: 404 });
  const uid = `${item.reference}@slotwise`;
  const body = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Slotwise//Appointment//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${escapeIcs(uid)}`, `DTSTAMP:${utcStamp(new Date())}`,
    `DTSTART:${utcStamp(item.startsAt)}`, `DTEND:${utcStamp(item.endsAt)}`,
    `SUMMARY:${escapeIcs(item.serviceName)}`, `DESCRIPTION:${escapeIcs(`Appointment for ${item.customerName}. Reference ${item.reference}.`)}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  return new NextResponse(body, { headers: {
    "Content-Type": "text/calendar; charset=utf-8",
    "Content-Disposition": `attachment; filename="booking-${item.reference}.ics"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
