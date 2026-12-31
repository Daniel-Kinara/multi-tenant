import { config } from "dotenv";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { z } from "zod";

import { logger } from "@/lib/logger";

config({ path: [".env.local", ".env"] });

const databaseUrlSchema = z.string().url().refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "postgres:" || protocol === "postgresql:";
});

async function main(): Promise<void> {
  const databaseUrl = databaseUrlSchema.parse(
    process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL,
  );
  const migrationDirectory = path.resolve(process.cwd(), "drizzle/migrations");
  const migrationFiles = (await readdir(migrationDirectory))
    .filter((file) => /^\d+_[a-z0-9_-]+\.sql$/i.test(file))
    .sort();

  if (migrationFiles.length === 0) {
    throw new Error(`No SQL migrations found in ${migrationDirectory}`);
  }

  const client = postgres(databaseUrl, {
    max: 1,
    connect_timeout: 10,
    prepare: false,
    ...(process.env.NODE_ENV === "production" ? { ssl: "require" as const } : {}),
  });

  try {
    await client.unsafe(`
      CREATE TABLE IF NOT EXISTS public.app_migration (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    for (const file of migrationFiles) {
      const existing = await client`
        SELECT name FROM public.app_migration WHERE name = ${file} LIMIT 1
      `;
      if (existing.length > 0) continue;

      const migrationSql = await readFile(path.join(migrationDirectory, file), "utf8");
      await client.begin(async (transaction) => {
        await transaction.unsafe(migrationSql);
        await transaction`
          INSERT INTO public.app_migration (name) VALUES (${file})
        `;
      });

      logger.info({ migration: file }, "Database migration applied");
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  logger.error({ errorType: error instanceof Error ? error.name : "UnknownError" }, "Database migration failed");
  process.exitCode = 1;
});
