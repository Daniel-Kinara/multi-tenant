import { z } from "zod";

const hostnameSchema = z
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

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_DOMAIN: hostnameSchema,
    DATABASE_URL: z
      .string()
      .trim()
      .url()
      .refine((value) => {
        const protocol = new URL(value).protocol;
        return protocol === "postgres:" || protocol === "postgresql:";
      }, "must use the postgres:// or postgresql:// protocol"),
    UPSTASH_REDIS_REST_URL: z
      .string()
      .trim()
      .url()
      .refine((value) => new URL(value).protocol === "https:", "must use HTTPS"),
    UPSTASH_REDIS_REST_TOKEN: z.string().trim().min(1),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV === "production" && value.APP_DOMAIN === "localhost") {
      context.addIssue({
        code: "custom",
        path: ["APP_DOMAIN"],
        message: "must be a public DNS hostname in production",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | undefined;

/** Parse only the variables this application owns; never include values in errors. */
export function getEnv(): Env {
  if (cachedEnv) return cachedEnv;

  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment: ${details}`);
  }

  cachedEnv = result.data;
  return cachedEnv;
}
