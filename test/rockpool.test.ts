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
  for (const table of ["rp_reactions", "rp_posts", "rp_pinches", "rp_topics", "rp_events"]) {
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

  it("rejects topic when event is archived", async () => {
    const event = await createRpEvent({ status: "archived" });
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

  it("rejects pinch when event is archived", async () => {
    const event = await createRpEvent({ status: "archived" });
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

// --- Posts (live mode) ---

describe("POST /rockpool/:slug/post", () => {
  it("creates a text-only post when event is live", async () => {
    const event = await createRpEvent({ status: "live" });
    const form = new FormData();
    form.set("caption", "Building an MCP server!");
    form.set("prompt", "What are you building?");

    const res = await anonRequest(`/rockpool/${event.slug}/post`, {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(200);

    // Post is created but pending approval — verify via DB
    const row = await env.DB.prepare("SELECT caption, approved FROM rp_posts WHERE event_id = ?").bind(event.id).first<{ caption: string; approved: number }>();
    expect(row?.caption).toBe("Building an MCP server!");
    expect(row?.approved).toBe(0);

    // Admin can see pending posts
    const adminRes = await adminRequest(`/rockpool/${event.slug}/posts`);
    const adminHtml = await adminRes.text();
    expect(adminHtml).toContain("Building an MCP server!");
  });

  it("rejects post when event is pre-event", async () => {
    const event = await createRpEvent({ status: "pre-event" });
    const form = new FormData();
    form.set("caption", "Too early");

    const res = await anonRequest(`/rockpool/${event.slug}/post`, {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(403);
  });

  it("rejects post with empty caption", async () => {
    const event = await createRpEvent({ status: "live" });
    const form = new FormData();
    form.set("caption", "");

    const res = await anonRequest(`/rockpool/${event.slug}/post`, {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(400);
  });
});

// --- Posts list partial ---

describe("GET /rockpool/:slug/posts", () => {
  it("returns posts for live event", async () => {
    const event = await createRpEvent({ status: "live" });
    // Insert an approved post directly
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 1)"
    ).bind("post-1", event.id, "Alice", "anon-alice", "Hello from Alice").run();

    const res = await anonRequest(`/rockpool/${event.slug}/posts`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Hello from Alice");
  });

  it("hides unapproved posts from non-admin", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 0)"
    ).bind("post-2", event.id, "Bob", "anon-bob", "Pending post").run();

    const res = await anonRequest(`/rockpool/${event.slug}/posts`);
    const html = await res.text();
    expect(html).not.toContain("Pending post");
  });

  it("shows unapproved posts to admin", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 0)"
    ).bind("post-3", event.id, "Bob", "anon-bob", "Pending post").run();

    const res = await adminRequest(`/rockpool/${event.slug}/posts`);
    const html = await res.text();
    expect(html).toContain("Pending post");
    expect(html).toContain("rp-post--pending");
  });
});

// --- Reactions ---

describe("POST /rockpool/:slug/react/:postId", () => {
  it("toggles reaction on a post", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 1)"
    ).bind("post-r1", event.id, "Alice", "anon-alice", "React to this").run();

    const res = await anonRequest(`/rockpool/${event.slug}/react/post-r1`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("rp-pinch--active");
    expect(html).toContain(">1<");
  });

  it("unreacts on second toggle", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 1)"
    ).bind("post-r2", event.id, "Alice", "anon-alice", "Toggle me").run();

    await anonRequest(`/rockpool/${event.slug}/react/post-r2`, { method: "POST" });
    const res = await anonRequest(`/rockpool/${event.slug}/react/post-r2`, { method: "POST" });
    const html = await res.text();
    expect(html).not.toContain("rp-pinch--active");
    expect(html).toContain(">0<");
  });

  it("rejects reaction when event is archived", async () => {
    const event = await createRpEvent({ status: "archived" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 1)"
    ).bind("post-r3", event.id, "Alice", "anon-alice", "Old post").run();

    const res = await anonRequest(`/rockpool/${event.slug}/react/post-r3`, { method: "POST" });
    expect(res.status).toBe(403);
  });
});

// --- Admin: post moderation ---

describe("admin post moderation", () => {
  it("approves a pending post", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 0)"
    ).bind("post-m1", event.id, "Bob", "anon-bob", "Approve me").run();

    const res = await adminRequest(`/rockpool/${event.slug}/admin/approve/post-m1`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Approve me");
    expect(html).not.toContain("rp-post--pending");
  });

  it("rejects (deletes) a post", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 0)"
    ).bind("post-m2", event.id, "Bob", "anon-bob", "Delete me").run();

    const res = await adminRequest(`/rockpool/${event.slug}/admin/reject/post-m2`, {
      method: "POST",
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("Delete me");
  });

  it("rejects moderation from non-admin", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 0)"
    ).bind("post-m3", event.id, "Bob", "anon-bob", "No access").run();

    const res = await anonRequest(`/rockpool/${event.slug}/admin/approve/post-m3`, {
      method: "POST",
    });
    expect(res.status).toBe(403);
  });
});

// --- Display mode ---

describe("GET /rockpool/:slug/display", () => {
  it("serves display page for any event", async () => {
    const event = await createRpEvent({ status: "live" });
    const headers = new Headers();
    headers.set("Origin", "https://rockpool.test");
    const res = await SELF.fetch(`https://rockpool.test/rockpool/${event.slug}/display`, { headers });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("display-container");
    expect(html).toContain("display.js");
    expect(html).toContain("display.css");
  });

  it("returns 404 for unknown event", async () => {
    const headers = new Headers();
    headers.set("Origin", "https://rockpool.test");
    const res = await SELF.fetch("https://rockpool.test/rockpool/nonexistent/display", { headers });
    expect(res.status).toBe(404);
  });
});

describe("GET /rockpool/:slug/display/cards", () => {
  it("returns JSON with posts and topics", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 1)"
    ).bind("dp-1", event.id, "Alice", "anon-alice", "Display post").run();
    await env.DB.prepare(
      "INSERT INTO rp_topics (id, event_id, title, author_name, author_id) VALUES (?, ?, ?, ?, ?)"
    ).bind("dt-1", event.id, "Display topic", "Bob", "anon-bob").run();

    const headers = new Headers();
    headers.set("Origin", "https://rockpool.test");
    const res = await SELF.fetch(`https://rockpool.test/rockpool/${event.slug}/display/cards`, { headers });
    expect(res.status).toBe(200);

    const data = await res.json() as any;
    expect(data.posts).toHaveLength(1);
    expect(data.posts[0].caption).toBe("Display post");
    expect(data.topics).toHaveLength(1);
    expect(data.topics[0].title).toBe("Display topic");
    expect(data.status).toBe("live");
  });

  it("excludes unapproved posts from cards JSON", async () => {
    const event = await createRpEvent({ status: "live" });
    await env.DB.prepare(
      "INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, approved) VALUES (?, ?, ?, ?, ?, 0)"
    ).bind("dp-2", event.id, "Eve", "anon-eve", "Hidden post").run();

    const headers = new Headers();
    headers.set("Origin", "https://rockpool.test");
    const res = await SELF.fetch(`https://rockpool.test/rockpool/${event.slug}/display/cards`, { headers });
    const data = await res.json() as any;
    expect(data.posts).toHaveLength(0);
  });
});

// --- Event status lifecycle ---

describe("event status lifecycle", () => {
  it("cycles through pre-event → live → archived → pre-event", async () => {
    const event = await createRpEvent({ status: "pre-event" });

    // pre-event → live
    let res = await adminRequest(`/rockpool/${event.slug}/admin/status`, { method: "POST" });
    expect(res.status).toBe(302);
    let row = await env.DB.prepare("SELECT status FROM rp_events WHERE id = ?").bind(event.id).first<{ status: string }>();
    expect(row?.status).toBe("live");

    // live → archived
    res = await adminRequest(`/rockpool/${event.slug}/admin/status`, { method: "POST" });
    expect(res.status).toBe(302);
    row = await env.DB.prepare("SELECT status FROM rp_events WHERE id = ?").bind(event.id).first<{ status: string }>();
    expect(row?.status).toBe("archived");

    // archived → pre-event
    res = await adminRequest(`/rockpool/${event.slug}/admin/status`, { method: "POST" });
    expect(res.status).toBe(302);
    row = await env.DB.prepare("SELECT status FROM rp_events WHERE id = ?").bind(event.id).first<{ status: string }>();
    expect(row?.status).toBe("pre-event");
  });

  it("allows topics in pre-event but not posts", async () => {
    const event = await createRpEvent({ status: "pre-event" });

    // Topic should work
    const topicRes = await anonRequest(`/rockpool/${event.slug}/topic`, {
      method: "POST",
      body: new URLSearchParams({ title: "Pre-event topic" }),
    });
    expect(topicRes.status).toBe(200);

    // Post should be rejected
    const form = new FormData();
    form.set("caption", "Too early for posts");
    const postRes = await anonRequest(`/rockpool/${event.slug}/post`, {
      method: "POST",
      body: form,
    });
    expect(postRes.status).toBe(403);
  });

  it("allows both topics and posts when live", async () => {
    const event = await createRpEvent({ status: "live" });

    const topicRes = await anonRequest(`/rockpool/${event.slug}/topic`, {
      method: "POST",
      body: new URLSearchParams({ title: "Live topic" }),
    });
    expect(topicRes.status).toBe(200);

    const form = new FormData();
    form.set("caption", "Live post");
    const postRes = await anonRequest(`/rockpool/${event.slug}/post`, {
      method: "POST",
      body: form,
    });
    expect(postRes.status).toBe(200);
  });
});
