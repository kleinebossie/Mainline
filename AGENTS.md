# AGENTS.md: Developer AI Orientation

This document is the primary orientation for AI agents working on Mainline.

## Context Pointers

Before starting any task, read [VISION.md](planning/VISION.md). It defines product boundaries, brand honesty, and system limits.

Load these documents when the task needs them:

- **Learning science, evidence grades, citations, or rationale copy**: [METHODOLOGY.md](planning/METHODOLOGY.md) and [METHODOLOGY_CHANGELOG.md](planning/METHODOLOGY_CHANGELOG.md).
- **Engine contracts and the reasons behind them**: [BUILD.md](planning/BUILD.md). It is the original blueprint. Where it differs from the code, the code is right.
- **Colors, type, spacing, and layout rules**: [DESIGN.md](design/DESIGN.md).
- **Migrations, background jobs, account deletion, or research exports**: [OPERATIONS.md](planning/OPERATIONS.md).
- **Release checklist and rollback**: [SHIPPING.md](planning/SHIPPING.md).

---

## 1. What Mainline Does

Mainline plans one short chess training session a day from a player's games and results.

- **In the app**: puzzles, reviews of missed puzzles, drills from the player's own mistakes, endgames against Stockfish, and game review. Stockfish runs in the browser.
- **Outside the app**: rated games and chess books. Mainline recommends them and logs them.
- **Two kinds of user**: a guest trains without an account, and all data stays in browser storage. An account stores the same data in Postgres. Guest data moves to the account at sign-in. Every training feature must work for both, except drills from reviewed games, which need an account.
- **Boundaries**: AGPL-3.0, no runtime AI, no game server, no hosted copyrighted books, no ads, no streaks, no rating promises.

---

## 2. Core Architecture: Engine vs Methodology

The codebase separates generic application mechanics from chess learning science.

- **The Engine** (`src/engine/`, `src/analysis/`, `src/server/`, `src/app/`, `src/db/`): deterministic application code without chess or learning constants.
- **The Methodology** (`src/methodology/`): versioned JSON configurations and pure reader functions.

### The Three Architectural Laws

CI guards in `tests/guards/` enforce these laws:

1. **L1 (Science in Config)**: consume methodology only through `@/methodology` ([index.ts](src/methodology/index.ts)). No deep imports, and no science constants elsewhere.
2. **L2 (Pure and Deterministic)**: code in `engine/` and `methodology/` never calls `Date.now()`, `new Date()`, or `Math.random()`. Inject a `Clock` ([clock.ts](src/lib/clock.ts)) or an explicit seed.
3. **L3 (Graded Evidence)**: every methodology leaf uses `GradedValue<T>` with a grade, tier, and citation. Program items snapshot their rationale when they are planned.

`engine/` and `analysis/` may import `methodology` and `lib`, never the reverse. `db/` holds no business logic.

### Changing the Methodology

A released configuration never changes: its hash is checked. Add a new `research-x.y.z.json` that extends the previous one, a release manifest in `src/methodology/releases/`, and a changelog entry. Old programs keep the version they were planned with.

---

## 3. Directory Layout

- `src/app/`: pages. `landing/` is the public home page, `training-plan/` the public plan pages. `(authenticated)/` holds the pages behind the app shell, for guests and accounts.
- `src/app/today/`, `train/[itemId]/`, `analysis/`, `progress/`, `library/`, `settings/`, `onboarding/`: the app screens. Each has one view that takes data from the server or from the guest session.
- `src/server/`: tRPC routers in `routers/`, and the services they call. `guest.ts` plans sessions for guests and stores nothing.
- `src/engine/`: session generator, adaptation, FSRS spacing, Glicko-2, and puzzle rules.
- `src/analysis/`: Stockfish worker, mistake detection, and raw game features.
- `src/lib/guest-session.ts`: the guest data in browser storage.
- `src/integrations/`: Lichess, Chess.com, PGN, and the puzzle catalog.
- `src/methodology/`: configurations, releases, schema, loader, and readers.
- `tests/`: `unit/`, `guards/`, and `e2e/` (guest and public pages at the top, accounts in `authenticated/`).
- `research/`: the evidence reports behind the methodology.

---

## 4. Setup and Verification

Consult `package.json` for standard scripts (`dev`, `build`, `typecheck`, `lint`, `test`, `format`).

### Strict CI Verification Order

Run all checks in this exact sequence before completing work:

```bash
npm run typecheck
npm run lint
npm test
npm run test:guards
npm run build
npm run test:e2e
```

### End-to-End Testing Procedure

Playwright tests require a production build (`npm run build`) and a dedicated disposable database specified in `PLAYWRIGHT_DATABASE_URL`.

When running E2E tests locally, execute this sequence:

1. Start a local Postgres container:
   ```bash
   docker run -d --name mainline-playwright-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=mainline_e2e -p 5432:5432 postgres:16-alpine
   ```
2. Apply migrations to the test database:
   ```bash
   PLAYWRIGHT_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/mainline_e2e" npx prisma migrate deploy
   ```
3. Build the application:
   ```bash
   npm run build
   ```
4. Run the test suite:
   ```bash
   PLAYWRIGHT_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/mainline_e2e" npm run test:e2e
   ```

Do not report that E2E tests passed if the test runner exited early without executing tests.

---

## 5. Git and Branch Workflow

### Branch Strategy

- `main`: Protected production branch. Merges deploy automatically to live production.
- `feat/<name>`: New feature branches.
- `fix/<name>`: Bug fix and maintenance branches.
- `hotfix/<name>`: Production hotfix branches branched from `main`.

### Continuous Deployment Gatekeeper Rules

Every merge to `main` deploys to production immediately. Follow these gatekeeper rules:

- Never push code directly to `main`.
- Never merge a pull request without explicit user approval.
- Always work on short-lived branches (`feat/*`, `fix/*`, `hotfix/*`).
- Open a pull request, verify CI passes, and present the PR to the user for final approval.

### Standard PR Sequence

1. Before starting, update your local `main` branch:
   ```bash
   git checkout main
   git pull origin main
   ```
2. Create a new branch:
   ```bash
   git checkout -b feat/<name>
   ```
3. Implement changes and verify locally with the strict CI sequence.
4. Push your branch and open a pull request against `main`.
5. Confirm that CI checks pass on the PR preview.
6. Request review from the user. The user merges with **Squash and merge**.

---

## 6. Production and Environment Safeguards

- **Local Database Isolation**: Connect only to local development databases or disposable test databases (`mainline_e2e`).
- **No Direct Production Database Access**: Never connect directly to the live production database. Never execute raw queries, mutations, or migrations against production from agent tools.
- **No Destructive Database Commands**: Never run `prisma migrate reset` or `prisma db push --force-reset` on shared or production environments.
- **No Direct Deployments**: Never trigger production deployments from CLI tools (such as `vercel --prod`). Production deployments run only via automated CI when the human owner merges to `main`.
- **Secret Protection**: Never print, log, or commit secret environment variables (`AUTH_SECRET`, `CRON_SECRET`, database passwords, or OAuth tokens).
- **No Live Mutations**: Never send real emails, create real invite codes in production, or trigger live webhooks without explicit user instruction.

---

## 7. Hard Development Rules

- **ASD-STE100 Prose**: Use ASD-STE100 Simplified Technical English for all prose, explanations, docs, and comments. Keep sentences short (≤20–25 words), active voice, and one idea per sentence. State conditions before actions.
- **Unslop Skill**: Always use the /unslop skill. No exceptions.
- **No Em-Dashes**: Never use em dashes (unicode U+2014) in code, comments, copy, or markdown documents. Use colons, commas, semicolons, or separate sentences.
- **No Unauthorized Merges**: Never push directly to `main` or merge a PR without explicit user permission.
- **No Runtime AI**: Never introduce LLM or AI inference into runtime application logic.
- **Strict CI Order**: Follow the exact verification order: `typecheck -> lint -> unit -> guards -> build -> e2e`. All checks must pass before merging.
- **Frontend Design Skill**: Always use the frontend-design skill when building or editing user interfaces.
- **Responsive Design**: Ensure the user interface is fully responsive and functions cleanly on any viewport.
- **WASM Isolation**: Keep COOP and COEP headers intact in [next.config.mjs](next.config.mjs) for client Stockfish multi-threading.
- **External API Limits**: Respect rate limits for Lichess and Chess.com.
- **Mandatory Vision Orientation**: Always read [VISION.md](planning/VISION.md) before starting any task.
