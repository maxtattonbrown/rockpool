// ABOUTME: Type definitions for Rockpool unconference board.
// ABOUTME: Covers event, topic, pinch models and the Worker environment bindings.

export interface Env {
  DB: D1Database;
  ADMIN_SECRET?: string;
}

export interface RpEvent {
  id: string;
  name: string;
  slug: string;
  status: 'open' | 'closed';
  event_date: string | null;
  access_code: string | null;
  created_at: string;
  max_sessions: number;
}

export interface RpTopic {
  id: string;
  event_id: string;
  title: string;
  description: string | null;
  author_name: string;
  author_id: string;
  called: number;
  created_at: string;
}

export interface RpTopicWithPinches extends RpTopic {
  pinch_count: number;
  pinchers: RpPincher[];
  pinched_by_me: boolean;
}

export interface RpPincher {
  participant_id: string;
  participant_name: string;
  is_me: boolean;
}

export interface RpPinch {
  topic_id: string;
  participant_id: string;
  participant_name: string;
  created_at: string;
}
