// ABOUTME: D1 query helpers for Rockpool unconference board.
// ABOUTME: Covers event CRUD, topic CRUD, pinch toggling, and participant counting.

import type { RpEvent, RpEventStatus, RpTopic, RpTopicWithPinches, RpPincher, RpPinch, RpPost, RpPostWithReactions } from './types';
import { generateId } from './auth';

// --- Events ---

export async function getRpEventBySlug(db: D1Database, slug: string): Promise<RpEvent | null> {
  return db.prepare('SELECT * FROM rp_events WHERE slug = ?').bind(slug).first<RpEvent>();
}

export async function getRpEventById(db: D1Database, id: string): Promise<RpEvent | null> {
  return db.prepare('SELECT * FROM rp_events WHERE id = ?').bind(id).first<RpEvent>();
}

export async function getAllRpEvents(db: D1Database): Promise<RpEvent[]> {
  const result = await db.prepare('SELECT * FROM rp_events ORDER BY created_at DESC').all<RpEvent>();
  return result.results;
}

export async function createRpEvent(db: D1Database, event: {
  name: string;
  slug: string;
  event_date?: string | null;
  access_code?: string | null;
  max_sessions?: number;
}): Promise<RpEvent> {
  const id = generateId();
  await db.prepare(
    'INSERT INTO rp_events (id, name, slug, event_date, access_code, max_sessions) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(id, event.name, event.slug, event.event_date ?? null, event.access_code ?? null, event.max_sessions ?? 5).run();
  return (await getRpEventById(db, id))!;
}

export async function updateRpEventStatus(db: D1Database, id: string, status: RpEventStatus): Promise<void> {
  await db.prepare('UPDATE rp_events SET status = ? WHERE id = ?').bind(status, id).run();
}

// --- Topics ---

export async function getTopicsWithPinches(
  db: D1Database,
  eventId: string,
  participantId: string
): Promise<RpTopicWithPinches[]> {
  const topics = await db.prepare(`
    SELECT t.*, COUNT(p.participant_id) as pinch_count
    FROM rp_topics t
    LEFT JOIN rp_pinches p ON t.id = p.topic_id
    WHERE t.event_id = ?
    GROUP BY t.id
    ORDER BY t.called DESC, COUNT(p.participant_id) DESC, t.created_at ASC
  `).bind(eventId).all();

  const allPinches = await db.prepare(`
    SELECT p.topic_id, p.participant_id, p.participant_name
    FROM rp_pinches p
    JOIN rp_topics t ON p.topic_id = t.id
    WHERE t.event_id = ?
    ORDER BY p.created_at ASC
  `).bind(eventId).all();

  const pinchesByTopic: Record<string, RpPincher[]> = {};
  for (const p of allPinches.results as any[]) {
    if (!pinchesByTopic[p.topic_id]) pinchesByTopic[p.topic_id] = [];
    pinchesByTopic[p.topic_id].push({
      participant_id: p.participant_id,
      participant_name: p.participant_name,
      is_me: p.participant_id === participantId,
    });
  }

  return topics.results.map((t: any) => ({
    id: t.id,
    event_id: t.event_id,
    title: t.title,
    description: t.description,
    author_name: t.author_name,
    author_id: t.author_id,
    called: t.called,
    created_at: t.created_at,
    pinch_count: t.pinch_count,
    pinchers: pinchesByTopic[t.id] || [],
    pinched_by_me: (pinchesByTopic[t.id] || []).some(p => p.is_me),
  }));
}

export async function createRpTopic(db: D1Database, topic: {
  eventId: string;
  title: string;
  description?: string | null;
  authorName: string;
  authorId: string;
}): Promise<RpTopic> {
  const id = generateId();
  const title = topic.title.trim().slice(0, 120);
  const description = topic.description?.trim().slice(0, 280) || null;

  await db.prepare(
    'INSERT INTO rp_topics (id, event_id, title, description, author_name, author_id) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(id, topic.eventId, title, description, topic.authorName, topic.authorId).run();

  return db.prepare('SELECT * FROM rp_topics WHERE id = ?').bind(id).first<RpTopic>() as Promise<RpTopic>;
}

export async function callRpTopic(db: D1Database, topicId: string): Promise<void> {
  await db.prepare('UPDATE rp_topics SET called = 1 WHERE id = ?').bind(topicId).run();
}

export async function uncallRpTopic(db: D1Database, topicId: string): Promise<void> {
  await db.prepare('UPDATE rp_topics SET called = 0 WHERE id = ?').bind(topicId).run();
}

export async function deleteRpTopic(db: D1Database, topicId: string): Promise<void> {
  await db.prepare('DELETE FROM rp_pinches WHERE topic_id = ?').bind(topicId).run();
  await db.prepare('DELETE FROM rp_topics WHERE id = ?').bind(topicId).run();
}

// --- Pinches ---

export async function toggleRpPinch(db: D1Database, opts: {
  topicId: string;
  participantId: string;
  participantName: string;
}): Promise<{ action: 'pinched' | 'unpinched'; pinchCount: number }> {
  const existing = await db.prepare(
    'SELECT 1 FROM rp_pinches WHERE topic_id = ? AND participant_id = ?'
  ).bind(opts.topicId, opts.participantId).first();

  if (existing) {
    await db.prepare(
      'DELETE FROM rp_pinches WHERE topic_id = ? AND participant_id = ?'
    ).bind(opts.topicId, opts.participantId).run();
  } else {
    await db.prepare(
      'INSERT INTO rp_pinches (topic_id, participant_id, participant_name) VALUES (?, ?, ?)'
    ).bind(opts.topicId, opts.participantId, opts.participantName.trim()).run();
  }

  const count = await db.prepare(
    'SELECT COUNT(*) as count FROM rp_pinches WHERE topic_id = ?'
  ).bind(opts.topicId).first<{ count: number }>();

  return {
    action: existing ? 'unpinched' : 'pinched',
    pinchCount: count?.count || 0,
  };
}

// --- Posts ---

export async function getPostsWithReactions(
  db: D1Database,
  eventId: string,
  participantId: string,
  approvedOnly: boolean = true
): Promise<RpPostWithReactions[]> {
  const approvedClause = approvedOnly ? 'AND p.approved = 1' : '';
  const posts = await db.prepare(`
    SELECT p.*, COUNT(r.participant_id) as reaction_count
    FROM rp_posts p
    LEFT JOIN rp_reactions r ON p.id = r.post_id
    WHERE p.event_id = ? ${approvedClause}
    GROUP BY p.id
    ORDER BY p.created_at DESC
  `).bind(eventId).all();

  const myReactions = participantId ? await db.prepare(`
    SELECT r.post_id FROM rp_reactions r
    JOIN rp_posts p ON r.post_id = p.id
    WHERE p.event_id = ? AND r.participant_id = ?
  `).bind(eventId, participantId).all() : { results: [] };

  const myReactedPosts = new Set((myReactions.results as any[]).map(r => r.post_id));

  return posts.results.map((p: any) => ({
    ...p,
    reaction_count: p.reaction_count,
    reacted_by_me: myReactedPosts.has(p.id),
  }));
}

export async function createRpPost(db: D1Database, post: {
  eventId: string;
  authorName: string;
  authorId: string;
  caption: string;
  prompt?: string | null;
  imageUrl?: string | null;
  r2Key?: string | null;
}): Promise<RpPost> {
  const id = generateId();
  const caption = post.caption.trim().slice(0, 280);

  await db.prepare(
    'INSERT INTO rp_posts (id, event_id, author_name, author_id, caption, prompt, image_url, r2_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, post.eventId, post.authorName, post.authorId, caption, post.prompt ?? null, post.imageUrl ?? null, post.r2Key ?? null).run();

  return db.prepare('SELECT * FROM rp_posts WHERE id = ?').bind(id).first<RpPost>() as Promise<RpPost>;
}

export async function approveRpPost(db: D1Database, postId: string): Promise<void> {
  await db.prepare('UPDATE rp_posts SET approved = 1 WHERE id = ?').bind(postId).run();
}

export async function rejectRpPost(db: D1Database, postId: string): Promise<void> {
  await db.prepare('DELETE FROM rp_reactions WHERE post_id = ?').bind(postId).run();
  await db.prepare('DELETE FROM rp_posts WHERE id = ?').bind(postId).run();
}

export async function toggleRpReaction(db: D1Database, opts: {
  postId: string;
  participantId: string;
  emoji?: string;
}): Promise<{ action: 'reacted' | 'unreacted'; reactionCount: number }> {
  const emoji = opts.emoji ?? '🦞';
  const existing = await db.prepare(
    'SELECT 1 FROM rp_reactions WHERE post_id = ? AND participant_id = ? AND emoji = ?'
  ).bind(opts.postId, opts.participantId, emoji).first();

  if (existing) {
    await db.prepare(
      'DELETE FROM rp_reactions WHERE post_id = ? AND participant_id = ? AND emoji = ?'
    ).bind(opts.postId, opts.participantId, emoji).run();
  } else {
    await db.prepare(
      'INSERT INTO rp_reactions (post_id, participant_id, emoji) VALUES (?, ?, ?)'
    ).bind(opts.postId, opts.participantId, emoji).run();
  }

  const count = await db.prepare(
    'SELECT COUNT(*) as count FROM rp_reactions WHERE post_id = ?'
  ).bind(opts.postId).first<{ count: number }>();

  return {
    action: existing ? 'unreacted' : 'reacted',
    reactionCount: count?.count || 0,
  };
}

// --- Stats ---

export async function getRpParticipantCount(db: D1Database, eventId: string): Promise<number> {
  const result = await db.prepare(`
    SELECT COUNT(DISTINCT author_id) as count FROM (
      SELECT author_id FROM rp_topics WHERE event_id = ?
      UNION
      SELECT p.participant_id FROM rp_pinches p
      JOIN rp_topics t ON p.topic_id = t.id
      WHERE t.event_id = ?
      UNION
      SELECT author_id FROM rp_posts WHERE event_id = ?
    )
  `).bind(eventId, eventId, eventId).first<{ count: number }>();
  return result?.count || 0;
}
