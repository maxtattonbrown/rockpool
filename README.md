# 🦀 Rockpool

An unconference topic board. Attendees suggest topics, **pinch** (vote on) the ones they want to discuss, and the most-pinched topics become your event's sessions.

Built with [Hono](https://hono.dev) + [Cloudflare Workers](https://workers.cloudflare.com) + [D1](https://developers.cloudflare.com/d1/) + [htmx](https://htmx.org).

## Features

- **Topic suggestions** — attendees add topics with a title and optional description
- **Pinch voting** — one tap to vote, tap again to unvote. Real-time counts via htmx polling
- **Access codes** — optional per-event codes to limit who can submit and vote
- **Admin controls** — call topics as sessions, close/reopen voting, delete topics
- **Anonymous by default** — no accounts needed. Type your name and you're in
- **Pluggable auth** — bring your own identity system via the `AuthProvider` interface
- **Themeable** — override CSS custom properties to match your brand

## Deploy (under 5 minutes)

```bash
git clone https://github.com/maxtattonbrown/rockpool.git
cd rockpool
npm install
cp wrangler.toml.example wrangler.toml
```

Edit `wrangler.toml` and set your `ADMIN_SECRET`.

```bash
npx wrangler d1 create rockpool-db
# Copy the database_id into wrangler.toml

npx wrangler d1 execute rockpool-db --file=schema.sql
npx wrangler deploy
```

Visit `/rockpool?key=<your-admin-secret>` to create your first event.

## Local development

```bash
npm run db:migrate   # Set up local D1
npm run dev          # Start local dev server
npm test             # Run integration tests
```

## Custom auth

By default, Rockpool uses anonymous cookie-based identity (visitors type their name, get `rp_id` + `rp_name` cookies). To integrate with your own auth system, implement the `AuthProvider` interface:

```typescript
import { createRockpool } from './src/rockpool';
import type { AuthProvider, RockpoolIdentity } from './src/auth';

const myAuth: AuthProvider = {
  resolveIdentity(c) {
    // Read your session cookie, JWT, etc.
    const user = getMyUser(c.req);
    if (!user) return null;
    return { id: user.id, name: user.displayName };
  },
  isAdmin(c) {
    const user = getMyUser(c.req);
    return user?.role === 'admin';
  },
};

const app = createRockpool({ authProvider: myAuth });
export default app;
```

## Theming

Override CSS custom properties in your own stylesheet or in the `<style>` block:

```css
:root {
  --rp-bg: #1a1a2e;
  --rp-text: #eaeaea;
  --rp-accent: #e94560;
  --rp-accent-hover: #c73e54;
  --rp-surface: #16213e;
  --rp-border: #444;
}
```

## Architecture

```
src/
  index.ts      — Worker entry point
  rockpool.ts   — createRockpool() factory + all routes
  templates.ts  — Server-rendered HTML (htmx partials)
  db.ts         — D1 query helpers
  types.ts      — TypeScript interfaces
  auth.ts       — AuthProvider interface + CookieAuthProvider
static/
  style.css     — Themed CSS with custom properties
  htmx.min.js   — Vendored htmx 2.0.4
schema.sql      — D1 table definitions
```

## Embedding in an existing Hono app

Rockpool returns a standard Hono app, so you can mount it into a larger project:

```typescript
import { Hono } from 'hono';
import { createRockpool } from 'rockpool/src/rockpool';

const app = new Hono();
app.route('/', createRockpool({ basePath: '/unconference' }));
// ... your other routes
```

## License

MIT
