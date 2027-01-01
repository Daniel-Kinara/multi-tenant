import { z } from "zod";

export const hostnameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((hostname) => {
    if (hostname === "localhost") return true;
    if (hostname.length > 253 || !hostname.includes(".")) return false;

    return hostname.split(".").every((label) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    );
  }, "must be a valid DNS hostname (use localhost for local development)");

const routingEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_DOMAIN: hostnameSchema,
  })
  .superRefine((value, context) => {
    const isProductionBuild = process.env.NEXT_PHASE === "phase-production-build";
    if (value.NODE_ENV === "production" && !isProductionBuild && value.APP_DOMAIN === "localhost") {
      context.addIssue({
        code: "custom",
        path: ["APP_DOMAIN"],
        message: "must be a public DNS hostname in production",
      });
    }
  });

export type RoutingEnv = z.infer<typeof routingEnvSchema>;

let cachedRoutingEnv: RoutingEnv | undefined;

/** Edge middleware only receives routing configuration, never database or Redis secrets. */
export function getRoutingEnv(): RoutingEnv {
  if (cachedRoutingEnv) return cachedRoutingEnv;

  const result = routingEnvSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    APP_DOMAIN: process.env.APP_DOMAIN,
  });
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid routing environment: ${details}`);
  }

  cachedRoutingEnv = result.data;
  return cachedRoutingEnv;
}
