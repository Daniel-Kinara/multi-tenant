import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { calendarConnection, organizationMember, staff } from "@/db/schema";
import { auth } from "@/lib/auth";
import { encryptCalendarToken } from "@/lib/calendar-crypto";
import { verifyCalendarOAuthState } from "@/lib/calendar-oauth";
import { getEnv } from "@/lib/env";
import { inngest } from "@/lib/inngest";
import { resolveActiveTenant, withTenant } from "@/lib/tenant-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TokenResult = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };

export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }): Promise<NextResponse> {
  const { provider } = await params;
  if (provider !== "google" && provider !== "microsoft") return NextResponse.json({ error: "Calendar provider not found." }, { status: 404 });
  const cookieStore = await cookies();
  const state = request.nextUrl.searchParams.get("state") ?? "";
  const stateCookie = cookieStore.get("calendar_oauth_state")?.value ?? "";
  cookieStore.set("calendar_oauth_state", "", { httpOnly: true, secure: getEnv().NODE_ENV === "production", sameSite: "lax", path: "/api/integrations/calendar", maxAge: 0 });
  const decoded = verifyCalendarOAuthState(state, stateCookie);
  if (!decoded || decoded.provider !== provider) return NextResponse.redirect(new URL("/dashboard?calendar=invalid-state", request.url));
  const error = request.nextUrl.searchParams.get("error");
  if (error) return NextResponse.redirect(new URL(`/dashboard/${decoded.tenantSlug}/integrations?calendar=denied`, request.url));
  const code = request.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL(`/dashboard/${decoded.tenantSlug}/integrations?calendar=missing-code`, request.url));

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || session.user.id !== decoded.userId) return NextResponse.redirect(new URL(`/login?callbackURL=${encodeURIComponent(`/dashboard/${decoded.tenantSlug}/integrations`)}`, request.url));
  if (await resolveActiveTenant(decoded.tenantSlug) !== decoded.organizationId) return NextResponse.redirect(new URL("/dashboard", request.url));
  const authorized = await withTenant(decoded.organizationId, async (transaction) => {
    const [member] = await transaction.select({ role: organizationMember.role }).from(organizationMember).where(eq(organizationMember.userId, session.user.id)).limit(1);
    const [person] = await transaction.select({ userId: staff.userId }).from(staff)
      .where(and(eq(staff.id, decoded.staffId), eq(staff.organizationId, decoded.organizationId), eq(staff.active, true))).limit(1);
    return Boolean(member && person && (["OWNER", "ADMIN"].includes(member.role) || member.role === "STAFF" && person.userId === session.user.id));
  });
  if (!authorized) return NextResponse.redirect(new URL(`/dashboard/${decoded.tenantSlug}/integrations?calendar=forbidden`, request.url));

  const env = getEnv();
  if (!env.TOKEN_ENCRYPTION_KEY) return NextResponse.redirect(new URL(`/dashboard/${decoded.tenantSlug}/integrations?calendar=unconfigured`, request.url));
  const clientId = provider === "google" ? env.GOOGLE_CALENDAR_CLIENT_ID : env.MICROSOFT_CALENDAR_CLIENT_ID;
  const clientSecret = provider === "google" ? env.GOOGLE_CALENDAR_CLIENT_SECRET : env.MICROSOFT_CALENDAR_CLIENT_SECRET;
  const callbackBase = env.NODE_ENV === "production" ? `https://${env.APP_DOMAIN}` : env.BETTER_AUTH_URL ?? "http://localhost:3000";
  if (!clientId || !clientSecret) return NextResponse.redirect(new URL(`/dashboard/${decoded.tenantSlug}/integrations?calendar=unconfigured`, request.url));
  const redirectUri = `${callbackBase}/api/integrations/calendar/${provider}/callback`;
  const tokenUrl = provider === "google" ? "https://oauth2.googleapis.com/token" : "https://login.microsoftonline.com/common/oauth2/v2.0/token";
  const tokenBody = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: "authorization_code" });
  if (provider === "microsoft") tokenBody.set("scope", "openid profile email offline_access Calendars.ReadWrite User.Read");
  const tokenResponse = await fetch(tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: tokenBody, cache: "no-store" });
  const tokenData = await tokenResponse.json() as TokenResult;
  if (!tokenResponse.ok || !tokenData.access_token) return NextResponse.redirect(new URL(`/dashboard/${decoded.tenantSlug}/integrations?calendar=token-error`, request.url));

  const profileUrl = provider === "google" ? "https://www.googleapis.com/oauth2/v2/userinfo" : "https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName";
  const profileResponse = await fetch(profileUrl, { headers: { Authorization: `Bearer ${tokenData.access_token}` }, cache: "no-store" });
  const profile = await profileResponse.json() as { id?: string; sub?: string; email?: string; mail?: string; userPrincipalName?: string };
  const externalAccountId = provider === "google" ? profile.sub : profile.id;
  if (!profileResponse.ok || !externalAccountId) return NextResponse.redirect(new URL(`/dashboard/${decoded.tenantSlug}/integrations?calendar=profile-error`, request.url));

  const saved = await withTenant(decoded.organizationId, async (transaction) => {
    const [existing] = await transaction.select({ id: calendarConnection.id, encryptedRefreshToken: calendarConnection.encryptedRefreshToken })
      .from(calendarConnection).where(and(eq(calendarConnection.organizationId, decoded.organizationId), eq(calendarConnection.provider, provider.toUpperCase()), eq(calendarConnection.externalAccountId, externalAccountId))).limit(1);
    const values = {
      staffId: decoded.staffId,
      provider: provider.toUpperCase(),
      externalAccountId,
      encryptedAccessToken: encryptCalendarToken(tokenData.access_token!),
      ...(tokenData.refresh_token ? { encryptedRefreshToken: encryptCalendarToken(tokenData.refresh_token) } : existing?.encryptedRefreshToken ? {} : { encryptedRefreshToken: null }),
      tokenKeyVersion: 1,
      expiresAt: tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null,
      calendarId: "primary",
      updatedAt: new Date(),
    };
    if (existing) {
      await transaction.update(calendarConnection).set(values).where(eq(calendarConnection.id, existing.id));
      return existing.id;
    }
    const [connection] = await transaction.insert(calendarConnection).values({ organizationId: decoded.organizationId, ...values }).returning({ id: calendarConnection.id });
    return connection.id;
  });
  await inngest.send({ name: "calendar/connected", data: { organizationId: decoded.organizationId, connectionId: saved } }).catch(() => undefined);
  return NextResponse.redirect(new URL(`/dashboard/${decoded.tenantSlug}/integrations?calendar=connected`, request.url));
}
