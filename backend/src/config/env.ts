import "dotenv/config";

const requiredEnvironmentVariables = [
  "DATABASE_URL",
  "JWT_SECRET",
  "OPENAI_API_KEY",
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

export const env = {
  PORT: port,
  NODE_ENV: process.env.NODE_ENV?.trim() || "development",
  DATABASE_URL: getRequiredEnvironmentVariable("DATABASE_URL"),
  JWT_SECRET: getRequiredEnvironmentVariable("JWT_SECRET"),
  OPENAI_API_KEY: getRequiredEnvironmentVariable("OPENAI_API_KEY"),
  FRONTEND_URL: getRequiredEnvironmentVariable("FRONTEND_URL"),
  UPLOAD_DIR: getRequiredEnvironmentVariable("UPLOAD_DIR"),
} as const;
