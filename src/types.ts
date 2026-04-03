// ABOUTME: Type definitions for Rockpool unconference board.
// ABOUTME: Covers event, topic, pinch models and the Worker environment bindings.

export interface Env {
  DB: D1Database;
  IMAGES: R2Bucket;
  ADMIN_SECRET?: string;
}

export type RpEventStatus = 'pre-event' | 'live' | 'archived';

export interface RpEvent {
  id: string;
  name: string;
  slug: string;
  status: RpEventStatus;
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

export interface RpPost {
  id: string;
  event_id: string;
  author_name: string;
  author_id: string;
  image_url: string | null;
  r2_key: string | null;
  caption: string;
  prompt: string | null;
  approved: number;
  created_at: string;
}

export interface RpPostWithReactions extends RpPost {
  reaction_count: number;
  reacted_by_me: boolean;
}

export interface RpReaction {
  post_id: string;
  participant_id: string;
  emoji: string;
  created_at: string;
}
