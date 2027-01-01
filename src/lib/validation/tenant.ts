import { z } from "zod";

import { KENYA_TIME_ZONE } from "@/lib/timezone";

export const tenantSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, "Workspace address must be at least 2 characters.")
  .max(63, "Workspace address must be 63 characters or fewer.")
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "Use letters and numbers with hyphens between words. Do not start or end with a hyphen.")
  .refine((slug) => !new Set(["www", "app", "dashboard", "api", "admin", "support"]).has(slug), {
    message: "That subdomain is reserved.",
  });

export const createOrganizationSchema = z.object({
  name: z.string().trim()
    .min(2, "Workspace name must be at least 2 characters.")
    .max(160, "Workspace name must be 160 characters or fewer."),
  slug: tenantSlugSchema,
  defaultTimezone: z.literal(KENYA_TIME_ZONE),
  currency: z.literal("KES"),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
