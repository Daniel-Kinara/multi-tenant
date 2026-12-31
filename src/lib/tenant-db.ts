import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";

import { getDatabase } from "@/lib/db";
import { tenantRoute, userWorkspaceIndex } from "@/db/schema";

type Database = ReturnType<typeof drizzle>;
export type TenantTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type IsolationLevel = "read committed" | "repeatable read" | "serializable";

export async function withTenant<T>(
  organizationId: string,
  operation: (transaction: TenantTransaction) => Promise<T>,
  isolationLevel: IsolationLevel = "read committed",
  userId?: string,
): Promise<T> {
  return getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`set local role appointment_app`);
    await transaction.execute(
      sql`select set_config('app.current_tenant_id', ${organizationId}, true)`,
    );
    if (userId) {
      await transaction.execute(sql`select set_config('app.current_user_id', ${userId}, true)`);
    }
    return operation(transaction);
  }, { isolationLevel });
}

export async function withUser<T>(userId: string, operation: (transaction: TenantTransaction) => Promise<T>): Promise<T> {
  return getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`set local role appointment_app`);
    await transaction.execute(sql`select set_config('app.current_user_id', ${userId}, true)`);
    return operation(transaction);
  });
}

export async function resolveActiveTenant(slug: string): Promise<string | null> {
  const [route] = await getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`set local role appointment_app`);
    return transaction
      .select({ organizationId: tenantRoute.organizationId, status: tenantRoute.status })
      .from(tenantRoute)
      .where(eq(tenantRoute.slug, slug))
      .limit(1);
  });

  return route?.status === "ACTIVE" ? route.organizationId : null;
}

export async function resolveTenantByStripeAccount(accountId: string): Promise<string | null> {
  const [route] = await getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`set local role appointment_app`);
    return transaction.select({ organizationId: tenantRoute.organizationId }).from(tenantRoute)
      .where(eq(tenantRoute.stripeAccountId, accountId)).limit(1);
  });
  return route?.organizationId ?? null;
}

export async function listUserWorkspaces(userId: string) {
  return withUser(userId, (transaction) => transaction
    .select({
      organizationId: userWorkspaceIndex.organizationId,
      role: userWorkspaceIndex.role,
      slug: tenantRoute.slug,
    })
    .from(userWorkspaceIndex)
    .innerJoin(tenantRoute, eq(userWorkspaceIndex.organizationId, tenantRoute.organizationId))
    .where(eq(tenantRoute.status, "ACTIVE")));
}
