"""Independent Python reference implementation of the merchant economics model.

Written separately from js/model.js (aggregate monthly totals rather than per-order
units) so that agreement between the two is meaningful. tests/ checks both against
hand-worked cases, accounting identities and each other.
"""
from __future__ import annotations

DEFAULTS = {
    "attempts": 40000, "aov": 24, "vat": 0.15, "margin": 0.80, "refund": 0.03,
    "convA": 0.60, "convB": 0.62, "apprA": 0.80, "apprB": 0.86,
    "procA": 0.039, "procB": 0.029, "procFixA": 0.30, "procFixB": 0.25,
    "fxA": 0.02, "fxB": 0.01, "fee": 0.04, "feeIncludesProcessing": False,
    "cbA": 0.006, "cbB": 0.006, "cbFee": 15, "providerAbsorbsChargebacks": False,
    "whtA": 0.0, "whtB": 0.0, "fixedA": 6000, "saving": 0.6, "implementation": 15000,
}
PCT = ["vat", "margin", "refund", "convA", "convB", "apprA", "apprB", "procA", "procB",
       "fxA", "fxB", "fee", "cbA", "cbB", "whtA", "whtB", "saving"]


def contribution(x: dict, s: str) -> dict:
    """Monthly totals for scenario s ('A' status quo, 'B' infrastructure)."""
    b = s == "B"
    orders = x["attempts"] * (x["convB"] if b else x["convA"]) * (x["apprB"] if b else x["apprA"])
    gross = orders * x["aov"]                       # cash collected, VAT-inclusive
    revenue = gross / (1 + x["vat"])                # VAT-exclusive
    retained = revenue * (1 - x["refund"])          # after refunds
    cb_rate = (0.0 if x["providerAbsorbsChargebacks"] else x["cbB"]) if b else x["cbA"]
    proc_pct = (0.0 if x["feeIncludesProcessing"] else x["procB"]) if b else x["procA"]
    proc_fix = (0.0 if x["feeIncludesProcessing"] else x["procFixB"]) if b else x["procFixA"]
    lines = {
        "product": retained * x["margin"],
        "withholding": -retained * (x["whtB"] if b else x["whtA"]),
        "chargebacks": -(revenue * cb_rate + orders * cb_rate * x["cbFee"]),
        "processing": -(gross * proc_pct + orders * proc_fix),
        "fx": -gross * (x["fxB"] if b else x["fxA"]),
        "fee": -gross * x["fee"] if b else 0.0,
        "fixed": -(x["fixedA"] * (1 - x["saving"]) if b else x["fixedA"]),
    }
    return {"orders": orders, "gross": gross, "revenue": revenue, "lines": lines,
            "contribution": sum(lines.values())}


def compute(inputs: dict | None = None) -> dict:
    x = dict(DEFAULTS)
    x.update(inputs or {})
    a, b = contribution(x, "A"), contribution(x, "B")
    delta = b["contribution"] - a["contribution"]

    # Break-even approval: solve contribution_B(appr) = contribution_A by bisection-free
    # algebra on two evaluation points (contribution_B is affine in apprB).
    lo, hi = dict(x, apprB=0.0), dict(x, apprB=1.0)
    c0, c1 = contribution(lo, "B")["contribution"], contribution(hi, "B")["contribution"]
    slope = c1 - c0
    if slope <= 0:
        be, status = None, "infeasible"
    else:
        be = (a["contribution"] - c0) / slope
        status = "unreachable" if be > 1 else ("always" if be <= 0 else "ok")

    # Max fee: contribution_B is affine in fee as well.
    f0 = contribution(dict(x, fee=0.0), "B")
    max_fee = (f0["contribution"] - a["contribution"]) / f0["gross"] if f0["gross"] > 0 else None
    max_fee12 = ((f0["contribution"] - a["contribution"] - x["implementation"] / 12) / f0["gross"]
                 if f0["gross"] > 0 else None)

    return {
        "A": a, "B": b, "delta": delta, "annual": 12 * delta,
        "yearOneNet": 12 * delta - x["implementation"],
        "breakEvenApproval": be, "breakEvenUplift": (be - x["apprA"]) if be is not None else None,
        "breakEvenStatus": status, "maxFee": max_fee, "maxFee12": max_fee12,
        "paybackMonths": (x["implementation"] / delta) if delta > 0 else None,
    }
