# Deployment — Platform (Netlify)

## Where it runs

Sketchmas deploys to Netlify as two pieces of one project:

- `public/` — static assets served from Netlify's CDN (`publish = "public"` in `netlify.toml`).
- `netlify/server/index.mjs` — a **Netlify Server** (Early Access): a long-lived Node process Netlify provisions, deploys and scales. WebSockets (`/ws`) and REST (`/api/*`) route to it after the CDN handles static paths.

```
┌────────────┐     ┌──────────────────────┐     ┌────────────────────┐
│  Visitor    │────▶│  Netlify CDN         │────▶│ Netlify Server      │
│             │     │  static public/*    │     │ (1 instance, Free)  │
│             │     │  (html, js, css)    │     │ Express + ws       │
└────────────┘     └────────────────────┘     │ rooms in memory     │
                                              └────────────────────┘
```

## Requirements

| Requirement | Value |
|---|---|
| Netlify plan | **Credit-based** (the Free credit-based plan works; legacy non-credit plans cannot run a server) |
| Node.js | **24 or later** (runtime and build must match) |
| Netlify CLI | 27.17.0+ (local `netlify dev` and `netlify deploy`) |
| Primitive cost | Free during Early Access; usage billed in credits after GA |

## Commands

| Script | Command | When |
|---|---|---|
| `pnpm dev` | `netlify dev` | Local development: CLI runs the server alongside the frontend and restarts on changes under `netlify/server/`. |
| `pnpm start` | `node netlify/server/index.mjs` | Bare server for tests/smoke (REST + WS on `PORT`, default 3000). |
| `pnpm test` | `node --test 'test/*.test.mjs'` | Unit tests; the smoke test runs separately (see [../development/testing.md](../development/testing.md)). |
| deploy | `netlify deploy` or Git push | Netlify detects `netlify/server/` at build, bundles and deploys it with the site. |

## Environment variables

None. The server reads only `process.env.PORT` (provided by the platform; 3000 as local fallback).

## Platform limits that shape the design

- **1 instance max on Free** (up to 3 during Early Access elsewhere): in-memory `Map` rooms are valid single-process state — this is why there is no database.
- **Scale to zero**: an instance sleeps after ~5 idle minutes; the next request pays a warm start. Deploy Previews each run their own server version.
- **WebSockets**: a couple of hundred per instance — ample for 8-player rooms.
- **No sticky-session guarantee across instances** beyond 1: with 3+ instances, room state would split. On the Free plan this cannot happen; if the project ever scales past it, room state must move to Netlify Database or Blobs.

## Deploy checklist

1. `pnpm test` green (unit) and `node test/smoke.mjs` green against `pnpm start`.
2. `netlify deploy --build` (or push to the connected Git repo).
3. Verify `GET <site>/api/health` answers `{ ok: true }`.
4. Open two browser tabs, create a room in one, join in the other, play a round.

## References

- [../development/workflow.md](../development/workflow.md) — the daily loop.
- [../deployment/troubleshooting.md](troubleshooting.md) — real incidents seen so far.
- Code: `netlify.toml`, `netlify/server/index.mjs`, `package.json`.
