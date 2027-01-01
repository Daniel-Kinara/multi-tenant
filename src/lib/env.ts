import { z } from "zod";
import { hostnameSchema } from "@/lib/routing-env";

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_DOMAIN: hostnameSchema,
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.string().url().optional(),
    DATABASE_URL: z
      .string()
      .trim()
      .url()
      .refine((value) => {
        const protocol = new URL(value).protocol;
        return protocol === "postgres:" || protocol === "postgresql:";
      }, "must use the postgres:// or postgresql:// protocol"),
    MIGRATION_DATABASE_URL: z
      .string()
      .trim()
      .url()
      .refine((value) => {
        const protocol = new URL(value).protocol;
        return protocol === "postgres:" || protocol === "postgresql:";
      }, "must use the postgres:// or postgresql:// protocol")
      .optional(),
    UPSTASH_REDIS_REST_URL: z
      .string()
      .trim()
      .url()
      .refine((value) => new URL(value).protocol === "https:", "must use HTTPS"),
    UPSTASH_REDIS_REST_TOKEN: z.string().trim().min(1),
    STRIPE_SECRET_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().startsWith("sk_").optional()),
    STRIPE_WEBHOOK_SECRET: z.preprocess((value) => value === "" ? undefined : value, z.string().startsWith("whsec_").optional()),
    STRIPE_CONNECT_WEBHOOK_SECRET: z.preprocess((value) => value === "" ? undefined : value, z.string().startsWith("whsec_").optional()),
    STRIPE_PLATFORM_FEE_BPS: z.preprocess((value) => value === "" || value === undefined ? undefined : value, z.coerce.number().int().min(0).max(3000).optional()),
    STRIPE_PUBLISHABLE_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().startsWith("pk_").optional()),
    RESEND_API_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().startsWith("re_").optional()),
    EMAIL_FROM: z.preprocess((value) => value === "" ? undefined : value, z.string().email().optional()),
    SUPPORT_EMAIL: z.preprocess((value) => value === "" ? undefined : value, z.string().email().optional()),
    PLATFORM_LEGAL_NAME: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1).max(200).optional()),
    LEGAL_JURISDICTION: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(2).max(120).optional()),
    PRIVACY_EMAIL: z.preprocess((value) => value === "" ? undefined : value, z.string().email().optional()),
    SOLO_PRICE_MONTHLY_MINOR: z.preprocess((value) => value === "" || value === undefined ? undefined : value, z.coerce.number().int().min(0).optional()),
    TEAM_PRICE_MONTHLY_MINOR: z.preprocess((value) => value === "" || value === undefined ? undefined : value, z.coerce.number().int().min(0).optional()),
    INNGEST_EVENT_KEY: z.string().optional(),
    INNGEST_SIGNING_KEY: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_CALENDAR_CLIENT_ID: z.string().optional(),
    GOOGLE_CALENDAR_CLIENT_SECRET: z.string().optional(),
    MICROSOFT_CLIENT_ID: z.string().optional(),
    MICROSOFT_CLIENT_SECRET: z.string().optional(),
    MICROSOFT_CALENDAR_CLIENT_ID: z.string().optional(),
    MICROSOFT_CALENDAR_CLIENT_SECRET: z.string().optional(),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_FROM_NUMBER: z.string().optional(),
    TOKEN_ENCRYPTION_KEY: z.preprocess((value) => value === "" ? undefined : value, z.string().regex(/^[A-Za-z0-9+/]{43}=$/).optional()),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
  })
  .superRefine((value, context) => {
    // Next sets NODE_ENV=production while compiling `next build`. Treat that
    // phase as a build, not a live production server, so local .env.local values
    // can be used for build checks without weakening production runtime rules.
    const isProductionBuild = process.env.NEXT_PHASE === "phase-production-build";
    const isProductionRuntime = value.NODE_ENV === "production" && !isProductionBuild;

    if (isProductionRuntime && value.APP_DOMAIN === "localhost") {
      context.addIssue({
        code: "custom",
        path: ["APP_DOMAIN"],
        message: "must be a public DNS hostname in production",
      });
    }
    if (isProductionRuntime && value.BETTER_AUTH_URL) {
      if (new URL(value.BETTER_AUTH_URL).protocol !== "https:") {
        context.addIssue({
          code: "custom",
          path: ["BETTER_AUTH_URL"],
          message: "must use HTTPS in production",
        });
      }
    }
    // Optional integrations stay disabled until complete in development. The
    // integration handlers already require every credential before use.
    if (isProductionRuntime && Boolean(value.GOOGLE_CLIENT_ID) !== Boolean(value.GOOGLE_CLIENT_SECRET)) {
      context.addIssue({
        code: "custom",
        path: ["GOOGLE_CLIENT_SECRET"],
        message: "must be set together with GOOGLE_CLIENT_ID",
      });
    }
    if (isProductionRuntime && Boolean(value.MICROSOFT_CLIENT_ID) !== Boolean(value.MICROSOFT_CLIENT_SECRET)) {
      context.addIssue({
        code: "custom",
        path: ["MICROSOFT_CLIENT_SECRET"],
        message: "must be set together with MICROSOFT_CLIENT_ID",
      });
    }
    if (isProductionRuntime && Boolean(value.GOOGLE_CALENDAR_CLIENT_ID) !== Boolean(value.GOOGLE_CALENDAR_CLIENT_SECRET)) {
      context.addIssue({ code: "custom", path: ["GOOGLE_CALENDAR_CLIENT_SECRET"], message: "must be set with GOOGLE_CALENDAR_CLIENT_ID" });
    }
    if (isProductionRuntime && Boolean(value.MICROSOFT_CALENDAR_CLIENT_ID) !== Boolean(value.MICROSOFT_CALENDAR_CLIENT_SECRET)) {
      context.addIssue({ code: "custom", path: ["MICROSOFT_CALENDAR_CLIENT_SECRET"], message: "must be set with MICROSOFT_CALENDAR_CLIENT_ID" });
    }
    const twilioFields = [value.TWILIO_ACCOUNT_SID, value.TWILIO_AUTH_TOKEN, value.TWILIO_FROM_NUMBER];
    if (isProductionRuntime && twilioFields.some(Boolean) && !twilioFields.every(Boolean)) {
      context.addIssue({ code: "custom", path: ["TWILIO_ACCOUNT_SID"], message: "all Twilio credentials must be set together" });
    }
  });

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | undefined;

/** Parse only the variables this application owns; never include values in errors. */
export function getEnv(): Env {
  if (cachedEnv) return cachedEnv;

  // Read only owned variables; unrelated host and platform settings are ignored.
  const result = envSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    APP_DOMAIN: process.env.APP_DOMAIN,
    DATABASE_URL: process.env.DATABASE_URL,
    MIGRATION_DATABASE_URL: process.env.MIGRATION_DATABASE_URL,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    LOG_LEVEL: process.env.LOG_LEVEL,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    STRIPE_CONNECT_WEBHOOK_SECRET: process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
    STRIPE_PLATFORM_FEE_BPS: process.env.STRIPE_PLATFORM_FEE_BPS,
    STRIPE_PUBLISHABLE_KEY: process.env.STRIPE_PUBLISHABLE_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    SUPPORT_EMAIL: process.env.SUPPORT_EMAIL,
    PLATFORM_LEGAL_NAME: process.env.PLATFORM_LEGAL_NAME,
    LEGAL_JURISDICTION: process.env.LEGAL_JURISDICTION,
    PRIVACY_EMAIL: process.env.PRIVACY_EMAIL,
    SOLO_PRICE_MONTHLY_MINOR: process.env.SOLO_PRICE_MONTHLY_MINOR,
    TEAM_PRICE_MONTHLY_MINOR: process.env.TEAM_PRICE_MONTHLY_MINOR,
    INNGEST_EVENT_KEY: process.env.INNGEST_EVENT_KEY,
    INNGEST_SIGNING_KEY: process.env.INNGEST_SIGNING_KEY,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    GOOGLE_CALENDAR_CLIENT_ID: process.env.GOOGLE_CALENDAR_CLIENT_ID,
    GOOGLE_CALENDAR_CLIENT_SECRET: process.env.GOOGLE_CALENDAR_CLIENT_SECRET,
    MICROSOFT_CLIENT_ID: process.env.MICROSOFT_CLIENT_ID,
    MICROSOFT_CLIENT_SECRET: process.env.MICROSOFT_CLIENT_SECRET,
    MICROSOFT_CALENDAR_CLIENT_ID: process.env.MICROSOFT_CALENDAR_CLIENT_ID,
    MICROSOFT_CALENDAR_CLIENT_SECRET: process.env.MICROSOFT_CALENDAR_CLIENT_SECRET,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_FROM_NUMBER: process.env.TWILIO_FROM_NUMBER,
    TOKEN_ENCRYPTION_KEY: process.env.TOKEN_ENCRYPTION_KEY,
  });
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment: ${details}`);
  }

  cachedEnv = result.data;
  return cachedEnv;
}
