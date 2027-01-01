import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { after } from "next/server";
import { Resend } from "resend";

import { account, session, user, verification } from "@/db/schema";
import { getDatabase } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { logger as appLogger } from "@/lib/logger";

const env = getEnv();
const baseURL = env.BETTER_AUTH_URL ?? (
  env.NODE_ENV === "production"
    ? `https://${env.APP_DOMAIN}`
    : `http://${env.APP_DOMAIN}:3000`
);

const socialProviders = {
  ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
    : {}),
  ...(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET
    ? {
        microsoft: {
          clientId: env.MICROSOFT_CLIENT_ID,
          clientSecret: env.MICROSOFT_CLIENT_SECRET,
          tenantId: "common",
        },
      }
    : {}),
};

const trustedOrigins = env.NODE_ENV === "production"
  ? [baseURL]
  : [baseURL, "http://localhost:3000", "http://127.0.0.1:3000"];

export const auth = betterAuth({
  appName: "Appointment Booking",
  baseURL,
  secret: env.BETTER_AUTH_SECRET,
  // Better Auth's default query errors may include SQL parameters. Keep useful
  // severity and error type while never forwarding its message or raw arguments.
  logger: {
    level: "warn",
    log: (level, _message, ...args) => {
      const error = args.find((value): value is Error => value instanceof Error);
      const fields = {
        component: "better-auth",
        ...(error ? { errorType: error.name } : {}),
      };
      if (level === "error") appLogger.error(fields, "Better Auth operation failed");
      else if (level === "warn") appLogger.warn(fields, "Better Auth reported a warning");
    },
  },
  trustedOrigins,
  database: drizzleAdapter(getDatabase(), {
    provider: "pg",
    schema: { user, session, account, verification },
  }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    minPasswordLength: 12,
    maxPasswordLength: 128,
  },
  emailVerification: {
    sendOnSignUp: false,
    sendVerificationEmail: async ({ user: recipient, url }) => {
      if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
        throw new Error("Email verification delivery is not configured.");
      }
      const resend = new Resend(env.RESEND_API_KEY);
      const result = await resend.emails.send({
        from: env.EMAIL_FROM,
        to: recipient.email,
        subject: "Verify your email address",
        text: `Use this one-time link to verify your email address: ${url}`,
      });
      if (result.error) throw new Error("Email verification delivery failed.");
    },
  },
  socialProviders,
  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
    // Keep signup responsive while Next.js safely finishes the verification email
    // after sending the HTTP response. Errors remain logged by Better Auth.
    backgroundTasks: {
      handler: (promise) => after(() => promise),
    },
  },
  session: {
    expiresIn: 60 * 60 * 12,
    updateAge: 60 * 30,
  },
  plugins: [nextCookies()],
});
