# Mainline

<p align="center">
  <img src="public/icons/mainline.svg" alt="Mainline logo" width="96" height="96" />
</p>

<h3 align="center">A free, open source chess training plan from your own games</h3>

<p align="center">
  <a href="https://mainlinechess.app"><strong>mainlinechess.app</strong></a>
</p>

<p align="center">
  <a href="https://github.com/kleinebossie/Mainline/actions"><img src="https://github.com/kleinebossie/Mainline/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="https://github.com/kleinebossie/Mainline/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue.svg" alt="License: AGPL-3.0" /></a>
  <img src="https://img.shields.io/badge/node-25.2.0-brightgreen.svg" alt="Node.js 25.2.0" />
</p>

---

Mainline checks your recent Lichess or Chess.com games with Stockfish in your browser, finds the moves that cost you, and plans one short training session a day. Sessions mix puzzles at your level, calculation puzzles, spaced reviews of misses, mistakes from your reviewed games (accounts only), endgames against Stockfish, game review, rated games, and any chess books you own.

No ads, no paid tier, no chatbot or language model. Without an account, your training is saved in your browser only; sign in with Lichess or Google to sync across devices.

![Landing page](docs/screenshots/landing-page.png)
![Today page](docs/screenshots/today-page.png)
![A puzzle in training](docs/screenshots/training-page.png)

## Evidence grades

No study has proven that a chess training method raises ratings, and Mainline never promises rating points. Every block has a "Why this?" sheet with a plain explanation, a source, and one of four grades:

| Grade    | Label               | Meaning                                                    |
| :------- | :------------------ | :--------------------------------------------------------- |
| A (`!!`) | **Strong evidence** | Several good studies agree on this.                        |
| B (`!`)  | **Some evidence**   | Good studies point this way, but few have repeated it.     |
| C (`?!`) | **Best guess**      | This makes sense in theory. Nobody has tested it directly. |
| D (`??`) | **Not supported**   | Popular advice that the data does not back up.             |

## Architecture: engine vs methodology

Mainline separates application code from training rules:

- **Engine** (`src/engine/`, `src/analysis/`, `src/server/`, `src/db/`): Deterministic TypeScript code for storage, auth, Stockfish coordination, session planning, and UI. It holds zero chess or learning constants.
- **Methodology** (`src/methodology/`): Pure reader functions and versioned JSON configs holding all parameters, evidence grades, citations, and rationale text.

CI enforces three boundaries: all learning constants live in config (`L1`), planners and readers are pure and deterministic (`L2`), and every methodology value carries a grade, tier, and citation (`L3`).

See [planning/VISION.md](planning/VISION.md), [planning/BUILD.md](planning/BUILD.md), and [planning/METHODOLOGY.md](planning/METHODOLOGY.md).

## Local development

Requires Node.js `25.2.0` (npm `11.x`) and PostgreSQL (local or Supabase).

```bash
git clone https://github.com/kleinebossie/Mainline.git
cd Mainline
cp .env.example .env.local
npm ci
npm run prisma:migrate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

| Command               | Action                                                          |
| :-------------------- | :-------------------------------------------------------------- |
| `npm run dev`         | Starts the Next.js dev server and checks Stockfish WASM assets. |
| `npm run build`       | Generates the Prisma client and runs a production build.        |
| `npm run typecheck`   | Runs TypeScript typechecking (`tsc --noEmit`).                  |
| `npm run lint`        | Runs ESLint and codebase checks.                                |
| `npm test`            | Runs Vitest unit and engine tests.                              |
| `npm run test:guards` | Runs architecture and methodology boundary tests.               |
| `npm run test:e2e`    | Runs Playwright end-to-end tests against a test database.       |
| `npm run format`      | Formats source files with Prettier.                             |

## License and issues

Licensed under [AGPL-3.0](LICENSE). Report bugs or ideas on [GitHub Issues](https://github.com/kleinebossie/Mainline/issues).
