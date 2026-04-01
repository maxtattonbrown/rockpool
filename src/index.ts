// ABOUTME: Worker entry point for Rockpool unconference board.
// ABOUTME: Creates a standalone Rockpool app with default anonymous auth.

import { Hono } from 'hono';
import { serveStatic } from 'hono/cloudflare-workers';
import type { Env } from './types';
import { createRockpool } from './rockpool';

const app = new Hono<{ Bindings: Env }>();

// Mount Rockpool with default settings (anonymous auth, /rockpool base path)
app.route('/', createRockpool());

// Root redirect to help people find the admin panel
app.get('/', (c) => c.text('Rockpool is running. Visit /rockpool?key=<admin-secret> to manage events.'));

export default app;
