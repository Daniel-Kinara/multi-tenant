import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { getEnv } from "@/lib/env";

let database: ReturnType<typeof drizzle> | undefined;

/** Lazily create the shared Drizzle client so builds don't need production secrets. */
export function getDatabase() {
  if (database) return database;

  const env = getEnv();
  const client = postgres(env.DATABASE_URL, {
    max: env.NODE_ENV === "production" ? 5 : 10,
    connect_timeout: 5,
    idle_timeout: 20,
    prepare: false,
    ...(env.NODE_ENV === "production" ? { ssl: "require" as const } : {}),
  });

  database = drizzle(client);
  return database;
}
