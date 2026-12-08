"""Financial model tests: hand-worked numbers, accounting identities, edge cases.

Run from the project folder:  python3 -m pytest tests -q
"""
import json
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
from model import DEFAULTS, compute, contribution  # noqa: E402

APPROX = dict(rel=1e-9, abs=1e-6)


def simple(**kw):
    """A deliberately round case that can be checked by hand."""
    x = dict(attempts=1000, aov=110, vat=0.10, margin=0.5, refund=0.0,
             convA=0.5, convB=0.5, apprA=0.8, apprB=0.9,
             procA=0.03, procB=0.02, procFixA=0.0, procFixB=0.0,
             fxA=0.02, fxB=0.0, fee=0.05, feeIncludesProcessing=False,
             cbA=0.0, cbB=0.0, cbFee=0.0, providerAbsorbsChargebacks=False,
             whtA=0.0, whtB=0.0, fixedA=1000, saving=0.5, implementation=6000)
    x.update(kw)
    return x


def test_hand_worked_case():
    r = compute(simple())
    # A: 1000 x 0.5 x 0.8 = 400 orders; gross 44,000; revenue 40,000 (VAT 10% removed)
    assert r["A"]["orders"] == pytest.approx(400)
    assert r["A"]["gross"] == pytest.approx(44000)
    assert r["A"]["revenue"] == pytest.approx(40000)
    # A contribution: 40,000 x 0.5 = 20,000 - processing 1,320 - FX 880 - fixed 1,000 = 16,800
    assert r["A"]["contribution"] == pytest.approx(16800)
    # B: 450 orders; gross 49,500; revenue 45,000; 22,500 - proc 990 - fee 2,475 - fixed 500 = 18,535
    assert r["B"]["contribution"] == pytest.approx(18535)
    assert r["delta"] == pytest.approx(1735)
    assert r["annual"] == pytest.approx(20820)
    assert r["paybackMonths"] == pytest.approx(6000 / 1735)
    # Per-order contribution in B = 50 - 2.2 - 5.5 = 42.3; break-even approval:
    # (16,800 + 500) / (1000 x 0.5 x 42.3) = 0.817967...
    assert r["breakEvenApproval"] == pytest.approx(17300 / 21150)
    assert r["breakEvenUplift"] == pytest.approx(17300 / 21150 - 0.8)
    # Max fee: B at zero fee = 21,010; (21,010 - 16,800) / 49,500
    assert r["maxFee"] == pytest.approx(4210 / 49500)
    assert r["maxFee12"] == pytest.approx((4210 - 500) / 49500)


def test_break_even_and_max_fee_are_exact_roots():
    base = dict(DEFAULTS)
    r = compute(base)
    assert compute(dict(base, apprB=r["breakEvenApproval"]))["delta"] == pytest.approx(0, abs=1e-6)
    assert compute(dict(base, fee=r["maxFee"]))["delta"] == pytest.approx(0, abs=1e-6)
    # with the 12-month variant, year-one net is zero
    assert compute(dict(base, fee=r["maxFee12"]))["yearOneNet"] == pytest.approx(0, abs=1e-5)


def test_vat_is_never_income():
    """Identical set-ups with no gross-based costs: the result must not depend on VAT."""
    x = simple(procA=0, procB=0, fxA=0, fxB=0, fee=0, apprB=0.8, saving=0)
    for vat in (0.0, 0.05, 0.2, 0.27):
        r = compute(dict(x, vat=vat))
        assert r["delta"] == pytest.approx(0, abs=1e-9)
        assert r["A"]["revenue"] == pytest.approx(r["A"]["gross"] / (1 + vat))


def test_vat_changes_only_gross_based_costs():
    """With gross-based fees, a higher VAT raises the fee base, not the revenue base."""
    lo, hi = compute(simple(vat=0.0)), compute(simple(vat=0.25))
    assert lo["A"]["gross"] == hi["A"]["gross"]
    assert hi["A"]["revenue"] == pytest.approx(lo["A"]["revenue"] / 1.25)


def test_fixed_saving_counted_once():
    r = compute(simple(apprB=0.8, procB=0.03, fxB=0.02, fee=0.0))
    # Only difference between A and B is the fixed-cost saving: 1,000 x 0.5
    assert r["delta"] == pytest.approx(500)


def test_fee_includes_processing_and_provider_chargebacks():
    x = simple(cbA=0.01, cbB=0.01, cbFee=20, refund=0.02)
    on = compute(dict(x, feeIncludesProcessing=True, providerAbsorbsChargebacks=True))
    assert on["B"]["lines"]["processing"] == 0
    assert on["B"]["lines"]["chargebacks"] == 0
    off = compute(x)
    assert off["B"]["lines"]["processing"] < 0 and off["B"]["lines"]["chargebacks"] < 0


def test_refund_and_chargeback_treatment():
    x = simple(refund=0.1, cbA=0.02, cbFee=25)
    a = contribution(dict(DEFAULTS, **x), "A")
    rev = a["revenue"]
    assert a["lines"]["product"] == pytest.approx(rev * 0.9 * 0.5)          # refunds lose margin
    assert a["lines"]["chargebacks"] == pytest.approx(-(rev * 0.02 + 400 * 0.02 * 25))  # full revenue + fee


def test_withholding_on_retained_revenue():
    x = simple(refund=0.05, whtA=0.15, whtB=0.0)
    a = contribution(dict(DEFAULTS, **x), "A")
    assert a["lines"]["withholding"] == pytest.approx(-a["revenue"] * 0.95 * 0.15)


def test_infeasible_when_each_order_loses_money():
    r = compute(simple(margin=0.05, fee=0.1))
    assert r["breakEvenStatus"] == "infeasible"
    assert r["breakEvenApproval"] is None


def test_unreachable_when_fee_too_high():
    r = compute(simple(fee=0.30, apprB=0.8))
    assert r["breakEvenStatus"] == "unreachable"
    assert r["breakEvenApproval"] > 1


def test_no_payback_when_negative():
    r = compute(simple(fee=0.2))
    assert r["delta"] < 0 and r["paybackMonths"] is None


def test_zero_sessions():
    r = compute(simple(attempts=0))
    assert r["delta"] == pytest.approx(500)        # only the fixed saving
    assert r["breakEvenStatus"] == "infeasible"
    assert r["maxFee"] is None


SCEN = json.loads((ROOT / "pipeline" / "curated" / "scenarios.json").read_text())["scenarios"]


@pytest.mark.parametrize("sid,sign,status", [
    ("subscription", 1, "ok"), ("card_mature", -1, "ok"), ("thin_goods", -1, "ok"),
    ("micro", -1, "infeasible"), ("b2b", 1, "ok"),
])
def test_presets_cover_positive_negative_and_infeasible(sid, sign, status):
    s = [x for x in SCEN if x["id"] == sid][0]
    r = compute(s["inputs"])
    assert (r["delta"] > 0) == (sign > 0)
    assert r["breakEvenStatus"] == status


def test_presets_are_labelled_hypothetical():
    note = json.loads((ROOT / "pipeline" / "curated" / "scenarios.json").read_text())["_note"]
    assert "Hypothetical" in note and "None of these values" in note


def test_b2b_preset_does_not_assume_infrastructure_removes_withholding():
    """A merchant-of-record does not by itself remove customer withholding: the B2B preset
    must apply the same rate in A and B (the dashboard links both to the OECD rate), keep
    VAT at zero (business customers self-account) and stay positive on approval alone."""
    s = [x for x in SCEN if x["id"] == "b2b"][0]
    assert s.get("linkWithholding") is True
    assert s["inputs"]["whtA"] == s["inputs"]["whtB"]
    assert s["inputs"]["vat"] == 0
    r = compute(s["inputs"])
    assert r["B"]["lines"]["withholding"] / r["B"]["orders"] == pytest.approx(
        r["A"]["lines"]["withholding"] / r["A"]["orders"])


def test_physical_goods_preset_is_flagged():
    """Register VAT rates cover digital services; goods presets must not pick them up."""
    s = [x for x in SCEN if x["id"] == "thin_goods"][0]
    assert s.get("physical") is True
