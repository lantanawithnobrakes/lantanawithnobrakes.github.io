/* Merchant economics model: status quo cross-border set-up (A) versus a hypothetical
   merchant-of-record or modular infrastructure arrangement (B).

   Pure functions, no DOM. Mirrored independently in pipeline/model.py; the test suite
   checks both implementations against hand-worked cases and against each other.

   Conventions (see docs/METHODOLOGY.md, section 4):
   - aov is the price the customer pays, VAT-inclusive. VAT is a pass-through owed in
     both scenarios, so revenue is always measured VAT-exclusive: rev = aov / (1 + vat).
   - Card processing, FX and the service fee are charged on the amount actually
     collected (VAT-inclusive gross), because that is what flows through the PSP.
   - Refunds reverse revenue and its variable cost (margin is lost, fees are not returned).
   - Chargebacks reverse revenue but not the cost of delivery, and add a dispute fee.
   - Withholding / non-recoverable cross-border tax applies to retained revenue (after refunds).
   - Fixed compliance and operations cost: B = A x (1 - saving). One input, so the saving
     cannot be counted twice.
*/
(function (root) {
  "use strict";

  var PCT_FIELDS = ["vat", "margin", "refund", "convA", "convB", "apprA", "apprB", "procA", "procB",
    "fxA", "fxB", "fee", "cbA", "cbB", "whtA", "whtB", "saving"];

  var DEFAULTS = {
    attempts: 40000,     // checkout sessions reaching the payment step, per month
    aov: 24,             // USD, VAT-inclusive price paid by the customer
    vat: 0.15,           // VAT/GST rate owed on the sale (both scenarios)
    margin: 0.80,        // gross contribution margin on VAT-exclusive revenue
    refund: 0.03,        // share of orders refunded
    convA: 0.60, convB: 0.62,   // checkout sessions -> payment submitted
    apprA: 0.80, apprB: 0.86,   // payment submitted -> approved
    procA: 0.039, procB: 0.029, // processing, % of gross
    procFixA: 0.30, procFixB: 0.25, // processing, USD per successful payment
    fxA: 0.02, fxB: 0.01,       // FX conversion cost, % of gross
    fee: 0.04,                  // hypothetical service fee, % of gross (B only)
    feeIncludesProcessing: false,
    cbA: 0.006, cbB: 0.006,     // chargeback rate, share of orders
    cbFee: 15,                  // USD per chargeback
    providerAbsorbsChargebacks: false,
    whtA: 0, whtB: 0,           // withholding / non-recoverable cross-border tax, % of revenue
    fixedA: 6000,               // USD per month: filings, advisers, local entity upkeep, reconciliation
    saving: 0.6,                // share of fixedA no longer needed under B
    implementation: 15000       // one-off USD to integrate and migrate
  };

  function num(x) { return typeof x === "number" && isFinite(x); }

  /* Validate and normalise. Returns {inputs, errors}. Never silently invents values:
     an invalid field is reported and the result is not computed. */
  function validate(raw) {
    var x = {}, errors = [];
    Object.keys(DEFAULTS).forEach(function (k) { x[k] = raw && raw[k] !== undefined ? raw[k] : DEFAULTS[k]; });
    Object.keys(DEFAULTS).forEach(function (k) {
      if (typeof DEFAULTS[k] === "boolean") { x[k] = !!x[k]; return; }
      if (!num(x[k])) errors.push(k + " must be a number");
    });
    if (errors.length) return { inputs: x, errors: errors };
    PCT_FIELDS.forEach(function (k) {
      if (x[k] < 0 || x[k] > 1) errors.push(k + " must be between 0% and 100%");
    });
    ["attempts", "procFixA", "procFixB", "cbFee", "fixedA", "implementation"].forEach(function (k) {
      if (x[k] < 0) errors.push(k + " cannot be negative");
    });
    if (x.aov <= 0) errors.push("aov must be greater than zero");
    if (x.refund + Math.max(x.cbA, x.cbB) > 1) errors.push("refund + chargeback rate cannot exceed 100%");
    return { inputs: x, errors: errors };
  }

  /* Per-order contribution components for one scenario. */
  function unit(x, s) {
    var B = s === "B";
    var rev = x.aov / (1 + x.vat);
    var cb = B ? (x.providerAbsorbsChargebacks ? 0 : x.cbB) : x.cbA;
    var p = B ? (x.feeIncludesProcessing ? 0 : x.procB) : x.procA;
    var pf = B ? (x.feeIncludesProcessing ? 0 : x.procFixB) : x.procFixA;
    var fx = B ? x.fxB : x.fxA;
    var w = B ? x.whtB : x.whtA;
    var c = {
      product: rev * (1 - x.refund) * x.margin,
      withholding: -rev * (1 - x.refund) * w,
      chargebacks: -(rev * cb + cb * x.cbFee),
      processing: -(x.aov * p + pf),
      fx: -x.aov * fx,
      fee: B ? -x.aov * x.fee : 0
    };
    c.total = c.product + c.withholding + c.chargebacks + c.processing + c.fx + c.fee;
    c.revenue = rev;
    return c;
  }

  function scenario(x, s) {
    var B = s === "B";
    var orders = x.attempts * (B ? x.convB : x.convA) * (B ? x.apprB : x.apprA);
    var u = unit(x, s);
    var fixed = B ? x.fixedA * (1 - x.saving) : x.fixedA;
    var gross = orders * x.aov;
    var revenue = orders * u.revenue;                 // VAT-exclusive, before refunds
    var netRevenue = revenue * (1 - x.refund);         // after refunds
    var vatCollected = gross - revenue;                // owed to the tax authority in both scenarios
    return {
      orders: orders, gross: gross, revenue: revenue, netRevenue: netRevenue, vat: vatCollected,
      unit: u, fixed: fixed,
      contribution: orders * u.total - fixed
    };
  }

  function compute(raw) {
    var v = validate(raw);
    if (v.errors.length) return { ok: false, errors: v.errors, inputs: v.inputs };
    var x = v.inputs;
    var A = scenario(x, "A"), B = scenario(x, "B");
    var delta = B.contribution - A.contribution;

    // Bridge: volume at A's unit economics, then B's unit-economics changes on B's orders,
    // then the fixed-cost saving. Sums exactly to delta (tested).
    var parts = ["withholding", "chargebacks", "processing", "fx", "fee"];
    var bridge = [{ key: "volume", label: "More completed orders", value: (B.orders - A.orders) * A.unit.total }];
    var labels = { withholding: "Withholding / tax leakage", chargebacks: "Chargebacks", processing: "Payment processing",
      fx: "FX conversion", fee: "Service fee" };
    parts.forEach(function (k) {
      bridge.push({ key: k, label: labels[k], value: B.orders * (B.unit[k] - A.unit[k]) });
    });
    bridge.push({ key: "fixed", label: "Fixed compliance & ops", value: A.fixed - B.fixed });

    // Break-even approval rate in B (holding every other B input): contribution is linear in apprB.
    var perPointOrders = x.attempts * x.convB;            // orders per unit of approval rate
    var breakEvenAppr = null, breakEvenUplift = null, breakEvenStatus;
    if (B.unit.total <= 0 || perPointOrders === 0) {
      breakEvenStatus = "infeasible";                     // each extra order loses money or there are no sessions
    } else {
      breakEvenAppr = (A.contribution + B.fixed) / (perPointOrders * B.unit.total);
      breakEvenUplift = breakEvenAppr - x.apprA;
      breakEvenStatus = breakEvenAppr > 1 ? "unreachable" : (breakEvenAppr <= 0 ? "always" : "ok");
    }

    // Maximum service fee (share of gross) at which B still matches A, before and after
    // recovering the implementation cost within 12 months.
    var maxFee = null, maxFee12 = null;
    if (B.gross > 0) {
      var cbNoFee = B.contribution + B.gross * x.fee;      // B's contribution with a zero fee
      maxFee = (cbNoFee - A.contribution) / B.gross;
      maxFee12 = (cbNoFee - A.contribution - x.implementation / 12) / B.gross;
    }

    var payback = null;
    if (delta > 0) payback = x.implementation / delta;   // months

    return {
      ok: true, inputs: x, A: A, B: B,
      delta: delta, annual: delta * 12, yearOneNet: delta * 12 - x.implementation,
      bridge: bridge,
      breakEven: { approval: breakEvenAppr, uplift: breakEvenUplift, status: breakEvenStatus },
      maxFee: maxFee, maxFee12: maxFee12, paybackMonths: payback
    };
  }

  var api = { DEFAULTS: DEFAULTS, PCT_FIELDS: PCT_FIELDS, validate: validate, unit: unit, scenario: scenario, compute: compute };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.CBModel = api;
})(typeof window !== "undefined" ? window : this);
