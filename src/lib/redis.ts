import { Redis } from "@upstash/redis";

import { getEnv } from "@/lib/env";

let redis: Redis | undefined;

/** Create one Upstash REST client per server runtime. */
export function getRedis(): Redis {
  if (redis) return redis;

  const env = getEnv();
  redis = new Redis({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
  });
  return redis;
}
