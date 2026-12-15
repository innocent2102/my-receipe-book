# Cook Feel Good

Create and save your own recipes, access your favorites instantly, and generate grocery lists in seconds. Plan meals easily and keep all your go-to dishes organized in one convenient app.

See [features.md](features.md) for the full list of what the app can do.

## Monorepo Structure

This project is organized as a monorepo with the following workspaces:

- **frontend**: Next.js + React + PWA application
- **backend**: Node.js + Express + SQLite API server
- **shared**: Shared TypeScript types and utilities

## Getting Started

### Prerequisites

- Node.js `^22.22.2 || ^24.15.0 || >=26.0.0` (required by `jsdom`, which the recipe importer's
  AI fallback uses to read pages; the repo pins Node 22 through `.nvmrc` so deployments pick the
  same runtime)
- npm >= 9.0.0

### Installation

#### Windows Users

`better-sqlite3` requires native compilation on Windows. You have two options:

**Option 1: Install Windows Build Tools (Recommended)**
1. Install [Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/#build-tools-for-visual-studio-2022) or [Visual Studio Community](https://visualstudio.microsoft.com/downloads/)
2. During installation, select "Desktop development with C++" workload
3. Run `npm install` from the project root

**Option 2: Use Prebuilt Binaries**
If the above fails, try installing with prebuilt binaries:
```bash
npm install --build-from-source=false
```

If `better-sqlite3` still fails to install, you can temporarily skip it and install other dependencies:
```bash
npm install --ignore-scripts
cd backend
npm install better-sqlite3 --build-from-source=false
cd ..
```

#### All Platforms

Install all dependencies for all workspaces:

```bash
npm install
```

### Development

Run both frontend and backend in development mode:

```bash
npm run dev
```

Or run them separately:

```bash
# Frontend only
npm run dev:frontend

# Backend only
npm run dev:backend
```

### Building

Build all workspaces:

```bash
npm run build
```

Or build individually:

```bash
npm run build:frontend
npm run build:backend
```

### Error monitoring (Sentry)

Sentry is enabled when a DSN is set (`backend/.env` and `frontend/.env.local` locally; service
variables on Railway in production):

| Service  | Variables |
| -------- | --------- |
| Backend  | `SENTRY_DSN`, `NODE_ENV=production` |
| Frontend | `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_DSN`, `SENTRY_AUTH_TOKEN` (build time, uploads source maps — keep it secret) |

Traces are sampled at 100% locally and 10% in production. The release is taken from
`SENTRY_RELEASE` or Railway's `RAILWAY_GIT_COMMIT_SHA`.

### Logging

The backend logs structured JSON with [Pino](https://getpino.io) through `backend/src/logging/`
(`logger` for entries, `reportError` for unexpected errors). Set `LOG_LEVEL`
(`debug`, `info` — default, `warn`, `error`, `silent`). Locally the output is pretty-printed; in
production it is one JSON object per line, and with a Sentry DSN set the entries also appear in
Sentry → Logs. Recipe URL imports log `recipe_import.succeeded`, `recipe_import.failed` and
`recipe_import.ai_fallback` with the details needed to see why a page could not be imported —
search for those messages to improve the import layer.

### Admin panel

Admins get an **Admin panel** (`/admin`) where they review the feedback users send. Admins are
listed only in the backend environment (`backend/.env` locally, service variables on Railway),
so the list is never exposed to the browser:

| Variable | Purpose |
| --- | --- |
| `ADMIN_EMAILS` | Comma-separated Google account e-mails of the admins, e.g. `me@example.com,you@example.com`. Case-insensitive; no admins when empty. |

Set `RECIPES_PROXY_SECRET` in production so only the Next.js server can tell the backend who the
user is.

### AI fallback for recipe import (OpenAI)

When a page has no usable schema.org recipe (no markup, broken JSON-LD, or no ingredients or
steps), the backend can ask OpenAI to read it. It is off until a key is set in `backend/.env`
(or the service environment):

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Enables the AI fallback. Create one at https://platform.openai.com/api-keys — keep it secret. |
| `OPENAI_MODEL` | Optional, default `gpt-6-luna` (cheap, supports images for future cookbook photos). |
| `OPENAI_TIMEOUT_MS` | Optional, default `45000`. |
| `RECIPE_IMPORT_AI` | Set to `off` to disable the fallback without removing the key. |

Only the readable text of the page (extracted with Mozilla Readability, max 20,000 characters)
is sent, with `store: false`. Each AI import logs the model and token usage in
`recipe_import.ai_fallback`.

### YouTube import (YouTube Data API v3)

Importing a YouTube link reads the video's title, channel and description with the official
YouTube Data API v3 (the video and its audio are never downloaded). It is off until a key is set
in `backend/.env` (or the service environment):

| Variable | Purpose |
| --- | --- |
| `YOUTUBE_API_KEY` | An API key with the YouTube Data API v3 enabled, created in the Google Cloud console (APIs & Services → Credentials). Keep it secret; it is only used by the backend. |

Each import costs one quota unit (`videos.list`), and answers are cached for 10 minutes. When
the quota is used up, users see "Too many YouTube imports right now" (`youtube_quota`).

### Testing

Unit tests use [Vitest](https://vitest.dev). Backend tests (`backend/test/`) run the routers with
supertest against a temporary SQLite database; frontend tests (`frontend/test/`) use jsdom and
React Testing Library.

```bash
npm test                # backend + frontend
npm run test:backend
npm run test:frontend
npm run test:coverage --workspace=backend   # or --workspace=frontend
```

## Project Structure

```
my-receipe-book/
├── frontend/          # Next.js + React + PWA
│   ├── src/
│   │   └── app/      # Next.js App Router
│   └── public/       # Static assets & PWA files
├── backend/          # Express + SQLite API
│   ├── src/
│   │   ├── index.ts  # Express server entry
│   │   └── database.ts # SQLite setup
│   └── data/         # SQLite database files
└── shared/           # Shared TypeScript code
    └── src/
        ├── types/    # TypeScript type definitions
        └── utils/    # Shared utility functions
```

## Tech Stack

### Frontend
- **Next.js 14** - React framework with App Router
- **React 18** - UI library
- **PWA** - Progressive Web App support via next-pwa
- **TypeScript** - Type safety

### Backend
- **Node.js** - Runtime environment
- **Express** - Web framework
- **SQLite** - Database (via better-sqlite3)
- **TypeScript** - Type safety

### Shared
- **TypeScript** - Shared types and utilities
