"""Data pipeline tests: snapshot integrity, universe rule, joins, units, no imputation."""
import gzip
import hashlib
import json
import pathlib

import pandas as pd
import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "pipeline" / "raw"
DATA = ROOT / "data"
M = pd.read_csv(DATA / "markets.csv", index_col="iso3")
PAYLOAD = json.loads((DATA / "markets.json").read_text())


def test_raw_snapshot_hashes_match_manifest():
    man = json.loads((RAW / "manifest.json").read_text())
    assert len(man["files"]) == 13
    for f in man["files"]:
        body = gzip.decompress((RAW / (f["file"] + ".gz")).read_bytes())
        assert hashlib.sha256(body).hexdigest() == f["sha256_uncompressed"], f["file"]
        assert len(body) == f["bytes"]


def test_universe_rule_and_size():
    assert len(M) == PAYLOAD["meta"]["n_markets"] == 44
    assert (M["hfce_usd"] >= 150e9).all()
    assert (M["hfce_usd_year"] >= 2023).all()
    assert "RUS" not in M.index                     # judgement exclusion, logged
    log = json.loads((DATA / "build_log.json").read_text())
    excluded = {r["iso3"] for r in log if "excluded" in r["action"]}
    assert {"RUS", "ARE", "HKG"} <= excluded         # UAE and Hong Kong lack the DSTRI


def test_no_missing_scored_variables_and_no_imputation():
    scored = ["opportunity_usd_bn", "no_credit_card_pct", "wht_applicable_USA", "wht_applicable_GBR", "dstri"]
    assert M[scored].notna().all().all()
    # Findex 'not asked' zeros must never appear as data
    assert (M["credit_card_pct"] > 0).all()
    assert (M["online_buyers_pct"] > 0).all()


def test_findex_zero_rule_falls_back_to_2021():
    log = json.loads((DATA / "build_log.json").read_text())
    zeros_2024 = {r["iso3"] for r in log if r["variable"] == "credit_card_pct" and r.get("year") == 2024}
    assert len(zeros_2024) == 42          # economies not asked the question in the 2024 wave
    # every market whose 2024 value was a 'not asked' zero uses the 2021 wave instead
    for iso in zeros_2024 & set(M.index):
        assert M.loc[iso, "credit_card_pct_year"] == 2021, iso
    # high-income economies that did get the full 2024 questionnaire keep their 2024 value
    assert M.loc["SAU", "credit_card_pct_year"] == 2024 and M.loc["POL", "credit_card_pct_year"] == 2024


def test_derived_variables_recompute():
    adults = M["population"] * (1 - M["pop_0_14_pct"] / 100)
    assert adults.values == pytest.approx(M["adults_15plus"].values, rel=1e-5)
    buyers = adults * M["online_buyers_pct"] / 100 / 1e6
    assert buyers.values == pytest.approx(M["online_buyers_m"].values, rel=1e-5)
    opp = buyers * 1e6 * M["hfce_usd"] / M["population"] / 1e9
    assert opp.values == pytest.approx(M["opportunity_usd_bn"].values, rel=1e-5)
    assert (M["no_credit_card_pct"] + M["credit_card_pct"]).values == pytest.approx(100)


def test_units_and_ranges():
    for c in ["online_buyers_pct", "credit_card_pct", "debit_card_pct", "internet_users_pct"]:
        v = M[c].dropna()
        assert ((v > 0) & (v <= 100)).all(), c
    assert ((M["dstri"] >= 0) & (M["dstri"] <= 1)).all()
    assert ((M["wht_applicable_USA"] >= 0) & (M["wht_applicable_USA"] <= 50)).all()
    # percentile ranks
    for c in ["pr_opportunity", "pr_payment_friction", "pr_tax_leakage", "pr_regulatory_friction"]:
        v = M[c].dropna()
        assert v.min() >= 0 and v.max() == 1      # ties at the bottom share an average rank > 0


def test_withholding_join_treaty_else_statutory():
    for home in ("USA", "GBR"):
        t = M[f"wht_treaty_{home}"]
        app = M[f"wht_applicable_{home}"]
        assert (app[t.notna()] == t[t.notna()]).all()
        assert (app[t.isna()] == M["wht_royalties_pct"][t.isna()]).all()
    # known points in the OECD data (verified against the OECD Data Explorer)
    assert M.loc["ARG", "wht_royalties_pct"] == 31.5
    assert M.loc["ARG", "wht_applicable_USA"] == 31.5          # no US-Argentina treaty recorded
    assert M.loc["GBR", "wht_applicable_USA"] == 0             # US-UK treaty: 0% on royalties
    assert M.loc["IND", "wht_applicable_USA"] == 15


def test_home_market_is_not_ranked_against_itself():
    usa = [m for m in PAYLOAD["markets"] if m["iso3"] == "USA"][0]
    gbr = [m for m in PAYLOAD["markets"] if m["iso3"] == "GBR"][0]
    assert usa["by_home"]["USA"] is None and gbr["by_home"]["GBR"] is None
    assert usa["by_home"]["GBR"] is not None


def test_ranks_follow_scores():
    s = M.dropna(subset=["score"]).sort_values("score", ascending=False)
    assert s["rank"].is_monotonic_increasing


def test_robust_shortlist_is_stable_finding():
    """The headline relies on these numbers; fail loudly if a data refresh changes them."""
    share = {m["iso3"]: m["by_home"]["USA"]["mc_top_share"] for m in PAYLOAD["markets"] if m["by_home"]["USA"]}
    robust = sorted([k for k, v in share.items() if v >= 0.5])
    assert robust == sorted(["IND", "CHN", "SAU", "POL", "TUR", "BRA", "ARG", "IDN"])
    rest = max(v for k, v in share.items() if k not in robust)
    assert rest < 0.3


def test_eurostat_context_is_eu_only_and_2023():
    eu = pd.read_csv(DATA / "eu_crossborder.csv")
    assert eu["year"].max() == 2023
    assert "US" not in set(eu["geo"])


def test_vintage_check_is_current_and_imputes_nothing():
    """The consistent-vintage (2021) check must describe the published build and
    drop, not fill, markets without a 2021 value."""
    v = json.loads((DATA / "vintage_check.json").read_text())
    assert v["wave"] == 2021
    for home, r in v["by_home"].items():
        pub = sorted(m["iso3"] for m in PAYLOAD["markets"]
                     if m["by_home"].get(home) and m["by_home"][home]["mc_top_share"] >= 0.5)
        assert sorted(r["robust_published"]) == pub, home
        assert not set(v["markets_without_wave"]) & set(r["top_share_2021"]), home
        assert len(r["in_both"]) >= 6 and r["spearman_default_score_vs_published"] > 0.95, home


def test_consumer_only_robustness_is_reported_and_differs_from_mixed():
    """Withholding is a B2B-only friction. The consumer-only robust set (same draws, no
    withholding) is published next to the mixed one; fail loudly if a rebuild changes it."""
    b2c = sorted(m["iso3"] for m in PAYLOAD["markets"]
                 if m["by_home"]["USA"] and m["by_home"]["USA"]["mc_top_share_b2c"] >= 0.5)
    assert b2c == sorted(["IND", "CHN", "POL", "IDN", "TUR", "FRA"])
    for m in PAYLOAD["markets"]:
        for h, v in m["by_home"].items():
            if v:
                assert 0 <= v["mc_top_share_b2c"] <= 1 and v["mc_rank_p10_b2c"] <= v["mc_rank_p90_b2c"]
