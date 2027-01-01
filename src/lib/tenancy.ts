import { headers } from "next/headers";
import { eq } from "drizzle-orm";

import { auth } from "@/lib/auth";
import { organizationMember } from "@/db/schema";
import { listUserWorkspaces, resolveActiveTenant, withTenant } from "@/lib/tenant-db";
import { isSupportedTimeZone, KENYA_TIME_ZONE } from "@/lib/timezone";
import { tenantSlugSchema } from "@/lib/validation/tenant";
import type { OrganizationRole } from "@/db/schema";

export class TenantAccessError extends Error {
  constructor(public readonly status: 401 | 403 | 404) {
    super(status === 401 ? "Sign in required." : status === 404 ? "Workspace not found." : "Access denied.");
    this.name = "TenantAccessError";
  }
}

export async function currentSession() {
  return auth.api.getSession({ headers: await headers() });
}

export async function currentUserWorkspaces() {
  const current = await currentSession();
  return current ? listUserWorkspaces(current.user.id) : [];
}

export async function requireTenantMember(
  slugValue: string,
  allowedRoles?: readonly OrganizationRole[],
) {
  const slug = tenantSlugSchema.parse(slugValue);
  const current = await currentSession();
  if (!current) throw new TenantAccessError(401);

  const organizationId = await resolveActiveTenant(slug);
  if (!organizationId) throw new TenantAccessError(404);

  const member = await withTenant(organizationId, async (transaction) => {
    const [result] = await transaction
      .select({ id: organizationMember.id, role: organizationMember.role })
      .from(organizationMember)
      .where(eq(organizationMember.userId, current.user.id))
      .limit(1);
    return result;
  });

  if (!member) throw new TenantAccessError(403);
  if (allowedRoles && !allowedRoles.includes(member.role)) throw new TenantAccessError(403);

  return { session: current, organizationId, member };
}

export function assertTimezone(value: string): string {
  if (!isSupportedTimeZone(value)) throw new Error("Kenya uses the Africa/Nairobi timezone.");
  return KENYA_TIME_ZONE;
}
