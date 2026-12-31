import { z } from "zod";

export const tenantSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(63)
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/)
  .refine((slug) => !new Set(["www", "app", "dashboard", "api", "admin", "support"]).has(slug), {
    message: "That subdomain is reserved.",
  });

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: tenantSlugSchema,
  defaultTimezone: z.string().trim().min(1).max(64),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
}).superRefine((value, context) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value.defaultTimezone }).format(new Date(0));
  } catch {
    context.addIssue({
      code: "custom",
      path: ["defaultTimezone"],
      message: "Choose a valid IANA timezone.",
    });
  }
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
