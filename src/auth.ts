// ABOUTME: Authentication layer for Rockpool — pluggable identity resolution.
// ABOUTME: Ships with CookieAuthProvider (anonymous, name-based) and an AuthProvider interface for custom auth.

import type { Context } from 'hono';
import type { Env } from './types';

/** The identity Rockpool uses for topic authoring and pinch tracking. */
export interface RockpoolIdentity {
  id: string;
  name: string;
  avatarUrl?: string;
}

/** Implement this to plug in your own auth system. */
export interface AuthProvider {
  /** Resolve the current user's identity from the request. Return null to show the name prompt. */
  resolveIdentity(c: Context<{ Bindings: Env }>): Promise<RockpoolIdentity | null> | RockpoolIdentity | null;
  /** Check whether the current request comes from an admin. */
  isAdmin(c: Context<{ Bindings: Env }>): boolean;
}

/** Generate a unique ID (timestamp + random). */
export function generateId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const timestamp = Date.now().toString(36);
  const random = Array.from(bytes).map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 8);
  return `${timestamp}-${random}`;
}

/** URL-safe slug from a string. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

/**
 * Default auth provider: anonymous cookie-based identity.
 * Sets rp_id + rp_name cookies on first visit (via the name prompt).
 * Admin access via ?key=<ADMIN_SECRET> query parameter.
 */
export class CookieAuthProvider implements AuthProvider {
  resolveIdentity(c: Context<{ Bindings: Env }>): RockpoolIdentity | null {
    const cookie = c.req.header('Cookie') || '';
    const idMatch = cookie.match(/(?:^|;\s*)rp_id=([^;]+)/);
    const nameMatch = cookie.match(/(?:^|;\s*)rp_name=([^;]+)/);
    if (idMatch && nameMatch) {
      return {
        id: decodeURIComponent(idMatch[1]),
        name: decodeURIComponent(nameMatch[1]),
      };
    }
    return null;
  }

  isAdmin(c: Context<{ Bindings: Env }>): boolean {
    const key = c.req.query('key');
    const secret = c.env.ADMIN_SECRET;
    return !!(key && secret && key === secret);
  }
}

/** Set anonymous identity cookies (30-day expiry). Returns the new identity. */
export function setIdentityCookies(c: Context, name: string): RockpoolIdentity {
  const id = generateId();
  const encodedName = encodeURIComponent(name);
  c.header('Set-Cookie', `rp_id=${id}; Path=/rockpool; Max-Age=2592000; SameSite=Lax`, { append: true });
  c.header('Set-Cookie', `rp_name=${encodedName}; Path=/rockpool; Max-Age=2592000; SameSite=Lax`, { append: true });
  return { id, name };
}
