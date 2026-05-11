# Rockpool (standalone)

Open-source unconference topic board. Attendees suggest topics, **pinch** the ones they want to discuss, top-pinched topics become sessions. MIT licensed.

This is the **standalone** version. There's also a **Cast-embedded** version in `~/Projects/cast/` (routes at `src/routes/rockpool.ts`) that powers `cast.claudecodecurious.com/rockpool/ccc-4`. The two share DNA but diverge on auth and user integration — when changing a feature, decide explicitly whether it applies to one or both.

## Stack

- Hono + Cloudflare Workers + D1 + htmx
- TypeScript, strict mode
- Vitest with `@cloudflare/vitest-pool-workers` (22 integration tests)

## Architecture

`createRockpool(opts)` factory returns a Hono app — mountable inside another Workers app or run standalone via `wrangler deploy`. Themable via CSS custom properties (`--rp-accent`, `--rp-bg`, etc.) — no design changes need TypeScript edits.

```
src/rockpool.ts    # factory + all routes
src/auth.ts        # AuthProvider interface + CookieAuthProvider (default, anonymous)
src/templates.ts   # HTML templates — uses RockpoolIdentity, not Cast User type
src/db.ts          # D1 queries — no Cast-specific columns or FKs
schema.sql         # standalone schema (no users table dependency)
```

## What was stripped vs Cast's copy

- `User` type dependency → `RockpoolIdentity` (just `id`, `name`, optional `avatarUrl`)
- Cast avatar URLs → initials-only by default; consumer can supply `avatarUrl` via custom `AuthProvider`
- `author_user_id`, `user_id`, `cast_branch_id` columns → dropped
- Cast CSRF middleware → Hono's built-in `csrf()`

## Auth

`AuthProvider` interface. Default is `CookieAuthProvider` — anonymous, cookie-backed identity. Implement your own to bridge to your platform's auth.

Admin is gated via `?key=<ADMIN_SECRET>` query param. Set `ADMIN_SECRET` in `wrangler.toml`.

## Deploy

5-minute path documented in `README.md`. Local dev: `npm run dev`. Tests: `npm test`. Typecheck: `npm run typecheck`.

## When changing this and Cast's copy together

The Cast version lives at `~/Projects/cast/src/routes/rockpool.ts`, `src/templates/rockpool.ts`, `src/db/rockpool-queries.ts`. Schema in `cast` uses `rp_*` prefix (`rp_events`, `rp_topics`, `rp_pinches`). Don't copy/paste blindly between repos — the Cast version has Cast-specific integrations baked in.
