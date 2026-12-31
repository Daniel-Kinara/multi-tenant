import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";

import { availabilityRule, organization, service, staff, staffService, tenantRoute } from "@/db/schema";
import { getEnv } from "@/lib/env";
import { getDatabase } from "@/lib/db";
import { withTenant, resolveActiveTenant } from "@/lib/tenant-db";

config({ path: [".env.local", ".env"] });

async function main(): Promise<void> {
  const env = getEnv();
  if (env.NODE_ENV === "production") {
    throw new Error("The demo seed is disabled in production.");
  }

  const slug = "demo";
  const existingOrganizationId = await resolveActiveTenant(slug);
  const organizationId = existingOrganizationId ?? randomUUID();

  const database = getDatabase();
  try {
    await withTenant(organizationId, async (transaction) => {
    if (!existingOrganizationId) {
      await transaction.insert(organization).values({
        id: organizationId,
        name: "Demo Studio",
        slug,
        status: "ACTIVE",
        defaultTimezone: "America/New_York",
        currency: "USD",
        cancellationPolicy: "Cancel at least 24 hours before the appointment for a deposit refund.",
      });
      await transaction.insert(tenantRoute).values({
        slug,
        organizationId,
        status: "ACTIVE",
      });
    }

    const [existingStaff] = await transaction
      .select({ id: staff.id })
      .from(staff)
      .where(eq(staff.organizationId, organizationId))
      .limit(1);

    const staffId = existingStaff?.id ?? randomUUID();
    if (!existingStaff) {
      await transaction.insert(staff).values({
        id: staffId,
        organizationId,
        displayName: "Alex Morgan",
        timezone: "America/New_York",
        active: true,
      });
    }

    const [existingService] = await transaction
      .select({ id: service.id })
      .from(service)
      .where(eq(service.organizationId, organizationId))
      .limit(1);

    if (!existingService) {
      const serviceId = randomUUID();
      await transaction.insert(service).values({
        id: serviceId,
        organizationId,
        slug: "consultation",
        name: "Initial consultation",
        description: "A 45-minute consultation with our team.",
        durationMinutes: 45,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 15,
        priceMinor: 7500,
        currency: "USD",
        depositType: "PERCENTAGE",
        depositValue: 2500,
        cancellationNoticeHours: 24,
        active: true,
      });
      await transaction.insert(staffService).values({ organizationId, staffId, serviceId });
    }

    const existingRules = await transaction
      .select({ id: availabilityRule.id })
      .from(availabilityRule)
      .where(eq(availabilityRule.staffId, staffId))
      .limit(1);
    if (existingRules.length === 0) {
      await transaction.insert(availabilityRule).values(
        [1, 2, 3, 4, 5].map((weekday) => ({
          organizationId,
          staffId,
          weekday,
          localStart: "09:00",
          localEnd: "17:00",
        })),
      );
    }
    });

    console.info("Development demo tenant is ready at demo.localhost:3000");
  } finally {
    await database.$client.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.name : "Seed failed");
  process.exitCode = 1;
});
