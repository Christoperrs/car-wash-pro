import type { Config } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { jsonResponse } from "./lib/security.mts";

const db = getDatabase();

export default async () => {
  const start = Date.now();
  try {
    await db.sql`SELECT 1 AS ok`;
    const dbLatencyMs = Date.now() - start;
    return jsonResponse({
      status: "ok",
      db: "connected",
      dbLatencyMs,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Health check DB error:", err);
    return jsonResponse(
      {
        status: "degraded",
        db: "error",
        dbLatencyMs: Date.now() - start,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
};

export const config: Config = {
  path: "/api/health",
  method: ["GET"],
};
