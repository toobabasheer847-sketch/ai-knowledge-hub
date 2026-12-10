import { checkDatabaseConnection } from "../database/client";

export async function getHealthStatus() {
  try {
    await checkDatabaseConnection();
    return {
      status: "ok" as const,
      service: "ai-knowledge-hub-api",
      database: "connected" as const,
    };
  } catch {
    return {
      status: "degraded" as const,
      service: "ai-knowledge-hub-api",
      database: "unavailable" as const,
    };
  }
}
