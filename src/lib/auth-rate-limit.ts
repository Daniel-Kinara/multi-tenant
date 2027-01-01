const rateLimitedAuthPaths = new Set([
  "/api/auth/sign-in/email",
  "/api/auth/sign-in/social",
  "/api/auth/sign-up/email",
  "/api/auth/forget-password",
  "/api/auth/reset-password",
  "/api/auth/send-verification-email",
]);

/** Keep Redis off session reads and callback requests while protecting auth mutations. */
export function shouldRateLimitAuthRequest(request: Pick<Request, "method" | "url">): boolean {
  return request.method.toUpperCase() === "POST" && rateLimitedAuthPaths.has(new URL(request.url).pathname);
}
