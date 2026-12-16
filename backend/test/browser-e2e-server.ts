import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import path from "node:path";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import {
  checkDatabaseConnection,
  closeDatabaseConnection,
} from "../src/database/client";
import type { ChatAnswerInput } from "../src/services/rag.service";
import { EMBEDDING_DIMENSIONS } from "../src/services/document-chunks.service";

const runId = process.env.BROWSER_E2E_RUN_ID;
const databaseName = decodeURIComponent(new URL(env.DATABASE_URL).pathname.slice(1));
if (
  !runId ||
  !/^[0-9a-f]{32}$/i.test(runId) ||
  databaseName !== `ai_knowledge_hub_test_browser_${runId}` ||
  path.resolve(env.UPLOAD_DIR) !==
    path.resolve(process.cwd(), `.browser-e2e-uploads-${runId}`)
) {
  throw new Error("Refusing to start browser test server without isolated test resources.");
}

function unitVector(index: number): number[] {
  const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0);
  vector[index] = 1;
  return vector;
}

const embeddings: EmbeddingsInterface<number[]> = {
  async embedDocuments(texts) {
    return texts.map(() => unitVector(0));
  },
  async embedQuery(question) {
    return unitVector(/\b(?:annual|marketing|budget)\b/i.test(question) ? 1 : 0);
  },
};

function createAnswer(input: ChatAnswerInput): string {
  if (!input.context.includes("BROWSER_KNOWLEDGE")) {
    return "The uploaded document context is available.";
  }
  if (/\bpurpose\b/i.test(input.question)) {
    return "It supports deterministic browser end-to-end testing.";
  }
  return "The project location is Harbor City.";
}

async function start(): Promise<void> {
  await checkDatabaseConnection();
  const app = createApp(() => embeddings, () => async (input) => createAnswer(input));
  const server = app.listen(env.PORT);
  await new Promise<void>((resolve, reject) => {
    const handleError = (error: Error) => {
      server.removeListener("listening", handleListening);
      reject(error);
    };
    const handleListening = () => {
      server.removeListener("error", handleError);
      resolve();
    };
    server.once("error", handleError);
    server.once("listening", handleListening);
  });
  console.log(`Browser E2E API listening on port ${env.PORT}`);

  let stopping = false;
  const stop = async () => {
    if (stopping) {
      return;
    }
    stopping = true;

    try {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    } catch (error) {
      console.error("Could not close the browser E2E HTTP server.", error);
      process.exitCode = 1;
    }

    try {
      await closeDatabaseConnection();
    } catch (error) {
      console.error("Could not close the browser E2E database pool.", error);
      process.exitCode = 1;
    }
  };
  server.on("error", (error) => {
    console.error("Browser E2E HTTP server error.", error);
    process.exitCode = 1;
    void stop();
  });
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
}

void start().catch(async (error: unknown) => {
  console.error("Could not start browser E2E API.", error);
  await closeDatabaseConnection();
  process.exitCode = 1;
});
