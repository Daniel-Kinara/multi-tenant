import assert from "node:assert/strict";
import test from "node:test";

import { KENYA_TIME_ZONE } from "@/lib/timezone";
import { createOrganizationSchema } from "@/lib/validation/tenant";

test("workspace setup accepts Kenya's timezone", () => {
  const result = createOrganizationSchema.safeParse({
    name: "Nairobi Studio",
    slug: "nairobi-studio",
    defaultTimezone: KENYA_TIME_ZONE,
    currency: "KES",
  });

  assert.equal(result.success, true);
});

test("workspace setup rejects non-Kenyan timezones", () => {
  const result = createOrganizationSchema.safeParse({
    name: "Nairobi Studio",
    slug: "nairobi-studio",
    defaultTimezone: "America/New_York",
    currency: "KES",
  });

  assert.equal(result.success, false);
});

test("workspace address errors give usable guidance instead of exposing the regex", () => {
  const result = createOrganizationSchema.safeParse({
    name: "Nairobi Studio",
    slug: "bad address",
    defaultTimezone: KENYA_TIME_ZONE,
    currency: "KES",
  });

  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error.issues.find((issue) => issue.path[0] === "slug")?.message,
      "Use letters and numbers with hyphens between words. Do not start or end with a hyphen.");
  }
});

test("a missing workspace address reports that it is required", () => {
  const result = createOrganizationSchema.safeParse({
    name: "Nairobi Studio",
    slug: "",
    defaultTimezone: KENYA_TIME_ZONE,
    currency: "KES",
  });

  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error.issues.find((issue) => issue.path[0] === "slug")?.message,
      "Workspace address must be at least 2 characters.");
  }
});
