CREATE TABLE IF NOT EXISTS rp_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pre-event',
  event_date TEXT,
  access_code TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  max_sessions INTEGER DEFAULT 5
);

CREATE TABLE IF NOT EXISTS rp_topics (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES rp_events(id),
  title TEXT NOT NULL,
  description TEXT,
  author_name TEXT NOT NULL,
  author_id TEXT NOT NULL,
  called INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rp_pinches (
  topic_id TEXT NOT NULL REFERENCES rp_topics(id),
  participant_id TEXT NOT NULL,
  participant_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (topic_id, participant_id)
);

CREATE TABLE IF NOT EXISTS rp_posts (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES rp_events(id),
  author_name TEXT NOT NULL,
  author_id TEXT NOT NULL,
  image_url TEXT,
  r2_key TEXT,
  caption TEXT NOT NULL,
  prompt TEXT,
  approved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rp_reactions (
  post_id TEXT NOT NULL REFERENCES rp_posts(id),
  participant_id TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🦞',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (post_id, participant_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_rp_topics_event ON rp_topics(event_id);
CREATE INDEX IF NOT EXISTS idx_rp_pinches_topic ON rp_pinches(topic_id);
CREATE INDEX IF NOT EXISTS idx_rp_posts_event ON rp_posts(event_id);
CREATE INDEX IF NOT EXISTS idx_rp_reactions_post ON rp_reactions(post_id);
