# AI Knowledge Hub

AI Knowledge Hub is a full-stack document intelligence application. Authenticated
users can upload and manage documents, extract and process their content, create
vector embeddings, and ask questions in a chatbot that grounds its answers in
their own documents. Documents, embeddings, conversations, and message source
references are persisted in PostgreSQL.

## Features

- JWT-based authentication using secure HttpOnly cookies and revocable database
  sessions.
- Per-user document metadata management, uploads, extraction status, details,
  retry of failed embedding processing, and deletion.
- Document ingestion for PDF, DOCX, XLSX, CSV, and TXT files.
- RAG chat with owner-scoped retrieval, source references, no-context fallback,
  and persisted conversation history.
- Responsive React interface for the dashboard, documents, and AI chat.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, TailwindCSS, React Router |
| Backend | Node.js, Express, TypeScript |
| Database and ORM | PostgreSQL, Drizzle ORM, Drizzle Kit |
| Vector storage | PostgreSQL `pgvector`, 1536-dimensional vectors |
| Authentication | JWT in HttpOnly cookies, bcrypt password hashes, persisted sessions |
| AI frameworks | LangChain.js and LangGraph.js |
| AI API gateway | OpenRouter (`https://openrouter.ai/api/v1`) |
| Chat model | `openai/gpt-4.1-mini` through OpenRouter |
| Embedding model | `openai/text-embedding-3-small` through OpenRouter |
| Testing | Node.js test runner, Vitest, Testing Library, Playwright |

OpenRouter is the configured gateway for both chat and embeddings. The
application does not call the direct OpenAI API.

## Prerequisites

- Node.js 20.19 or later, or 22.12 or later. This follows the Node engine
  requirement of the project's Vite 7 dependency.
- npm.
- PostgreSQL with the `pgvector` extension available to the database server.
- An OpenRouter API key to process uploaded documents and use live RAG chat.

## Installation and local development

Install and start each application independently in its own terminal. The
following PowerShell commands assume you start in the repository root.

### Backend

```powershell
Set-Location .\backend
npm install
Copy-Item .env.example .env
```

Set the required values in `backend/.env`, then apply the database migrations
(see [Database setup](#database-setup)) and start the API:

```powershell
npm run db:migrate
npm run dev
```

The API listens on port `3000` by default.

### Frontend

In another terminal:

```powershell
Set-Location .\frontend
npm install
npm run dev
```

Vite prints the frontend URL when it starts (normally
`http://localhost:5173`). In development, Vite proxies `/api` requests to the
backend at `http://localhost:3000`. If the frontend must use a different API
base URL, set the optional `VITE_API_URL` in the frontend's Vite environment.

## Environment configuration

The backend template is [`backend/.env.example`](backend/.env.example). Copy it
to `backend/.env` and replace its placeholders locally. Do not commit `.env` or
share credential values. The backend validates required values on startup.

| Variable | Required? | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection URL. The database must be reachable and support the `pgvector` extension used by the migrations. |
| `JWT_SECRET` | Yes | Secret used to sign and verify authentication JWTs. Keep it private and use a long, random value. |
| `FRONTEND_URL` | Yes | Exact frontend origin allowed by credentialed CORS, for example `http://localhost:5173`. |
| `UPLOAD_DIR` | Yes | Directory for uploaded document files. A relative path such as `uploads` is resolved from the backend process working directory. |
| `OPENROUTER_API_KEY` | Optional to start the API; required for live document embedding and RAG chat | OpenRouter credential used by both the embedding and chat integrations. |
| `OPENROUTER_BASE_URL` | No | OpenRouter API base URL; defaults to `https://openrouter.ai/api/v1`. Must be an HTTPS URL. |
| `PORT` | No | Backend listening port; defaults to `3000`. Must be an integer from 1 through 65535. |
| `NODE_ENV` | No | Runtime mode; defaults to `development`. Authentication cookies are marked `Secure` when set to `production`. |
| `RAG_MAX_COSINE_DISTANCE` | No | Maximum pgvector cosine distance for relevant retrieved chunks; defaults to `0.4` and accepts values from `0` to `2`. |
| `VITE_API_URL` | No | Frontend API base URL; defaults to `/api`, which uses the Vite development proxy. Set this through Vite's frontend environment when needed. |

`BROWSER_E2E_RUN_ID` and `BROWSER_E2E_EMAIL_PREFIX` are generated internally
by the browser E2E runner; they are not normal application settings.

## Database setup

Create a database in PostgreSQL. For example, using PowerShell with `psql`
available on `PATH`:

```powershell
psql -U postgres -c "CREATE DATABASE ai_knowledge_hub;"
```

Set `DATABASE_URL` in `backend/.env` to a PostgreSQL connection URL for that
database, using your own local connection details. The template's password is a
placeholder, not a credential. Ensure pgvector is installed on the PostgreSQL
server. The first migration enables the `vector` extension in the target
database.

From `backend`, apply all pending migrations:

```powershell
npm run db:migrate
```

The migration history currently includes:

- `0000_enable_pgvector`
- `0001_add_users_and_auth_sessions`
- `0002_add_documents`
- `0003_add_document_extracted_text`
- `0004_add_document_chunks`
- `0005_add_conversations_and_messages`

To generate a migration after changing the database schema, run from `backend`:

```powershell
npm run db:generate -- --name=your_change
npm run db:migrate
```

The API health endpoint is `GET http://localhost:3000/api/health`. It reports
application and database status, returning HTTP `503` if the database is
unreachable.

## Authentication and API

Registration and login are available at `/register` and `/login`. The
authenticated application includes `/dashboard`, `/documents`, and `/chat`.
Protected API routes require the `auth_token` cookie; the JWT is not stored in
browser storage. The cookie is HttpOnly, SameSite=Lax, and Secure in production.
Sessions expire after eight hours, and logout revokes the persisted session.

Authentication endpoints:

- `POST /api/auth/register` - create an account.
- `POST /api/auth/login` - sign in and set the authentication cookie.
- `GET /api/auth/me` - return the authenticated user's safe profile.
- `POST /api/auth/logout` - revoke the session and clear the cookie.

Document endpoints require authentication and are scoped to the signed-in user:

- `GET /api/documents` - list documents with pagination and status statistics.
- `POST /api/documents` - create a document metadata record.
- `POST /api/documents/upload` - upload and process a document using multipart
  fields `file` and `title`.
- `GET /api/documents/:id` - get document details, including extracted text.
- `PUT /api/documents/:id` - update document metadata.
- `POST /api/documents/:id/process` - retry chunking and embedding when
  extraction previously succeeded.
- `DELETE /api/documents/:id` - delete the document and its associated data.

Document list responses omit extracted text and storage paths. New metadata-only
documents start as `Pending`; uploads are limited to one file per request and a
maximum file size of 10 MB.

## Document processing

The supported extensions are **PDF, DOCX, XLSX, CSV, and TXT**. Uploads must be
non-empty, no larger than 10 MB, and have a supported extension and content
matching that format. Files are stored under `UPLOAD_DIR` with server-generated
UUID filenames; the original filename is kept as document metadata. Extracted
text is stored in PostgreSQL, not returned in list responses.

Processing follows these steps:

1. A file upload creates a document in `Processing` status.
2. The backend validates the file and extracts readable text. PDFs are parsed
   for page text; DOCX files are read as raw text; XLSX and CSV data is
   serialized as rows and cells; TXT and CSV must be valid UTF-8.
3. Extracted text is split into **1000-character chunks with 150-character
   overlap**.
4. OpenRouter generates embeddings with
   `openai/text-embedding-3-small` (1536 dimensions).
5. Chunks and vectors are persisted in PostgreSQL with `pgvector`; the document
   becomes `Completed` after processing succeeds.

CSV and XLSX extraction has explicit resource limits. CSV extraction is capped
at 10,000 rows, 256 columns, 100,000 cells, 64 KiB per record, and 2 MiB of
extracted text. XLSX extraction is capped at 64 worksheets, 10,000 rows, 256
columns, 500,000 cells, and 2 MiB of extracted text. DOCX/XLSX archives are
checked for safe paths, limited to 2,048 entries and 50 MiB of uncompressed
content, and validated for the expected Office document parts.

If text extraction fails after an upload record has been created, the document
is marked `Failed`; unreadable uploads cannot be retried without uploading a
valid file. If extraction succeeded but embedding generation fails, the
extracted text and uploaded file are retained, the document is marked `Failed`,
and its owner can retry with `POST /api/documents/:id/process`. Existing chunks
are reused when their ordered content and vector dimensions match the chunks
expected from the extracted text. Deleting a document removes its stored file
and database record; the foreign-key cascade removes its associated chunks.

## RAG and LangGraph workflow

`POST /api/chat` accepts an authenticated request such as:

```json
{
  "conversation_id": null,
  "question": "What does this document say about the project?"
}
```

The question is embedded using `openai/text-embedding-3-small` through OpenRouter.
The backend searches with pgvector cosine distance, selects up to the **top 5**
matching chunks within `RAG_MAX_COSINE_DISTANCE`, and adds adjacent chunks from
the same documents as context where available. Only chunks belonging to the
authenticated user's `Completed` documents are eligible for retrieval.

LangGraph controls the RAG request through six stages:

1. **Question Analysis** - validates and normalizes the question; for likely
   follow-up references, it uses the most recent user question to clarify the
   retrieval query.
2. **Document Retrieval** - creates the query embedding and performs
   owner-scoped pgvector retrieval.
3. **Context Evaluation** - applies the configured cosine-distance threshold
   and prepares retrieved chunks for the answer step.
4. **Conditional Routing** - sends relevant context to answer generation or
   sends an empty/unmatched retrieval to the fallback.
5. **Answer Generation or Fallback** - generates an answer using only the
   retrieved document context, or returns
   `I could not find this information in your uploaded documents.` when there
   is no relevant context.
6. **Response and Source References** - returns the answer, conversation ID,
   and deduplicated source document IDs and titles.

When relevant context exists, `openai/gpt-4.1-mini` generates the grounded answer
through OpenRouter. A provider or request failure is reported as an error; it
is not treated as the no-context fallback. The response shape is
`{ "success": true, "data": { "conversation_id", "answer", "sources" } }`.
Embedding values and storage paths are not returned by the API.

`RAG_MAX_COSINE_DISTANCE` defaults to `0.4` (approximately cosine similarity
0.6) and may be configured from `0` through `2`. The cutoff is applied before
answer generation.

## Conversation history

Conversation history is persisted in PostgreSQL by the
`0005_add_conversations_and_messages` migration. Each conversation belongs to a
user; messages are ordered and store their role, content, timestamp, and
structured source references. User and assistant messages for a successful
chat turn are saved together only after the LangGraph workflow completes.

Authenticated conversation endpoints:

- `POST /api/conversations` - create an empty conversation.
- `GET /api/conversations` - list the user's conversations.
- `GET /api/conversations/:id` - get conversation details.
- `GET /api/conversations/:id/messages` - retrieve ordered messages and sources.
- `DELETE /api/conversations/:id` - delete a conversation and its messages.

`POST /api/chat` accepts either `conversation_id: null` to create a conversation
after a successful response, or an existing conversation owned by the user.
Follow-up requests receive at most the eight most recent messages, capped at
1,200 characters per message. Earlier user questions can help interpret
references in a follow-up; prior assistant messages are treated as untrusted
context, not as evidence. Each turn still performs fresh, owner-scoped document
retrieval.

## Testing

Install dependencies in each application directory before running its tests.
Backend unit tests do not require a live AI provider. Backend integration tests
use PostgreSQL and exercise real application/database behavior with
deterministic provider fixtures where appropriate. Configure an isolated test
database in `backend/.env` and apply migrations before running database tests;
do not point tests at a database containing data you need to preserve.

### Backend tests and checks

Run these commands from `backend`:

```powershell
npm run test:unit
npm run test:integration
npm run test:e2e
npm run typecheck
npm run build
```

`test:integration` requires a reachable, migrated PostgreSQL database.
`test:e2e` is the live-provider RAG test: with a valid `OPENROUTER_API_KEY`, it
uses the configured OpenRouter integration for real embeddings and chat. It
skips the live test when the key is missing or still a template placeholder.
Use an isolated, migrated test database for this command as well.

### Frontend tests and checks

Run these commands from `frontend`:

```powershell
npm run test
npm run typecheck
npm run build
```

### Browser end-to-end tests

The Playwright browser suite exercises the real frontend, backend, and a
temporary PostgreSQL database. It creates a uniquely named local test database,
runs migrations, and removes only that database and its test upload directory
after the run. Its `DATABASE_URL` must point to a local PostgreSQL server with
permission to create and drop databases; pgvector must be available. The runner
does not reuse or reset the database named in `DATABASE_URL`.

Install the browser once from `frontend`, then run the orchestrated test from
`backend`:

```powershell
# In frontend, if the Playwright Chromium browser is not already installed:
npx playwright install chromium

# In a separate terminal, from backend:
npm run test:browser-e2e
```

Browser AI responses are deterministic test fixtures injected by the browser
test server. These tests cover browser-to-API integration and database-backed
RAG workflow behavior, but they are **not live OpenRouter tests**. The separate
backend `npm run test:e2e` command is the live-provider test described above.
Playwright retains screenshots, videos, and traces when browser tests fail.

## Repository structure

```text
.
├── backend/
│   ├── .env.example
│   ├── drizzle/                 # PostgreSQL/pgvector migrations and snapshots
│   ├── src/
│   │   ├── ai/graph/            # LangGraph workflow and nodes
│   │   ├── config/              # Environment validation
│   │   ├── controllers/
│   │   ├── database/            # Drizzle client and schema
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── services/            # Auth, documents, extraction, RAG, conversations
│   │   └── server.ts
│   ├── test/                    # Unit, integration, live E2E, browser harness
│   ├── drizzle.config.ts
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── e2e/                     # Playwright browser tests
│   ├── src/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── test/                # Vitest and Testing Library tests
│   │   └── types/
│   ├── index.html
│   ├── package.json
│   ├── playwright.config.ts
│   ├── tsconfig.e2e.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── .gitignore
├── package-lock.json
└── README.md
```

The completed application includes authentication, document management and
processing for all five supported formats, PostgreSQL/pgvector-backed
embeddings, LangGraph-orchestrated RAG chat, and persisted conversations with
source references.
