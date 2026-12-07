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
