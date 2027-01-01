"use server";

import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";

import { auth } from "@/lib/auth";
import { organization, organizationMember, staff, tenantRoute, userWorkspaceIndex } from "@/db/schema";
import { withTenant } from "@/lib/tenant-db";
import { createOrganizationSchema } from "@/lib/validation/tenant";
import { rateLimitResponse } from "@/lib/rate-limit";

export type OnboardingState = { ok: boolean; message: string };

export async function createOrganizationAction(
  _previous: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return { ok: false, message: "Sign in before creating a workspace." };

  const headersList = await headers();
  const limited = await rateLimitResponse(
    new Request("http://localhost", { headers: new Headers(headersList) }),
    "organization-create",
    5,
    3600,
  );
  if (limited) return { ok: false, message: "Too many workspace attempts. Try again later." };

  const parsed = createOrganizationSchema.safeParse({
    name: formText(formData, "name"),
    slug: formText(formData, "slug"),
    defaultTimezone: formText(formData, "defaultTimezone"),
    currency: formText(formData, "currency"),
  });
  if (!parsed.success) return { ok: false, message: firstValidationMessage(parsed.error) };

  const organizationId = randomUUID();
  try {
    await withTenant(organizationId, async (transaction) => {
      await transaction.insert(organization).values({
        id: organizationId,
        name: parsed.data.name,
        slug: parsed.data.slug,
        status: "ACTIVE",
        defaultTimezone: parsed.data.defaultTimezone,
        currency: parsed.data.currency,
        cancellationPolicy: "Cancel at least 24 hours before the appointment for a deposit refund.",
      });
      await transaction.insert(tenantRoute).values({
        slug: parsed.data.slug,
        organizationId,
        status: "ACTIVE",
      });
      await transaction.insert(organizationMember).values({
        id: randomUUID(),
        organizationId,
        userId: session.user.id,
        role: "OWNER",
      });
      await transaction.insert(userWorkspaceIndex).values({
        userId: session.user.id,
        organizationId,
        role: "OWNER",
      });
      await transaction.insert(staff).values({
        organizationId,
        userId: session.user.id,
        displayName: parsed.data.name,
        timezone: parsed.data.defaultTimezone,
        active: true,
      });
    }, "serializable", session.user.id);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, message: "That subdomain is already in use. Choose another one." };
    }
    return { ok: false, message: "Workspace creation failed. Please try again." };
  }

  return { ok: true, message: `Workspace created. Open ${parsed.data.slug}.${process.env.APP_DOMAIN}.` };
}

function firstValidationMessage(error: ZodError): string {
  return error.issues[0]?.message ?? "Check the workspace details and try again.";
}

function formText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { code?: unknown; cause?: unknown };
  if (candidate.code === "23505") return true;
  return typeof candidate.cause === "object" && candidate.cause !== null
    && (candidate.cause as { code?: unknown }).code === "23505";
}
