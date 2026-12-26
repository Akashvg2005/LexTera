import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export interface DatabaseClient {
  db: ReturnType<typeof drizzle<typeof schema>>;
  healthCheck: () => Promise<{ ok: boolean; latencyMs: number; detail?: string }>;
  close: () => Promise<void>;
}

export function createDatabaseClient(connectionString: string): DatabaseClient {
  const sql = postgres(connectionString, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 5,
  });
  const db = drizzle(sql, { schema });

  return {
    db,
    async healthCheck() {
      const start = performance.now();
      try {
        await sql`SELECT 1`;
        return { ok: true, latencyMs: Math.round(performance.now() - start) };
      } catch (err) {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - start),
          detail: err instanceof Error ? err.message : "Database ping failed",
        };
      }
    },
    async close() {
      await sql.end({ timeout: 5 });
    },
  };
}
