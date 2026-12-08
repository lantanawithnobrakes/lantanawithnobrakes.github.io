/* Cross-border commerce intelligence — UI. Data: window.CB_DATA (pipeline/build.py).
   Calculations live in model.js and ranking.js; this file only renders and wires input. */
(function () {
  "use strict";
  var D = window.CB_DATA, R = window.CBRanking, Mdl = window.CBModel;
  if (!D || !R || !Mdl) { document.body.insertAdjacentHTML("afterbegin", "<p class='cb-noscript'>Data failed to load.</p>"); return; }

  var META = D.markets.meta, MARKETS = D.markets.markets, REG = D.register.markets, SCEN = D.scenarios.scenarios;
  var VARS = {}; D.variables.variables.forEach(function (v) { VARS[v.id] = v; });
  var DIMS = R.DIMENSIONS;
  var DIM_LABEL = {
    opportunity: "Consumer prize", payment_friction: "Payment friction",
    tax_leakage: "Withholding (B2B)", regulatory_friction: "Digital-trade regulation"
  };
  var SLIDER_LABEL = { opportunity: "Prize", payment_friction: "Payments", tax_leakage: "Withholding", regulatory_friction: "Regulation" };
  var DIM_HINT = {
    opportunity: "Online-buying adults × household consumption per head (USD). A relative proxy, not e-commerce turnover.",
    payment_friction: "Adults without a credit card: demand a card-first cross-border checkout cannot reach.",
    tax_leakage: "Withholding a business customer deducts when paying the seller (treaty rate for the seller's home, else statutory).",
    regulatory_friction: "OECD Digital Services Trade Restrictiveness Index, 0 open to 1 closed."
  };
  var ROBUST = 0.5;           // share of random weightings in the top 8 that counts as "robust"
  var N_SHORT = META.shortlist_n;

  var state = {
    home: META.home_default,
    weights: clone(META.default_weights),
    scheme: Object.keys(META.schemes)[0],
    selected: null,
    preset: SCEN[0].id,
    inputs: clone(SCEN[0].inputs),
    invalid: {},
    rows: []
  };

  // ---------- helpers ----------
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function byIso(iso) { for (var i = 0; i < MARKETS.length; i++) if (MARKETS[i].iso3 === iso) return MARKETS[i]; return null; }
  function short(name) { return { "Korea, Rep.": "Korea", "Egypt, Arab Rep.": "Egypt", "Turkiye": "Türkiye", "Viet Nam": "Vietnam" }[name] || name; }
  function fmtUsd(v, signed) {
    if (v == null || !isFinite(v)) return "—";
    var a = Math.abs(v), s = v < 0 ? "−" : (signed && v > 0 ? "+" : "");
    var t = a >= 1e12 ? (a / 1e12).toFixed(1) + "T" : a >= 1e9 ? (a / 1e9).toFixed(a >= 1e11 ? 0 : 1) + "B" : a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + "M" : a >= 1e4 ? (a / 1e3).toFixed(1) + "K" : Math.round(a).toLocaleString("en-US");
    return s + "$" + t;
  }
  function fmtPct(v, d) { return v == null || !isFinite(v) ? "—" : (v * 100).toFixed(d == null ? 1 : d) + "%"; }
  function fmtPp(v) { return (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(1) + " pp"; }
  function ordinal(n) { var s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
  function homeName(h) { return META.homes[h] === "United States" ? "US" : "UK"; }

  // ---------- tooltip ----------
  var tip = $("cb-tip");
  function showTip(html, x, y) {
    tip.innerHTML = html; tip.hidden = false;
    var r = tip.getBoundingClientRect();
    var left = Math.min(window.innerWidth - r.width - 8, x + 12), top = y + 14;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 10;
    tip.style.left = Math.max(8, left) + "px"; tip.style.top = Math.max(8, top) + "px";
  }
  function hideTip() { tip.hidden = true; }
  document.addEventListener("mouseover", function (e) {
    var t = e.target.closest && e.target.closest("[data-tip]");
    if (t) showTip(t.getAttribute("data-tip"), e.clientX, e.clientY);
  });
  document.addEventListener("mousemove", function (e) {
    var t = e.target.closest && e.target.closest("[data-tip]");
    if (t && !tip.hidden) showTip(t.getAttribute("data-tip"), e.clientX, e.clientY); else if (!t) hideTip();
  });
  document.addEventListener("focusin", function (e) {
    var t = e.target.closest && e.target.closest("[data-tip]");
    if (t) { var r = t.getBoundingClientRect(); showTip(t.getAttribute("data-tip"), r.left, r.bottom); }
  });
  document.addEventListener("focusout", hideTip);
  window.addEventListener("scroll", hideTip, true);

  // ---------- robust set & finding ----------
  function robustSet(home, key) {
    key = key || "mc_top_share";
    return MARKETS.filter(function (m) { return m.by_home[home] && m.by_home[home][key] >= ROBUST; })
      .sort(function (a, b) { return b.by_home[home][key] - a.by_home[home][key]; });
  }

  function renderFinding() {
    var h = state.home, robust = robustSet(h);
    var robustIso = robust.map(function (m) { return m.iso3; });
    var big = MARKETS.filter(function (m) { return m.iso3 !== h; })
      .sort(function (a, b) { return b.opportunity_usd_bn - a.opportunity_usd_bn; }).slice(0, 5);
    var bigIn = big.filter(function (m) { return robustIso.indexOf(m.iso3) >= 0; }).map(function (m) { return short(m.name); });
    var rho = META.spearman_by_home[h].opportunity.payment_friction;
    var minShare = Math.min.apply(null, robust.map(function (m) { return m.by_home[h].mc_top_share; }));

    var words = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
    var b2c = robustSet(h, "mc_top_share_b2c");
    $("cb-finding-h").textContent =
      "The largest consumer markets show the least cross-border friction, so ranking by size points to where infrastructure adds least. " +
      (words[robust.length] || robust.length) + " markets hold a top-" + N_SHORT + " place under most weightings (" +
      (b2c.length === robust.length && b2c.some(function (m) { return robustIso.indexOf(m.iso3) < 0; }) ? "a different " : "") +
      (words[b2c.length] || b2c.length).toLowerCase() + " for consumer-only sellers); of the five largest prizes, " +
      (bigIn.length ? "only " + bigIn.join(" and ") + (bigIn.length > 1 ? " are" : " is") + " among them." : "none is among them.");

    $("cb-kpis").innerHTML =
      "<div><dt>Rank correlation, prize vs payment friction</dt><dd>" + (rho < 0 ? "−" : "") + Math.abs(rho).toFixed(2) + "</dd></div>" +
      "<div><dt>Markets in the top " + N_SHORT + " in ≥" + Math.floor(minShare * 100) + "% of 10,000 weightings</dt><dd>" + robust.length + "</dd></div>" +
      "<div><dt>Robust for consumer-only sellers (no withholding)</dt><dd data-tip='" + esc(b2c.map(function (m) { return short(m.name); }).join(", ")) + "'>" + b2c.length + "</dd></div>";
  }

  // ---------- weights ----------
  function renderWeights() {
    var sel = $("cb-scheme");
    sel.innerHTML = Object.keys(META.schemes).map(function (k) { return "<option>" + esc(k) + "</option>"; }).join("") + "<option value='custom'>Custom (sliders)</option>";
    sel.value = state.scheme;
    sel.addEventListener("change", function () {
      if (sel.value === "custom") return;
      state.scheme = sel.value; state.weights = clone(META.schemes[sel.value]);
      syncSliders(); update();
    });
    $("cb-sliders").innerHTML = DIMS.map(function (d) {
      return "<div class='cb-slider'><label for='w-" + d + "'><span><i data-d='" + d + "'></i>" + SLIDER_LABEL[d] + "</span><output id='wo-" + d + "'></output></label>" +
        "<input type='range' id='w-" + d + "' min='0' max='100' step='5' data-d='" + d + "' aria-describedby='wo-" + d + "'></div>";
    }).join("");
    DIMS.forEach(function (d) {
      $("w-" + d).addEventListener("input", function (e) {
        state.weights[d] = Number(e.target.value) / 100;
        state.scheme = "custom"; sel.value = "custom";
        syncSliders(true); update();
      });
    });
    $("cb-legend").innerHTML = DIMS.map(function (d) { return "<span><i data-d='" + d + "'></i>" + DIM_LABEL[d] + "</span>"; }).join("") +
      "<span class='muted'>· bar = points each factor adds to the score</span>";
    syncSliders();
  }
  function syncSliders(skipValues) {
    var w = R.normalise(state.weights);
    DIMS.forEach(function (d) {
      if (!skipValues) $("w-" + d).value = Math.round((state.weights[d] || 0) * 100);
      $("wo-" + d).textContent = Math.round(w[d] * 100) + "%";
    });
  }

  // ---------- ranking ----------
  function renderRanking() {
    var h = state.home;
    state.rows = R.rank(MARKETS, state.weights, h);
    if (!state.selected || state.selected === h || !byIso(state.selected)) state.selected = robustSet(h)[0].iso3;
    var html = "", cutDone = false;
    state.rows.forEach(function (r) {
      var m = r.market, bh = m.by_home[h];
      if (!cutDone && r.rank > N_SHORT) { html += "<li class='cb-cut' aria-hidden='true'>Top " + N_SHORT + " cut-off</li>"; cutDone = true; }
      var segs = DIMS.map(function (d) {
        var p = r.parts[d];
        if (p.points <= 0.05) return "";
        return "<span data-d='" + d + "' style='width:" + p.points.toFixed(2) + "%' data-tip='<b>" + esc(DIM_LABEL[d]) + "</b><br>" +
          ordinal(Math.round(p.pct * 100)) + " percentile × " + Math.round(R.normalise(state.weights)[d] * 100) + "% weight = " + p.points.toFixed(1) + " points'></span>";
      }).join("");
      var share = bh.mc_top_share;
      html += "<li><button type='button' class='cb-row' data-iso='" + m.iso3 + "' aria-pressed='" + (m.iso3 === state.selected) + "' " +
        "aria-label='" + esc(short(m.name)) + ", rank " + r.rank + ", score " + r.score.toFixed(0) + ", top " + N_SHORT + " in " + Math.round(share * 100) + " percent of weightings'>" +
        "<span class='cb-rk'>" + r.rank + "</span><span class='cb-nm'>" + esc(short(m.name)) + "</span>" +
        "<span class='cb-seg-bar' aria-hidden='true'>" + segs + "</span>" +
        "<span class='cb-sc r'>" + r.score.toFixed(0) + "</span>" +
        "<span class='cb-rob' data-tip='Top " + N_SHORT + " in " + Math.round(share * 100) + "% of 10,000 random weightings (opportunity weight ≥ 20%); " + Math.round(bh.mc_top_share_b2c * 100) + "% for a consumer-only seller, without withholding. Rank range, 10th–90th percentile of draws: " + bh.mc_rank_p10 + "–" + bh.mc_rank_p90 + ".'>" +
        "<span class='cb-meter'><span style='width:" + (share * 100).toFixed(0) + "%'></span></span>" + Math.round(share * 100) + "%</span>" +
        "</button></li>";
    });
    $("cb-rows").innerHTML = html;
    $("cb-rank-foot").textContent = state.rows.length + " markets: household consumption ≥ USD 150bn and complete data (" +
      META.homes[h] + " excluded as the seller's home). Robustness ignores the sliders: it re-ranks under 10,000 random weightings.";
  }

  $("cb-rows").addEventListener("click", function (e) {
    var b = e.target.closest(".cb-row"); if (!b) return;
    select(b.getAttribute("data-iso"));
  });
  $("cb-rows").addEventListener("keydown", function (e) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    var btns = Array.prototype.slice.call(document.querySelectorAll(".cb-row"));
    var i = btns.indexOf(document.activeElement); if (i < 0) return;
    e.preventDefault();
    var n = btns[Math.max(0, Math.min(btns.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    n.focus(); select(n.getAttribute("data-iso"));
  });

  function select(iso) {
    state.selected = iso;
    document.querySelectorAll(".cb-row").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-iso") === iso)); });
    applyMarketToInputs();
    renderProfile(); renderInputs(); renderSim(); renderNext();
  }

  // ---------- profile ----------
  function renderProfile() {
    var h = state.home, m = byIso(state.selected), bh = m.by_home[h];
    var row = state.rows.filter(function (r) { return r.market.iso3 === m.iso3; })[0];
    $("cb-prof-name").textContent = short(m.name);
    $("cb-prof-cap").textContent = m.region + " · " + m.income + " · rank " + row.rank + " of " + state.rows.length + " under the current weights";

    var dimVal = {
      opportunity: fmtUsd(m.opportunity_usd_bn * 1e9) + " = " + m.online_buyers_m.toFixed(1) + "m online buyers (" + m.online_buyers_pct.toFixed(0) + "% of adults, " + m.online_buyers_pct_year + ") × " + fmtUsd(m.hfce_per_capita_usd) + " consumption per head (" + m.hfce_usd_year + ")",
      payment_friction: m.no_credit_card_pct.toFixed(0) + "% of adults have no credit card (" + m.credit_card_pct_year + ")",
      tax_leakage: m["wht_applicable_" + h].toFixed(m["wht_applicable_" + h] % 1 ? 1 : 0) + "% on royalties paid to a " + homeName(h) + " seller · " + m["wht_basis_" + h],
      regulatory_friction: "Index " + m.dstri.toFixed(2) + " (" + m.dstri_year + ")"
    };
    var dimSrc = { opportunity: "online_buyers_pct", payment_friction: "credit_card_pct", tax_leakage: "wht", regulatory_friction: "dstri" };
    var dims = DIMS.map(function (d) {
      var p = row.parts[d].pct, v = VARS[dimSrc[d]];
      return "<li class='cb-dim'><div class='cb-dim-top'><b><i data-d='" + d + "'></i>" + DIM_LABEL[d] + "</b><span>" + ordinal(Math.round(p * 100)) + " percentile</span></div>" +
        "<div class='cb-pct' role='img' aria-label='" + DIM_LABEL[d] + ": " + ordinal(Math.round(p * 100)) + " percentile of " + state.rows.length + " markets'><span data-d='" + d + "' style='width:" + Math.max(2, p * 100).toFixed(0) + "%;background:var(--d" + (DIMS.indexOf(d) + 1) + ")'></span></div>" +
        "<p class='cb-dim-val'>" + esc(dimVal[d]) + " <a href='" + esc(v.doc) + "' target='_blank' rel='noopener' data-tip='" + esc(DIM_HINT[d]) + "<br>Source: " + esc(v.source) + "'>source</a></p></li>";
    }).join("");

    var ctx = [
      ["Debit card ownership", m.debit_card_pct != null ? m.debit_card_pct.toFixed(0) + "% <small>(" + m.debit_card_pct_year + ")</small>" : "—"],
      ["Online buyers paying cash on delivery", m.cod_share_of_online_buyers_pct != null ? m.cod_share_of_online_buyers_pct.toFixed(0) + "% <small>(" + m.cod_share_of_online_buyers_pct_year + ")</small>" : "<small>not collected</small>"],
      ["Internet users", m.internet_users_pct != null ? m.internet_users_pct.toFixed(0) + "% <small>(" + m.internet_users_pct_year + ")</small>" : "—"],
      ["DSTRI payment-system pillar", m.dstri_payment != null ? m.dstri_payment.toFixed(2) : "—"],
      ["Statutory royalty withholding", m.wht_royalties_pct.toFixed(1).replace(/\.0$/, "") + "%"]
    ];
    if (m.eu_crossborder && m.eu_crossborder.I_BPG_WRLD != null) ctx.push(["Bought from non-EU sellers, 3 months", m.eu_crossborder.I_BPG_WRLD + "% <small>of individuals (2023)</small>"]);

    var reg = REG[m.iso3], regHtml;
    if (reg) {
      regHtml = "<ul class='cb-facts'>" + reg.facts.map(function (f) {
        var lab = { primary: "Official source", secondary: "Secondary only", not_researched: "Not researched" }[f.status];
        return "<li><span class='cb-chip " + f.status + "'>" + lab + "</span>" + esc(f.text) + (f.url ? " <a href='" + esc(f.url) + "' target='_blank' rel='noopener' data-tip='" + esc(f.source) + "'>source</a>" : "") + "</li>";
      }).join("") + "</ul><p class='cb-sub-h' style='border:0;padding-top:0;margin-top:8px'>Verify next</p><ul class='cb-verify'>" +
        reg.verify.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>";
    } else {
      regHtml = "<p class='cb-dim-val'>No register research yet: tax and payment conditions are documented only for the robust shortlist. The indicators above are the evidence for this market.</p>";
    }

    $("cb-prof-body").innerHTML =
      "<dl class='cb-pstat'><div><dt>Score</dt><dd>" + row.score.toFixed(0) + " <small>/ 100</small></dd></div>" +
      "<div><dt>Top-" + N_SHORT + " robustness</dt><dd>" + Math.round(bh.mc_top_share * 100) + "% <small class='cb-pstat-sub'>consumer-only " + Math.round(bh.mc_top_share_b2c * 100) + "%</small></dd></div>" +
      "<div><dt>Online buyers</dt><dd>" + m.online_buyers_m.toFixed(m.online_buyers_m < 10 ? 1 : 0) + "m <small>adults</small></dd></div></dl>" +
      "<ul class='cb-dims'>" + dims + "</ul>" +
      "<p class='cb-sub-h'>Context, not scored</p><dl class='cb-ctx'>" + ctx.map(function (c) { return "<dt>" + c[0] + "</dt><dd>" + c[1] + "</dd>"; }).join("") + "</dl>" +
      "<p class='cb-sub-h'>Conditions to investigate</p>" + regHtml;
  }

  // ---------- simulator ----------
  var FIELDS = [
    { g: "Demand" },
    { k: "attempts", l: "Checkout sessions / month", u: "", step: 1000 },
    { k: "aov", l: "Order value, VAT-inclusive", u: "USD", step: 1 },
    { k: "vat", l: "VAT / GST rate owed", pct: 1, step: 1 },
    { k: "margin", l: "Contribution margin (ex VAT)", pct: 1, step: 1 },
    { k: "refund", l: "Refund rate", pct: 1, step: 0.5 },
    { k: ["convA", "convB"], l: "Checkout conversion", pct: 1, step: 1 },
    { k: ["apprA", "apprB"], l: "Payment approval", pct: 1, step: 1 },
    { g: "Payments" },
    { k: ["procA", "procB"], l: "Processing, % of gross", pct: 1, step: 0.1 },
    { k: ["procFixA", "procFixB"], l: "Processing, per payment", u: "USD", step: 0.05 },
    { k: ["fxA", "fxB"], l: "FX conversion cost", pct: 1, step: 0.1 },
    { k: ["cbA", "cbB"], l: "Chargeback rate", pct: 1, step: 0.1 },
    { k: "cbFee", l: "Fee per chargeback", u: "USD", step: 1 },
    { k: [null, "fee"], l: "Service fee, % of gross", pct: 1, step: 0.25 },
    { k: [null, "feeIncludesProcessing"], l: "Fee includes processing", bool: 1 },
    { k: [null, "providerAbsorbsChargebacks"], l: "Provider bears chargebacks", bool: 1 },
    { g: "Tax, fixed and one-off" },
    { k: ["whtA", "whtB"], l: "Withholding / unrecoverable tax", pct: 1, step: 0.5 },
    { k: ["fixedA", null], l: "Fixed compliance & ops / month", u: "USD", step: 500 },
    { k: [null, "saving"], l: "Share of fixed cost avoided", pct: 1, step: 5 },
    { k: [null, "implementation"], l: "One-off implementation", u: "USD", step: 1000 }
  ];
  var PCT_KEYS = {}; Mdl.PCT_FIELDS.forEach(function (k) { PCT_KEYS[k] = 1; });

  function inputCell(k, f) {
    if (k === null) return "<td aria-hidden='true'></td>";
    var v = state.inputs[k];
    if (f.bool) return "<td><input type='checkbox' data-k='" + k + "' " + (v ? "checked" : "") + " aria-label='" + esc(f.l) + "'></td>";
    var shown = PCT_KEYS[k] ? +(v * 100).toFixed(4) : v;
    return "<td><input type='number' inputmode='decimal' data-k='" + k + "' value='" + esc(state.invalid[k] != null ? state.invalid[k] : shown) + "' step='" + (f.step || "any") + "'" +
      (state.invalid[k] != null ? " aria-invalid='true'" : "") + " aria-label='" + esc(f.l) + (Array.isArray(f.k) ? (k === f.k[0] ? ", status quo" : ", infrastructure") : "") + "'>" +
      "<span class='u'>" + (PCT_KEYS[k] ? "%" : esc(f.u || "")) + "</span></td>";
  }

  function renderInputs() {
    var html = "<table class='cb-in'><thead><tr><th scope='col'>Assumption</th><th scope='col'>A · status quo</th><th scope='col'>B · infrastructure</th></tr></thead><tbody>";
    FIELDS.forEach(function (f) {
      if (f.g) { html += "<tr class='grp'><th colspan='3' scope='colgroup'>" + f.g + "</th></tr>"; return; }
      var note = "";
      if (f.k === "vat") note = vatNote();
      if (Array.isArray(f.k) && f.k[0] === "whtA") note = whtNote();
      html += "<tr><th scope='row'>" + esc(f.l) + (note ? "<span class='src'>" + note + "</span>" : "") + "</th>";
      if (Array.isArray(f.k)) html += inputCell(f.k[0], f) + inputCell(f.k[1], f);
      else html += "<td colspan='2'>" + inputCell(f.k, f).replace(/^<td>|<\/td>$/g, "") + " <span class='u'>both</span></td>";
      html += "</tr>";
    });
    $("cb-inputs").innerHTML = html + "</tbody></table>";
  }
  function vatNote() {
    var reg = REG[state.selected], p = SCEN.filter(function (s) { return s.id === state.preset; })[0];
    if (p.inputs.vat === 0) return "0: B2B sales, customer self-accounts";
    if (p.physical) return "Preset value; goods: import VAT and duties not modelled";
    if (reg && reg.vat_status === "primary" && reg.vat_rate != null) return esc(short(byIso(state.selected).name)) + ": " + fmtPct(reg.vat_rate, 0) + " on digital services, official source" + (reg.vat_note ? " (effective)" : "");
    return "Preset value; " + esc(short(byIso(state.selected).name)) + " rate not verified here";
  }
  function whtNote() {
    var p = SCEN.filter(function (s) { return s.id === state.preset; })[0];
    if (!p.linkWithholding) return "";
    var m = byIso(state.selected);
    return "A and B = OECD rate for " + esc(short(m.name)) + ", " + homeName(state.home) + " seller; treaty rate only if the seller qualifies";
  }

  function applyMarketToInputs() {
    var p = SCEN.filter(function (s) { return s.id === state.preset; })[0];
    var reg = REG[state.selected], m = byIso(state.selected);
    if (p.inputs.vat > 0 && !p.physical) {
      state.inputs.vat = (reg && reg.vat_status === "primary" && reg.vat_rate != null) ? reg.vat_rate : p.inputs.vat;
      delete state.invalid.vat;
    }
    if (p.linkWithholding) {
      state.inputs.whtA = state.inputs.whtB = m["wht_applicable_" + state.home] / 100;
      delete state.invalid.whtA; delete state.invalid.whtB;
    }
  }

  $("cb-inputs").addEventListener("input", function (e) {
    var el = e.target, k = el.getAttribute("data-k"); if (!k) return;
    if (el.type === "checkbox") { state.inputs[k] = el.checked; }
    else {
      var raw = el.value.trim(), v = Number(raw);
      if (raw === "" || !isFinite(v)) { state.invalid[k] = raw; el.setAttribute("aria-invalid", "true"); renderSim(); return; }
      delete state.invalid[k];
      state.inputs[k] = PCT_KEYS[k] ? v / 100 : v;
      var chk = Mdl.validate(state.inputs).errors.some(function (er) { return er.indexOf(k + " ") === 0; });
      el.setAttribute("aria-invalid", chk ? "true" : "false");
    }
    renderSim(); renderNext();
  });

  function renderPresets() {
    var sel = $("cb-preset");
    sel.innerHTML = SCEN.map(function (s) { return "<option value='" + s.id + "'>" + esc(s.label) + "</option>"; }).join("");
    sel.value = state.preset;
    sel.addEventListener("change", function () {
      state.preset = sel.value;
      state.inputs = clone(SCEN.filter(function (s) { return s.id === state.preset; })[0].inputs);
      state.invalid = {};
      applyMarketToInputs(); renderInputs(); renderSim(); renderNext();
    });
  }

  function renderSim() {
    var p = SCEN.filter(function (s) { return s.id === state.preset; })[0];
    $("cb-preset-note").textContent = p.note;
    var bad = Object.keys(state.invalid);
    var r = bad.length ? { ok: false, errors: bad.map(function (k) { return k + " must be a number"; }) } : Mdl.compute(state.inputs);
    state.result = r;
    if (!r.ok) {
      $("cb-out").innerHTML = "<div class='cb-errors' role='alert'><b>Not calculated.</b> " + esc(r.errors.join("; ")) + ".</div>";
      $("cb-bridge").innerHTML = "";
      return;
    }
    var x = r.inputs, be = r.breakEven, beHtml, feeHtml, pbHtml;
    if (be.status === "infeasible") beHtml = "<dd class='cb-negv'>Infeasible<small>each extra order loses money in B</small></dd>";
    else if (be.status === "unreachable") beHtml = "<dd class='cb-negv'>Not reachable<small>needs over 100% approval</small></dd>";
    else if (be.uplift <= 0) beHtml = "<dd class='cb-pos'>None needed<small>B pays at A's approval rate (" + fmtPct(x.apprA, 0) + ")</small></dd>";
    else beHtml = "<dd>" + fmtPp(be.uplift) + "<small>needs ≥ " + fmtPct(be.approval) + " vs " + fmtPct(x.apprA, 0) + " today</small></dd>";
    if (r.maxFee == null) feeHtml = "<dd>—</dd>";
    else if (r.maxFee <= 0) feeHtml = "<dd class='cb-negv'>None<small>B loses money even at a 0% fee</small></dd>";
    else feeHtml = "<dd" + (r.maxFee < x.fee ? " class='cb-negv'" : "") + ">" + fmtPct(r.maxFee) + "<small>of gross vs " + fmtPct(x.fee) + " assumed; " + (r.maxFee12 != null && r.maxFee12 > 0 ? fmtPct(r.maxFee12) : "none") + " if set-up is repaid in 12 mo</small></dd>";
    pbHtml = r.paybackMonths == null ? "<dd class='cb-negv'>Not reached<small>B never recovers the " + fmtUsd(x.implementation) + " set-up</small></dd>"
      : "<dd>" + (r.paybackMonths < 1 ? "<1" : r.paybackMonths.toFixed(1)) + " mo<small>on " + fmtUsd(x.implementation) + " one-off set-up</small></dd>";
    var cls = r.delta >= 0 ? "cb-pos" : "cb-negv";
    $("cb-out").innerHTML =
      "<div class='cb-hero'><dt>Incremental contribution, B − A</dt><dd class='" + cls + "'>" + fmtUsd(r.delta, true) + "<small>per month; " + fmtUsd(r.annual, true) + " a year, " + fmtUsd(r.yearOneNet, true) + " in year one after set-up</small></dd></div>" +
      "<div><dt>Break-even approval uplift</dt>" + beHtml + "</div>" +
      "<div><dt>Highest fee that still pays</dt>" + feeHtml + "</div>" +
      "<div><dt>Set-up payback</dt>" + pbHtml + "</div>";
    renderBridge(r);
  }

  function renderBridge(r) {
    var host = $("cb-bridge");
    var items = r.bridge.slice(), total = { key: "total", label: "Change in contribution", value: r.delta, total: true };
    items.push(total);
    var W = Math.max(280, host.clientWidth || 460), rowH = 16, top = 4, labelW = W < 420 ? 128 : 168, valW = W < 420 ? 54 : 62;
    var H = top + items.length * rowH + 4;
    var lo = Math.min(0, Math.min.apply(null, items.map(function (i) { return i.value; })));
    var hi = Math.max(0, Math.max.apply(null, items.map(function (i) { return i.value; })));
    if (hi - lo < 1) { hi += 1; }
    var x0 = labelW + valW * (lo < 0 ? 1 : 0.15), x1 = W - valW;
    function sx(v) { return x0 + (v - lo) / (hi - lo) * (x1 - x0); }
    var zx = sx(0);
    var out = "<svg viewBox='0 0 " + W + " " + H + "' role='img' aria-label='Change in monthly contribution from A to B by driver'>";
    out += "<line class='zero' x1='" + zx + "' x2='" + zx + "' y1='" + (top - 2) + "' y2='" + (H - 2) + "'/>";
    items.forEach(function (it, i) {
      var y = top + i * rowH, bh = 9, by = y + (rowH - bh) / 2;
      var a = sx(Math.min(0, it.value)), b = sx(Math.max(0, it.value)), w = Math.max(0, b - a);
      var cls = it.total ? "bar-tot" : (it.value >= 0 ? "bar-pos" : "bar-neg");
      if (it.total) out += "<line class='grid' x1='0' x2='" + W + "' y1='" + (y - 0.5) + "' y2='" + (y - 0.5) + "'/>";
      out += "<text class='lbl" + (it.total ? " tot" : "") + "' x='0' y='" + (y + 11.5) + "'>" + esc(it.label) + "</text>";
      if (w >= 0.5) {
        // rounded data-end, square at the zero baseline
        var rr = Math.min(3, w / 2), path;
        if (it.value >= 0) path = "M" + a + "," + by + "H" + (b - rr) + "Q" + b + "," + by + " " + b + "," + (by + rr) + "V" + (by + bh - rr) + "Q" + b + "," + (by + bh) + " " + (b - rr) + "," + (by + bh) + "H" + a + "Z";
        else path = "M" + b + "," + by + "H" + (a + rr) + "Q" + a + "," + by + " " + a + "," + (by + rr) + "V" + (by + bh - rr) + "Q" + a + "," + (by + bh) + " " + (a + rr) + "," + (by + bh) + "H" + b + "Z";
        out += "<path class='" + cls + "' d='" + path + "'/>";
      }
      var vx = it.value >= 0 ? b + 4 : a - 4, anchor = it.value >= 0 ? "start" : "end";
      out += "<text class='val" + (it.total ? " tot" : "") + "' x='" + vx + "' y='" + (y + 11.5) + "' text-anchor='" + anchor + "'>" + fmtUsd(it.value, true) + "</text>";
      out += "<rect class='hit' x='0' y='" + y + "' width='" + W + "' height='" + rowH + "' data-tip='<b>" + esc(it.label) + "</b>: " + esc(fmtUsd(it.value, true)) + " per month<br>" + esc(bridgeHint(it.key, r)) + "'/>";
    });
    host.innerHTML = out + "</svg>";
  }
  function bridgeHint(k, r) {
    var A = r.A, B = r.B;
    return {
      volume: "Orders " + Math.round(A.orders).toLocaleString("en-US") + " → " + Math.round(B.orders).toLocaleString("en-US") + ", valued at A's contribution per order (" + fmtUsd(A.unit.total) + ").",
      withholding: "B's orders × change in withholding per order.",
      chargebacks: "B's orders × change in chargeback losses and fees per order.",
      processing: "B's orders × change in processing cost per order.",
      fx: "B's orders × change in FX cost per order.",
      fee: "B's orders × service fee per order (" + fmtUsd(r.inputs.aov * r.inputs.fee) + ").",
      fixed: "Fixed compliance and operations: " + fmtUsd(A.fixed) + " → " + fmtUsd(B.fixed) + " per month.",
      total: "Sum of the rows above. Contribution A " + fmtUsd(A.contribution) + " → B " + fmtUsd(B.contribution) + "."
    }[k];
  }

  // ---------- next action ----------
  function renderNext() {
    var h = state.home, m = byIso(state.selected), robust = robustSet(h), r = state.result;
    var isRobust = robust.some(function (x) { return x.iso3 === m.iso3; });
    var econ = "";
    if (r && r.ok) {
      var be = r.breakEven;
      if (be.status === "infeasible") econ = "For this merchant profile no approval uplift can make B pay: fix unit economics before infrastructure.";
      else if (be.status === "unreachable") econ = "For this merchant profile B cannot pay at a " + fmtPct(r.inputs.fee) + " fee whatever the approval rate; the fee would need to fall below " + (r.maxFee > 0 ? fmtPct(r.maxFee) : "zero") + ".";
      else if (be.uplift <= 0) econ = "In the current scenario B pays even with no approval uplift, so the decision rests on the cost assumptions: confirm processing, FX and fixed-cost savings first.";
      else econ = "In the current scenario B pays only if approval rises by at least <strong>" + fmtPp(be.uplift).replace("+", "") + "</strong> at a " + fmtPct(r.inputs.fee) + " fee: that is the number to test.";
    }
    var lead;
    if (isRobust) {
      lead = "Investigate <strong>" + esc(short(m.name)) + "</strong>: pull 90 days of payment decline codes from 3–5 merchants already selling there, split cross-border vs locally acquired, to measure the approval gap no public dataset reports.";
    } else {
      lead = "<strong>" + esc(short(m.name)) + "</strong> is not on the robust shortlist (top " + N_SHORT + " in " + Math.round(m.by_home[h].mc_top_share * 100) + "% of weightings). Start with <strong>" + esc(short(robust[0].name)) + "</strong> or another robust market, and measure the cross-border vs local approval gap from merchant decline data first.";
    }
    var p = SCEN.filter(function (s) { return s.id === state.preset; })[0];
    if (isRobust && !p.linkWithholding && m.by_home[h].mc_top_share_b2c < ROBUST) {
      lead += " Caution for this consumer profile: without B2B withholding, " + esc(short(m.name)) + " makes the top " + N_SHORT + " in only " + Math.round(m.by_home[h].mc_top_share_b2c * 100) + "% of weightings.";
    }
    $("cb-next").innerHTML = lead + " " + econ;
  }

  // ---------- method dialog ----------
  function renderMethod() {
    var h = state.home, rows = state.rows;
    var sp = META.spearman_by_home[h];
    var corr = "<div class='table-wrap'><table><caption>Spearman rank correlation between scored variables (" + META.homes[h] + " seller)</caption><thead><tr><th></th>" +
      DIMS.map(function (d) { return "<th class='num'>" + DIM_LABEL[d] + "</th>"; }).join("") + "</tr></thead><tbody>" +
      DIMS.map(function (a) { return "<tr><th>" + DIM_LABEL[a] + "</th>" + DIMS.map(function (b) { return "<td class='num'>" + sp[a][b].toFixed(2) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";

    var schemes = Object.keys(META.schemes);
    var top = rows.slice(0, 14);
    var schemeT = "<div class='table-wrap'><table><caption>Rank under each predefined weighting (" + META.homes[h] + " seller). Robustness = share of 10,000 random weightings in the top " + N_SHORT + ".</caption><thead><tr><th>Market</th>" +
      schemes.map(function (s) { return "<th class='num'>" + esc(s.replace(/ \(.*\)/, "")) + "</th>"; }).join("") + "<th class='num'>Robustness</th></tr></thead><tbody>" +
      top.map(function (r) {
        var m = r.market;
        return "<tr><th>" + esc(short(m.name)) + "</th>" + schemes.map(function (s) {
          var rk = R.rank(MARKETS, META.schemes[s], h).filter(function (x) { return x.market.iso3 === m.iso3; })[0].rank;
          return "<td class='num'>" + rk + "</td>";
        }).join("") + "<td class='num'>" + Math.round(m.by_home[h].mc_top_share * 100) + "%</td></tr>";
      }).join("") + "</tbody></table></div>";

    var vars = "<div class='table-wrap'><table><caption>Variable register (retrieved " + D.variables.retrieval_date + ")</caption><thead><tr><th>Variable</th><th>Source &amp; definition</th><th>Unit · period</th><th>Missing data · limitations</th></tr></thead><tbody>" +
      D.variables.variables.map(function (v) {
        return "<tr><th>" + esc(v.label) + "<br><span class='muted' style='font-weight:400'>" + esc(v.role) + "</span></th><td><a href='" + esc(v.doc) + "' target='_blank' rel='noopener'>" + esc(v.source) + "</a><br>" + esc(v.definition) + " <span class='muted'>Denominator: " + esc(v.denominator) + ". " + esc(v.transform) + "</span></td><td>" + esc(v.unit) + "<br><span class='muted'>" + esc(v.period) + "</span></td><td>" + esc(v.missing) + "<br><span class='muted'>" + esc(v.limits) + "</span></td></tr>";
      }).join("") + "</tbody></table></div>";

    var excl = D.build_log.filter(function (l) { return /excluded/.test(l.action); });
    var exclT = "<ul>" + excl.map(function (l) { return "<li><b>" + esc(l.name || l.iso3) + "</b>: " + esc(l.action.replace("excluded from universe: ", "")) + (l.variable && l.variable !== "*" ? " (" + esc(l.variable) + ")" : "") + "</li>"; }).join("") + "</ul>";

    $("cb-method-body").innerHTML =
      "<h3>1. The decision</h3><p>The question is not which countries are attractive in general, but <b>where cross-border friction is large enough, relative to the prize, that infrastructure removing it creates value for merchants</b>, and under what merchant economics that value survives a service fee. The screen produces an investigation shortlist; the simulator shows the conditions. Neither is a market-entry recommendation.</p><p>Three lenses are kept apart. <b>Merchant demand</b> (the prize) and <b>merchant friction</b> (payments, withholding, digital-trade rules) are scored: together they say where infrastructure could add value for merchants. <b>Provider feasibility</b> (licensing or a local entity, acquiring access, payout rails, FX and capital controls, sanctions) is not scored: a high rank says where to look, not where a provider can launch. High regulatory friction cuts both ways: it is value for merchants and cost for the provider.</p>" +
      "<h3>2. Universe</h3><p>" + esc(META.universe_rule) + " That gives " + META.n_markets + " markets; the seller's home market is dropped from its own ranking. No value is imputed: a market missing any scored variable is excluded.</p>" + exclT +
      "<h3>3. Dimensions and why each is there</h3><ul>" +
      DIMS.map(function (d) { return "<li><b>" + DIM_LABEL[d] + "</b>: " + esc(DIM_HINT[d]) + "</li>"; }).join("") +
      "</ul><p>Each variable is converted to a percentile rank across the markets shown (0 = lowest, 1 = highest), so no single extreme value, such as China's population, dominates, and units do not need to be comparable. The score is the weighted sum × 100. Percentile ranks are ordinal: a 10-point score gap is not a 10% difference in value.</p><p>Double-counting check: the friction measures are positively correlated with each other and negatively with the prize (table below). No pair exceeds |0.7|, so they are kept separate, but payment and regulatory friction overlap (about 0.6); together they carry 35% of the default weight, not 50%.</p>" + corr +
      "<h3>4. Weights and robustness</h3><p>Default: 50% prize, 50% friction (payment 20%, withholding 15%, regulation 15%). A friction-only ranking would favour small, hard markets with nothing to win; a prize-only ranking ignores what infrastructure changes. Six predefined schemes and the sliders let you test any view. Robustness re-ranks under 10,000 weightings drawn uniformly from the simplex (seed " + "20261208" + "), keeping draws with at least 20% on the prize, and reports how often each market lands in the top " + N_SHORT + ". A market is called robust at ≥ 50%. Withholding concerns only sales to businesses, so the same draws are repeated without it for a consumer-only seller; both shares are shown.</p>" + schemeT +
      "<h3>5. Merchant economics model</h3><p>All commercial inputs are hypothetical and labelled as such. They are not any provider's prices, volumes or promised outcomes.</p><div class='formula'>" +
      "orders        = sessions × conversion × approval\n" +
      "gross         = orders × order value (VAT-inclusive, what the customer pays)\n" +
      "revenue       = gross ÷ (1 + VAT)                      VAT is owed in A and B alike: never counted as income\n" +
      "product       = revenue × (1 − refund) × margin       refunds reverse revenue and variable cost\n" +
      "withholding   = revenue × (1 − refund) × rate\n" +
      "chargebacks   = revenue × cb rate + orders × cb rate × fee per dispute   (zero in B if the provider bears them)\n" +
      "processing    = gross × % + orders × per-payment fee                    (zero in B if the fee includes it)\n" +
      "fx            = gross × FX %;   service fee (B only) = gross × fee %\n" +
      "fixed         A = fixed cost;   B = fixed cost × (1 − share avoided)    one input, so a saving cannot be counted twice\n" +
      "contribution  = product − withholding − chargebacks − processing − fx − fee − fixed\n\n" +
      "Break-even approval  = (contribution A + fixed B) ÷ (sessions × conversion B × contribution per order B)\n" +
      "Highest viable fee   = (contribution B at 0% fee − contribution A) ÷ gross B\n" +
      "Payback (months)     = implementation ÷ (contribution B − contribution A), only when positive</div>" +
      "<p>The bridge splits B − A into: extra orders valued at A's contribution per order, then each per-order cost change applied to B's orders, then the fixed-cost saving. The parts sum exactly to the total (tested). Break-even uplift holds every other B input fixed; when B's contribution per order is zero or negative, no approval rate helps and the result is reported as infeasible.</p>" +
      "<h3>6. Variable register</h3>" + vars +
      "<h3>7. What this cannot tell you</h3><ul>" +
      "<li>No public source reports cross-border versus domestic card approval rates by country. That gap is the single most important input to the merchant case and must come from merchant or PSP data.</li>" +
      "<li>Findex vintages differ (2021 for high-income economies, 2024 for most others), which favours later-surveyed markets where online buying has grown. Re-scored on the 2021 wave for every market (Mexico and Viet Nam have none and drop out), seven of the eight markets robust for a US seller stay robust; Indonesia falls to 49%. Default scores correlate at 0.99 with the published ones (<code>pipeline/vintage_check.py</code>).</li>" +
      "<li>The opportunity proxy is reachable spending power, not cross-border e-commerce turnover. Eurostat's share of buyers using non-EU sellers is shown for EU markets only; it is a share of people, not a market size.</li>" +
      "<li>Withholding is modelled on royalties for B2B sales only; Brazil's wider import-of-services tax stack is not captured, so Brazil's friction is understated. Whether software is a royalty, a technical service or business profit depends on the product and the country. Treaty rates apply only if the seller qualifies (tax residence certificate, beneficial ownership, limitation-on-benefits tests) and files the forms; otherwise the statutory rate applies. Withholding is treated as a full cost, although it may be creditable against home-country tax. A merchant-of-record does not remove withholding by itself, so the B2B preset applies the same rate in A and B.</li>" +
      "<li>VAT rates in the conditions register are for electronically supplied services. Physical goods face import VAT, customs duties and low-value thresholds that are not modelled.</li>" +
      "<li>China ranks highly on these proxies, but licensing and data-localisation rules may decide feasibility; they are not measured here.</li>" +
      "<li>The conditions register is checked against official pages where marked; everything else is flagged as secondary or not researched. Not tax or legal advice.</li></ul>" +
      "<h3>8. Reproducibility</h3><p>Raw API responses are stored with SHA-256 hashes; <code>pipeline/build.py</code> rebuilds every number offline, and <code>tests/</code> checks the financial model against hand calculations, accounting identities and an independent Python implementation. Download the <a href='data/markets.csv'>market dataset (CSV)</a>, <a href='data/sensitivity.json'>sensitivity results</a> or <a href='data/build_log.json'>build log</a>; read <a href='docs/METHODOLOGY.md'>METHODOLOGY.md</a>, <a href='docs/SOURCES.md'>SOURCES.md</a> and <a href='docs/QA_REPORT.md'>QA_REPORT.md</a>.</p>" +
      "<h3>9. Independence</h3><p>An independent portfolio project. Not affiliated with, commissioned or endorsed by any payments, tax or merchant-of-record provider. No provider data, prices or customer information are used.</p>";
  }
  var dlg = $("cb-method");
  $("cb-open-method").addEventListener("click", function () { renderMethod(); dlg.showModal(); });
  $("cb-close-method").addEventListener("click", function () { dlg.close(); });
  dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });

  // ---------- home toggle ----------
  document.querySelectorAll("[data-home]").forEach(function (b) {
    b.addEventListener("click", function () {
      state.home = b.getAttribute("data-home");
      document.querySelectorAll("[data-home]").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
      update();
    });
  });

  function update() {
    renderFinding(); renderRanking(); applyMarketToInputs();
    renderProfile(); renderInputs(); renderSim(); renderNext();
  }

  var rt;
  window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { if (state.result && state.result.ok) renderBridge(state.result); }, 120); });

  renderWeights(); renderPresets(); update();
  window.CB_APP = { state: state };   // exposed for QA scripts only
})();
