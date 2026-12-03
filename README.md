# Lesson Workspace

A diploma project for one-to-one language lessons. The `online-tutor` repository contains a Next.js client in `web/`, a separate NestJS modular backend in `api/`, and shared scripts and configuration at the root.

## Run locally

Use Node **24.19.0** (`nvm install` then `nvm use`, if you use nvm) and npm 10 or newer. The project deliberately requires Node 24 rather than the machine's older Node 20 default.

## Commands and checks

```bash
npm run dev:web
npm run dev:api
npm run lint
npm run typecheck
npm test
npm run test:coverage
npm run build
npm run test:smoke    # after build; starts/stops production apps, uses ports 3000/3001
npm run test:e2e      # same checks plus Cypress in a real browser
npm run check        # lint + typecheck + tests + build
```

```bash
CYPRESS_CACHE_FOLDER="$PWD/.cache/Cypress" npm ci
cp web/.env.example web/.env.local
cp api/.env.example api/.env
npm run dev
```

GitHub Actions runs checks and browser smoke coverage on pushes and pull requests once this folder is published to a GitHub repository. Deployment is not configured; Azure resources, identities and secrets are needed first.

CI runs the Jest suites with coverage. On the GitHub Actions run page, download `frontend-coverage` or `backend-coverage` under **Artifacts**. Each archive includes `lcov.info` and an HTML report at `lcov-report/index.html`. Cypress and PostgreSQL checks run separately from these reports.

- Frontend: http://localhost:3000
- API liveness: http://localhost:3001/api/health
- Swagger UI: http://localhost:3001/api/docs
- OpenAPI JSON: http://localhost:3001/api/docs-json
- Socket.IO namespace: `/classroom`, on the API port with the Socket.IO path `/api/socket.io`. The initial `system:ping` event returns `system:pong`.

The frontend displays API liveness without requiring PostgreSQL. The `/classroom` namespace requires an authenticated session cookie. Its connection probe exposes no lesson data; lesson membership checks belong to the classroom features.

## Stack and installed libraries

| Area                 | Setup                                                                                               |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| Frontend             | Next.js App Router, React, TypeScript, native Next.js/Turbopack tooling                             |
| API state / realtime | TanStack Query with fetch, Socket.IO client                                                         |
| Backend              | NestJS with Express, config, validation, Helmet, REST and Swagger                                   |
| Database             | PostgreSQL, Prisma CLI/client, PostgreSQL driver adapter and `pg`                                   |
| Authentication       | Fixed-role registration, login/logout, current user, Argon2id and PostgreSQL-backed cookie sessions |
| Media                | LiveKit Cloud, React components and the Node server SDK                                             |
| Storage              | Private Vercel Blob for lesson images                                                               |
| Testing              | Jest, React Testing Library, Nest testing utilities, Supertest and Cypress                          |
| Local infrastructure | Docker Compose for PostgreSQL; separate FE/BE Dockerfiles                                           |

Direct versions are pinned in the three package manifests; `package-lock.json` locks transitive dependencies. Versions were resolved from npm on 28 October 2026. Compatibility exceptions: TypeScript 6.0.3 (NestJS Swagger and typescript-eslint do not support TypeScript 7 yet), ESLint 9.39.5 (Next's React/import/accessibility lint plugins do not support ESLint 10), and Prisma 7.10.1 (the CLI `latest` tag points to an 8.0 release candidate). Node type definitions follow the selected Node 24 runtime. No Vite is needed with Next.js.

NestJS 12 uses native ES modules. The backend uses `type: module`, NodeNext TypeScript resolution, `.js` extensions in local imports and Prisma's ESM generator. API Jest commands enable Node's VM module support for ESM tests.

At installation, npm reports six low-severity advisories through Jest's `deepmerge` dependency. The production-only audit reports zero vulnerabilities. npm's proposed automatic fix downgrades Jest to version 25; it was not applied to the current Jest 30 setup.

## Database

The database foundation includes 35 domain tables and 2 authentication infrastructure tables, versioned SQL migrations, separate runtime/migration/reporting roles, lookup/demo seeds, integrity triggers, masked reports and isolated PostgreSQL 18 checks. See the [database setup guide](docs/database/README.md), [dictionary](docs/database/data-dictionary.md) and [logical schema](docs/database/logical-schema.md).

Use `npm run db:bootstrap` with a dedicated empty database and administrator provisioning credentials, then `npm run db:deploy` with `MIGRATION_DATABASE_URL`. The running API must use `DATABASE_URL` as `tutor_app`, never the Compose administrator. No cloud or existing-volume reset is required. Run `npm run db:test` for isolated database verification.

Prisma models the tables; reviewed SQL migrations own checks, partial/expression indexes, views, triggers and privileges. Do not use `db push` or blindly generate a schema diff. API build/typecheck generate the Prisma client automatically. Authentication uses the existing account and credential tables. Lesson and homework authorization will be added with those features.

Compose binds PostgreSQL to loopback; `npm run infra:down` preserves its volumes. Compose's sample `diploma` login is for local provisioning only.

Run `npm run test:auth:integration` for the HTTP/WebSocket contracts against a disposable migrated PostgreSQL database. It includes concurrent duplicate registration and credential-write rollback checks. The standard API tests use isolated adapters without cloud writes. The PostgreSQL test runner requirements are in [database setup](docs/database/README.md).

After building, run either app in production mode with `npm run start --workspace @diploma/web` or `npm run start --workspace @diploma/api`. The web build prepares a standalone server with its public/static assets, matching the frontend container.

Keep ports 3000/3001 free for smoke/E2E tests. Cypress's browser binary is stored in the project's ignored `.cache/Cypress` directory during initial installation. For a fresh install, set `CYPRESS_CACHE_FOLDER="$PWD/.cache/Cypress" npm ci`; if necessary, run `CYPRESS_CACHE_FOLDER="$PWD/.cache/Cypress" npx cypress install`. The npm package is separate from its downloaded browser binary.

## Containers and deployment

Run Docker builds from the repository root:

```bash
docker build -f api/Dockerfile -t diploma-api .
docker build -f web/Dockerfile -t diploma-web .
```

For deployment, pass the public API and Socket.IO URLs as frontend **build arguments** (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOCKET_URL`). Next.js embeds those values at build time. Give the backend its private settings at runtime and set `CLIENT_ORIGIN` to the frontend's exact HTTPS origin. Keep LiveKit API secrets, database credentials and Blob credentials on the backend.

### Vercel

Use the `online-tutor` repository root for the Vercel project. The project serves two [services](https://vercel.com/docs/services) on one domain.

- `web` runs Next.js from `web/`. It serves the frontend and `/api/health`. Its health handler calls NestJS over `INTERNAL_API_URL`, which Vercel injects at runtime. Leave that variable to Vercel.
- `api` runs NestJS from `api/` using the Node framework preset. Its entry point exports the HTTP server with Socket.IO attached. It handles the other `/api/*` requests, including Swagger at `/api/docs` and Socket.IO at `/api/socket.io`.

The API service sets `outputDirectory: "vercel-output"`. Its build puts only `app.mjs` there. Keep this separate from Nest's `dist`: Vercel can auto-detect `dist/app.js` as the final handler even when the build log names another entrypoint. Run `npm run test:api:deployment` to build and boot the isolated deployment output under CommonJS package scope, checking health and anonymous authentication.

Enable Vercel system environment variables so the frontend uses the shared domain. Leave `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SOCKET_URL` unset for the same-origin defaults. Set `CLIENT_ORIGIN` to the exact frontend HTTPS origin for each deployed environment.

Lesson image uploads require a private [Vercel Blob store](https://vercel.com/docs/vercel-blob/private-storage). Connect the store to the project, make `BLOB_STORE_ID` available to the API service, and enable Vercel OIDC. The SDK uses the runtime `VERCEL_OIDC_TOKEN`. For local development, a server-only `BLOB_READ_WRITE_TOKEN` for a separate private development store is also supported. Image bytes stay private and are served by the authorized API. The builder accepts PNG, JPEG and WebP images up to 2 MB and 12 megapixels. PostgreSQL integration tests use an in-memory Blob adapter with the real upload validation and database roles.

To test both services locally, run this command from the repository root after `npm ci`.

```sh
CLIENT_ORIGIN=http://127.0.0.1:3417 vercel dev --local --listen 127.0.0.1:3417
```

Open `http://127.0.0.1:3417` and check `/api/health` for `{"status":"ok","service":"api"}`. The health result verifies the call from Next.js to NestJS.

### Homework assignments

`GET /api/homework` and `GET /api/homework/:id` expose assignment data to the original tutor and student, including read-only access after they disconnect. Task content includes the prompt, passage and choice labels. Answer entry, autosave and submission are tracked in US-22.

### Classroom updates

Set `DATABASE_URL_UNPOOLED` on the NestJS service to a **direct, unpooled** connection to the same PostgreSQL database as `DATABASE_URL`, using the runtime `tutor_app` role. The API opens one listener per running instance when its first classroom client subscribes. The usual pooled database URL still serves REST requests. Without the listener configuration, the classroom uses its existing polling interval.

On `/classroom` (Socket.IO path `/api/socket.io`), send `classroom:subscribe` with `{ sessionId }` after every connect. An acknowledgement of `{ ok: true }` means the socket was admitted to the active lesson. The server then sends `classroom:changed` with `{ sessionId, kind }`: `item`, `feedback`, and `ended` go to participants. An unreleased answer update goes to the tutor as `answer`. Once a task has automatic feedback, later answer commits use `feedback` to refresh both participants. The client reads `GET /api/sessions/:id/classroom-state` for the authorized snapshot. On reconnect or `classroom:relay-ready`, the client refreshes its snapshot so a missed notification does not lose state.

Students save each revealed input through `PUT /api/sessions/:sessionId/items/:itemId/answers/:inputId`. Send `{ clientEventId, expectedRevision, activationRevision, value }` with the session cookie. Use revision `0` for a new answer, a choice ID for multiple choice, and `null` to clear an answer. A success receipt contains `{ clientEventId, revision, value }` after the transaction commits. Retry an uncertain result with the same payload and ID. If another answer is newer, refresh the snapshot and ask the student to confirm before sending a new edit. The activation revision prevents a stale draft from writing after a switch, even when the tutor reopens the same task.

The tutor changes the active item with `PUT /api/sessions/:id/active-item`. Send `{ lessonItemId, expectedRevision }` using IDs and the activation revision from the latest tutor snapshot. A stale switch returns HTTP 409. OpenAPI documents the REST contract.

The tutor publishes feedback under `PUT /api/sessions/:id/items/:itemId/feedback`. Use `/automatic` with `activationRevision` to release a multiple-choice or fill-in-the-blanks solution. Use `/comments/:commentId` with `activationRevision`, `inputId`, `reviewedRevision`, and `comment` for written feedback. Reuse the same comment ID and request when retrying. Both operations return HTTP 204 after commit. The authorized classroom snapshot carries released solutions and comments.

The active tutor snapshot provides `studentPresence` and, when there are required fields on the current task, `taskProgress`. Progress counts confirmed, non-empty required answers independently of correctness. A student subscription starts a PostgreSQL presence lease. The browser sends `classroom:presence` every four seconds to renew it. The lease expires after 12 seconds without renewal, and a clean disconnect clears it sooner. The `presence` notice asks only the owning tutor to refresh. Ending the lesson clears all leases for that session.

### LiveKit classroom media

Set `LIVEKIT_URL` to the LiveKit Cloud project WebSocket URL and set `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` on the API service. Disable [automatic room creation](https://docs.livekit.io/reference/api/projects/) on the dedicated LiveKit project so a previously issued token cannot recreate a room after End deletes it. The API creates each two-participant room after checking access and returns the WebSocket URL with the participant token.

For a Cloud smoke test, join as tutor and student in separate browser profiles using HTTPS or localhost. Check that local preview works before Start, enable both devices in each call, confirm two-way playback, and End the lesson. Verify that the room disconnects both clients and rejects reuse of its earlier tokens. Use a separate development LiveKit project for this check.

### PostgreSQL session storage

Apply migrations with `npm run db:deploy` before starting the API. Authentication uses existing `DATABASE_URL` and `SESSION_SECRET`; `REDIS_URL` is unnecessary. Runtime has CRUD access to private session/rate-limit tables, with no schema-creation privileges. Existing Redis sessions are not migrated; users sign in again after rollout.

`private.auth_sessions` stores session IDs, JSON session state and absolute expiry, with an expiry index. Cookies contain only signed session IDs. `private.auth_rate_limits` atomically caps login/register attempts at 20 per IP per minute across API instances; IPs are keyed using HMAC-SHA256 with the shared session secret. Expired counters reset on the next attempt.

A request checks database readiness. Once per 15 minutes per API instance, it also removes up to 1,000 expired rows per table; expiry is enforced on reads even before deletion. No background timer is required, including on serverless hosts. `npm run db:cleanup:auth` removes all expired records for scheduled/offline maintenance; run it every 15 minutes using a scheduler if cleanup must continue without traffic. Session storage uses a pool of at most five connections per API instance; account access has its own pool of five, so size deployment concurrency accordingly.
