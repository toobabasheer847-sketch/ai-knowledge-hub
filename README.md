# AI Knowledge Hub – Document Intelligence & AI Chatbot

Initial project scaffold for the AI Knowledge Hub assignment. The repository
contains independently runnable React/TypeScript frontend and
Express/TypeScript backend applications.

## Prerequisites

- Node.js 20.19+ or 22.12+
- npm
- PostgreSQL with the `pgvector` extension available to the server

## Frontend

```powershell
cd frontend
npm install
npm run dev
```

The Vite development server prints its local URL when it starts.

## Backend

```powershell
cd backend
npm install
Copy-Item .env.example .env
npm run dev
```

Set the values in `backend/.env` before starting the API. `DATABASE_URL`,
`JWT_SECRET`, `OPENAI_API_KEY`, `FRONTEND_URL`, and `UPLOAD_DIR` are required;
`PORT` defaults to `3000`. `.env` is ignored by Git; do not commit credentials.

### PostgreSQL database

Create an empty database using `psql` or your PostgreSQL client:

```sql
CREATE DATABASE ai_knowledge_hub;
```

Set `DATABASE_URL` in `backend/.env` to the connection URL for that database,
for example `postgresql://postgres:your-password@localhost:5432/ai_knowledge_hub`.
Ensure the pgvector extension is installed on the PostgreSQL server; the first
migration enables it in this database.

### Drizzle migrations

From the `backend` directory, generate migrations after changing the schema and
apply pending migrations with:

```powershell
npm run db:generate -- --name=your_change
npm run db:migrate
```

The initial migration enables pgvector. The API health endpoint is
`GET http://localhost:3000/api/health`; it reports application and database
status and responds with HTTP `503` if the database is unreachable.

To build either app, run `npm run build` in its directory. To run its TypeScript
check, run `npm run typecheck` in its directory.

## Current scope

This phase adds PostgreSQL connectivity and Drizzle migration configuration.
Authentication, user/document tables, document upload, embeddings, and AI
functionality are not included yet.
