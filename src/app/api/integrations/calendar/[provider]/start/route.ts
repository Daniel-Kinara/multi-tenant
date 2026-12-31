import { and, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { organizationMember, staff } from "@/db/schema";
import { auth } from "@/lib/auth";
import { getEnv } from "@/lib/env";
import { encodeCalendarOAuthState } from "@/lib/calendar-oauth";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { tenantSlugSchema } from "@/lib/validation/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Provider = "google" | "microsoft";

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }): Promise<NextResponse> {
  const { provider: rawProvider } = await params;
  if (rawProvider !== "google" && rawProvider !== "microsoft") return NextResponse.json({ error: "Calendar provider not found." }, { status: 404 });
  const provider = rawProvider as Provider;
  const query = request.nextUrl.searchParams;
  const slug = tenantSlugSchema.safeParse(query.get("tenantSlug"));
  const staffId = query.get("staffId") ?? "";
  if (!slug.success) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return NextResponse.redirect(new URL(`/login?callbackURL=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`, request.url));
  const organizationId = await resolveActiveTenant(slug.data);
  if (!organizationId) return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  const authorized = await withTenant(organizationId, async (transaction) => {
    const [member] = await transaction.select({ role: organizationMember.role }).from(organizationMember).where(eq(organizationMember.userId, session.user.id)).limit(1);
    const [person] = await transaction.select({ id: staff.id, userId: staff.userId }).from(staff)
      .where(and(eq(staff.organizationId, organizationId), eq(staff.id, staffId), eq(staff.active, true))).limit(1);
    if (!member || !person) return false;
    return ["OWNER", "ADMIN"].includes(member.role) || (member.role === "STAFF" && person.userId === session.user.id);
  });
  if (!authorized) return NextResponse.json({ error: "You do not have permission to connect this calendar." }, { status: 403 });

  const env = getEnv();
  if (!env.TOKEN_ENCRYPTION_KEY) return NextResponse.json({ error: "Calendar token encryption is not configured." }, { status: 503 });
  const clientId = provider === "google" ? env.GOOGLE_CALENDAR_CLIENT_ID : env.MICROSOFT_CALENDAR_CLIENT_ID;
  if (!clientId) return NextResponse.json({ error: "This calendar provider is not configured." }, { status: 503 });
  const callbackBase = env.NODE_ENV === "production" ? `https://${env.APP_DOMAIN}` : env.BETTER_AUTH_URL ?? "http://localhost:3000";
  const redirectUri = `${callbackBase}/api/integrations/calendar/${provider}/callback`;
  const state = encodeCalendarOAuthState({ organizationId, tenantSlug: slug.data, userId: session.user.id, staffId,
    provider, expiresAt: Date.now() + 10 * 60_000, nonce: randomBytes(16).toString("base64url") });
  const cookieStore = await cookies();
  cookieStore.set("calendar_oauth_state", state, { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/api/integrations/calendar", maxAge: 600 });

  const authorization = provider === "google"
    ? new URL("https://accounts.google.com/o/oauth2/v2/auth")
    : new URL("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
  authorization.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code",
    response_mode: "query", scope: provider === "google" ? "openid email profile https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly" : "openid profile email offline_access Calendars.ReadWrite User.Read",
    state, access_type: "offline", prompt: "consent" }).toString();
  return NextResponse.redirect(authorization);
}
