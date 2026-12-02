# Documentation plan — Sketchmas

Last updated: 2026-12-02 · Scope: `standard` · Language: `en`

## Repository inventory

| File | Role |
|---|---|
| `package.json` | Scripts (`dev`, `test`, `start`), dependencies (express, ws, @netlify/server) |
| `netlify/server/index.mjs` | Netlify Server entry: Express + `ws`, rooms, game loop, REST |
| `src/game.mjs` | Pure authoritative game engine (no sockets) |
| `public/index.html` | HTML shell: home, lobby, game, scores |
| `public/app.js` | Vanilla client: WebSocket, canvas, chat, timer |
| `public/style.css` | Client styles |
| `test/game.test.mjs` | 13 engine unit tests |
| `test/smoke.mjs` | Real 2-player game against the server |
| `netlify.toml` | Deploy config (`publish = "public"`) |

## Domains to cover

- architecture: overview (layers) + data-flow (round and stroke)
- backend: overview (REST + WS protocol)
- features: game-modes, word-security, reconnection
- security: implementation (secret word leak prevention)
- deployment: platform (Netlify Server Early Access) + troubleshooting (real incidents only)
- development: testing + workflow

## Not applicable

- `components/` — vanilla client, no framework; covered in architecture/overview.
- `ci-cd/` — no CI workflows yet.
- `backend/database.md` — no database; state lives in server memory (documented as a decision and limit in deployment/platform).
- PWA, monitoring, auth, linting — do not exist in the project.

## Coverage

- [x] Entry points and scripts
- [x] Game engine (modes, scoring, reconnection)
- [x] Server protocol (WS + REST)
- [x] Secret word security
- [x] Deployment and Netlify Server limits
- [x] Testing (unit + smoke)
