// ABOUTME: Display mode animation engine for Rockpool projector view.
// ABOUTME: Polls for cards, renders them as floating DOM elements, manages crab mascots.

(function () {
  'use strict';

  const config = window.ROCKPOOL_CONFIG;
  const cardsLayer = document.getElementById('cards-layer');

  // Track which cards are already on screen
  const activeCards = new Map(); // id -> { el, x, y, vx, vy, w, h }

  // --- Card floating physics ---

  const CARD_SPEED = 0.3;       // px per frame
  const CARD_DRIFT = 0.02;      // gentle random drift
  const CARD_MARGIN = 20;       // keep cards away from edges
  const CARD_WIDTH = 260;

  // --- Util: all user strings are escaped before DOM insertion ---

  function esc(str) {
    if (!str) return '';
    var d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  function randomVelocity() {
    var angle = Math.random() * Math.PI * 2;
    return {
      vx: Math.cos(angle) * CARD_SPEED,
      vy: Math.sin(angle) * CARD_SPEED,
    };
  }

  function buildCardHTML(card) {
    // All user-supplied fields are escaped via esc() to prevent XSS
    if (card.type === 'topic') {
      var calledClass = card.called ? ' dp-card--called' : '';
      return '<div class="dp-card__body">'
        + '<div class="dp-card__title">' + esc(card.title) + '</div>'
        + (card.description ? '<div class="dp-card__desc">' + esc(card.description) + '</div>' : '')
        + '<div class="dp-card__author">&mdash; ' + esc(card.author) + '</div>'
        + '</div>'
        + (card.pinches > 0 ? '<div class="dp-card__pinches">🦞 ' + card.pinches + '</div>' : '');
    }
    return (card.imageUrl ? '<img class="dp-card__image" src="' + esc(card.imageUrl) + '" alt="" loading="lazy">' : '')
      + '<div class="dp-card__body">'
      + '<div class="dp-card__caption">' + esc(card.caption) + '</div>'
      + '<div class="dp-card__author">&mdash; ' + esc(card.author) + '</div>'
      + (card.prompt ? '<div class="dp-card__prompt">' + esc(card.prompt) + '</div>' : '')
      + '</div>'
      + (card.reactions > 0 ? '<div class="dp-card__reactions">🦞 ' + card.reactions + '</div>' : '');
  }

  function createCardElement(card) {
    var el = document.createElement('div');
    var topicClass = card.type === 'topic' ? ' dp-card--topic' : '';
    var calledClass = card.called ? ' dp-card--called' : '';
    el.className = 'dp-card dp-card--new' + topicClass + calledClass;
    el.innerHTML = buildCardHTML(card);

    el.addEventListener('animationend', function () {
      el.classList.remove('dp-card--new');
    });

    return el;
  }

  function placeCardRandomly() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    return {
      x: CARD_MARGIN + Math.random() * (vw - CARD_WIDTH - CARD_MARGIN * 2),
      y: CARD_MARGIN + Math.random() * (vh - 300 - CARD_MARGIN * 2),
    };
  }

  function addCard(card) {
    if (activeCards.has(card.id)) return;

    var el = createCardElement(card);
    cardsLayer.appendChild(el);

    var pos = placeCardRandomly();
    var vel = randomVelocity();
    var rotation = (Math.random() - 0.5) * 4;

    el.style.transform = 'translate(' + pos.x + 'px, ' + pos.y + 'px) rotate(' + rotation + 'deg)';

    var data = {
      el: el,
      x: pos.x,
      y: pos.y,
      vx: vel.vx,
      vy: vel.vy,
      rotation: rotation,
      w: CARD_WIDTH,
      h: 200,
    };
    activeCards.set(card.id, data);

    // Measure actual height after render
    requestAnimationFrame(function () {
      var rect = el.getBoundingClientRect();
      data.h = rect.height;
    });
  }

  function updateCardPositions() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var hudHeight = 100;

    activeCards.forEach(function (card) {
      card.vx += (Math.random() - 0.5) * CARD_DRIFT;
      card.vy += (Math.random() - 0.5) * CARD_DRIFT;

      var speed = Math.sqrt(card.vx * card.vx + card.vy * card.vy);
      if (speed > CARD_SPEED * 1.5) {
        card.vx = (card.vx / speed) * CARD_SPEED;
        card.vy = (card.vy / speed) * CARD_SPEED;
      }

      card.x += card.vx;
      card.y += card.vy;

      if (card.x < CARD_MARGIN) { card.x = CARD_MARGIN; card.vx = Math.abs(card.vx); }
      if (card.x > vw - card.w - CARD_MARGIN) { card.x = vw - card.w - CARD_MARGIN; card.vx = -Math.abs(card.vx); }
      if (card.y < CARD_MARGIN) { card.y = CARD_MARGIN; card.vy = Math.abs(card.vy); }
      if (card.y > vh - card.h - hudHeight - CARD_MARGIN) { card.y = vh - card.h - hudHeight - CARD_MARGIN; card.vy = -Math.abs(card.vy); }

      card.el.style.transform = 'translate(' + card.x + 'px, ' + card.y + 'px) rotate(' + card.rotation + 'deg)';
    });
  }

  // --- Polling ---

  async function pollCards() {
    try {
      var res = await fetch(config.pollUrl);
      if (!res.ok) return;
      var data = await res.json();

      var allCards = data.posts.map(function (p) { return Object.assign({}, p, { type: 'post' }); })
        .concat(data.topics.map(function (t) { return Object.assign({}, t, { type: 'topic' }); }));

      var currentIds = new Set(allCards.map(function (c) { return c.id; }));

      // Add new cards
      allCards.forEach(function (card) { addCard(card); });

      // Remove deleted cards
      activeCards.forEach(function (card, id) {
        if (!currentIds.has(id)) {
          card.el.remove();
          activeCards.delete(id);
        }
      });

      // Update reaction/pinch counts
      allCards.forEach(function (card) {
        var existing = activeCards.get(card.id);
        if (!existing) return;
        if (card.type === 'post' && card.reactions > 0) {
          var reactEl = existing.el.querySelector('.dp-card__reactions');
          if (reactEl) reactEl.textContent = '🦞 ' + card.reactions;
        }
        if (card.type === 'topic' && card.pinches > 0) {
          var pinchEl = existing.el.querySelector('.dp-card__pinches');
          if (pinchEl) pinchEl.textContent = '🦞 ' + card.pinches;
        }
      });
    } catch (e) {
      console.warn('Poll failed:', e);
    }
  }

  // --- QR Code ---

  function generateQR() {
    var qrContainer = document.getElementById('qr-code');
    if (!qrContainer) return;

    var boardUrl = window.location.origin + config.boardUrl;

    // Use QR code API service for simplicity
    var img = document.createElement('img');
    img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=' + encodeURIComponent(boardUrl);
    img.alt = 'QR Code';
    img.style.cssText = 'width:100%;height:100%;image-rendering:pixelated;border-radius:4px;';
    qrContainer.appendChild(img);
  }

  // --- Animation loop ---

  function animate() {
    updateCardPositions();
    requestAnimationFrame(animate);
  }

  // --- Init ---

  function init() {
    generateQR();
    pollCards();
    setInterval(pollCards, config.pollInterval);
    requestAnimationFrame(animate);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
