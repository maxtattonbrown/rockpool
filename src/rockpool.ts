// ABOUTME: Rockpool route factory — creates a configured Hono app for the unconference board.
// ABOUTME: Supports pluggable auth via AuthProvider interface; defaults to anonymous cookie identity.

import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import type { Env } from './types';
import type { AuthProvider, RockpoolIdentity } from './auth';
import { CookieAuthProvider, setIdentityCookies } from './auth';
import {
  getRpEventBySlug,
  getAllRpEvents,
  createRpEvent,
  updateRpEventStatus,
  getTopicsWithPinches,
  createRpTopic,
  callRpTopic,
  uncallRpTopic,
  deleteRpTopic,
  toggleRpPinch,
  getRpParticipantCount,
} from './db';
import {
  rockpoolPage,
  topicsList,
  pinchButton,
  codeModal,
  nameModal,
  eventListPage,
} from './templates';

export interface RockpoolOptions {
  /** Auth provider for identity resolution. Defaults to CookieAuthProvider. */
  authProvider?: AuthProvider;
  /** Secret for admin access via ?key= query parameter. Falls back to env.ADMIN_SECRET. */
  adminSecret?: string;
  /** Base path for all routes. Defaults to '/rockpool'. */
  basePath?: string;
}

/**
 * Create a configured Rockpool Hono app.
 *
 * Use standalone: `export default { fetch: createRockpool().fetch }`
 * Or mount into an existing app: `app.route('/', createRockpool())`
 */
export function createRockpool(opts: RockpoolOptions = {}): Hono<{ Bindings: Env }> {
  const authProvider = opts.authProvider ?? new CookieAuthProvider();
  const basePath = opts.basePath ?? '/rockpool';
  const configAdminSecret = opts.adminSecret;

  const app = new Hono<{ Bindings: Env }>();

  // CSRF protection via Origin/Referer check (works without sessions)
  app.use(`${basePath}/*`, csrf());

  // --- Identity + admin helpers ---

  async function resolveIdentity(c: any): Promise<RockpoolIdentity | null> {
    return authProvider.resolveIdentity(c);
  }

  function isAdmin(c: any): boolean {
    // Check provider first, then fall back to secret key
    if (authProvider.isAdmin(c)) return true;
    const key = c.req.query('key');
    const secret = configAdminSecret ?? c.env.ADMIN_SECRET;
    return !!(key && secret && key === secret);
  }

  // --- Board page ---

  app.get(`${basePath}/:slug`, async (c) => {
    const slug = c.req.param('slug');
    const event = await getRpEventBySlug(c.env.DB, slug);
    if (!event) return c.text('Event not found', 404);

    // Access code gate
    const code = c.req.query('code') || '';
    if (event.access_code && code !== event.access_code) {
      const cookie = c.req.header('Cookie') || '';
      const storedCode = cookie.match(/(?:^|;\s*)rp_code_([^=]+)=([^;]+)/);
      if (storedCode && storedCode[1] === slug && decodeURIComponent(storedCode[2]) === event.access_code) {
        // Cookie has the right code — proceed
      } else {
        return c.html(codeModal({ eventName: event.name, eventDate: event.event_date, slug, basePath }));
      }
    }

    // Store valid access code in cookie
    if (event.access_code && code === event.access_code) {
      c.header('Set-Cookie', `rp_code_${slug}=${encodeURIComponent(code)}; Path=${basePath}; Max-Age=2592000; SameSite=Lax`, { append: true });
    }

    // Identity: auth provider → name param → name modal
    let identity = await resolveIdentity(c);
    const nameParam = c.req.query('name');
    if (!identity && nameParam?.trim()) {
      identity = setIdentityCookies(c, nameParam.trim().slice(0, 50));
    }
    if (!identity) {
      return c.html(nameModal({ slug, code: event.access_code ? code : undefined, basePath }));
    }

    const topics = await getTopicsWithPinches(c.env.DB, event.id, identity.id);
    const participantCount = await getRpParticipantCount(c.env.DB, event.id);

    return c.html(rockpoolPage({
      event,
      topics,
      identity,
      isAdmin: isAdmin(c),
      participantCount,
      assetVersion: 'dev',
      basePath,
      csrfToken: undefined,
    }));
  });

  // --- htmx partial: refreshed topic list ---

  app.get(`${basePath}/:slug/topics`, async (c) => {
    const slug = c.req.param('slug');
    const event = await getRpEventBySlug(c.env.DB, slug);
    if (!event) return c.text('Event not found', 404);

    const identity = await resolveIdentity(c);
    const participantId = identity?.id || '';

    const topics = await getTopicsWithPinches(c.env.DB, event.id, participantId);

    return c.html(topicsList({
      topics,
      slug: event.slug,
      participantId,
      isOpen: event.status === 'open',
      isAdmin: isAdmin(c),
      basePath,
    }));
  });

  // --- Create topic ---

  app.post(`${basePath}/:slug/topic`, async (c) => {
    const slug = c.req.param('slug');
    const event = await getRpEventBySlug(c.env.DB, slug);
    if (!event || event.status !== 'open') return c.text('Event not found or closed', 404);

    const identity = await resolveIdentity(c);
    if (!identity) return c.text('Identity required', 401);

    // Access code check
    if (event.access_code) {
      const cookie = c.req.header('Cookie') || '';
      const storedCode = cookie.match(/(?:^|;\s*)rp_code_([^=]+)=([^;]+)/);
      if (!(storedCode && storedCode[1] === slug && decodeURIComponent(storedCode[2]) === event.access_code)) {
        return c.text('Access code required', 403);
      }
    }

    const body = await c.req.parseBody();
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (!title) return c.text('Title required', 400);

    await createRpTopic(c.env.DB, {
      eventId: event.id,
      title,
      description: description || null,
      authorName: identity.name,
      authorId: identity.id,
    });

    const topics = await getTopicsWithPinches(c.env.DB, event.id, identity.id);
    return c.html(topicsList({
      topics,
      slug: event.slug,
      participantId: identity.id,
      isOpen: true,
      isAdmin: isAdmin(c),
      basePath,
    }));
  });

  // --- Toggle pinch ---

  app.post(`${basePath}/:slug/pinch/:topicId`, async (c) => {
    const slug = c.req.param('slug');
    const topicId = c.req.param('topicId');
    const event = await getRpEventBySlug(c.env.DB, slug);
    if (!event) return c.text('Event not found', 404);
    if (event.status === 'closed') return c.text('Event is closed', 403);

    const identity = await resolveIdentity(c);
    if (!identity) return c.text('Identity required', 401);

    const result = await toggleRpPinch(c.env.DB, {
      topicId,
      participantId: identity.id,
      participantName: identity.name,
    });

    return c.html(pinchButton({
      topicId,
      slug: event.slug,
      pinchCount: result.pinchCount,
      pinched: result.action === 'pinched',
      isOpen: true,
      basePath,
    }));
  });

  // --- Admin routes ---

  app.post(`${basePath}/:slug/admin/call/:topicId`, async (c) => {
    if (!isAdmin(c)) return c.text('Forbidden', 403);
    const slug = c.req.param('slug');
    const topicId = c.req.param('topicId');

    await callRpTopic(c.env.DB, topicId);

    const event = await getRpEventBySlug(c.env.DB, slug);
    if (!event) return c.text('Event not found', 404);
    const identity = await resolveIdentity(c);
    const topics = await getTopicsWithPinches(c.env.DB, event.id, identity?.id || '');
    return c.html(topicsList({ topics, slug, participantId: identity?.id || '', isOpen: event.status === 'open', isAdmin: true, basePath }));
  });

  app.post(`${basePath}/:slug/admin/uncall/:topicId`, async (c) => {
    if (!isAdmin(c)) return c.text('Forbidden', 403);
    const slug = c.req.param('slug');
    const topicId = c.req.param('topicId');

    await uncallRpTopic(c.env.DB, topicId);

    const event = await getRpEventBySlug(c.env.DB, slug);
    if (!event) return c.text('Event not found', 404);
    const identity = await resolveIdentity(c);
    const topics = await getTopicsWithPinches(c.env.DB, event.id, identity?.id || '');
    return c.html(topicsList({ topics, slug, participantId: identity?.id || '', isOpen: event.status === 'open', isAdmin: true, basePath }));
  });

  app.post(`${basePath}/:slug/admin/delete/:topicId`, async (c) => {
    if (!isAdmin(c)) return c.text('Forbidden', 403);
    const slug = c.req.param('slug');
    const topicId = c.req.param('topicId');

    await deleteRpTopic(c.env.DB, topicId);

    const event = await getRpEventBySlug(c.env.DB, slug);
    if (!event) return c.text('Event not found', 404);
    const identity = await resolveIdentity(c);
    const topics = await getTopicsWithPinches(c.env.DB, event.id, identity?.id || '');
    return c.html(topicsList({ topics, slug, participantId: identity?.id || '', isOpen: event.status === 'open', isAdmin: true, basePath }));
  });

  app.post(`${basePath}/:slug/admin/status`, async (c) => {
    if (!isAdmin(c)) return c.text('Forbidden', 403);
    const slug = c.req.param('slug');
    const event = await getRpEventBySlug(c.env.DB, slug);
    if (!event) return c.text('Event not found', 404);

    const newStatus = event.status === 'open' ? 'closed' : 'open';
    await updateRpEventStatus(c.env.DB, event.id, newStatus);

    return c.redirect(`${basePath}/${slug}${c.req.query('key') ? `?key=${c.req.query('key')}` : ''}`);
  });

  // --- Admin: event list + create ---

  app.get(basePath, async (c) => {
    if (!isAdmin(c)) return c.text('Forbidden', 403);
    const events = await getAllRpEvents(c.env.DB);
    return c.html(eventListPage({
      events,
      assetVersion: 'dev',
      basePath,
    }));
  });

  app.post(`${basePath}/create`, async (c) => {
    if (!isAdmin(c)) return c.text('Forbidden', 403);
    const body = await c.req.parseBody();
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
    if (!name || !slug) return c.text('Name and slug required', 400);

    await createRpEvent(c.env.DB, {
      name,
      slug,
      event_date: typeof body.event_date === 'string' ? body.event_date.trim() || null : null,
      access_code: typeof body.access_code === 'string' ? body.access_code.trim() || null : null,
      max_sessions: typeof body.max_sessions === 'string' ? parseInt(body.max_sessions) || 5 : 5,
    });

    return c.redirect(basePath);
  });

  return app;
}
