import { Ratelimit } from "@upstash/ratelimit";
import { createHash } from "node:crypto";

import { getRedis } from "@/lib/redis";

type LimitRule = { limit: number; windowSeconds: number };

const limiters = new Map<string, Ratelimit>();

function limiterFor(bucket: string, rule: LimitRule): Ratelimit {
  const key = `${bucket}:${rule.limit}:${rule.windowSeconds}`;
  const cached = limiters.get(key);
  if (cached) return cached;

  const limiter = new Ratelimit({
    redis: getRedis(),
    limiter: Ratelimit.slidingWindow(rule.limit, `${rule.windowSeconds} s`),
    prefix: `booking-saas:rate-limit:${bucket}:${rule.limit}:${rule.windowSeconds}`,
    analytics: false,
  });
  limiters.set(key, limiter);
  return limiter;
}

function callerKey(request: Request): string {
  // Only trust the single address normalized by the deployment proxy. Forwarded-For
  // can contain caller-controlled values when the origin is reachable directly.
  const trustedIp = request.headers.get("x-real-ip")?.trim() || "unknown";
  const digest = createHash("sha256").update(trustedIp).digest("hex").slice(0, 32);
  return digest;
}

export async function rateLimitResponse(
  request: Request,
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<Response | null> {
  const result = await limiterFor(bucket, { limit, windowSeconds }).limit(callerKey(request));
  if (result.success) return null;

  const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
  return Response.json(
    { error: "Too many requests. Please try again shortly." },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(retryAfterSeconds),
        "RateLimit-Limit": String(result.limit),
        "RateLimit-Remaining": String(result.remaining),
      },
    },
  );
}
