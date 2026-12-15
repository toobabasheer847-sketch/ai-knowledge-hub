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
`JWT_SECRET`, `FRONTEND_URL`, and `UPLOAD_DIR` are required;
`OPENROUTER_API_KEY` is required for PDF embedding and RAG but not for starting
the API. `OPENROUTER_BASE_URL` defaults to `https://openrouter.ai/api/v1`.
`PORT` defaults to `3000`. `.env` is ignored by Git; do not commit credentials.
Use a long, random value for `JWT_SECRET`. Set `NODE_ENV=production` when
deploying so authentication cookies are marked `Secure`.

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

### Phase 2 authentication

Apply the migrations from the backend directory with `npm run db:migrate`.
This preserves the original pgvector migration and adds `users` plus persisted
`auth_sessions` for revoking logged-out JWTs. Users have a unique normalized
email address, a bcrypt password hash, and a creation timestamp. The session
cookie is HttpOnly, SameSite=Lax, and Secure in production.

The authentication API is:

- `POST /api/auth/register` — create an account.
- `POST /api/auth/login` — create an authenticated cookie session.
- `GET /api/auth/me` — return the authenticated user's safe profile.
- `POST /api/auth/logout` — revoke the session and clear its cookie.

Run the API on port 3000 and the frontend on Vite's default port; the Vite
development server proxies `/api` requests to the backend. Set optional
`VITE_API_URL` when the frontend should call a different API base URL.
`FRONTEND_URL` must match the browser frontend origin for credentialed CORS.

The frontend provides `/register`, `/login`, and protected `/dashboard` and
`/documents` screens. Registration intentionally returns to login; session
checks use the HttpOnly cookie rather than storing a token in browser storage.
Documents can be created as metadata records or uploaded as PDFs from
`/documents/upload`.

The authenticated document API supports `GET` and `POST /api/documents` and
`GET`, `PUT`, and `DELETE /api/documents/:id`. List requests accept optional
`page` and `limit` query parameters and include per-user document statistics.
Run `npm run test:integration` in `backend` to exercise authentication and
document CRUD and PDF upload/text extraction against the configured real
PostgreSQL database after migrations have been applied. PDF uploads use
`POST /api/documents/upload` with multipart fields `file` and `title`. Uploaded
PDFs are limited to 10 MB and stored under `UPLOAD_DIR` with server-generated
names; extracted text is stored in PostgreSQL separately from the PDF. The
authenticated `GET /api/documents/:id` response includes extracted text, while
document lists omit it. Storage paths are never returned by the API, and
document deletion removes the associated local file. Successfully extracted
text is split into ordered 1000-character chunks with 150-character overlap and
embedded using OpenRouter's `openai/text-embedding-3-small` model (1536
dimensions). Chunks are stored separately in PostgreSQL with pgvector; vectors
are not returned by the document API. A failed embedding operation leaves the
document in `Failed` status and can be retried by its owner with
`POST /api/documents/:id/process`. Existing chunks are reused when their content
still matches the extracted text.

### Phase 6 RAG API

`POST /api/chat` requires authentication and accepts
`{"conversation_id":null,"question":"..."}`. It embeds the question with
`openai/text-embedding-3-small`, retrieves up to five chunks owned by the
signed-in user from successfully processed documents using pgvector cosine distance,
then answers with LangChain's `openai/gpt-4.1-mini` integration through
OpenRouter. Responses contain
only source document IDs and titles returned by PostgreSQL; embeddings and
conversation history are not exposed or persisted.

`RAG_MAX_COSINE_DISTANCE` optionally sets the maximum cosine distance for
retrieved chunks (default `0.4`, equivalent to cosine similarity of at least
`0.6`). This cutoff is applied before generation; an empty retrieval returns
the standard “could not find” response without an LLM request. Tune the value
against representative uploaded documents and questions for the deployment.
The backend integration suite includes mocked-provider PostgreSQL tests and a
real-provider end-to-end test that runs when `OPENROUTER_API_KEY` is configured.

### Phase 8 LangGraph workflow

`POST /api/chat` is executed through a LangGraph.js workflow using
`@langchain/langgraph` 1.7.9. The graph validates and analyzes the question,
retrieves owner-scoped Completed-document chunks through the existing Phase 6
vector service, evaluates them against `RAG_MAX_COSINE_DISTANCE`, conditionally
routes relevant context to grounded `openai/gpt-4.1-mini` answer generation or
routes irrelevant context to the no-LLM fallback, and then prepares the
compatible chat response. Chat and embedding calls use the configured
`OPENROUTER_API_KEY` and `OPENROUTER_BASE_URL`.

The workflow is independently testable with mocked retrieval and answer
dependencies. Its provider, routing, state, and source-deduplication tests run
through `npm run test:integration`. Live OpenRouter execution remains gated on
a valid `OPENROUTER_API_KEY`.

### Phase 9 conversation history

The additive `0005_add_conversations_and_messages` migration adds account-owned
conversations and ordered messages with structured source references. The
authenticated API exposes `POST/GET /api/conversations`,
`GET/DELETE /api/conversations/:id`, and
`GET /api/conversations/:id/messages`. Chat requests accept either a null
`conversation_id` (creating a titled conversation after successful AI
processing) or an existing conversation owned by the authenticated user.
User and assistant messages are committed together only after the LangGraph
workflow succeeds.

Follow-up requests pass at most the eight most recent messages (up to 1,200
characters each) to the workflow. Earlier user questions help prepare the
retrieval query; earlier assistant messages are explicitly treated as
untrusted context, never document evidence. Every turn still performs fresh
owner-scoped document retrieval. The frontend loads actual conversation
history, messages, and source references from the authenticated APIs.

To build either app, run `npm run build` in its directory. To run its TypeScript
check, run `npm run typecheck` in its directory.

## Current scope

The current scope includes Phase 1 PostgreSQL/pgvector setup, Phase 2 user
authentication, Phase 3 document metadata CRUD, Phase 4 PDF upload and text
extraction, Phase 5 document chunking and embeddings, and Phase 6 retrieval-
augmented generation. Phase 7 provides the client-side chatbot interface, and
Phase 8 provides the structured LangGraph RAG workflow. Phase 9 includes
database-backed conversation history.
