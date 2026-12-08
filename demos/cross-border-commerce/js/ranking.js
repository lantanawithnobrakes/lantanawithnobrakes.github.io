/* Market prioritisation: weighted percentile ranks. Pure functions, no DOM.
   Mirrors pipeline/build.py (pct_rank, score, rank method="min"); the parity test
   checks the two produce identical scores and ranks. */
(function (root) {
  "use strict";

  var DIMENSIONS = ["opportunity", "payment_friction", "tax_leakage", "regulatory_friction"];

  function field(dim, home) {
    return {
      opportunity: "opportunity_usd_bn",
      payment_friction: "no_credit_card_pct",
      tax_leakage: "wht_applicable_" + home,
      regulatory_friction: "dstri"
    }[dim];
  }

  /* Percentile rank in [0,1]; ties share the average rank (pandas method="average"). */
  function pctRank(values) {
    var n = values.length;
    var idx = values.map(function (v, i) { return i; }).sort(function (a, b) { return values[a] - values[b]; });
    var ranks = new Array(n);
    var i = 0;
    while (i < n) {
      var j = i;
      while (j + 1 < n && values[idx[j + 1]] === values[idx[i]]) j++;
      var avg = (i + j) / 2 + 1;               // 1-based average rank of the tie block
      for (var k = i; k <= j; k++) ranks[idx[k]] = avg;
      i = j + 1;
    }
    return ranks.map(function (r) { return n > 1 ? (r - 1) / (n - 1) : 0; });
  }

  function normalise(w) {
    var t = DIMENSIONS.reduce(function (s, d) { return s + (w[d] || 0); }, 0);
    var out = {};
    DIMENSIONS.forEach(function (d) { out[d] = t > 0 ? (w[d] || 0) / t : 0; });
    return out;
  }

  /* Rank every market except the seller's home market. Returns rows sorted by score,
     each with per-dimension percentile and weighted contribution (points of 100). */
  function rank(markets, weights, home) {
    var pool = markets.filter(function (m) { return m.iso3 !== home; });
    var w = normalise(weights);
    var pr = {};
    DIMENSIONS.forEach(function (d) {
      var f = field(d, home);
      pr[d] = pctRank(pool.map(function (m) { return m[f]; }));
    });
    var rows = pool.map(function (m, i) {
      var parts = {}, score = 0;
      DIMENSIONS.forEach(function (d) {
        parts[d] = { pct: pr[d][i], points: pr[d][i] * w[d] * 100 };
        score += parts[d].points;
      });
      return { market: m, parts: parts, score: score };
    });
    rows.sort(function (a, b) { return b.score - a.score || a.market.name.localeCompare(b.market.name); });
    // rank method "min": tied scores share the best rank (tolerance for float noise)
    rows.forEach(function (r, i) {
      r.rank = (i > 0 && Math.abs(r.score - rows[i - 1].score) < 1e-9) ? rows[i - 1].rank : i + 1;
    });
    return rows;
  }

  var api = { DIMENSIONS: DIMENSIONS, field: field, pctRank: pctRank, normalise: normalise, rank: rank };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CBRanking = api;
})(typeof window !== "undefined" ? window : this);
