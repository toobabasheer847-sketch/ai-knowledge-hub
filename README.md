# AI Knowledge Hub – Document Intelligence & AI Chatbot

Initial project scaffold for the AI Knowledge Hub assignment. The repository
contains independently runnable React/TypeScript frontend and
Express/TypeScript backend applications.

## Requirements

- Node.js 20.19+ or 22.12+
- npm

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
npm run dev
```

The API listens on port `3000` by default. Set `PORT` to use a different port.
The health endpoint is `GET http://localhost:3000/api/health`.

To build either app, run `npm run build` in its directory. To run its
TypeScript check, run `npm run typecheck` in its directory.

## Current scope

This is the initial project architecture and application scaffold only.
Authentication, database integration, document upload, and AI functionality
are not included.
