import pino from "pino";

const redacted = "[REDACTED]";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: {
    service: "appointment-booking-saas",
    environment: process.env.NODE_ENV ?? "development",
  },
  redact: {
    paths: [
      "authorization",
      "cookie",
      "password",
      "token",
      "accessToken",
      "refreshToken",
      "email",
      "phone",
      "customerName",
      "fullName",
      "req.headers.authorization",
      "req.headers.cookie",
      "headers.authorization",
      "headers.cookie",
      "**.authorization",
      "**.cookie",
      "**.password",
      "**.token",
      "**.accessToken",
      "**.refreshToken",
      "**.email",
      "**.phone",
      "**.customerName",
      "**.fullName",
    ],
    censor: redacted,
  },
});
