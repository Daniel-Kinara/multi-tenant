import assert from "node:assert/strict";
import test from "node:test";

import { shouldRateLimitAuthRequest } from "@/lib/auth-rate-limit";
import { signInInputSchema, signUpInputSchema } from "@/lib/validation/auth";

test("signup trims the name and canonicalizes the email", () => {
  const result = signUpInputSchema.parse({
    name: "  Amina Wanjiku  ",
    email: "  AMINA@example.com ",
    password: "a-safe-password-12",
  });

  assert.equal(result.name, "Amina Wanjiku");
  assert.equal(result.email, "amina@example.com");
});

test("signup rejects blank names, malformed email, and passwords shorter than eight characters", () => {
  assert.equal(signUpInputSchema.safeParse({ name: "  ", email: "user@example.com", password: "long-enough-12" }).success, false);
  assert.equal(signUpInputSchema.safeParse({ name: "Amina", email: "not-an-email", password: "long-enough-12" }).success, false);
  assert.equal(signUpInputSchema.safeParse({ name: "Amina", email: "user@example.com", password: "1234567" }).success, false);
  assert.equal(signUpInputSchema.safeParse({ name: "Amina", email: "user@example.com", password: "12345678" }).success, true);
});

test("sign in accepts valid existing passwords without applying the signup minimum", () => {
  const result = signInInputSchema.parse({ email: " USER@example.com ", password: "older-pass" });

  assert.equal(result.email, "user@example.com");
  assert.equal(result.password, "older-pass");
});

test("both auth schemas reject passwords longer than the configured limit", () => {
  const password = "x".repeat(129);

  assert.equal(signUpInputSchema.safeParse({ name: "Amina", email: "user@example.com", password }).success, false);
  assert.equal(signInInputSchema.safeParse({ email: "user@example.com", password }).success, false);
});

test("auth mutations remain rate limited while reads and callbacks avoid the Redis round trip", () => {
  assert.equal(shouldRateLimitAuthRequest(new Request("http://localhost/api/auth/sign-up/email", { method: "POST" })), true);
  assert.equal(shouldRateLimitAuthRequest(new Request("http://localhost/api/auth/sign-in/email", { method: "POST" })), true);
  assert.equal(shouldRateLimitAuthRequest(new Request("http://localhost/api/auth/forget-password", { method: "POST" })), true);
  assert.equal(shouldRateLimitAuthRequest(new Request("http://localhost/api/auth/get-session")), false);
  assert.equal(shouldRateLimitAuthRequest(new Request("http://localhost/api/auth/verify-email?token=one-time")), false);
  assert.equal(shouldRateLimitAuthRequest(new Request("http://localhost/api/auth/sign-in/email")), false);
});
