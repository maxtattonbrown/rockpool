// ABOUTME: Display mode animation engine for Rockpool projector view.
// ABOUTME: Polls for cards, renders them as floating DOM elements, manages crab mascots.

(function () {
  'use strict';

  const config = window.ROCKPOOL_CONFIG;
  const cardsLayer = document.getElementById('cards-layer');

  // Track which cards are already on screen
  const activeCards = new Map(); // id -> { el, x, y, vx, vy, w, h }

  // --- Card floating physics ---

  const CARD_SPEED = 0.12;      // px per frame (slow, gentle drift)
  const CARD_DRIFT = 0.008;     // very gentle random drift
  const CARD_MARGIN = 20;       // keep cards away from edges
  const CARD_WIDTH = 260;
  const CARD_PAD = 16;          // minimum gap between cards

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

  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw + CARD_PAD && ax + aw + CARD_PAD > bx &&
           ay < by + bh + CARD_PAD && ay + ah + CARD_PAD > by;
  }

  function placeCardRandomly() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var maxY = vh - 300 - CARD_MARGIN * 2;
    var estH = 200;

    // Try up to 30 positions to avoid overlapping existing cards
    for (var attempt = 0; attempt < 30; attempt++) {
      var x = CARD_MARGIN + Math.random() * (vw - CARD_WIDTH - CARD_MARGIN * 2);
      var y = CARD_MARGIN + Math.random() * maxY;
      var overlap = false;

      activeCards.forEach(function (c) {
        if (rectsOverlap(x, y, CARD_WIDTH, estH, c.x, c.y, c.w, c.h)) {
          overlap = true;
        }
      });

      if (!overlap) return { x: x, y: y };
    }

    // Fallback: place it anyway
    return {
      x: CARD_MARGIN + Math.random() * (vw - CARD_WIDTH - CARD_MARGIN * 2),
      y: CARD_MARGIN + Math.random() * maxY,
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
    var cards = [];
    activeCards.forEach(function (c) { cards.push(c); });

    // Move each card
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      card.vx += (Math.random() - 0.5) * CARD_DRIFT;
      card.vy += (Math.random() - 0.5) * CARD_DRIFT;

      var speed = Math.sqrt(card.vx * card.vx + card.vy * card.vy);
      if (speed > CARD_SPEED * 1.5) {
        card.vx = (card.vx / speed) * CARD_SPEED;
        card.vy = (card.vy / speed) * CARD_SPEED;
      }

      card.x += card.vx;
      card.y += card.vy;

      // Bounce off edges
      if (card.x < CARD_MARGIN) { card.x = CARD_MARGIN; card.vx = Math.abs(card.vx); }
      if (card.x > vw - card.w - CARD_MARGIN) { card.x = vw - card.w - CARD_MARGIN; card.vx = -Math.abs(card.vx); }
      if (card.y < CARD_MARGIN) { card.y = CARD_MARGIN; card.vy = Math.abs(card.vy); }
      if (card.y > vh - card.h - hudHeight - CARD_MARGIN) { card.y = vh - card.h - hudHeight - CARD_MARGIN; card.vy = -Math.abs(card.vy); }
    }

    // Separate overlapping cards — push apart gently
    var SEP_FORCE = 0.15;
    for (var a = 0; a < cards.length; a++) {
      for (var b = a + 1; b < cards.length; b++) {
        var ca = cards[a];
        var cb = cards[b];
        if (rectsOverlap(ca.x, ca.y, ca.w, ca.h, cb.x, cb.y, cb.w, cb.h)) {
          // Push apart based on center-to-center direction
          var acx = ca.x + ca.w / 2;
          var acy = ca.y + ca.h / 2;
          var bcx = cb.x + cb.w / 2;
          var bcy = cb.y + cb.h / 2;
          var dx = acx - bcx;
          var dy = acy - bcy;
          var dist = Math.sqrt(dx * dx + dy * dy) || 1;
          var nx = dx / dist;
          var ny = dy / dist;

          ca.vx += nx * SEP_FORCE;
          ca.vy += ny * SEP_FORCE;
          cb.vx -= nx * SEP_FORCE;
          cb.vy -= ny * SEP_FORCE;

          // Also nudge positions directly to resolve overlap faster
          ca.x += nx * 0.5;
          ca.y += ny * 0.5;
          cb.x -= nx * 0.5;
          cb.y -= ny * 0.5;
        }
      }
    }

    // Apply transforms
    for (var k = 0; k < cards.length; k++) {
      var c = cards[k];
      c.el.style.transform = 'translate(' + c.x + 'px, ' + c.y + 'px) rotate(' + c.rotation + 'deg)';
    }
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

  // --- Crab mascots ---
  // The Claude Code mascot — exact block characters from the real CLI.
  // Eyes are formed by missing quadrants in ▛ and ▜.

  var CRAB_BODY = [
    ' \u2590\u259b\u2588\u2588\u2588\u259c\u258c ',  //  ▐▛███▜▌
    '\u259d\u259c\u2588\u2588\u2588\u2588\u2588\u259b\u2598',  // ▝▜█████▛▘
  ];
  var CRAB_LEGS = [
    '  \u2598\u2598 \u259d\u259d  ',  //   ▘▘ ▝▝
    '  \u259d\u259d \u2598\u2598  ',  //   ▝▝ ▘▘
  ];

  var crabsLayer = document.getElementById('crabs-layer');
  var particlesLayer = document.getElementById('particles-layer');
  var crabs = [];
  var CRAB_COUNT = 4;
  var CRAB_SIZE = 90; // approx rendered size of 3-line block character sprite

  function buildCrabHTML(legFrame) {
    var lines = CRAB_BODY.concat([CRAB_LEGS[legFrame]]);
    return lines.join('\n');
  }

  function spawnCrab() {
    var el = document.createElement('pre');
    el.className = 'dp-crab';
    el.textContent = buildCrabHTML(0);
    crabsLayer.appendChild(el);

    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var goingRight = Math.random() > 0.5;

    var crab = {
      el: el,
      x: CARD_MARGIN + Math.random() * (vw - CRAB_SIZE - CARD_MARGIN * 2),
      y: vh * 0.4 + Math.random() * (vh * 0.4),
      dx: (goingRight ? 1 : -1) * (0.3 + Math.random() * 0.3),
      vy: 0,
      goingRight: goingRight,
      zipTimer: 20 + Math.floor(Math.random() * 30),
      zipping: false,
      zipFramesLeft: 0,
      sittingOn: null,    // card id if sitting on a card
      sitTimer: 0,
      legFrame: 0,
      legTimer: 0,
    };
    crabs.push(crab);
    return crab;
  }

  function updateCrabs() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var hudHeight = 100;

    for (var i = 0; i < crabs.length; i++) {
      var c = crabs[i];

      // Sitting on a card — stay still briefly
      if (c.sittingOn) {
        c.sitTimer--;
        if (c.sitTimer <= 0) {
          c.sittingOn = null;
          c.vy = -0.5; // Jump off
        }
        c.el.style.transform = 'translate(' + c.x + 'px, ' + c.y + 'px)' + (c.goingRight ? '' : ' scaleX(-1)');
        continue;
      }

      // Animate legs — swap frame every 8 ticks while zipping
      c.legTimer++;
      if (c.zipping && c.legTimer >= 8) {
        c.legFrame = 1 - c.legFrame;
        c.legTimer = 0;
        c.el.textContent = buildCrabHTML(c.legFrame);
      }

      // Propulsion: sink slowly, then zip upward periodically
      if (!c.zipping) {
        c.zipTimer--;
        c.vy = Math.min(c.vy + 0.015, 0.2); // Gentle sink
        if (c.zipTimer <= 0) {
          c.zipping = true;
          c.zipFramesLeft = 10 + Math.floor(Math.random() * 10);
        }
      } else {
        c.vy = -0.6; // Zip upward
        c.zipFramesLeft--;
        if (c.zipFramesLeft <= 0) {
          c.zipping = false;
          c.vy = -0.1;
          c.zipTimer = 20 + Math.floor(Math.random() * 30);
        }
      }

      c.x += c.dx;
      c.y += c.vy;

      // Bounce off edges
      if (c.x < CARD_MARGIN) { c.x = CARD_MARGIN; c.dx = Math.abs(c.dx); c.goingRight = true; }
      if (c.x > vw - CRAB_SIZE - CARD_MARGIN) { c.x = vw - CRAB_SIZE - CARD_MARGIN; c.dx = -Math.abs(c.dx); c.goingRight = false; }
      if (c.y < CARD_MARGIN) { c.y = CARD_MARGIN; c.vy = Math.abs(c.vy); }
      if (c.y > vh - CRAB_SIZE - hudHeight) { c.y = vh - CRAB_SIZE - hudHeight; c.vy = -Math.abs(c.vy); }

      // Check card collisions — nudge cards, sometimes sit on them
      activeCards.forEach(function (card) {
        var cx = c.x + CRAB_SIZE / 2;
        var cy = c.y + CRAB_SIZE / 2;
        if (cx > card.x && cx < card.x + card.w && cy > card.y && cy < card.y + card.h) {
          // Nudge the card slightly in crab's direction
          card.vx += c.dx * 0.1;
          card.vy += c.vy * 0.05;

          // Occasionally sit on top of the card
          if (!c.sittingOn && Math.random() < 0.01) {
            c.sittingOn = true;
            c.sitTimer = 60 + Math.floor(Math.random() * 120); // Sit for 1-3 seconds
            c.y = card.y - CRAB_SIZE + 5; // Perch on top edge
          }
        }
      });

      c.el.style.transform = 'translate(' + c.x + 'px, ' + c.y + 'px)' + (c.goingRight ? '' : ' scaleX(-1)');
    }

    // Check crab-crab collisions — spawn hearts
    for (var a = 0; a < crabs.length; a++) {
      for (var b = a + 1; b < crabs.length; b++) {
        var ca = crabs[a];
        var cb = crabs[b];
        var dist = Math.sqrt(Math.pow(ca.x - cb.x, 2) + Math.pow(ca.y - cb.y, 2));
        if (dist < CRAB_SIZE * 1.5) {
          // Spawn heart between them (with cooldown via random chance)
          if (Math.random() < 0.02) {
            spawnHeart((ca.x + cb.x) / 2 + CRAB_SIZE / 2, Math.min(ca.y, cb.y) - 10);
          }
          // Push them apart gently
          var push = 0.3;
          if (ca.x < cb.x) { ca.dx -= push; cb.dx += push; }
          else { ca.dx += push; cb.dx -= push; }
        }
      }
    }
  }

  function spawnHeart(x, y) {
    var el = document.createElement('div');
    el.className = 'dp-heart';
    el.textContent = '\u2665';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    particlesLayer.appendChild(el);

    // Also spawn a few sparks
    for (var i = 0; i < 5; i++) {
      spawnSpark(x + (Math.random() - 0.5) * 30, y + (Math.random() - 0.5) * 20);
    }

    el.addEventListener('animationend', function () { el.remove(); });
  }

  function spawnSpark(x, y) {
    var el = document.createElement('div');
    el.className = 'dp-spark';
    el.style.left = x + 'px';
    el.style.top = y + 'px';

    // Random direction
    var angle = Math.random() * Math.PI * 2;
    var dist = 20 + Math.random() * 40;
    el.style.setProperty('--dx', Math.cos(angle) * dist + 'px');
    el.style.setProperty('--dy', Math.sin(angle) * dist + 'px');

    particlesLayer.appendChild(el);
    el.addEventListener('animationend', function () { el.remove(); });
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
    updateCrabs();
    requestAnimationFrame(animate);
  }

  // --- Init ---

  function init() {
    generateQR();
    pollCards();
    setInterval(pollCards, config.pollInterval);

    // Spawn crabs
    for (var i = 0; i < CRAB_COUNT; i++) {
      spawnCrab();
    }

    requestAnimationFrame(animate);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
