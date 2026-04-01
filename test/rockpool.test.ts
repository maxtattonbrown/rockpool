// ABOUTME: Integration tests for Rockpool unconference board.
// ABOUTME: Tests board page, topic CRUD, pinch toggle, admin ops, access code gate, anonymous identity.

import { SELF, env } from "cloudflare:test";
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { generateId } from "../src/auth";

import schemaSQL from "../schema.sql?raw";

// --- Schema setup ---

beforeAll(async () => {
  const statements = schemaSQL
    .split(";")
    .map((s: string) => s.trim())
    .filter((s: string) => s.length > 0);
  for (const stmt of statements) {
    await env.DB.prepare(stmt).run();
  }
});

beforeEach(async () => {
  for (const table of ["rp_pinches", "rp_topics", "rp_events"]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

// --- Helpers ---

async function createRpEvent(overrides: {
  slug?: string;
  name?: string;
  status?: string;
  access_code?: string | null;
} = {}) {
  const id = generateId();
  const slug = overrides.slug ?? `test-event-${id}`;
  await env.DB.prepare(
    "INSERT INTO rp_events (id, name, slug, status, access_code) VALUES (?, ?, ?, ?, ?)"
  ).bind(
    id,
    overrides.name ?? "Test Event",
    slug,
    overrides.status ?? "open",
    overrides.access_code ?? null,
  ).run();
  return { id, slug };
}

async function createRpTopic(eventId: string, overrides: {
  title?: string;
  author_name?: string;
  author_id?: string;
} = {}) {
  const id = generateId();
  await env.DB.prepare(
    "INSERT INTO rp_topics (id, event_id, title, author_name, author_id) VALUES (?, ?, ?, ?, ?)"
  ).bind(
    id,
    eventId,
    overrides.title ?? "Test Topic",
    overrides.author_name ?? "Alice",
    overrides.author_id ?? "anon-alice",
  ).run();
  return { id };
}

/** Build a request with anonymous rp_id and rp_name cookies. */
function anonRequest(path: string, init?: RequestInit & { cookies?: Record<string, string> }): Promise<Response> {
  const headers = new Headers(init?.headers);
  const cookies = init?.cookies ?? { rp_id: "anon-test-id", rp_name: "Test User" };
  const cookieStr = Object.entries(cookies)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("; ");
  if (cookieStr) headers.set("Cookie", cookieStr);
  // Set Origin for CSRF
  headers.set("Origin", "https://rockpool.test");
  return SELF.fetch(`https://rockpool.test${path}`, { ...init, headers, redirect: "manual" });
}

/** Build an admin request using ?key= query param. */
function adminRequest(path: string, init?: RequestInit): Promise<Response> {
  const separator = path.includes("?") ? "&" : "?";
  const headers = new Headers(init?.headers);
  headers.set("Cookie", "rp_id=admin-id; rp_name=Admin");
  headers.set("Origin", "https://rockpool.test");
  return SELF.fetch(`https://rockpool.test${path}${separator}key=test-admin-secret`, { ...init, headers, redirect: "manual" });
}

// --- Board page ---

describe("GET /rockpool/:slug", () => {
  it("returns 404 for unknown event", async () => {
    const res = await anonRequest("/rockpool/nonexistent");
    expect(res.status).toBe(404);
  });

  it("shows name modal when no identity", async () => {
    const event = await createRpEvent();
    const headers = new Headers();
    headers.set("Origin", "https://rockpool.test");
    const res = await SELF.fetch(`https://rockpool.test/rockpool/${event.slug}`, { headers, redirect: "manual" });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("What's your name?");
  });

  it("shows board for anonymous user with cookies", async () => {
    const event = await createRpEvent();
    const res = await anonRequest(`/rockpool/${event.slug}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("rockpool");
  });

  it("shows code modal when access code is set", async () => {
    const event = await createRpEvent({ access_code: "secret123" });
    const res = await anonRequest(`/rockpool/${event.slug}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Access code");
  });

  it("grants access with correct code", async () => {
    const event = await createRpEvent({ access_code: "secret123" });
    const res = await anonRequest(`/rockpool/${event.slug}?code=secret123`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("rockpool");
    expect(html).not.toContain("Access code");
  });

  it("sets name from query param for anonymous users", async () => {
    const event = await createRpEvent();
    const headers = new Headers();
    headers.set("Origin", "https://rockpool.test");
    const res = await SELF.fetch(`https://rockpool.test/rockpool/${event.slug}?name=Alice`, { headers, redirect: "manual" });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Alice");
    const setCookies = res.headers.getAll("Set-Cookie");
    const hasNameCookie = setCookies.some(c => c.includes("rp_name="));
    expect(hasNameCookie).toBe(true);
  });
});

// --- Topics list partial ---

describe("GET /rockpool/:slug/topics", () => {
  it("returns empty state when no topics", async () => {
    const event = await createRpEvent();
    const res = await anonRequest(`/rockpool/${event.slug}/topics`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("No topics yet");
  });

  it("returns topic cards", async () => {
    const event = await createRpEvent();
    await createRpTopic(event.id, { title: "MCP Servers" });
    const res = await anonRequest(`/rockpool/${event.slug}/topics`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("MCP Servers");
  });
});

// --- Create topic ---

describe("POST /rockpool/:slug/topic", () => {
  it("creates a topic for anonymous user", async () => {
    const event = await createRpEvent();
    const res = await anonRequest(`/rockpool/${event.slug}/topic`, {
      method: "POST",
      body: new URLSearchParams({ title: "My Topic", description: "Details here" }),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("My Topic");
  });

  it("rejects topic when event is closed", async () => {
    const event = await createRpEvent({ status: "closed" });
    const res = await anonRequest(`/rockpool/${event.slug}/topic`, {
      method: "POST",
      body: new URLSearchParams({ title: "Too Late" }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects topic with missing title", async () => {
    const event = await createRpEvent();
    const res = await anonRequest(`/rockpool/${event.slug}/topic`, {
      method: "POST",
      body: new URLSearchParams({ title: "" }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects topic without access code when required", async () => {
    const event = await createRpEvent({ access_code: "secret" });
    const res = await anonRequest(`/rockpool/${event.slug}/topic`, {
      method: "POST",
      body: new URLSearchParams({ title: "No Code" }),
    });
    expect(res.status).toBe(403);
  });
});

// --- Pinch toggle ---

describe("POST /rockpool/:slug/pinch/:topicId", () => {
  it("pinches a topic", async () => {
    const event = await createRpEvent();
    const topic = await createRpTopic(event.id);
    const res = await anonRequest(`/rockpool/${event.slug}/pinch/${topic.id}`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("rp-pinch--active");
    expect(html).toContain(">1<");
  });

  it("unpinches on second toggle", async () => {
    const event = await createRpEvent();
    const topic = await createRpTopic(event.id);

    await anonRequest(`/rockpool/${event.slug}/pinch/${topic.id}`, { method: "POST" });
    const res = await anonRequest(`/rockpool/${event.slug}/pinch/${topic.id}`, { method: "POST" });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("rp-pinch--active");
    expect(html).toContain(">0<");
  });

  it("rejects pinch when event is closed", async () => {
    const event = await createRpEvent({ status: "closed" });
    const topic = await createRpTopic(event.id);
    const res = await anonRequest(`/rockpool/${event.slug}/pinch/${topic.id}`, { method: "POST" });
    expect(res.status).toBe(403);
  });
});

// --- Admin routes ---

describe("admin routes", () => {
  it("rejects non-admin users", async () => {
    const event = await createRpEvent();
    const topic = await createRpTopic(event.id);

    const res = await anonRequest(`/rockpool/${event.slug}/admin/call/${topic.id}`, {
      method: "POST",
    });
    expect(res.status).toBe(403);
  });

  it("allows admin to call a topic", async () => {
    const event = await createRpEvent();
    const topic = await createRpTopic(event.id);

    const res = await adminRequest(`/rockpool/${event.slug}/admin/call/${topic.id}`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("rp-card--called");
  });

  it("allows admin to delete a topic", async () => {
    const event = await createRpEvent();
    const topic = await createRpTopic(event.id, { title: "Delete Me" });

    const res = await adminRequest(`/rockpool/${event.slug}/admin/delete/${topic.id}`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("Delete Me");
  });

  it("allows admin to toggle event status", async () => {
    const event = await createRpEvent();

    const res = await adminRequest(`/rockpool/${event.slug}/admin/status`, {
      method: "POST",
    });
    expect(res.status).toBe(302);
  });

  it("shows event list for admin", async () => {
    await createRpEvent({ name: "CCC #4", slug: "ccc-4" });

    const res = await adminRequest("/rockpool");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("CCC #4");
  });

  it("rejects event list for non-admin", async () => {
    const res = await anonRequest("/rockpool");
    expect(res.status).toBe(403);
  });
});

// --- Anonymous identity ---

describe("anonymous identity", () => {
  it("uses cookie identity for topic creation", async () => {
    const event = await createRpEvent();

    await anonRequest(`/rockpool/${event.slug}/topic`, {
      method: "POST",
      cookies: { rp_id: "anon-bob", rp_name: "Bob" },
      body: new URLSearchParams({ title: "Bob's Topic" }),
    });

    const res = await anonRequest(`/rockpool/${event.slug}/topics`, {
      cookies: { rp_id: "anon-bob", rp_name: "Bob" },
    });
    const html = await res.text();
    expect(html).toContain("Bob");
  });
});
