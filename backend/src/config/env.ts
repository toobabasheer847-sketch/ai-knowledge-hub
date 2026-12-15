import "dotenv/config";

const requiredEnvironmentVariables = [
  "DATABASE_URL",
  "JWT_SECRET",
  "FRONTEND_URL",
  "UPLOAD_DIR",
] as const;

type RequiredEnvironmentVariable =
  (typeof requiredEnvironmentVariables)[number];

function getRequiredEnvironmentVariable(
  name: RequiredEnvironmentVariable,
): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}.`);
  }

  return value;
}

const missingEnvironmentVariables = requiredEnvironmentVariables.filter(
  (name) => !process.env[name]?.trim(),
);

if (missingEnvironmentVariables.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missingEnvironmentVariables.join(", ")}. ` +
      "Copy backend/.env.example to backend/.env and set the values.",
  );
}

const portValue = process.env.PORT?.trim();
const port = portValue
  ? Number(portValue)
  : 3000;

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

const ragMaxCosineDistanceValue = process.env.RAG_MAX_COSINE_DISTANCE?.trim();
const ragMaxCosineDistance = ragMaxCosineDistanceValue
  ? Number(ragMaxCosineDistanceValue)
  : 0.4;
if (
  !Number.isFinite(ragMaxCosineDistance) ||
  ragMaxCosineDistance < 0 ||
  ragMaxCosineDistance > 2
) {
  throw new Error("RAG_MAX_COSINE_DISTANCE must be a number between 0 and 2.");
}

const openRouterBaseURL =
  process.env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1";
try {
  const parsedOpenRouterBaseURL = new URL(openRouterBaseURL);
  if (parsedOpenRouterBaseURL.protocol !== "https:") {
    throw new Error();
  }
} catch {
  throw new Error("OPENROUTER_BASE_URL must be a valid HTTPS URL.");
}

export const env = {
  PORT: port,
  NODE_ENV: process.env.NODE_ENV?.trim() || "development",
  DATABASE_URL: getRequiredEnvironmentVariable("DATABASE_URL"),
  JWT_SECRET: getRequiredEnvironmentVariable("JWT_SECRET"),
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY?.trim() || undefined,
  OPENROUTER_BASE_URL: openRouterBaseURL,
  FRONTEND_URL: getRequiredEnvironmentVariable("FRONTEND_URL"),
  UPLOAD_DIR: getRequiredEnvironmentVariable("UPLOAD_DIR"),
  RAG_MAX_COSINE_DISTANCE: ragMaxCosineDistance,
} as const;
