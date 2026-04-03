// ABOUTME: HTML templates for the Rockpool unconference board.
// ABOUTME: Renders board page, topic cards, pinch buttons, modals, and admin controls.

import type { RpEvent, RpEventStatus, RpTopicWithPinches, RpPostWithReactions } from './types';
import type { RockpoolIdentity } from './auth';

/** Escape HTML special characters to prevent XSS. */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Extract initials from a name (up to 2 characters). */
function initials(name: string): string {
  return name.split(' ').map(w => w[0] || '').join('').toUpperCase().slice(0, 2);
}

// --- Standalone layout ---

function rockpoolLayout(opts: {
  title: string;
  content: string;
  assetVersion: string;
  csrfToken?: string;
}): string {
  const { title, content, assetVersion: v, csrfToken = '' } = opts;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Pixelify+Sans:wght@400;600;700&family=Space+Grotesk:wght@400;500;600&family=Outfit:wght@400;500;600&display=swap">
  <link rel="stylesheet" href="/style.css?v=${v}">
  <style>html,body{background:var(--rp-bg, #f0f0eb)}</style>${csrfToken ? `
  <meta name="csrf-token" content="${csrfToken}">` : ''}
  <script defer src="/htmx.min.js?v=${v}"></script>
  <script>
  document.addEventListener('DOMContentLoaded', function() {
    var meta = document.querySelector('meta[name="csrf-token"]');
    var token = meta ? meta.getAttribute('content') : '';
    document.body.addEventListener('htmx:configRequest', function(e) {
      if (token) e.detail.headers['X-CSRF-Token'] = token;
    });
  });
  </script>
</head>
<body class="rp-body">
${content}
</body>
</html>`;
}

// --- Full board page ---

/** Rotating prompts for post submission */
const POST_PROMPTS = [
  'What are you building with Claude Code?',
  'Best thing you learned today?',
  'Show us your laptop stickers!',
  'What brought you here tonight?',
  'Hot take on AI agents?',
];

export function rockpoolPage(opts: {
  event: RpEvent;
  topics: RpTopicWithPinches[];
  posts: RpPostWithReactions[];
  identity: RockpoolIdentity;
  isAdmin: boolean;
  participantCount: number;
  assetVersion: string;
  basePath: string;
  csrfToken?: string;
}): string {
  const { event, topics, posts, identity, isAdmin, participantCount, assetVersion, basePath, csrfToken } = opts;
  const isOpen = event.status !== 'archived';
  const isLive = event.status === 'live';

  const header = `
  <header class="rp-header">
    <div class="rp-header__brand">
      <span class="rp-header__icon">🦀</span>
      <h1 class="rp-header__title">rockpool</h1>
    </div>
    <div class="rp-header__meta">
      <span class="rp-header__event">${escapeHtml(event.name)}</span>
      ${event.event_date ? `<span class="rp-header__date">${escapeHtml(event.event_date)}</span>` : ''}
      <span class="rp-header__stats">${participantCount} participant${participantCount !== 1 ? 's' : ''} · ${topics.length} topic${topics.length !== 1 ? 's' : ''}</span>
    </div>
    <div class="rp-header__user">
      ${identity.avatarUrl
        ? `<img class="rp-header__avatar" src="${escapeHtml(identity.avatarUrl)}" alt="">`
        : `<span class="rp-header__initials">${initials(identity.name)}</span>`}
      <span class="rp-header__name">${escapeHtml(identity.name)}</span>
    </div>
  </header>`;

  const adminBar = isAdmin ? rockpoolAdminBar(event, basePath) : '';

  const topicsHtml = topicsList({
    topics, slug: event.slug, participantId: identity.id, isOpen, isAdmin, basePath,
  });

  const suggestBtn = isOpen ? `
  <button class="rp-suggest" onclick="document.getElementById('rp-suggest-modal').showModal()">
    + Suggest a topic
  </button>` : '';

  const suggestModal = isOpen ? `
  <dialog id="rp-suggest-modal" class="rp-modal">
    <form class="rp-modal__form" hx-post="${basePath}/${escapeHtml(event.slug)}/topic" hx-target="#rp-topics" hx-swap="innerHTML" hx-on::after-request="if(event.detail.successful) this.closest('dialog').close()">
      <h2 class="rp-modal__title">Suggest a topic</h2>
      <p class="rp-modal__hint">What would you like to discuss? Keep it short — you'll flesh it out in the session.</p>
      <label class="rp-modal__label">
        Topic
        <input name="title" class="rp-modal__input" maxlength="120" required placeholder="e.g. Building custom MCP servers">
      </label>
      <label class="rp-modal__label">
        Description <span class="rp-modal__optional">(optional)</span>
        <textarea name="description" class="rp-modal__textarea" maxlength="280" rows="2" placeholder="A bit more context..."></textarea>
      </label>
      <div class="rp-modal__actions">
        <button type="button" class="rp-btn rp-btn--ghost" onclick="this.closest('dialog').close()">Cancel</button>
        <button type="submit" class="rp-btn rp-btn--primary">Submit</button>
      </div>
    </form>
  </dialog>` : '';

  // Posts section — only visible when event is live or archived
  const prompt = POST_PROMPTS[Math.floor(Math.random() * POST_PROMPTS.length)];
  const postsHtml = (isLive || event.status === 'archived') ? postsList({
    posts, slug: event.slug, participantId: identity.id, isLive, isAdmin, basePath,
  }) : '';

  const postModal = isLive ? `
  <dialog id="rp-post-modal" class="rp-modal">
    <form class="rp-modal__form" hx-post="${basePath}/${escapeHtml(event.slug)}/post" hx-target="#rp-posts" hx-swap="innerHTML" hx-encoding="multipart/form-data" hx-on::after-request="if(event.detail.successful) { this.closest('dialog').close(); this.reset(); }">
      <h2 class="rp-modal__title">${escapeHtml(prompt)}</h2>
      <input type="hidden" name="prompt" value="${escapeHtml(prompt)}">
      <label class="rp-modal__label">
        Your message
        <textarea name="caption" class="rp-modal__textarea" maxlength="280" rows="3" required placeholder="Share something..."></textarea>
      </label>
      <label class="rp-modal__label">
        Selfie <span class="rp-modal__optional">(optional)</span>
        <input type="file" name="image" accept="image/*" capture="user" class="rp-modal__input">
      </label>
      <div class="rp-modal__actions">
        <button type="button" class="rp-btn rp-btn--ghost" onclick="this.closest('dialog').close()">Cancel</button>
        <button type="submit" class="rp-btn rp-btn--primary">Post</button>
      </div>
    </form>
  </dialog>` : '';

  const postBtn = isLive ? `
  <button class="rp-suggest rp-suggest--post" onclick="document.getElementById('rp-post-modal').showModal()">
    📸 Post something
  </button>` : '';

  const postsSection = (isLive || event.status === 'archived') ? `
    <div class="rp-section">
      <h2 class="rp-section__title">Posts</h2>
      ${postBtn}
      <div id="rp-posts" hx-get="${basePath}/${escapeHtml(event.slug)}/posts" hx-trigger="every 10s" hx-swap="innerHTML">
        ${postsHtml}
      </div>
    </div>` : '';

  const content = `
  <div class="rp-board">
    ${header}
    ${adminBar}
    <div class="rp-board__intro">
      <p>Suggest topics you'd like to discuss, then <strong>pinch</strong> 🦞 the ones you're most interested in. The top topics become our discussion sessions.</p>
      ${suggestBtn}
    </div>
    <div id="rp-topics" hx-get="${basePath}/${escapeHtml(event.slug)}/topics" hx-trigger="every 10s" hx-swap="innerHTML">
      ${topicsHtml}
    </div>
    ${suggestModal}
    ${postsSection}
    ${postModal}
  </div>`;

  return rockpoolLayout({ title: `Rockpool — ${escapeHtml(event.name)}`, content, assetVersion, csrfToken });
}

// --- Topics list (htmx partial) ---

export function topicsList(opts: {
  topics: RpTopicWithPinches[];
  slug: string;
  participantId: string;
  isOpen: boolean;
  isAdmin: boolean;
  basePath: string;
}): string {
  const { topics, slug, participantId, isOpen, isAdmin, basePath } = opts;

  if (topics.length === 0) {
    return '<div class="rp-empty">No topics yet — be the first to suggest one!</div>';
  }

  const html = `<div class="rp-topics-grid">
    ${topics.map(t => topicCard({ topic: t, slug, participantId, isOpen, isAdmin, basePath })).join('')}
  </div>`;
  return html;
}

// --- Single topic card ---

function topicCard(opts: {
  topic: RpTopicWithPinches;
  slug: string;
  participantId: string;
  isOpen: boolean;
  isAdmin: boolean;
  basePath: string;
}): string {
  const { topic, slug, participantId, isOpen, isAdmin, basePath } = opts;
  const calledClass = topic.called ? ' rp-card--called' : '';

  const pinchBtn = pinchButton({
    topicId: topic.id,
    slug,
    pinchCount: topic.pinch_count,
    pinched: topic.pinched_by_me,
    isOpen,
    basePath,
  });

  const supporters = topic.pinchers.length > 0 ? supportersStrip(topic.pinchers) : '';

  const adminActions = isAdmin ? `
    <div class="rp-card__admin">
      ${!topic.called
        ? `<button class="rp-btn rp-btn--small rp-btn--call" hx-post="${basePath}/${escapeHtml(slug)}/admin/call/${topic.id}" hx-target="#rp-topics" hx-swap="innerHTML">Call</button>`
        : `<button class="rp-btn rp-btn--small rp-btn--ghost" hx-post="${basePath}/${escapeHtml(slug)}/admin/uncall/${topic.id}" hx-target="#rp-topics" hx-swap="innerHTML">Uncall</button>`
      }
      <button class="rp-btn rp-btn--small rp-btn--danger" hx-post="${basePath}/${escapeHtml(slug)}/admin/delete/${topic.id}" hx-target="#rp-topics" hx-swap="innerHTML" hx-confirm="Delete this topic?">Delete</button>
    </div>` : '';

  return `
  <div class="rp-card${calledClass}" id="topic-${topic.id}">
    <div class="rp-card__body">
      <h3 class="rp-card__title">${escapeHtml(topic.title)}</h3>
      ${topic.description ? `<p class="rp-card__desc">${escapeHtml(topic.description)}</p>` : ''}
      <span class="rp-card__author">by ${escapeHtml(topic.author_name)}</span>
    </div>
    <div class="rp-card__pinch" id="pinch-${topic.id}">
      ${pinchBtn}
    </div>
    ${supporters}
    ${adminActions}
  </div>`;
}

// --- Pinch button (htmx partial for toggle) ---

export function pinchButton(opts: {
  topicId: string;
  slug: string;
  pinchCount: number;
  pinched: boolean;
  isOpen: boolean;
  basePath: string;
}): string {
  const { topicId, slug, pinchCount, pinched, isOpen, basePath } = opts;
  const activeClass = pinched ? ' rp-pinch--active' : '';
  const disabled = isOpen ? '' : ' disabled';

  return `<button class="rp-pinch${activeClass}" hx-post="${basePath}/${escapeHtml(slug)}/pinch/${topicId}" hx-target="#pinch-${topicId}" hx-swap="innerHTML"${disabled}>
    <span class="rp-pinch__claw">🦞</span>
    <span class="rp-pinch__count">${pinchCount}</span>
  </button>`;
}

// --- Posts list (htmx partial) ---

export function postsList(opts: {
  posts: RpPostWithReactions[];
  slug: string;
  participantId: string;
  isLive: boolean;
  isAdmin: boolean;
  basePath: string;
}): string {
  const { posts, slug, participantId, isLive, isAdmin, basePath } = opts;

  if (posts.length === 0) {
    return '<div class="rp-empty">No posts yet — be the first to share something!</div>';
  }

  return `<div class="rp-posts-grid">
    ${posts.map(p => postCard({ post: p, slug, participantId, isLive, isAdmin, basePath })).join('')}
  </div>`;
}

function postCard(opts: {
  post: RpPostWithReactions;
  slug: string;
  participantId: string;
  isLive: boolean;
  isAdmin: boolean;
  basePath: string;
}): string {
  const { post, slug, participantId, isLive, isAdmin, basePath } = opts;
  const pendingClass = !post.approved ? ' rp-post--pending' : '';

  const reactBtn = reactionButton({
    postId: post.id,
    slug,
    reactionCount: post.reaction_count,
    reacted: post.reacted_by_me,
    isLive,
    basePath,
  });

  const adminActions = isAdmin ? `
    <div class="rp-card__admin">
      ${!post.approved ? `<button class="rp-btn rp-btn--small rp-btn--call" hx-post="${basePath}/${escapeHtml(slug)}/admin/approve/${post.id}" hx-target="#rp-posts" hx-swap="innerHTML">Approve</button>` : ''}
      <button class="rp-btn rp-btn--small rp-btn--danger" hx-post="${basePath}/${escapeHtml(slug)}/admin/reject/${post.id}" hx-target="#rp-posts" hx-swap="innerHTML" hx-confirm="Delete this post?">Delete</button>
    </div>` : '';

  return `
  <div class="rp-post${pendingClass}" id="post-${post.id}">
    ${post.image_url ? `<img class="rp-post__image" src="${escapeHtml(post.image_url)}" alt="" loading="lazy">` : ''}
    <div class="rp-post__body">
      <p class="rp-post__caption">${escapeHtml(post.caption)}</p>
      ${post.prompt ? `<span class="rp-post__prompt">${escapeHtml(post.prompt)}</span>` : ''}
      <span class="rp-card__author">— ${escapeHtml(post.author_name)}</span>
    </div>
    <div class="rp-post__react" id="react-${post.id}">
      ${reactBtn}
    </div>
    ${adminActions}
  </div>`;
}

// --- Reaction button (htmx partial for toggle) ---

export function reactionButton(opts: {
  postId: string;
  slug: string;
  reactionCount: number;
  reacted: boolean;
  isLive: boolean;
  basePath: string;
}): string {
  const { postId, slug, reactionCount, reacted, isLive, basePath } = opts;
  const activeClass = reacted ? ' rp-pinch--active' : '';
  const disabled = isLive ? '' : ' disabled';

  return `<button class="rp-pinch${activeClass}" hx-post="${basePath}/${escapeHtml(slug)}/react/${postId}" hx-target="#react-${postId}" hx-swap="innerHTML"${disabled}>
    <span class="rp-pinch__claw">🦞</span>
    <span class="rp-pinch__count">${reactionCount}</span>
  </button>`;
}

// --- Supporters strip ---

function supportersStrip(pinchers: { participant_name: string; is_me: boolean }[]): string {
  const visible = pinchers.slice(0, 12);
  const overflow = pinchers.length > 12 ? pinchers.length - 12 : 0;

  const avatars = visible.map(p => {
    const name = escapeHtml(p.participant_name);
    return `<span class="rp-supporter" data-name="${name}"><span class="rp-supporter__initial">${initials(p.participant_name)}</span><span class="rp-supporter__tooltip">${name}</span></span>`;
  }).join('');

  const more = overflow > 0 ? `<span class="rp-supporter__more">+${overflow}</span>` : '';

  return `<div class="rp-card__supporters">${avatars}${more}</div>`;
}

// --- Access code modal ---

export function codeModal(opts: {
  eventName: string;
  eventDate: string | null;
  slug: string;
  basePath: string;
}): string {
  const { eventName, eventDate, slug, basePath } = opts;
  return rockpoolLayout({
    title: `Rockpool — ${eventName}`,
    assetVersion: 'dev',
    content: `
    <div class="rp-board">
      <div class="rp-gate">
        <span class="rp-gate__icon">🦀</span>
        <h1 class="rp-gate__title">rockpool</h1>
        <p class="rp-gate__event">${escapeHtml(eventName)}</p>
        ${eventDate ? `<p class="rp-gate__date">${escapeHtml(eventDate)}</p>` : ''}
        <form class="rp-gate__form" method="GET" action="${basePath}/${escapeHtml(slug)}">
          <label class="rp-modal__label">
            Access code
            <input name="code" class="rp-modal__input" required placeholder="Enter the access code" autofocus>
          </label>
          <button type="submit" class="rp-btn rp-btn--primary rp-btn--full">Enter</button>
        </form>
      </div>
    </div>`,
  });
}

// --- Name modal (for anonymous users) ---

export function nameModal(opts: {
  slug: string;
  code?: string;
  basePath: string;
}): string {
  const { slug, code, basePath } = opts;
  return rockpoolLayout({
    title: 'Rockpool — Enter your name',
    assetVersion: 'dev',
    content: `
    <div class="rp-board">
      <div class="rp-gate">
        <span class="rp-gate__icon">🦀</span>
        <h1 class="rp-gate__title">rockpool</h1>
        <p class="rp-gate__subtitle">What's your name?</p>
        <form class="rp-gate__form" method="GET" action="${basePath}/${escapeHtml(slug)}">
          ${code ? `<input type="hidden" name="code" value="${escapeHtml(code)}">` : ''}
          <input name="name" class="rp-modal__input" required placeholder="Your name" autofocus maxlength="50">
          <button type="submit" class="rp-btn rp-btn--primary rp-btn--full">Join the pool</button>
        </form>
      </div>
    </div>`,
  });
}

// --- Display mode (projector view) ---

export function displayPage(opts: {
  event: RpEvent;
  basePath: string;
  assetVersion: string;
}): string {
  const { event, basePath, assetVersion: v } = opts;
  const pollUrl = `${basePath}/${escapeHtml(event.slug)}/display/cards`;
  const boardUrl = `${basePath}/${escapeHtml(event.slug)}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Rockpool — ${escapeHtml(event.name)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;600;700&family=DM+Sans:wght@400;500;600&family=Pixelify+Sans:wght@400;600;700&display=swap">
  <link rel="stylesheet" href="/display.css?v=${v}">
</head>
<body>
  <div id="display-container">
    <div id="cards-layer"></div>
    <div id="crabs-layer"></div>
    <div id="particles-layer"></div>
  </div>

  <div id="display-hud">
    <div class="hud-brand">
      <span class="hud-icon">🦀</span>
      <span class="hud-title">rockpool</span>
    </div>
    <div class="hud-event">${escapeHtml(event.name)}</div>
    <div class="hud-qr">
      <div id="qr-code"></div>
      <span class="hud-qr-label">Scan to join</span>
    </div>
  </div>

  <script>
    window.ROCKPOOL_CONFIG = {
      pollUrl: '${pollUrl}',
      boardUrl: '${boardUrl}',
      pollInterval: 5000,
    };
  </script>
  <script src="/display.js?v=${v}"></script>
</body>
</html>`;
}

// --- Admin bar ---

const STATUS_LABELS: Record<string, { label: string; cssClass: string; nextAction: string }> = {
  'pre-event': { label: 'Pre-event', cssClass: 'open', nextAction: 'Go Live' },
  'live': { label: 'Live', cssClass: 'live', nextAction: 'Archive' },
  'archived': { label: 'Archived', cssClass: 'closed', nextAction: 'Reset to Pre-event' },
  // Back-compat
  'open': { label: 'Open', cssClass: 'open', nextAction: 'Go Live' },
  'closed': { label: 'Closed', cssClass: 'closed', nextAction: 'Reset to Pre-event' },
};

function rockpoolAdminBar(event: RpEvent, basePath: string): string {
  const info = STATUS_LABELS[event.status] ?? STATUS_LABELS['pre-event'];
  return `
  <div class="rp-admin">
    <span class="rp-admin__label">Admin</span>
    <span class="rp-admin__status rp-admin__status--${info.cssClass}">${info.label}</span>
    <form method="POST" action="${basePath}/${escapeHtml(event.slug)}/admin/status" style="display:inline">
      <button class="rp-btn rp-btn--small" type="submit">${info.nextAction}</button>
    </form>
  </div>`;
}

// --- Admin event list ---

export function eventListPage(opts: {
  events: RpEvent[];
  assetVersion: string;
  basePath: string;
  csrfToken?: string;
}): string {
  const { events, assetVersion, basePath, csrfToken } = opts;
  const rows = events.map(e => `
    <tr>
      <td><a href="${basePath}/${escapeHtml(e.slug)}">${escapeHtml(e.name)}</a></td>
      <td>${escapeHtml(e.slug)}</td>
      <td>${e.status}</td>
      <td>${e.event_date || '—'}</td>
      <td>${e.access_code || '—'}</td>
    </tr>`).join('');

  return rockpoolLayout({
    title: 'Rockpool — Events',
    assetVersion,
    csrfToken,
    content: `
    <div class="rp-board">
      <header class="rp-header">
        <div class="rp-header__brand">
          <span class="rp-header__icon">🦀</span>
          <h1 class="rp-header__title">rockpool — events</h1>
        </div>
      </header>
      <table class="rp-table">
        <thead><tr><th>Name</th><th>Slug</th><th>Status</th><th>Date</th><th>Code</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <h2 class="rp-section__title">Create event</h2>
      <form class="rp-gate__form" hx-post="${basePath}/create" hx-swap="innerHTML" hx-target="body">
        <label class="rp-modal__label">Name <input name="name" class="rp-modal__input" required></label>
        <label class="rp-modal__label">Slug <input name="slug" class="rp-modal__input" required pattern="[a-z0-9-]+"></label>
        <label class="rp-modal__label">Date <input name="event_date" class="rp-modal__input" placeholder="e.g. 14 April 2026"></label>
        <label class="rp-modal__label">Access code <input name="access_code" class="rp-modal__input" placeholder="Leave blank for public"></label>
        <label class="rp-modal__label">Max sessions <input name="max_sessions" class="rp-modal__input" type="number" value="5" min="1"></label>
        <button type="submit" class="rp-btn rp-btn--primary">Create</button>
      </form>
    </div>`,
  });
}
