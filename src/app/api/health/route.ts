import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { getDatabase } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getRedis } from "@/lib/redis";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type DependencyStatus = "ok" | "unavailable";

async function checkDatabase(): Promise<void> {
  await getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`set local role appointment_app`);
    await transaction.execute(sql`select 1`);
  });
}

async function checkRedis(): Promise<void> {
  await getRedis().ping();
}

export async function GET(): Promise<NextResponse> {
  const [databaseResult, redisResult] = await Promise.allSettled([
    checkDatabase(),
    checkRedis(),
  ]);

  const database: DependencyStatus = databaseResult.status === "fulfilled" ? "ok" : "unavailable";
  const redis: DependencyStatus = redisResult.status === "fulfilled" ? "ok" : "unavailable";
  const ready = database === "ok" && redis === "ok";

  if (!ready) {
    if (databaseResult.status === "rejected") {
      logger.error({ dependency: "postgres", errorType: errorType(databaseResult.reason) }, "Readiness dependency check failed");
    }
    if (redisResult.status === "rejected") {
      logger.error({ dependency: "redis", errorType: errorType(redisResult.reason) }, "Readiness dependency check failed");
    }
  }

  return NextResponse.json(
    {
      status: ready ? "ok" : "unavailable",
      checks: { database, redis },
    },
    {
      status: ready ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

function errorType(error: unknown): string {
  return error instanceof Error ? error.name : "UnknownError";
}
