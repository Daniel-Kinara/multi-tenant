import { createHmac, timingSafeEqual } from "node:crypto";

import { getEnv } from "@/lib/env";

export type CalendarOAuthState = { organizationId: string; tenantSlug: string; userId: string; staffId: string; provider: "google" | "microsoft"; expiresAt: number; nonce: string };

function signature(payload: string): string {
  return createHmac("sha256", getEnv().BETTER_AUTH_SECRET).update(payload).digest("base64url");
}

export function encodeCalendarOAuthState(data: CalendarOAuthState): string {
  const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

export function verifyCalendarOAuthState(state: string, cookieValue: string): CalendarOAuthState | null {
  if (!state || state !== cookieValue || state.length > 2048) return null;
  const [payload, signed, extra] = state.split(".");
  if (!payload || !signed || extra) return null;
  const expected = Buffer.from(signature(payload));
  const actual = Buffer.from(signed);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as CalendarOAuthState;
    if (data.expiresAt < Date.now() || !["google", "microsoft"].includes(data.provider)) return null;
    return data;
  } catch { return null; }
}
