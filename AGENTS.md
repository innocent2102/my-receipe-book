# My Recipe Book

Use Node.js 22 (`.nvmrc`) and npm. Run commands from the repository root unless noted. See [README.md](README.md) for local setup and [.github/copilot-instructions.md](.github/copilot-instructions.md) for the full project conventions.

## Repository map

- `frontend/src/app/` contains Next.js App Router pages and API handlers. Shared UI is in `frontend/src/components/` and translations are in `frontend/src/i18n/`.
- `backend/src/app.ts` creates the Express app. Routes are in `backend/src/routes/`, SQLite setup and migrations are in `backend/src/database.ts`, and URL import logic is in `backend/src/recipeImport/`.
- `shared/src/` contains types and utilities used by both workspaces.

## Working on features

- Update `features.md` and both English and Polish sections of `frontend/src/app/features/content.ts` when adding, changing, or removing a feature. Keep the API endpoint table in `features.md` current and add user-visible strings to both locales in `frontend/src/i18n/translations.ts`.
- When the recipe or ingredient model changes, trace the field through shared types, forms, API validation and persistence, URL import, and JSON import/export. Follow the import checklist in the project conventions, including JSON-LD, microdata, and markup heuristics.
- Route browser requests through Next.js handlers in `frontend/src/app/api/`. For user-scoped recipe requests, follow the existing `recipesProxyHeaders(userId)` and `requireRecipeUser` patterns. Preserve existing ownership rules, including access to legacy recipe rows with missing owner IDs. Validate inputs, bind SQL parameters, and make schema changes compatible with existing SQLite databases.

## Development and verification

- `npm ci` installs the locked workspace dependencies. `npm run dev` starts both services.
- Include behavior-focused tests for features, fixes, and behavior-changing refactors. Backend tests in `backend/test/` use Supertest with `createApp()` and isolated temporary SQLite databases. Frontend tests in `frontend/test/` use Vitest, jsdom, and React Testing Library. Reuse the existing test helpers and mock network calls.
- Run `npm test` before handing off code changes. Use `npm run test:backend` or `npm run test:frontend` while iterating.
- Run `npm exec --workspace=backend -- tsc --noEmit`, `npm exec --workspace=frontend -- tsc --noEmit`, and `npm run lint --workspace=frontend` for code changes. Use `npm run build` to check production builds.
