import Stripe from "stripe";

import { getEnv } from "@/lib/env";

let stripe: Stripe | undefined;

export function getStripe(): Stripe {
  const secretKey = getEnv().STRIPE_SECRET_KEY;
  if (!secretKey) throw new Error("Stripe payments are not configured.");
  stripe ??= new Stripe(secretKey);
  return stripe;
}

export function stripeConfigured(): boolean {
  return Boolean(getEnv().STRIPE_SECRET_KEY && getEnv().STRIPE_WEBHOOK_SECRET);
}
