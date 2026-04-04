// ABOUTME: Display mode animation engine for Rockpool projector view.
// ABOUTME: Rotating card carousel with Claude Code crab mascots swimming behind.

(function () {
  'use strict';

  var config = window.ROCKPOOL_CONFIG;
  var cardsLayer = document.getElementById('cards-layer');
  var crabsLayer = document.getElementById('crabs-layer');
  var particlesLayer = document.getElementById('particles-layer');

  // --- Config ---

  var MAX_VISIBLE = 8;          // max cards on screen at once
  var CARD_LIFETIME_POST = 1500; // frames (~25s at 60fps) — selfie posts
  var CARD_LIFETIME_TOPIC = 900; // frames (~15s) — text topics
  var CARD_FADE_FRAMES = 60;    // 1 second fade out
  var CARD_WIDTH = 280;
  var CARD_PAD = 24;
  var CARD_MARGIN = 30;
  var CARD_SWAY = 0.015;        // barely perceptible sway

  // --- Util ---

  function esc(str) {
    if (!str) return '';
    var d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  // --- Card pool: all known cards from server ---

  var allKnownCards = [];       // full list from polling
  var visibleCards = new Map();  // id -> { el, x, y, rotation, age, lifetime, fading }
  var recentlyShown = new Set(); // ids shown recently, to rotate fairly
  var showQueue = [];            // ids queued to show next

  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw + CARD_PAD && ax + aw + CARD_PAD > bx &&
           ay < by + bh + CARD_PAD && ay + ah + CARD_PAD > by;
  }

  function findOpenPosition(hasImage) {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var estH = hasImage ? 420 : 160;
    var maxY = vh - estH - 120 - CARD_MARGIN;
    if (maxY < CARD_MARGIN) maxY = CARD_MARGIN;

    for (var attempt = 0; attempt < 60; attempt++) {
      var x = CARD_MARGIN + Math.random() * (vw - CARD_WIDTH - CARD_MARGIN * 2);
      var y = CARD_MARGIN + Math.random() * maxY;
      var overlap = false;

      visibleCards.forEach(function (c) {
        if (!c.fading && rectsOverlap(x, y, CARD_WIDTH, estH, c.x, c.y, CARD_WIDTH, c.h || estH)) {
          overlap = true;
        }
      });

      if (!overlap) return { x: x, y: y };
    }

    // No room found — return null so caller can skip this card
    return null;
  }

  function buildCardHTML(card) {
    if (card.type === 'topic') {
      return '<div class="dp-card__body">'
        + '<div class="dp-card__title">' + esc(card.title) + '</div>'
        + (card.description ? '<div class="dp-card__desc">' + esc(card.description) + '</div>' : '')
        + '<div class="dp-card__author">&mdash; ' + esc(card.author) + '</div>'
        + '</div>'
        + (card.pinches > 0 ? '<div class="dp-card__pinches">\uD83E\uDD9E ' + card.pinches + '</div>' : '');
    }
    return (card.imageUrl ? '<img class="dp-card__image" src="' + esc(card.imageUrl) + '" alt="" loading="lazy">' : '')
      + '<div class="dp-card__body">'
      + '<div class="dp-card__caption">' + esc(card.caption) + '</div>'
      + '<div class="dp-card__author">&mdash; ' + esc(card.author) + '</div>'
      + (card.prompt ? '<div class="dp-card__prompt">' + esc(card.prompt) + '</div>' : '')
      + '</div>'
      + (card.reactions > 0 ? '<div class="dp-card__reactions">\uD83E\uDD9E ' + card.reactions + '</div>' : '');
  }

  function showCard(card) {
    if (visibleCards.has(card.id)) return false;
    if (visibleCards.size >= MAX_VISIBLE) return false;

    var pos = findOpenPosition(!!card.imageUrl);
    if (!pos) return false; // No room — try again later

    var el = document.createElement('div');
    var topicClass = card.type === 'topic' ? ' dp-card--topic' : '';
    var calledClass = card.called ? ' dp-card--called' : '';
    el.className = 'dp-card dp-card--new' + topicClass + calledClass;
    el.innerHTML = buildCardHTML(card);
    el.addEventListener('animationend', function () { el.classList.remove('dp-card--new'); });
    cardsLayer.appendChild(el);
    var rotation = (Math.random() - 0.5) * 4;
    var lifetime = card.type === 'post' ? CARD_LIFETIME_POST : CARD_LIFETIME_TOPIC;
    // Selfies with images get extra time
    if (card.imageUrl) lifetime = Math.floor(lifetime * 1.3);

    el.style.transform = 'translate(' + pos.x + 'px, ' + pos.y + 'px) rotate(' + rotation + 'deg)';
    el.style.opacity = '1';

    var data = {
      el: el,
      x: pos.x,
      y: pos.y,
      baseX: pos.x,
      baseY: pos.y,
      rotation: rotation,
      w: CARD_WIDTH,
      h: 220,
      age: 0,
      lifetime: lifetime,
      fading: false,
      swayPhase: Math.random() * Math.PI * 2,
    };
    visibleCards.set(card.id, data);
    recentlyShown.add(card.id);

    requestAnimationFrame(function () {
      var rect = el.getBoundingClientRect();
      data.h = rect.height;
    });

    return true;
  }

  function updateCards() {
    var toRemove = [];

    visibleCards.forEach(function (card, id) {
      card.age++;

      // Gentle sway around home position (barely perceptible)
      card.swayPhase += 0.005;
      card.x = card.baseX + Math.sin(card.swayPhase) * 3;
      card.y = card.baseY + Math.cos(card.swayPhase * 0.7) * 2;

      // Start fading when lifetime expires
      if (card.age > card.lifetime && !card.fading) {
        card.fading = true;
        card.fadeAge = 0;
      }

      if (card.fading) {
        card.fadeAge++;
        var opacity = 1 - (card.fadeAge / CARD_FADE_FRAMES);
        if (opacity <= 0) {
          toRemove.push(id);
          return;
        }
        card.el.style.opacity = String(opacity);
      }

      card.el.style.transform = 'translate(' + card.x + 'px, ' + card.y + 'px) rotate(' + card.rotation + 'deg)';
    });

    // Remove faded cards
    for (var i = 0; i < toRemove.length; i++) {
      var card = visibleCards.get(toRemove[i]);
      if (card) card.el.remove();
      visibleCards.delete(toRemove[i]);
    }

    // Fill empty slots from queue (one per frame to stagger appearances)
    if (visibleCards.size < MAX_VISIBLE && showQueue.length > 0) {
      var nextId = showQueue[0];
      var cardData = allKnownCards.find(function (c) { return c.id === nextId; });
      if (cardData && !visibleCards.has(nextId)) {
        if (showCard(cardData)) {
          showQueue.shift(); // Placed successfully
        } else {
          showQueue.shift(); // Can't fit — skip for now, will come back around
        }
      } else {
        showQueue.shift(); // Card no longer exists or already visible
      }
    }

    // If queue is empty and we have room, refill from pool
    if (showQueue.length === 0 && visibleCards.size < MAX_VISIBLE && allKnownCards.length > 0) {
      rebuildQueue();
    }
  }

  function rebuildQueue() {
    // Prioritize: (1) never-shown cards, (2) posts over topics, (3) posts with images
    var unshown = allKnownCards.filter(function (c) {
      return !recentlyShown.has(c.id) && !visibleCards.has(c.id);
    });

    if (unshown.length === 0) {
      // Everyone's been shown — reset and go around again
      recentlyShown.clear();
      visibleCards.forEach(function (_, id) { recentlyShown.add(id); });
      unshown = allKnownCards.filter(function (c) { return !visibleCards.has(c.id); });
    }

    // Sort: image posts first, then text posts, then topics
    unshown.sort(function (a, b) {
      var scoreA = (a.type === 'post' ? 2 : 0) + (a.imageUrl ? 1 : 0);
      var scoreB = (b.type === 'post' ? 2 : 0) + (b.imageUrl ? 1 : 0);
      return scoreB - scoreA;
    });

    showQueue = unshown.map(function (c) { return c.id; });
  }

  // --- Polling ---

  async function pollCards() {
    try {
      var res = await fetch(config.pollUrl);
      if (!res.ok) return;
      var data = await res.json();

      var newCards = data.posts.map(function (p) { return Object.assign({}, p, { type: 'post' }); })
        .concat(data.topics.map(function (t) { return Object.assign({}, t, { type: 'topic' }); }));

      // Detect genuinely new cards (not seen before)
      var oldIds = new Set(allKnownCards.map(function (c) { return c.id; }));
      var brandNew = newCards.filter(function (c) { return !oldIds.has(c.id); });

      allKnownCards = newCards;

      // Remove cards from display that were deleted server-side
      var currentIds = new Set(newCards.map(function (c) { return c.id; }));
      visibleCards.forEach(function (card, id) {
        if (!currentIds.has(id) && !card.fading) {
          card.fading = true;
          card.fadeAge = 0;
        }
      });

      // Brand-new cards jump to front of queue
      for (var i = brandNew.length - 1; i >= 0; i--) {
        showQueue.unshift(brandNew[i].id);
      }

      // Update counts on visible cards
      newCards.forEach(function (card) {
        var vis = visibleCards.get(card.id);
        if (!vis) return;
        if (card.type === 'post' && card.reactions > 0) {
          var el = vis.el.querySelector('.dp-card__reactions');
          if (el) el.textContent = '\uD83E\uDD9E ' + card.reactions;
        }
        if (card.type === 'topic' && card.pinches > 0) {
          var el2 = vis.el.querySelector('.dp-card__pinches');
          if (el2) el2.textContent = '\uD83E\uDD9E ' + card.pinches;
        }
      });
    } catch (e) {
      console.warn('Poll failed:', e);
    }
  }

  // --- Crab mascots ---
  // Claude Code mascot — block characters from the real CLI.
  // Crabs swim BEHIND cards, slowly and calmly.

  var CRAB_BODY = [
    ' \u2590\u259b\u2588\u2588\u2588\u259c\u258c ',
    '\u259d\u259c\u2588\u2588\u2588\u2588\u2588\u259b\u2598',
  ];
  var CRAB_LEGS = [
    '  \u2598\u2598 \u259d\u259d  ',
    '  \u259d\u259d \u2598\u2598  ',
  ];

  var crabs = [];
  var CRAB_COUNT = 3;
  var CRAB_SIZE = 58;
  var CRAB_MAX_DX = 0.2;       // max horizontal speed

  function buildCrabText(legFrame) {
    return CRAB_BODY.concat([CRAB_LEGS[legFrame]]).join('\n');
  }

  function spawnCrab() {
    var el = document.createElement('pre');
    el.className = 'dp-crab';
    el.textContent = buildCrabText(0);
    crabsLayer.appendChild(el);

    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var goingRight = Math.random() > 0.5;

    crabs.push({
      el: el,
      x: CARD_MARGIN + Math.random() * (vw - CRAB_SIZE - CARD_MARGIN * 2),
      y: vh * 0.3 + Math.random() * (vh * 0.5),
      dx: (goingRight ? 1 : -1) * (0.08 + Math.random() * 0.12),
      vy: 0,
      goingRight: goingRight,
      zipTimer: 40 + Math.floor(Math.random() * 60),
      zipping: false,
      zipFramesLeft: 0,
      legFrame: 0,
      legTimer: 0,
    });
  }

  function updateCrabs() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var hudHeight = 100;

    for (var i = 0; i < crabs.length; i++) {
      var c = crabs[i];

      // Animate legs while zipping
      c.legTimer++;
      if (c.zipping && c.legTimer >= 10) {
        c.legFrame = 1 - c.legFrame;
        c.legTimer = 0;
        c.el.textContent = buildCrabText(c.legFrame);
      }

      // Propulsion: sink gently, zip upward periodically
      if (!c.zipping) {
        c.zipTimer--;
        c.vy = Math.min(c.vy + 0.008, 0.1);
        if (c.zipTimer <= 0) {
          c.zipping = true;
          c.zipFramesLeft = 8 + Math.floor(Math.random() * 8);
        }
      } else {
        c.vy = -0.3;
        c.zipFramesLeft--;
        if (c.zipFramesLeft <= 0) {
          c.zipping = false;
          c.vy = -0.05;
          c.zipTimer = 40 + Math.floor(Math.random() * 60);
        }
      }

      c.x += c.dx;
      c.y += c.vy;

      // Clamp horizontal speed to prevent runaway
      if (c.dx > CRAB_MAX_DX) c.dx = CRAB_MAX_DX;
      if (c.dx < -CRAB_MAX_DX) c.dx = -CRAB_MAX_DX;

      // Soft bounce off edges — just reverse, don't add energy
      if (c.x < CARD_MARGIN) { c.x = CARD_MARGIN; c.dx = Math.abs(c.dx); c.goingRight = true; }
      if (c.x > vw - CRAB_SIZE - CARD_MARGIN) { c.x = vw - CRAB_SIZE - CARD_MARGIN; c.dx = -Math.abs(c.dx); c.goingRight = false; }
      if (c.y < CARD_MARGIN) { c.y = CARD_MARGIN; c.vy = 0; }
      if (c.y > vh - CRAB_SIZE - hudHeight) { c.y = vh - CRAB_SIZE - hudHeight; c.vy = 0; }

      c.el.style.transform = 'translate(' + c.x + 'px, ' + c.y + 'px)' + (c.goingRight ? '' : ' scaleX(-1)');
    }

    // Crab-crab collisions — hearts + gentle push
    for (var a = 0; a < crabs.length; a++) {
      for (var b = a + 1; b < crabs.length; b++) {
        var ca = crabs[a];
        var cb = crabs[b];
        var dist = Math.sqrt(Math.pow(ca.x - cb.x, 2) + Math.pow(ca.y - cb.y, 2));
        if (dist < CRAB_SIZE * 1.2) {
          if (Math.random() < 0.015) {
            spawnHeart((ca.x + cb.x) / 2 + CRAB_SIZE / 2, Math.min(ca.y, cb.y) - 10);
          }
          // Gentle push — don't add speed, just swap directions
          var tmpDx = ca.dx;
          ca.dx = cb.dx;
          cb.dx = tmpDx;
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
    el.addEventListener('animationend', function () { el.remove(); });
  }

  // --- QR Code ---

  function generateQR() {
    var qrContainer = document.getElementById('qr-code');
    if (!qrContainer) return;

    var boardUrl = window.location.origin + config.boardUrl;
    var img = document.createElement('img');
    img.src = 'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=' + encodeURIComponent(boardUrl);
    img.alt = 'QR Code';
    img.style.cssText = 'width:100%;height:100%;image-rendering:pixelated;border-radius:4px;';
    qrContainer.appendChild(img);
  }

  // --- Animation loop ---

  function animate() {
    updateCards();
    updateCrabs();
    requestAnimationFrame(animate);
  }

  // --- Init ---

  function init() {
    generateQR();
    pollCards();
    setInterval(pollCards, config.pollInterval);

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
