import "dotenv/config";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Client } from "pg";

const backendDirectory = process.cwd();
const frontendDirectory = path.resolve(backendDirectory, "..", "frontend");
const runId = randomUUID().replace(/-/g, "");
const emailPrefix = `playwright-e2e-${runId}-`;
const databaseName = `ai_knowledge_hub_test_browser_${runId}`;
const uploadDirectory = path.resolve(
  backendDirectory,
  `.browser-e2e-uploads-${runId}`,
);

function runNpmScript(
  directory: string,
  scriptName: string,
): number {
  const npmExecPath = process.env.npm_execpath;
  const result = npmExecPath
    ? spawnSync(process.execPath, [npmExecPath, "run", scriptName], {
        cwd: directory,
        env: process.env,
        stdio: "inherit",
      })
    : spawnSync(
        process.platform === "win32" ? "npm.cmd" : "npm",
        ["run", scriptName],
        {
          cwd: directory,
          env: process.env,
          stdio: "inherit",
          shell: process.platform === "win32",
        },
      );

  if (result.error) {
    const errorCode =
      "code" in result.error && typeof result.error.code === "string"
        ? result.error.code
        : result.error.name;
    console.error(`Could not run ${scriptName} (${errorCode}).`);
    return 1;
  }
  return result.status ?? 1;
}

async function createIsolatedDatabase(): Promise<void> {
  const configuredUrl = new URL(process.env.DATABASE_URL ?? "");
  const localHosts = ["localhost", "127.0.0.1", "::1"];
  if (!localHosts.includes(configuredUrl.hostname.toLowerCase())) {
    throw new Error("Browser E2E requires a local PostgreSQL server.");
  }

  const adminUrl = new URL(configuredUrl);
  adminUrl.pathname = "/postgres";
  const admin = new Client({ connectionString: adminUrl.toString() });
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await admin.end();
  }

  const testUrl = new URL(configuredUrl);
  testUrl.pathname = `/${databaseName}`;
  process.env.DATABASE_URL = testUrl.toString();
  process.env.UPLOAD_DIR = uploadDirectory;
  process.env.BROWSER_E2E_RUN_ID = runId;
  process.env.BROWSER_E2E_EMAIL_PREFIX = emailPrefix;
  process.env.PORT = "3000";
  process.env.FRONTEND_URL = "http://localhost:5173";
  process.env.VITE_API_URL = "/api";
  process.env.NODE_ENV = "test";
  console.log(`Created isolated browser test database: ${databaseName}`);
}

async function cleanTestResources(databaseCreated: boolean): Promise<void> {
  const cleanupErrors: unknown[] = [];
  if (databaseCreated) {
    try {
      const [{ db, closeDatabaseConnection }, { users }, { like }] =
        await Promise.all([
          import("../src/database/client"),
          import("../src/database/schema"),
          import("drizzle-orm"),
        ]);
      try {
        await db
          .delete(users)
          .where(like(users.email, `${emailPrefix}%`));
      } finally {
        await closeDatabaseConnection();
      }
    } catch (error) {
      cleanupErrors.push(error);
    }
  }

  const expectedUploadDirectory = path.resolve(
    backendDirectory,
    `.browser-e2e-uploads-${runId}`,
  );
  if (uploadDirectory !== expectedUploadDirectory) {
    cleanupErrors.push(new Error("Refusing to clean an unexpected upload directory."));
  } else {
    try {
      await rm(uploadDirectory, { recursive: true, force: true });
    } catch (error) {
      cleanupErrors.push(error);
    }
  }

  if (databaseCreated) {
    try {
      const configuredUrl = new URL(process.env.DATABASE_URL ?? "");
      const actualDatabase = decodeURIComponent(configuredUrl.pathname.slice(1));
      if (actualDatabase !== databaseName) {
        throw new Error("Refusing to remove an unexpected test database.");
      }

      const adminUrl = new URL(configuredUrl);
      adminUrl.pathname = "/postgres";
      const admin = new Client({ connectionString: adminUrl.toString() });
      try {
        await admin.connect();
        await admin.query(
          "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
          [databaseName],
        );
        await admin.query(`DROP DATABASE "${databaseName}"`);
      } finally {
        await admin.end();
      }
      console.log("Removed isolated browser test database.");
    } catch (error) {
      cleanupErrors.push(error);
    }
  }

  if (cleanupErrors.length > 0) {
    throw new AggregateError(cleanupErrors, "One or more browser E2E cleanup actions failed.");
  }
}

async function main(): Promise<void> {
  let databaseCreated = false;
  let exitCode = 1;
  try {
    await createIsolatedDatabase();
    databaseCreated = true;
    const migrationResult = runNpmScript(backendDirectory, "db:migrate");
    if (migrationResult !== 0) {
      throw new Error(`Test database migration failed with exit code ${migrationResult}.`);
    }
    exitCode = runNpmScript(frontendDirectory, "test:e2e");
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Browser E2E setup failed.",
    );
    exitCode = 1;
  } finally {
    try {
      await cleanTestResources(databaseCreated);
    } catch (error) {
      console.error(
        error instanceof Error
          ? `Browser E2E cleanup failed: ${error.message}`
          : "Browser E2E cleanup failed.",
      );
      exitCode = 1;
    }
  }

  if (exitCode !== 0) {
    process.exitCode = exitCode;
    return;
  }
  console.log("Browser E2E completed; isolated test resources were removed.");
}

void main();
