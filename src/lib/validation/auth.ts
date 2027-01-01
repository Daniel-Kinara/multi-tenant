import { z } from "zod";

const emailSchema = z.string().trim().max(254).email().transform((email) => email.toLowerCase());

export const signUpInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: z.string().min(12).max(128),
});

export const signInInputSchema = z.object({
  email: emailSchema,
  // Existing accounts may predate the current signup password policy.
  password: z.string().min(1).max(128),
});
