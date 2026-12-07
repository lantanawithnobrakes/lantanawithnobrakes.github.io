/* Portfolio site behaviour. Progressive enhancement only: every page is
   fully readable without JavaScript. No tracking, no network requests. */
(function () {
  "use strict";
  var doc = document.documentElement;
  doc.classList.add("js");
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Header border once the page scrolls */
  var header = document.querySelector(".site-header");
  if (header) {
    var onScroll = function () { header.classList.toggle("is-scrolled", window.scrollY > 4); };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* Mobile navigation */
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  if (toggle && nav) {
    var setOpen = function (open) {
      nav.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    };
    toggle.addEventListener("click", function () { setOpen(!nav.classList.contains("is-open")); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("is-open")) { setOpen(false); toggle.focus(); }
    });
    nav.addEventListener("click", function (e) { if (e.target.closest("a")) setOpen(false); });
  }

  /* Reveal on scroll */
  var reveals = document.querySelectorAll(".reveal");
  if (!reduceMotion && "IntersectionObserver" in window) {
    var ro = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("is-visible"); ro.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    reveals.forEach(function (el) { ro.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add("is-visible"); });
  }

  /* Table of contents: highlight the section in view */
  var tocLinks = document.querySelectorAll(".toc a[href^='#']");
  if (tocLinks.length && "IntersectionObserver" in window) {
    var map = {};
    tocLinks.forEach(function (a) { map[a.getAttribute("href").slice(1)] = a; });
    var current = null;
    var so = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          if (current) current.classList.remove("is-active");
          current = map[en.target.id];
          if (current) current.classList.add("is-active");
        }
      });
    }, { rootMargin: "-30% 0px -60% 0px" });
    Object.keys(map).forEach(function (id) { var s = document.getElementById(id); if (s) so.observe(s); });
  }

  /* Interactive coaching walkthrough (CaseOS page). The script is a fixed,
     pre-written transcript on a synthetic case: nothing is generated live. */
  var coach = document.querySelector("[data-coach]");
  if (coach) {
    var dataEl = document.getElementById("coach-script");
    var script = [];
    try { script = JSON.parse(dataEl.textContent); } catch (err) { script = []; }
    var log = coach.querySelector(".coach-body");
    var steps = coach.querySelector(".coach-steps");
    var nextBtn = coach.querySelector("[data-coach-next]");
    var resetBtn = coach.querySelector("[data-coach-reset]");
    var status = coach.querySelector("[data-coach-status]");
    var i = 0;

    var esc = function (s) {
      return String(s).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    };
    var renderSteps = function () {
      steps.innerHTML = "";
      script.forEach(function (_, k) {
        var li = document.createElement("li");
        if (k < i) li.className = "is-done";
        if (k === i) li.className = "is-current";
        steps.appendChild(li);
      });
    };
    var renderTurn = function (turn) {
      turn.messages.forEach(function (m) {
        var div = document.createElement("div");
        div.className = "msg " + (m.role === "coach" ? "msg-coach" : "msg-learner");
        var html = '<span class="who">' + esc(m.label) + "</span>";
        (m.text || []).forEach(function (p) { html += "<p>" + esc(p) + "</p>"; });
        if (m.pre) html += "<pre>" + esc(m.pre) + "</pre>";
        div.innerHTML = html;
        log.appendChild(div);
      });
      if (turn.score) {
        var dl = document.createElement("dl");
        dl.className = "score";
        dl.setAttribute("aria-label", "First-attempt scorecard");
        turn.score.forEach(function (s) {
          dl.insertAdjacentHTML("beforeend", "<div><dt>" + esc(s[0]) + "</dt><dd>" + esc(s[1]) + "</dd></div>");
        });
        log.appendChild(dl);
      }
    };
    var advance = function () {
      if (i >= script.length) return;
      renderTurn(script[i]);
      if (status) status.textContent = script[i].status || "";
      i += 1;
      renderSteps();
      if (i >= script.length) { nextBtn.disabled = true; nextBtn.textContent = "End of walkthrough"; }
    };
    var reset = function () {
      log.innerHTML = "";
      i = 0;
      nextBtn.disabled = false;
      nextBtn.textContent = "Next turn";
      advance();
    };
    nextBtn.addEventListener("click", advance);
    resetBtn.addEventListener("click", reset);
    reset();
  }
})();

/* Slide galleries with a full-screen viewer (Selected work).
   Without JavaScript each image link opens the full-resolution file. */
(function () {
  "use strict";
  var galleries = document.querySelectorAll(".gallery");
  if (!galleries.length) return;
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ICON = {
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    zin: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4.5 4.5M8 11h6M11 8v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    zout: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l4.5 4.5M8 11h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };
  var ZMAX = 4;

  /* Collect items per gallery */
  var sets = [];
  Array.prototype.forEach.call(galleries, function (g, gi) {
    var items = [];
    Array.prototype.forEach.call(g.querySelectorAll(".g-item"), function (fig, ii) {
      var media = fig.querySelector(".g-media");
      if (!media) return;
      var img = media.querySelector("img");
      var slide = media.querySelector(".slide");
      var strong = fig.querySelector("figcaption strong");
      var cap = fig.querySelector("figcaption");
      var capText = "";
      if (cap) {
        var c = cap.cloneNode(true);
        Array.prototype.forEach.call(c.querySelectorAll(".g-n"), function (n) { n.remove(); });
        Array.prototype.forEach.call(c.querySelectorAll(".label-synthetic"), function (n) { n.textContent = "Synthetic exhibit. "; });
        capText = c.textContent.replace(/\s+/g, " ").trim();
      }
      var item = {
        full: media.getAttribute("href") || (img && img.getAttribute("data-full")) || (img && img.currentSrc) || null,
        alt: img ? img.getAttribute("alt") : (slide ? slide.getAttribute("aria-label") : ""),
        slide: slide,
        title: strong ? strong.textContent.replace(/[.\s]+$/, "") : "Slide " + (ii + 1),
        caption: capText
      };
      var index = items.length;
      items.push(item);
      var open = function (e) { if (e) e.preventDefault(); show(gi, index); };
      if (media.tagName === "A") media.addEventListener("click", open);
      var zb = media.querySelector(".g-zoom");
      if (zb) zb.addEventListener("click", open);
      if (slide) slide.addEventListener("click", open);
    });
    sets.push({ name: g.getAttribute("aria-label") || "Slides", items: items });
  });

  /* Viewer (built once, on first use) */
  var lb, stage, frame, countEl, titleEl, capEl, liveEl, prevB, nextB, zoomB, closeB;
  var cur = { set: 0, i: 0 }, zoom = 1, lastFocus = null, uid = 0, lastTouchAny = 0;

  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function btn(cls, label, icon) { var b = el("button", "lb-btn " + cls, icon); b.type = "button"; b.setAttribute("aria-label", label); return b; }

  function build() {
    lb = el("div", "lb");
    lb.hidden = true;
    lb.setAttribute("role", "dialog");
    lb.setAttribute("aria-modal", "true");
    lb.setAttribute("aria-labelledby", "lb-title");
    var bar = el("div", "lb-bar");
    countEl = el("span", "lb-count");
    titleEl = el("span", "lb-title"); titleEl.id = "lb-title";
    zoomB = btn("lb-zoom", "Zoom in", ICON.zin);
    closeB = btn("lb-close", "Close viewer", ICON.close);
    bar.appendChild(countEl); bar.appendChild(titleEl); bar.appendChild(zoomB); bar.appendChild(closeB);
    stage = el("div", "lb-stage");
    frame = el("div", "lb-frame");
    stage.appendChild(frame);
    prevB = btn("lb-nav lb-prev", "Previous slide", ICON.prev);
    nextB = btn("lb-nav lb-next", "Next slide", ICON.next);
    var foot = el("div", "lb-foot");
    capEl = el("p", "lb-cap");
    var hint = el("p", "lb-hint", "← → move · + − zoom · Esc close");
    hint.setAttribute("aria-hidden", "true");
    foot.appendChild(capEl); foot.appendChild(hint);
    liveEl = el("p", "lb-sr"); liveEl.setAttribute("aria-live", "polite");
    lb.appendChild(bar); lb.appendChild(stage); lb.appendChild(foot); lb.appendChild(prevB); lb.appendChild(nextB); lb.appendChild(liveEl);
    document.body.appendChild(lb);

    prevB.addEventListener("click", function () { go(-1); });
    nextB.addEventListener("click", function () { go(1); });
    closeB.addEventListener("click", hide);
    zoomB.addEventListener("click", function () { setZoom(zoom > 1 ? 1 : 2.25); });
    lb.addEventListener("keydown", onKey);
    stage.addEventListener("click", function (e) { if (e.target === stage && zoom === 1 && Date.now() - lastTouchAny > 800) hide(); });
    window.addEventListener("resize", function () { if (!lb.hidden) layout(); });
    bindPointer();
  }

  function items() { return sets[cur.set].items; }

  function show(si, i) {
    if (!lb) build();
    lastFocus = document.activeElement;
    cur.set = si;
    document.documentElement.classList.add("lb-open");
    lb.hidden = false;
    render(i);
    closeB.focus();
  }

  function hide() {
    lb.hidden = true;
    frame.innerHTML = "";
    document.documentElement.classList.remove("lb-open");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function go(d) {
    var n = cur.i + d;
    if (n < 0 || n >= items().length) return;
    render(n);
  }

  function cloneSlide(node) {
    var c = node.cloneNode(true);
    var suffix = "-lb" + (++uid);
    var map = {};
    Array.prototype.forEach.call(c.querySelectorAll("[id]"), function (n) { map[n.id] = n.id + suffix; n.id = n.id + suffix; });
    Array.prototype.forEach.call(c.querySelectorAll("*"), function (n) {
      Array.prototype.forEach.call(n.attributes, function (a) {
        if (a.value.indexOf("url(#") !== -1) a.value = a.value.replace(/url\(#([^)]+)\)/g, function (m, id) { return map[id] ? "url(#" + map[id] + ")" : m; });
      });
    });
    return c;
  }

  function render(i) {
    var list = items(), it = list[i];
    cur.i = i;
    zoom = 1;
    lb.classList.remove("is-zoomed");
    frame.innerHTML = "";
    if (it.slide) {
      frame.appendChild(cloneSlide(it.slide));
    } else {
      var img = new Image();
      img.alt = it.alt || "";
      img.decoding = "async";
      img.src = it.full;
      img.draggable = false;
      frame.appendChild(img);
    }
    [i - 1, i + 1].forEach(function (k) { if (list[k] && list[k].full && !list[k].slide) { var p = new Image(); p.src = list[k].full; } });
    countEl.textContent = (i + 1) + " / " + list.length;
    titleEl.textContent = sets[cur.set].name + " · " + it.title;
    capEl.textContent = it.caption;
    liveEl.textContent = "Slide " + (i + 1) + " of " + list.length + ": " + it.title;
    prevB.disabled = i === 0;
    nextB.disabled = i === list.length - 1;
    updateZoomBtn();
    layout();
    stage.scrollTop = 0; stage.scrollLeft = 0;
  }

  function baseWidth() {
    var narrow = window.innerWidth <= 720;
    var padX = narrow ? 8 : 80, padY = narrow ? 8 : 16;
    var w = stage.clientWidth - padX * 2, h = stage.clientHeight - padY * 2;
    return Math.max(120, Math.min(w, h * 16 / 9));
  }
  function layout() { frame.style.width = Math.round(baseWidth() * zoom) + "px"; }

  function updateZoomBtn() {
    var z = zoom > 1;
    zoomB.innerHTML = z ? ICON.zout : ICON.zin;
    zoomB.setAttribute("aria-label", z ? "Zoom out to fit" : "Zoom in");
    zoomB.setAttribute("aria-pressed", z ? "true" : "false");
    lb.classList.toggle("is-zoomed", z);
  }

  /* Zoom keeping the point under (cx, cy) in place; centre by default */
  function setZoom(z, cx, cy) {
    z = Math.max(1, Math.min(ZMAX, z));
    var sr = stage.getBoundingClientRect(), fr = frame.getBoundingClientRect();
    if (cx == null) { cx = sr.left + sr.width / 2; cy = sr.top + sr.height / 2; }
    var fx = (cx - fr.left) / fr.width, fy = (cy - fr.top) / fr.height;
    fx = Math.max(0, Math.min(1, fx)); fy = Math.max(0, Math.min(1, fy));
    zoom = z;
    layout();
    var nr = frame.getBoundingClientRect();
    stage.scrollLeft += (nr.left + fx * nr.width) - cx;
    stage.scrollTop += (nr.top + fy * nr.height) - cy;
    updateZoomBtn();
  }

  function onKey(e) {
    var k = e.key;
    if (k === "Escape") { e.preventDefault(); hide(); }
    else if (k === "ArrowRight" && zoom === 1) { e.preventDefault(); go(1); }
    else if (k === "ArrowLeft" && zoom === 1) { e.preventDefault(); go(-1); }
    else if (k === "PageDown") { e.preventDefault(); go(1); }
    else if (k === "PageUp") { e.preventDefault(); go(-1); }
    else if (k === "Home") { e.preventDefault(); render(0); }
    else if (k === "End") { e.preventDefault(); render(items().length - 1); }
    else if (k === "+" || k === "=") { e.preventDefault(); setZoom(zoom * 1.5); }
    else if (k === "-" || k === "_") { e.preventDefault(); setZoom(zoom / 1.5); }
    else if (k === "0") { e.preventDefault(); setZoom(1); }
    else if (k === "Tab") {
      var f = Array.prototype.filter.call(lb.querySelectorAll("button"), function (b) { return !b.disabled; });
      if (!f.length) return;
      var a = f.indexOf(document.activeElement);
      if (e.shiftKey && (a <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (a === f.length - 1 || a === -1)) { e.preventDefault(); f[0].focus(); }
    }
  }

  /* Mouse: click to zoom at a point, drag to pan. Touch: swipe, double-tap, pinch. */
  function bindPointer() {
    var drag = null, lastTouch = 0;
    frame.addEventListener("mousedown", function (e) {
      if (e.button !== 0 || Date.now() - lastTouch < 800) return;
      drag = { x: e.clientX, y: e.clientY, sl: stage.scrollLeft, st: stage.scrollTop, moved: false };
      e.preventDefault();
    });
    window.addEventListener("mousemove", function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (zoom > 1 && drag.moved) { lb.classList.add("is-dragging"); stage.scrollLeft = drag.sl - dx; stage.scrollTop = drag.st - dy; }
    });
    window.addEventListener("mouseup", function (e) {
      if (!drag) return;
      var moved = drag.moved;
      drag = null;
      lb.classList.remove("is-dragging");
      if (!moved && !lb.hidden && frame.contains(e.target)) setZoom(zoom > 1 ? 1 : 2.25, e.clientX, e.clientY);
    });
    stage.addEventListener("wheel", function (e) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
    }, { passive: false });

    var t = null, lastTap = 0;
    stage.addEventListener("touchstart", function (e) {
      lastTouch = lastTouchAny = Date.now();
      if (e.touches.length === 2) {
        var a = e.touches[0], b = e.touches[1];
        t = { pinch: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom, mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2 };
      } else if (e.touches.length === 1) {
        t = { x: e.touches[0].clientX, y: e.touches[0].clientY, time: Date.now() };
      }
    }, { passive: true });
    stage.addEventListener("touchmove", function (e) {
      if (t && t.pinch && e.touches.length === 2) {
        e.preventDefault();
        var a = e.touches[0], b = e.touches[1];
        var d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        setZoom(t.z * d / t.pinch, t.mx, t.my);
      }
    }, { passive: false });
    stage.addEventListener("touchend", function (e) {
      lastTouch = lastTouchAny = Date.now();
      if (!t) return;
      if (t.pinch) { if (e.touches.length === 0) t = null; return; }
      var c = e.changedTouches[0], dx = c.clientX - t.x, dy = c.clientY - t.y, dt = Date.now() - t.time;
      if (zoom === 1 && Math.abs(dx) > 50 && Math.abs(dy) < 70 && dt < 700) { go(dx < 0 ? 1 : -1); lastTap = 0; }
      else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
        var now = Date.now();
        if (now - lastTap < 320) { e.preventDefault(); setZoom(zoom > 1 ? 1 : 2.5, c.clientX, c.clientY); lastTap = 0; }
        else lastTap = now;
      }
      t = null;
    });
  }
  if (reduceMotion) document.documentElement.classList.add("reduce-motion");
})();
