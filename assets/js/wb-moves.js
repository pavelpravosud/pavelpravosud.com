/* website-builder · © 2026 Pavel Pravosud. All rights reserved. */
/* ============================================================================
   wb-moves.js: the website-builder moves pack
   ----------------------------------------------------------------------------
   Companion to the scrollcraft engine, independent of it. Vanilla IIFE, no
   dependencies, one passive scroll listener and one rAF tick for every move.
   The page author writes real HTML; this script only reads data-wb-* markup
   and drives classes, CSS variables and transforms. See moves/README.md.

   Moves: cover-collapse, stack-cards, step-sequence, focus-rail, dot-globe,
   rotating-headline, smart-nav, media-loader, video-facade, product-demo,
   split-words.

   Modes. html.wb-js is set as soon as this runs. html.wb-motion is set while
   motion is allowed (no prefers-reduced-motion and a viewport at least 460px
   tall); html.wb-static otherwise. All motion CSS hangs off .wb-motion, so a
   page without this script, or under reduced motion, reads as plain content.

   API: window.WB.moves.refresh() scans for new markup and re-lays everything
   out. Events (all bubble): wb:cover, wb:step, wb:focus, wb:pick, wb:nav,
   wb:demo-done.
   ========================================================================== */
(function () {
  'use strict';

  var WB = window.WB = window.WB || {};
  if (WB.moves && WB.moves.refresh) { WB.moves.refresh(); return; }

  var doc = document, root = doc.documentElement;
  var staticMQ = matchMedia('(prefers-reduced-motion: reduce), (max-height: 459px)');
  var reduceMQ = matchMedia('(prefers-reduced-motion: reduce)');
  var isStatic = function () { return staticMQ.matches; };
  var reduced = function () { return reduceMQ.matches; };

  var clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; };
  var clamp01 = function (x) { return clamp(x, 0, 1); };
  var easeIO = function (t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); };
  var num = function (el, name, def) {
    var v = parseFloat(el.getAttribute(name));
    return isNaN(v) ? def : v;
  };
  function emit(el, name, detail) {
    var ev;
    try { ev = new CustomEvent(name, { bubbles: true, detail: detail }); }
    catch (e) { ev = doc.createEvent('CustomEvent'); ev.initCustomEvent(name, true, false, detail); }
    el.dispatchEvent(ev);
  }
  function json(el, name) {
    try { return JSON.parse(el.getAttribute(name) || 'null'); } catch (e) { return null; }
  }
  // Pinned progress: 0 when the section top meets the viewport top, 1 when its
  // bottom meets the viewport bottom.
  function pinProgress(el, vh) {
    var r = el.getBoundingClientRect();
    var travel = r.height - vh;
    return clamp01(-r.top / (travel > 1 ? travel : 1));
  }
  function docTop(el) { return el.getBoundingClientRect().top + (window.scrollY || pageYOffset); }
  function jump(y, smooth) {
    try { scrollTo({ top: y, behavior: smooth && !reduced() ? 'smooth' : 'instant' }); }
    catch (e) { scrollTo(0, y); }
  }
  function onView(el, cb, opts) {
    if (!('IntersectionObserver' in window)) { cb(true); return null; }
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { cb(e.isIntersecting, e); }); }, opts || { threshold: 0 });
    io.observe(el);
    return io;
  }
  // Pick the first playable file from a space separated list ("a.webm a.mp4").
  var MIME = { mp4: 'video/mp4; codecs="avc1.42E01E"', m4v: 'video/mp4', webm: 'video/webm; codecs="vp9"', ogv: 'video/ogg', mov: 'video/quicktime' };
  function playable(list, probe) {
    var urls = (list || '').trim().split(/\s+/).filter(Boolean);
    if (!urls.length) return '';
    probe = probe || doc.createElement('video');
    for (var i = 0; i < urls.length; i++) {
      var ext = (urls[i].split('?')[0].split('.').pop() || '').toLowerCase();
      if (!MIME[ext] || (probe.canPlayType && probe.canPlayType(MIME[ext]) !== '')) return urls[i];
    }
    return urls[urls.length - 1];
  }

  /* ----------------------------------------------------------- core loop -- */
  var insts = [];
  var raf = 0;
  function tick() {
    raf = 0;
    var y = window.scrollY || pageYOffset, vh = innerHeight;
    for (var i = 0; i < insts.length; i++) if (insts[i].update) insts[i].update(y, vh);
  }
  function req() { if (!raf) raf = requestAnimationFrame(tick); }
  function applyMode() {
    var st = isStatic();
    root.classList.toggle('wb-motion', !st);
    root.classList.toggle('wb-static', st);
  }
  function layoutAll() {
    applyMode();
    for (var i = 0; i < insts.length; i++) if (insts[i].layout) insts[i].layout();
    tick();
  }

  /* ======================================================= cover-collapse == */
  function initCover(sec) {
    var stage = sec.querySelector('[data-wb-cover-stage]') || sec.firstElementChild;
    var media = sec.querySelector('[data-wb-cover-media]');
    var mediaEl = media && media.querySelector('img, video');
    var head = sec.querySelector('[data-wb-cover-head]');
    var halves = head ? $$('[data-wb-half]', head).slice(0, 2) : [];
    var frame = sec.querySelector('[data-wb-cover-frame]');
    var sub = sec.querySelector('[data-wb-cover-sub]');
    var span = num(sec, 'data-wb-cover-span', 2.7);
    var lightAt = num(sec, 'data-wb-cover-light-at', 0.04);
    var navSafe = num(sec, 'data-wb-cover-top', 64);
    var G = null, light = null, wasStatic = null;

    function setLight(v, p) {
      if (v === light) return;
      light = v;
      sec.classList.toggle('wb-light', v);
      sec.classList.toggle('is-collapsed', v);
      emit(sec, 'wb:cover', { light: v, progress: p });
    }
    function clear() {
      sec.style.height = '';
      if (media) media.style.clipPath = '';
      if (mediaEl) mediaEl.style.transform = '';
      if (head) head.style.transform = '';
      halves.forEach(function (h) { h.style.transform = ''; h.style.transformOrigin = ''; h.style.removeProperty('--wb-half-t'); h.classList.remove('is-on-photo'); });
      if (frame) frame.style.cssText = '';
      if (sub) sub.style.top = '';
      ['--wb-cover-t', '--wb-cover-o0', '--wb-cover-o1', '--wb-cover-scrim'].forEach(function (k) { sec.style.removeProperty(k); });
      sec.classList.remove('wb-cover-narrow');
    }
    function layout() {
      var st = isStatic();
      if (st) { clear(); G = null; setLight(true, 1); wasStatic = true; return; }
      wasStatic = false;
      clear();
      var vh = innerHeight, vw = stage.clientWidth || innerWidth;
      sec.style.height = Math.round(span * vh) + 'px';
      // Measure the halves at rest, on one line.
      var r0 = halves[0] && halves[0].getBoundingClientRect();
      var r1 = halves[1] && halves[1].getBoundingClientRect();
      var sr = stage.getBoundingClientRect();
      var oneLine = r0 && r1 && Math.abs(r0.top - r1.top) < 4;
      var narrow = vw < 900 || !oneLine || (r0 && r1 && (r1.right - r0.left) > vw * 0.94);
      sec.classList.toggle('wb-cover-narrow', narrow);
      if (narrow) {
        r0 = halves[0] && halves[0].getBoundingClientRect();
        r1 = halves[1] && halves[1].getBoundingClientRect();
      }
      var subH = sub ? sub.offsetHeight : 0;
      var gap = narrow ? 36 : Math.max(22, vh * 0.032);  // narrow: clear the bottom chips that hang below the card
      var tw = narrow ? Math.min(vw * 0.84, 460) : Math.min(420, vw * 0.29);
      var th = narrow ? Math.min(vh * 0.34, 360) : Math.min(460, vh * 0.48);
      var topT;
      if (narrow) {
        var hh = head ? head.offsetHeight : 0;
        topT = Math.max(vh * 0.30, navSafe + hh + 28);
        th = Math.max(150, Math.min(th, vh - topT - gap - subH - 16));
      } else {
        topT = (vh - th) / 2;
        if (topT + th + gap + subH > vh - 20) {
          topT = Math.max(navSafe + 12, (vh - th - gap - subH) / 2);
          th = Math.max(180, Math.min(th, vh - topT - gap - subH - 20));
        }
      }
      var left = (vw - tw) / 2;
      if (frame) frame.style.cssText = 'left:' + left.toFixed(1) + 'px;top:' + topT.toFixed(1) + 'px;width:' + tw.toFixed(1) + 'px;height:' + th.toFixed(1) + 'px';
      if (sub) sub.style.top = (topT + th + gap).toFixed(1) + 'px';
      G = { vw: vw, vh: vh, tw: tw, th: th, topT: topT, bot: vh - topT - th, ix: left, narrow: narrow };
      if (head) {
        var hr = head.getBoundingClientRect();
        var restMid = hr.top - sr.top + hr.height / 2;
        if (narrow) {
          G.lift = restMid - (navSafe + topT) / 2;
        } else if (r0 && r1) {
          var cx = sr.left + vw / 2, g = clamp(vw * 0.025, 20, 40), margin = Math.max(24, vw * 0.04);
          var avail = (vw - tw) / 2 - g - margin;
          G.s = Math.min(1, avail / r0.width, avail / r1.width);
          G.dx0 = (cx - tw / 2 - g) - r0.right;
          G.dx1 = (cx + tw / 2 + g) - r1.left;
          G.dy = (topT + th / 2) - restMid;
          halves[0].style.transformOrigin = '100% 50%';
          halves[1].style.transformOrigin = '0 50%';
        }
      }
    }
    function update(y, vh) {
      if (!G) return;
      var r = sec.getBoundingClientRect();
      if (r.bottom < -vh || r.top > vh * 2) return;
      var p = pinProgress(sec, vh), e = easeIO(clamp01(p / 0.72));
      if (media) media.style.clipPath = 'inset(' + (G.topT * e).toFixed(1) + 'px ' + (G.ix * e).toFixed(1) + 'px ' + (G.bot * e).toFixed(1) + 'px ' + (G.ix * e).toFixed(1) + 'px round ' + (28 * e).toFixed(1) + 'px)';
      if (mediaEl) mediaEl.style.transform = 'scale(' + (1.1 - 0.08 * e).toFixed(4) + ') translateY(' + (-22 * e).toFixed(1) + 'px)';
      if (head) {
        if (G.narrow) {
          head.style.transform = 'translateY(' + (-G.lift * e).toFixed(1) + 'px)';
        } else if (G.dx0 !== undefined) {
          var s = (1 + (G.s - 1) * e).toFixed(4), dy = (G.dy * e).toFixed(1);
          halves[0].style.transform = 'translate(' + (G.dx0 * e).toFixed(1) + 'px,' + dy + 'px) scale(' + s + ')';
          halves[1].style.transform = 'translate(' + (G.dx1 * e).toFixed(1) + 'px,' + dy + 'px) scale(' + s + ')';
        }
      }
      sec.style.setProperty('--wb-cover-t', clamp01((e - 0.3) / 0.42).toFixed(3));
      // Colour each half by what is behind it: white over the photo, ink on the page.
      if (media && halves.length) {
        var mr = media.getBoundingClientRect();
        var ph = { l: mr.left + G.ix * e, t: mr.top + G.topT * e, r: mr.right - G.ix * e, b: mr.bottom - G.bot * e };
        halves.forEach(function (h) {
          var hr = h.getBoundingClientRect(), area = Math.max(1, hr.width * hr.height);
          var ow = Math.max(0, Math.min(hr.right, ph.r) - Math.max(hr.left, ph.l));
          var oh = Math.max(0, Math.min(hr.bottom, ph.b) - Math.max(hr.top, ph.t));
          var on = (ow * oh) / area > 0.5;
          h.style.setProperty('--wb-half-t', on ? '0' : '1');
          h.classList.toggle('is-on-photo', on);
        });
      }
      sec.style.setProperty('--wb-cover-scrim', (1 - e * 0.8).toFixed(3));
      sec.style.setProperty('--wb-cover-o0', (1 - clamp01(p / 0.16)).toFixed(3));
      sec.style.setProperty('--wb-cover-o1', clamp01((e - 0.62) / 0.34).toFixed(3));
      setLight(e >= lightAt, p);
    }
    // A keyboard user tabbing into the buttons under the card must see them:
    // jump to the settled state, where they are fully opaque.
    if (sub) sub.addEventListener('focusin', function () {
      if (!G) return;
      var p = pinProgress(sec, innerHeight);
      if (p < 0.98) jump(docTop(sec) + (sec.offsetHeight - innerHeight) * 0.98, false);
    });
    if (mediaEl && mediaEl.tagName === 'IMG' && !mediaEl.complete) mediaEl.addEventListener('load', req);
    return { el: sec, layout: layout, update: update };
  }

  /* ========================================================= stack-cards == */
  function initStack(box) {
    var items = $$('[data-wb-stack-item]', box);
    var to = num(box, 'data-wb-stack-scale', 0.95);
    var dimMax = num(box, 'data-wb-stack-dim', 0.5);
    var tops = [], clean = true;
    items.forEach(function (it, i) { it.style.setProperty('--wb-i', i); });
    function reset() {
      items.forEach(function (it) { it.style.transform = ''; it.style.removeProperty('--wb-stack-dim'); });
      clean = true;
    }
    function layout() {
      reset();
      tops = items.map(function (it) { return parseFloat(getComputedStyle(it).top) || 0; });
    }
    function update(y, vh) {
      if (isStatic()) { if (!clean) reset(); return; }
      var br = box.getBoundingClientRect();
      if (br.bottom < -vh || br.top > vh * 1.5) return;
      clean = false;
      for (var i = 0; i < items.length - 1; i++) {
        var nt = items[i + 1].getBoundingClientRect().top;
        var p = clamp01((vh - nt) / Math.max(vh - tops[i + 1], 1));
        items[i].style.transform = p > 0 ? 'scale(' + (1 - p * (1 - to)).toFixed(4) + ')' : '';
        items[i].style.setProperty('--wb-stack-dim', (p * dimMax).toFixed(3));
      }
    }
    return { el: box, layout: layout, update: update };
  }

  /* ======================================================= step-sequence == */
  function initSteps(sec) {
    var steps = $$('[data-wb-step]', sec);
    var tabs = $$('[data-wb-step-tab]', sec);
    var numEl = sec.querySelector('[data-wb-step-num]');
    var numText = numEl && (numEl.querySelector('[data-wb-step-digit]') || numEl);
    var hues = (sec.getAttribute('data-wb-hues') || '').trim().split(/[\s,]+/).filter(Boolean);
    var per = num(sec, 'data-wb-steps-span', 0.8);
    var n = steps.length, cur = -1, swapT = 0, pinned = false;
    function label(i) {
      var l = steps[i].getAttribute('data-wb-step-label');
      return l || (i + 1 < 10 ? '0' : '') + (i + 1);
    }
    function set(i, instant) {
      if (i === cur || !n) return;
      var first = cur < 0; cur = i;
      steps.forEach(function (s, k) {
        s.classList.toggle('is-on', k === i);
        if (pinned) s.setAttribute('aria-hidden', k === i ? 'false' : 'true'); else s.removeAttribute('aria-hidden');
      });
      tabs.forEach(function (b, k) {
        b.classList.toggle('is-on', k === i);
        if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      });
      if (hues.length) sec.style.setProperty('--wb-step-hue', hues[i % hues.length]);
      if (numText) {
        clearTimeout(swapT);
        if (first || instant || reduced()) { numText.textContent = label(i); numEl.classList.remove('is-swap'); }
        else {
          numEl.classList.add('is-swap');
          swapT = setTimeout(function () { numText.textContent = label(cur); numEl.classList.remove('is-swap'); }, 150);
        }
      }
      emit(sec, 'wb:step', { index: i, count: n });
    }
    function layout() {
      pinned = !isStatic();
      sec.classList.toggle('is-pinned', pinned);
      sec.style.height = pinned ? Math.round((1 + n * per) * innerHeight) + 'px' : '';
      if (!pinned) {
        steps.forEach(function (s) { s.removeAttribute('aria-hidden'); });
        sec.style.removeProperty('--wb-steps-p');
      }
      cur = -1;
      set(0, true);
    }
    function update(y, vh) {
      if (!pinned) return;
      var r = sec.getBoundingClientRect();
      if (r.bottom < -vh || r.top > vh * 1.5) return;
      var p = pinProgress(sec, vh);
      sec.style.setProperty('--wb-steps-p', p.toFixed(4));
      set(Math.min(n - 1, Math.floor(p * n * 0.9999)));
    }
    tabs.forEach(function (b, k) {
      var idx = parseInt(b.getAttribute('data-wb-step-tab'), 10);
      if (isNaN(idx)) idx = k; else idx = idx - 1;
      b.addEventListener('click', function () {
        if (!pinned) { if (steps[idx]) steps[idx].scrollIntoView({ block: 'center' }); return; }
        jump(docTop(sec) + (sec.offsetHeight - innerHeight) * ((idx + 0.5) / n), true);
      });
    });
    return { el: sec, layout: layout, update: update };
  }

  /* ========================================================== focus-rail == */
  function initRail(sec) {
    var view = sec.querySelector('[data-wb-rail-view]');
    var track = sec.querySelector('[data-wb-rail-track]');
    var cards = $$('[data-wb-rail-card]', sec);
    var bar = sec.querySelector('[data-wb-rail-bar]');
    var focus = num(sec, 'data-wb-focus', 0.3);
    var pace = num(sec, 'data-wb-rail-pace', 1.15);
    var off = 0, centers = [], pinned = false, best = -1;
    if (!view || !track || !cards.length) return null;
    function canPin() { return !isStatic() && innerWidth >= 760; }
    function mark() {
      var vr = view.getBoundingClientRect(), fx = vr.left + vr.width * focus, b = 0, bd = 1e9;
      cards.forEach(function (c, i) {
        var r = c.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - fx);
        if (d < bd) { bd = d; b = i; }
      });
      if (b === best) return;
      best = b;
      cards.forEach(function (c, i) { c.classList.toggle('is-focus', i === b); });
      emit(sec, 'wb:focus', { index: b, value: cards[b].getAttribute('data-wb-value') });
    }
    function setBar(p) { if (bar) bar.style.transform = 'scaleX(' + clamp01(p).toFixed(4) + ')'; }
    function layout() {
      pinned = canPin();
      sec.classList.toggle('is-pinned', pinned);
      track.style.transform = '';
      if (!pinned) { sec.style.height = ''; best = -1; mark(); nativeBar(); return; }
      view.scrollLeft = 0;
      var vr = view.getBoundingClientRect();
      centers = cards.map(function (c) { var r = c.getBoundingClientRect(); return r.left + r.width / 2 - vr.left; });
      off = Math.max(0, centers[centers.length - 1] - view.clientWidth * focus);
      sec.style.height = Math.round(innerHeight + off * pace) + 'px';
      best = -1;
    }
    function update(y, vh) {
      if (!pinned) return;
      var r = sec.getBoundingClientRect();
      if (r.bottom < -vh || r.top > vh * 1.5) return;
      var p = pinProgress(sec, vh);
      track.style.transform = 'translate3d(' + (-off * p).toFixed(1) + 'px,0,0)';
      setBar(p);
      mark();
    }
    function nativeBar() {
      var m = view.scrollWidth - view.clientWidth;
      setBar(m > 0 ? view.scrollLeft / m : 0);
    }
    view.addEventListener('scroll', function () {
      if (pinned) { if (view.scrollLeft) view.scrollLeft = 0; return; }
      mark(); nativeBar();
    }, { passive: true });
    cards.forEach(function (c, i) {
      if (c.tagName === 'BUTTON') c.setAttribute('aria-pressed', 'false');
      c.addEventListener('click', function () {
        cards.forEach(function (x) {
          x.classList.toggle('is-picked', x === c);
          if (x.tagName === 'BUTTON') x.setAttribute('aria-pressed', x === c ? 'true' : 'false');
        });
        emit(c, 'wb:pick', { value: c.getAttribute('data-wb-value'), index: i });
      });
      // Keyboard focus on a card that is translated off screen: scroll the
      // page to the point where that card sits on the focal line.
      c.addEventListener('focus', function () {
        if (!pinned || !off) return;
        var p = clamp01((centers[i] - view.clientWidth * focus) / off);
        jump(docTop(sec) + (sec.offsetHeight - innerHeight) * p, false);
      });
    });
    return { el: sec, layout: layout, update: update };
  }

  /* =========================================================== dot-globe == */
  var MASKPTS = null;
  function xyz(lat, lon) {
    var a = lat * Math.PI / 180, o = lon * Math.PI / 180;
    return [Math.cos(a) * Math.cos(o), Math.sin(a), Math.cos(a) * Math.sin(o)];
  }
  function maskPoints() {
    if (MASKPTS) return MASKPTS;
    var M = WB.landmask, land = [], sea = [];
    if (M && M.b64) {
      var bin = atob(M.b64), bits = new Uint8Array(bin.length * 8);
      for (var i = 0; i < bin.length; i++) { var b = bin.charCodeAt(i); for (var k = 0; k < 8; k++) bits[i * 8 + k] = (b >> (7 - k)) & 1; }
      for (var r = 0; r < M.rows; r++) {
        var lat = M.lat1 - r * M.d;
        for (var c = 0; c < M.cols; c++) {
          var p = xyz(lat, -180 + c * M.d + M.d / 2);
          if (bits[r * M.cols + c]) land.push(p); else if (((r + c) & 1) === 0) sea.push(p);
        }
      }
    }
    MASKPTS = { land: land, sea: sea };
    return MASKPTS;
  }
  function slerp(a, b, t) {
    var d = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
    if (d < 1e-6) return a;
    var s = Math.sin(d), u = Math.sin((1 - t) * d) / s, v = Math.sin(t * d) / s;
    return [a[0] * u + b[0] * v, a[1] * u + b[1] * v, a[2] * u + b[2] * v];
  }
  var globes = [];
  function initGlobe(cv) {
    if (!cv.getContext) return null;
    var ctx = cv.getContext('2d');
    var rawC = json(cv, 'data-wb-cities') || [];
    var cities = rawC.map(function (c) {
      return Array.isArray(c) ? { n: String(c[0]), lat: +c[1], lon: +c[2], label: c[3] !== false } : { n: String(c.name || c.n || ''), lat: +c.lat, lon: +c.lon, label: c.label !== false };
    }).filter(function (c) { return !isNaN(c.lat) && !isNaN(c.lon); });
    var byName = {};
    cities.forEach(function (c, i) { byName[c.n.toLowerCase()] = i; });
    var routes = (json(cv, 'data-wb-routes') || []).map(function (r) {
      var f = function (v) { return typeof v === 'number' ? v : byName[String(v).toLowerCase()]; };
      return [f(r[0]), f(r[1])];
    }).filter(function (r) { return cities[r[0]] && cities[r[1]]; });
    var lat0 = num(cv, 'data-wb-lat', 30), lon0 = num(cv, 'data-wb-lon', 20);
    var sway = num(cv, 'data-wb-sway', 12), lift = num(cv, 'data-wb-lift', 0.16);
    var pts = cities.map(function (c) { return xyz(c.lat, c.lon); });
    var arcs = routes.map(function (r) {
      var a = pts[r[0]], b = pts[r[1]], seg = [];
      for (var k = 0; k <= 40; k++) { var m = slerp(a, b, k / 40), l = 1 + lift * Math.sin(Math.PI * k / 40); seg.push([m[0] * l, m[1] * l, m[2] * l]); }
      return seg;
    });
    var W = 0, H = 0, R = 0, CX = 0, CY = 0, col = {}, font = '', visible = false, running = false, t0 = performance.now();
    function resolve(expr) { cv.style.color = expr; var c = getComputedStyle(cv).color; cv.style.color = ''; return c; }
    function colours() {
      col.sea = resolve('var(--wb-globe-sea, var(--wb-line, #d9d1c6))');
      col.land = resolve('var(--wb-globe-land, var(--sc-ink-soft, #7e7167))');
      col.route = resolve('var(--wb-globe-route, var(--sc-accent, #8e3920))');
      col.label = resolve('var(--wb-globe-label, var(--sc-ink, #1f1a16))');
      var fam = getComputedStyle(cv).getPropertyValue('--wb-font-mono').trim() || 'ui-monospace, Menlo, Consolas, monospace';
      font = '500 ' + (W < 420 ? 10 : 11) + 'px ' + fam;
    }
    function size() {
      var w = cv.clientWidth, h = cv.clientHeight || w;
      if (!w) return false;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      W = w; H = h; R = Math.min(w, h) / 2 * 0.84; CX = w / 2; CY = h / 2;
      return true;
    }
    function draw(now) {
      if (!W && !size()) return;
      var still = isStatic();
      var t = (now - t0) / 1000;
      var rotY = (90 - lon0 + (still ? 0 : Math.sin(t * 0.12) * sway)) * Math.PI / 180, tilt = lat0 * Math.PI / 180;
      var cr = Math.cos(rotY), sr = Math.sin(rotY), ct = Math.cos(tilt), st = Math.sin(tilt);
      function proj(p) {
        var x = p[0] * cr - p[2] * sr, z = p[0] * sr + p[2] * cr, y = p[1];
        return [CX - x * R, CY - (y * ct - z * st) * R, y * st + z * ct];
      }
      ctx.clearRect(0, 0, W, H);
      var M = maskPoints(), B = 6, i, q, k;
      // Dots batched by depth bucket: one path per alpha level, not one per dot.
      var draws = [[M.sea, col.sea, 0.25, 0.55, 0], [M.land, col.land, 0.25, 0.7, 1]];
      for (var d = 0; d < draws.length; d++) {
        var set = draws[d], buckets = [];
        for (k = 0; k < B; k++) buckets.push([]);
        for (i = 0; i < set[0].length; i++) { q = proj(set[0][i]); if (q[2] < 0) continue; buckets[Math.min(B - 1, Math.floor(q[2] * B))].push(q); }
        ctx.fillStyle = set[1];
        var rad = Math.max(0.9, R / 150);
        for (k = 0; k < B; k++) {
          ctx.globalAlpha = set[2] + set[3] * ((k + 0.5) / B);
          ctx.beginPath();
          var bk = buckets[k];
          for (i = 0; i < bk.length; i++) {
            if (set[4]) { ctx.moveTo(bk[i][0] + rad, bk[i][1]); ctx.arc(bk[i][0], bk[i][1], rad, 0, 6.2832); }
            else ctx.rect(bk[i][0] - rad * 0.6, bk[i][1] - rad * 0.6, rad * 1.2, rad * 1.2);
          }
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.2; ctx.strokeStyle = col.route; ctx.fillStyle = col.route;
      arcs.forEach(function (seg, n) {
        var ps = seg.map(proj);
        ctx.globalAlpha = 0.6; ctx.beginPath();
        var on = false;
        for (var j = 0; j < ps.length; j++) {
          if (ps[j][2] < -0.15) { on = false; continue; }
          if (on) ctx.lineTo(ps[j][0], ps[j][1]); else { ctx.moveTo(ps[j][0], ps[j][1]); on = true; }
        }
        ctx.stroke();
        if (!still) {
          var f = (t * 0.35 + n * 0.17) % 1, pq = ps[Math.floor(f * 40)];
          if (pq[2] > -0.15) { ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(pq[0], pq[1], 2.6, 0, 6.2832); ctx.fill(); }
        }
      });
      ctx.globalAlpha = 1;
      ctx.font = font; ctx.textBaseline = 'alphabetic';
      cities.forEach(function (c, n) {
        var p = proj(pts[n]);
        if (p[2] < 0) return;
        ctx.fillStyle = col.route; ctx.beginPath(); ctx.arc(p[0], p[1], 3.4, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = col.route; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(p[0], p[1], 7, 0, 6.2832); ctx.stroke();
        ctx.globalAlpha = 1; ctx.fillStyle = col.label;
        if (!c.label || cv.getAttribute('data-wb-labels') === 'off') return;
        var tw = ctx.measureText(c.n).width, lx = p[0] + 8;
        if (lx + tw > W - 2) lx = p[0] - 8 - tw;
        ctx.fillText(c.n, lx, p[1] - 6);
      });
    }
    function loop(now) {
      running = false;
      if (!visible || doc.hidden || isStatic()) return;
      draw(now);
      running = true; requestAnimationFrame(loop);
    }
    function kick() {
      if (!visible) return;
      if (isStatic()) { draw(performance.now()); return; }
      if (!running) { running = true; requestAnimationFrame(loop); }
    }
    onView(cv, function (v) { visible = v; kick(); }, { rootMargin: '80px 0px' });
    doc.addEventListener('visibilitychange', kick);
    var api = {
      el: cv,
      layout: function () { size(); colours(); draw(performance.now()); kick(); },
      recolor: function () { colours(); if (visible) draw(performance.now()); }
    };
    globes.push(api);
    return api;
  }
  function recolorGlobes() { globes.forEach(function (g) { g.recolor(); }); }
  if ('MutationObserver' in window) new MutationObserver(recolorGlobes).observe(root, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  var darkMQ = matchMedia('(prefers-color-scheme: dark)');
  if (darkMQ.addEventListener) darkMQ.addEventListener('change', recolorGlobes);

  /* =================================================== rotating-headline == */
  function initRotate(el) {
    var items = $$('[data-wb-rotate-item]', el);
    var show = el.querySelector('[data-wb-rotate-show]');
    var slots = { a: el.querySelector('[data-wb-rotate-a]'), b: el.querySelector('[data-wb-rotate-b]'), line: el.querySelector('[data-wb-rotate-line]') };
    var dots = $$('[data-wb-rotate-dot]', el);
    var ms = Math.max(2500, num(el, 'data-wb-rotate-ms', 6500));
    var i = -1, auto = true, visible = false, hover = false, swapT = 0;
    if (!items.length) return null;
    // Copy nodes from the hidden source item at swap time, so a page
    // translator that rewrote the source is what the visitor sees.
    function fill(k) {
      ['a', 'b', 'line'].forEach(function (key) {
        var slot = slots[key], src = items[k].querySelector('[data-wb-' + key + ']');
        if (!slot) return;
        while (slot.firstChild) slot.removeChild(slot.firstChild);
        if (src) Array.prototype.forEach.call(src.childNodes, function (n) { slot.appendChild(n.cloneNode(true)); });
      });
    }
    function set(k, instant) {
      if (k === i) return;
      i = k;
      dots.forEach(function (d, n) { d.classList.toggle('is-on', n === k); d.setAttribute('aria-pressed', n === k ? 'true' : 'false'); });
      clearTimeout(swapT);
      if (instant || reduced()) { fill(k); el.classList.remove('is-swapping'); return; }
      el.classList.add('is-swapping');
      swapT = setTimeout(function () { fill(i); el.classList.remove('is-swapping'); }, 320);
    }
    dots.forEach(function (d, n) {
      d.addEventListener('click', function () {
        auto = false;
        if (show) show.setAttribute('aria-live', 'polite');
        set(n);
      });
    });
    el.addEventListener('pointerenter', function () { hover = true; });
    el.addEventListener('pointerleave', function () { hover = false; });
    el.addEventListener('focusin', function () { hover = true; });
    el.addEventListener('focusout', function () { hover = false; });
    onView(el, function (v) { visible = v; }, { threshold: 0.25 });
    setInterval(function () {
      if (auto && visible && !hover && !doc.hidden && !isStatic()) set((i + 1) % items.length);
    }, ms);
    if (show && !show.hasAttribute('aria-live')) show.setAttribute('aria-live', 'off');
    set(0, true);
    return { el: el };
  }

  /* =========================================================== smart-nav == */
  var darkEls = [];
  function initNav(nav) {
    var bar = nav.querySelector('[data-wb-nav-progress]');
    var threshold = num(nav, 'data-wb-nav-threshold', 480);
    var lastY = window.scrollY || 0, over = null, hidden = false;
    function hide(v) {
      if (v === hidden) return;
      hidden = v; nav.classList.toggle('is-hidden', v);
      emit(nav, 'wb:nav', { hidden: v, over: over });
    }
    function layout() { darkEls = $$('[data-wb-nav-dark]'); }
    function update(y, vh) {
      if (isStatic()) hide(false);
      else if (y > threshold && y > lastY + 4 && !nav.contains(doc.activeElement)) hide(true);
      else if (y < lastY - 4 || y <= threshold) hide(false);
      lastY = y;
      nav.classList.toggle('is-scrolled', y > 8);
      if (bar) {
        var h = root.scrollHeight - vh;
        bar.style.transform = 'scaleX(' + (h > 0 ? clamp01(y / h) : 0).toFixed(4) + ')';
      }
      var nr = nav.getBoundingClientRect(), mid = Math.max(0, nr.top) + nr.height / 2, o = false;
      for (var i = 0; i < darkEls.length; i++) {
        var d = darkEls[i];
        if (d.classList.contains('wb-light')) continue;
        var r = d.getBoundingClientRect();
        if (r.top <= mid && r.bottom >= mid && r.height) { o = true; break; }
      }
      if (o !== over) { over = o; nav.classList.toggle('is-over', o); emit(nav, 'wb:nav', { hidden: hidden, over: o }); }
    }
    nav.addEventListener('focusin', function () { hide(false); });
    return { el: nav, layout: layout, update: update };
  }

  /* ======================================================== media-loader == */
  var pageLoaded = doc.readyState === 'complete';
  window.addEventListener('load', function () { pageLoaded = true; });
  function afterLoadIdle(fn) {
    function idle() {
      if ('requestIdleCallback' in window) requestIdleCallback(fn, { timeout: 2500 });
      else setTimeout(fn, 1200);
    }
    if (pageLoaded) idle(); else window.addEventListener('load', idle);
  }
  function initDefer(v) {
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    function state(s) { v.setAttribute('data-wb-state', s); }
    v.muted = true; v.setAttribute('muted', ''); v.playsInline = true; v.setAttribute('playsinline', '');
    v.preload = 'none';
    if (reduced() || (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '')))) { state('skipped'); return { el: v }; }
    state('waiting');
    var visible = false, ready = false;
    function pick() {
      var w = innerWidth, portrait = innerHeight > innerWidth;
      var size = (portrait || w < 700) ? 'sm' : w < 1280 ? 'md' : 'lg';
      var order = { sm: ['sm', 'md', 'lg'], md: ['md', 'lg', 'sm'], lg: ['lg', 'md', 'sm'] }[size];
      if (portrait && v.getAttribute('data-wb-src-portrait')) return playable(v.getAttribute('data-wb-src-portrait'), v);
      for (var i = 0; i < order.length; i++) {
        var a = v.getAttribute('data-wb-src-' + order[i]);
        if (a) return playable(a, v);
      }
      return '';
    }
    function fail() {
      state('failed'); ready = false;
      v.removeAttribute('src');
      try { v.load(); } catch (e) {}
    }
    function play() {
      if (!ready || !visible || doc.hidden) { if (!v.paused) v.pause(); return; }
      var pr = v.play();
      if (pr && pr.catch) pr.catch(function () { state('blocked'); });
    }
    afterLoadIdle(function () {
      var url = pick();
      if (!url) { state('failed'); return; }
      state('loading');
      v.addEventListener('error', fail, { once: true });
      v.addEventListener('canplay', function () { ready = true; state('ready'); play(); }, { once: true });
      v.addEventListener('playing', function () { state('playing'); });
      v.preload = 'auto';
      v.src = url;
      try { v.load(); } catch (e) { fail(); }
    });
    onView(v, function (vis) { visible = vis; play(); }, { threshold: 0.2 });
    doc.addEventListener('visibilitychange', play);
    return { el: v };
  }

  /* ======================================================== video-facade == */
  function initFacade(f) {
    var done = false;
    if (f.tagName !== 'BUTTON' && f.tagName !== 'A') {
      if (!f.hasAttribute('role')) f.setAttribute('role', 'button');
      if (!f.hasAttribute('tabindex')) f.tabIndex = 0;
    }
    function ytId(s) {
      s = (s || '').trim();
      var m = s.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([A-Za-z0-9_-]{6,})/);
      return m ? m[1] : s;
    }
    function activate(e) {
      if (done) return;
      if (e && e.target && e.target.closest && e.target.closest('a[href]') && e.target.closest('a[href]') !== f) return;
      done = true;
      var title = f.getAttribute('data-wb-title') || f.getAttribute('aria-label') || 'Video';
      var yt = f.getAttribute('data-wb-youtube'), file = f.getAttribute('data-wb-mp4'), player;
      if (yt) {
        player = doc.createElement('iframe');
        player.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(ytId(yt)) + '?autoplay=1&rel=0&playsinline=1';
        player.title = title;
        player.setAttribute('allow', 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen');
        player.setAttribute('allowfullscreen', '');
        player.referrerPolicy = 'strict-origin-when-cross-origin';
      } else if (file) {
        player = doc.createElement('video');
        player.controls = true; player.playsInline = true; player.setAttribute('playsinline', '');
        var img = f.querySelector('img');
        var poster = f.getAttribute('data-wb-poster') || (img && (img.currentSrc || img.src));
        if (poster) player.poster = poster;
        player.setAttribute('aria-label', title);
        player.src = playable(file, player);
        player.addEventListener('error', function () { f.setAttribute('data-wb-state', 'failed'); });
      } else { done = false; return; }
      player.className = 'wb-facade__player';
      f.classList.add('is-playing');
      f.setAttribute('data-wb-state', 'playing');
      f.removeAttribute('role'); f.removeAttribute('tabindex');
      f.appendChild(player);
      try { player.focus(); } catch (er) {}
      if (player.play) { var pr = player.play(); if (pr && pr.catch) pr.catch(function () {}); }
    }
    f.addEventListener('click', activate);
    f.addEventListener('keydown', function (e) {
      if (done) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); activate(e); }
    });
    return { el: f };
  }

  /* ======================================================== product-demo == */
  function initDemo(d) {
    var steps = $$('[data-wb-demo-step]', d);
    var types = $$('[data-wb-demo-type]', d);
    var draws = $$('[data-wb-draw]', d);
    var bars = $$('[data-wb-bar]', d);
    var replay = $$('[data-wb-demo-replay]', d);
    var hold = num(d, 'data-wb-demo-ms', 2200);
    var charMs = 1000 / num(d, 'data-wb-demo-cps', 18);
    var keep = d.hasAttribute('data-wb-demo-keep');
    var timers = [], played = false;
    types.forEach(function (t) { if (t.__wbText === undefined) t.__wbText = t.textContent; });
    function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
    function stop() { timers.forEach(clearTimeout); timers = []; }
    function stepOf(el) { var s = el.closest('[data-wb-demo-step]'); return s && d.contains(s) ? steps.indexOf(s) : -1; }
    function showStep(k) {
      steps.forEach(function (s, n) {
        var on = keep ? n <= k : n === k;
        s.classList.toggle('is-on', on);
        s.setAttribute('aria-hidden', on ? 'false' : 'true');
      });
    }
    function final() {
      stop();
      d.classList.remove('is-armed');
      d.classList.add('is-final', 'is-done');
      showStep(steps.length - 1);
      types.forEach(function (t) { t.textContent = t.__wbText; t.classList.remove('is-typing'); });
      draws.forEach(function (p) { p.classList.add('is-drawn'); });
      bars.forEach(function (b) { b.classList.add('is-grown'); b.style.transitionDelay = ''; });
    }
    function reset() {
      stop();
      d.classList.add('is-resetting', 'is-armed');
      d.classList.remove('is-final', 'is-done');
      types.forEach(function (t) { t.textContent = ''; t.classList.remove('is-typing'); });
      draws.forEach(function (p) { p.classList.remove('is-drawn'); });
      bars.forEach(function (b) { b.classList.remove('is-grown'); });
      if (steps.length) showStep(0);
      void d.offsetWidth;
      d.classList.remove('is-resetting');
    }
    function typeIt(t, at) {
      var full = t.__wbText, n = full.length;
      later(function () { t.classList.add('is-typing'); }, at);
      for (var c = 1; c <= n; c++) (function (c) { later(function () { t.textContent = full.slice(0, c); }, at + c * charMs); })(c);
      later(function () { t.classList.remove('is-typing'); }, at + n * charMs + 300);
      return n * charMs;
    }
    // Runs one group (a step, or the loose items outside any step) from time
    // `at`. Fields type one after another, then paths draw and bars grow.
    function runGroup(k, at) {
      var t = at;
      types.forEach(function (f) { if (stepOf(f) === k) t += typeIt(f, t) + 160; });
      var bi = 0;
      draws.forEach(function (p) { if (stepOf(p) === k) later(function () { p.classList.add('is-drawn'); }, t); });
      bars.forEach(function (b) {
        if (stepOf(b) !== k) return;
        b.style.transitionDelay = (bi++ * 90) + 'ms';
        later(function () { b.classList.add('is-grown'); }, t);
      });
      return t - at;
    }
    function play() {
      if (isStatic()) { final(); return; }
      reset();
      played = true;
      var t = 350 + runGroup(-1, 350);
      steps.forEach(function (s, k) {
        later(function () { showStep(k); }, t);
        var busy = runGroup(k, t + 260);
        t += Math.max(hold, busy + 1300);
      });
      later(function () { d.classList.add('is-done'); d.classList.remove('is-armed'); emit(d, 'wb:demo-done', {}); }, t);
    }
    replay.forEach(function (b) { b.addEventListener('click', play); });
    var io = onView(d, function (v) {
      if (v && !played) { play(); if (io) io.disconnect(); }
    }, { threshold: 0.35 });
    return {
      el: d,
      layout: function () {
        if (isStatic()) final();
        else if (!played) reset();
      }
    };
  }

  /* ========================================================= split-words == */
  function initSplit(h) {
    var stagger = num(h, 'data-wb-split-stagger', 55);
    var orig = null, armed = false, revealed = false;
    function arm() {
      if (armed || revealed || isStatic()) return;
      orig = Array.prototype.map.call(h.childNodes, function (n) { return n.cloneNode(true); });
      var label = h.textContent.replace(/\s+/g, ' ').trim(), idx = 0;
      var walker = doc.createTreeWalker(h, NodeFilter.SHOW_TEXT, null), texts = [], n;
      while ((n = walker.nextNode())) texts.push(n);
      texts.forEach(function (tn) {
        var frag = doc.createDocumentFragment();
        tn.nodeValue.split(/(\s+)/).forEach(function (part) {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.appendChild(doc.createTextNode(part)); return; }
          var w = doc.createElement('span'), i = doc.createElement('span');
          w.className = 'wb-w'; i.className = 'wb-w__i';
          i.style.setProperty('--wb-wi', idx++);
          i.textContent = part;
          w.setAttribute('aria-hidden', 'true');
          w.appendChild(i); frag.appendChild(w);
        });
        tn.parentNode.replaceChild(frag, tn);
      });
      if (!h.hasAttribute('aria-label')) { h.setAttribute('aria-label', label); h.__wbLabel = true; }
      h.style.setProperty('--wb-split-stagger', stagger + 'ms');
      h.classList.add('wb-split-armed');
      h.__wbWords = idx;
      armed = true;
    }
    // After the reveal, the original nodes go back, so screen readers and page
    // translators work on whole sentences rather than single words.
    function restore() {
      if (!armed) return;
      while (h.firstChild) h.removeChild(h.firstChild);
      orig.forEach(function (n) { h.appendChild(n); });
      if (h.__wbLabel) { h.removeAttribute('aria-label'); h.__wbLabel = false; }
      h.classList.remove('wb-split-armed', 'is-in');
      armed = false;
    }
    arm();
    var io = onView(h, function (v) {
      if (!v || revealed) return;
      revealed = true;
      if (io) io.disconnect();
      if (!armed) return;
      h.classList.add('is-in');
      setTimeout(restore, (h.__wbWords || 1) * stagger + 900);
    }, { threshold: 0.2, rootMargin: '0px 0px -8% 0px' });
    return { el: h, layout: function () { if (isStatic()) restore(); } };
  }

  /* ------------------------------------------------------------ registry -- */
  var MOVES = [
    ['[data-wb-nav]', initNav],
    ['[data-wb-cover]', initCover],
    ['[data-wb-stack]', initStack],
    ['[data-wb-steps]', initSteps],
    ['[data-wb-rail]', initRail],
    ['canvas[data-wb-globe]', initGlobe],
    ['[data-wb-rotate]', initRotate],
    ['video[data-wb-defer]', initDefer],
    ['[data-wb-facade]', initFacade],
    ['[data-wb-demo]', initDemo],
    ['[data-wb-split]', initSplit]
  ];
  function refresh() {
    applyMode();
    insts = insts.filter(function (x) { return doc.documentElement.contains(x.el); });
    globes = globes.filter(function (g) { return doc.documentElement.contains(g.el); });
    MOVES.forEach(function (m) {
      $$(m[0]).forEach(function (el) {
        if (el.__wbMove) return;
        el.__wbMove = true;
        var inst = m[1](el);
        if (inst) insts.push(inst);
      });
    });
    layoutAll();
  }

  /* --------------------------------------------------------------- wiring -- */
  var lastW = innerWidth, lastH = innerHeight, rz = 0, userMoved = false;
  addEventListener('scroll', req, { passive: true });
  addEventListener('resize', function () {
    // A phone URL bar showing or hiding changes only the height a little.
    // Re-laying out pinned heights on that makes the page jump under the thumb.
    var w = innerWidth, h = innerHeight;
    if (w === lastW && Math.abs(h - lastH) < 160 && (h >= 460) === (lastH >= 460)) { req(); return; }
    lastW = w; lastH = h;
    cancelAnimationFrame(rz); rz = requestAnimationFrame(layoutAll);
  }, { passive: true });
  function onMQ() { layoutAll(); }
  if (staticMQ.addEventListener) staticMQ.addEventListener('change', onMQ); else if (staticMQ.addListener) staticMQ.addListener(onMQ);
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(function (t) { addEventListener(t, function () { userMoved = true; }, { passive: true, once: true }); });
  // Pinned heights are set by script, after the browser has already jumped to
  // a #hash. Settle on the target again once layout is final.
  function settleHash() {
    if (userMoved || !location.hash) return;
    var t;
    try { t = doc.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { t = null; }
    if (t) { try { t.scrollIntoView({ block: 'start', behavior: 'instant' }); } catch (e2) { t.scrollIntoView(true); } }
  }
  function start() {
    root.classList.add('wb-js');
    refresh();
    settleHash();
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(function () { layoutAll(); settleHash(); });
    window.addEventListener('load', function () { layoutAll(); settleHash(); });
  }
  root.classList.add('wb-js');
  applyMode();

  WB.moves = { refresh: refresh, layout: layoutAll, version: '1.0.0', isStatic: isStatic };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})();
