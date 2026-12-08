"""Step 2 of the pipeline: transform the raw snapshot into the dashboard dataset.

Reads only pipeline/raw/ (produced by fetch.py) and writes:
  data/markets.csv        one row per market, every variable with its observation year
  data/markets.json       the same rows plus metadata, consumed by the dashboard
  data/sensitivity.json   ranking robustness under alternative and random weights
  data/eu_crossborder.csv Eurostat seller-origin context for EU markets (not scored)
  data/build_log.json     every exclusion, missing value and fallback, for audit

Rules that matter (all documented in docs/METHODOLOGY.md):
  * No value is ever imputed. A market lacking a scored variable is excluded and logged.
  * Findex codes "question not asked" as 0 (e.g. credit-card ownership for high-income
    economies in the 2024 wave). Exact zeros are therefore treated as missing, and the
    latest earlier wave is used, with its year recorded.
  * The universe is rule-based, not hand-picked (see UNIVERSE_* constants).

Usage:  python3 pipeline/build.py
"""
from __future__ import annotations

import csv
import gzip
import io
import json
import math
import pathlib
import random

import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
RAW = HERE / "raw"
OUT = HERE.parent / "data"

# ---- Universe rule -------------------------------------------------------------
UNIVERSE_MIN_HFCE_USD = 150e9        # household final consumption, latest year 2023-2025
UNIVERSE_HFCE_MIN_YEAR = 2023
FINDEX_MIN_YEAR = 2021               # older waves are too stale for a 2026 screen
# Judgement-based exclusion, stated openly: card schemes suspended operations and broad
# financial sanctions apply, so a cross-border commerce provider could not serve it.
EXCLUDED = {"RUS": "Visa and Mastercard suspended operations in March 2022; extensive EU/UK/US financial sanctions."}

# ---- Scoring defaults (the dashboard lets the user change them) ----------------
DIMENSIONS = ["opportunity", "payment_friction", "tax_leakage", "regulatory_friction"]
DEFAULT_WEIGHTS = {"opportunity": 0.50, "payment_friction": 0.20, "tax_leakage": 0.15, "regulatory_friction": 0.15}
SCHEMES = {
    "Default (50% prize / 50% friction)": DEFAULT_WEIGHTS,
    "Equal weights": {k: 0.25 for k in DIMENSIONS},
    "Prize-led (70% opportunity)": {"opportunity": 0.70, "payment_friction": 0.10, "tax_leakage": 0.10, "regulatory_friction": 0.10},
    "Friction-led (30% opportunity)": {"opportunity": 0.30, "payment_friction": 0.30, "tax_leakage": 0.20, "regulatory_friction": 0.20},
    "B2C merchant (no withholding)": {"opportunity": 0.50, "payment_friction": 0.30, "tax_leakage": 0.00, "regulatory_friction": 0.20},
    "B2B software (withholding-led)": {"opportunity": 0.45, "payment_friction": 0.10, "tax_leakage": 0.30, "regulatory_friction": 0.15},
}
SHORTLIST_N = 8
HOMES = {"USA": "United States", "GBR": "United Kingdom"}
HOME_DEFAULT = "USA"
MC_DRAWS = 10000
MC_SEED = 20261208


def read_raw(name: str) -> bytes:
    p = RAW / name
    if p.exists():
        return p.read_bytes()
    return gzip.decompress((RAW / (name + ".gz")).read_bytes())


def wb_series(name: str) -> pd.DataFrame:
    d = json.loads(read_raw(name))
    rows = []
    for x in d[1]:
        iso3 = x.get("countryiso3code") or x["country"]["id"]   # Findex leaves iso3 blank
        rows.append((iso3, int(x["date"]), x["value"]))
    return pd.DataFrame(rows, columns=["iso3", "year", "value"])


def latest(df: pd.DataFrame, min_year: int, zero_is_missing: bool, log: list, var: str) -> pd.DataFrame:
    """Latest valid observation per country at or after min_year."""
    df = df[df["value"].notna()].copy()
    if zero_is_missing:
        zeros = df[df["value"] == 0]
        for r in zeros.itertuples():
            log.append({"iso3": r.iso3, "variable": var, "year": r.year,
                        "action": "exact zero treated as 'not asked' -> missing"})
        df = df[df["value"] != 0]
    df = df[df["year"] >= min_year]
    df = df.sort_values("year").groupby("iso3").last()
    return df.rename(columns={"value": var, "year": var + "_year"})


def oecd_latest(name: str, measure_filter: dict, var: str) -> pd.DataFrame:
    d = pd.read_csv(io.BytesIO(read_raw(name)))
    for k, v in measure_filter.items():
        d = d[d[k] == v]
    d = d[d["OBS_VALUE"].notna()].sort_values("TIME_PERIOD").groupby("REF_AREA").last()
    return d[["OBS_VALUE", "TIME_PERIOD"]].rename(columns={"OBS_VALUE": var, "TIME_PERIOD": var + "_year"})


def treaty_royalties(home: str) -> pd.DataFrame:
    """Treaty royalty WHT rate applied by each source country to a payee resident in `home`.
    Latest observation year, and within it the most recent treaty."""
    d = pd.read_csv(io.BytesIO(read_raw("oecd_wht_treaty_gbr_usa.csv")))
    d = d[(d["COUNTERPART_AREA"] == home) & (d["MEASURE"] == "WHT_ROY") & d["OBS_VALUE"].notna()]
    d = d.sort_values(["TIME_PERIOD", "TREATY_DATE"]).groupby("REF_AREA").last()
    return d[["OBS_VALUE", "TREATY_DATE", "TIME_PERIOD"]].rename(columns={
        "OBS_VALUE": f"wht_treaty_{home}", "TREATY_DATE": f"wht_treaty_{home}_signed", "TIME_PERIOD": f"wht_treaty_{home}_year"})


def pct_rank(s: pd.Series) -> pd.Series:
    """Percentile rank in [0, 1]; ties share the average rank. Higher value -> higher rank."""
    r = s.rank(method="average")
    return (r - 1) / (len(s) - 1)


def score(pr: pd.DataFrame, w: dict) -> pd.Series:
    tot = sum(w.values())
    return sum(pr[k] * (w[k] / tot) for k in DIMENSIONS) * 100


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    log: list = []

    # Country metadata: drop aggregates (regions, income groups)
    meta_raw = json.loads(read_raw("wb_countries.json"))[1]
    meta = pd.DataFrame([{
        "iso3": x["id"], "iso2": x["iso2Code"], "name": x["name"],
        "region": x["region"]["value"], "income": x["incomeLevel"]["value"],
    } for x in meta_raw if x["region"]["value"] != "Aggregates"]).set_index("iso3")

    # World Bank WDI
    pop = latest(wb_series("wb_wdi_SP.POP.TOTL.json"), 2023, False, log, "population")
    p0014 = latest(wb_series("wb_wdi_SP.POP.0014.TO.ZS.json"), 2023, False, log, "pop_0_14_pct")
    hfce = latest(wb_series("wb_wdi_NE.CON.PRVT.CD.json"), UNIVERSE_HFCE_MIN_YEAR, False, log, "hfce_usd")
    net = latest(wb_series("wb_wdi_IT.NET.USER.ZS.json"), 2021, False, log, "internet_users_pct")
    # Global Findex
    online = latest(wb_series("wb_findex_fin26b.json"), FINDEX_MIN_YEAR, True, log, "online_buyers_pct")
    credit = latest(wb_series("wb_findex_fin10.json"), FINDEX_MIN_YEAR, True, log, "credit_card_pct")
    debit = latest(wb_series("wb_findex_fin2.t.d.json"), FINDEX_MIN_YEAR, True, log, "debit_card_pct")
    cod = latest(wb_series("wb_findex_fin27b.s.json"), FINDEX_MIN_YEAR, True, log, "cod_share_of_online_buyers_pct")
    # OECD
    dstri = oecd_latest("oecd_dstri.csv", {"MEASURE": "STRI"}, "dstri")
    dstri_pay = oecd_latest("oecd_dstri.csv", {"MEASURE": "CLAS1_8"}, "dstri_payment")
    dstri_etx = oecd_latest("oecd_dstri.csv", {"MEASURE": "CLAS1_7"}, "dstri_etransactions")
    roy = oecd_latest("oecd_wht_standard.csv", {"MEASURE": "WHT_ROY"}, "wht_royalties_pct")
    tec = oecd_latest("oecd_wht_standard.csv", {"MEASURE": "WHT_TEC"}, "wht_technical_fees_pct")

    treaties = [treaty_royalties(h) for h in HOMES]
    df = meta.join([pop, p0014, hfce, net, online, credit, debit, cod, dstri, dstri_pay, dstri_etx, roy, tec] + treaties, how="left")

    # ---- Universe -------------------------------------------------------------
    df = df[df["hfce_usd"] >= UNIVERSE_MIN_HFCE_USD].copy()
    for iso3, why in EXCLUDED.items():
        if iso3 in df.index:
            log.append({"iso3": iso3, "variable": "*", "action": "excluded by judgement: " + why})
            df = df.drop(iso3)
    required = ["population", "pop_0_14_pct", "hfce_usd", "online_buyers_pct", "credit_card_pct", "dstri", "wht_royalties_pct", "wht_technical_fees_pct"]
    for iso3, row in df.iterrows():
        miss = [c for c in required if pd.isna(row[c])]
        if miss:
            log.append({"iso3": iso3, "name": row["name"], "variable": ",".join(miss),
                        "action": "excluded from universe: required variable unavailable (no imputation)"})
    df = df.dropna(subset=required)

    # ---- Derived variables ------------------------------------------------------
    df["adults_15plus"] = df["population"] * (1 - df["pop_0_14_pct"] / 100)
    df["online_buyers_m"] = df["adults_15plus"] * df["online_buyers_pct"] / 100 / 1e6
    df["hfce_per_capita_usd"] = df["hfce_usd"] / df["population"]
    # Opportunity proxy: online-buying adults x household consumption per head.
    # A relative index of reachable consumer spending power, NOT e-commerce turnover.
    df["opportunity_usd_bn"] = df["online_buyers_m"] * 1e6 * df["hfce_per_capita_usd"] / 1e9
    df["no_credit_card_pct"] = 100 - df["credit_card_pct"]
    # Withholding a business customer in the market must deduct when paying a UK- or
    # US-resident seller for software (characterised here as royalties): the treaty rate
    # where the OECD records a treaty with the seller's home country, else the statutory rate.
    for h in HOMES:
        t = df[f"wht_treaty_{h}"]
        df[f"wht_applicable_{h}"] = t.where(t.notna(), df["wht_royalties_pct"])
        df[f"wht_basis_{h}"] = ["treaty (signed %d)" % int(sg) if pd.notna(tv) else "statutory (no treaty in OECD data)"
                                for tv, sg in zip(t, df[f"wht_treaty_{h}_signed"])]

    scored = {
        "opportunity": "opportunity_usd_bn",
        "payment_friction": "no_credit_card_pct",
        "tax_leakage": "wht_applicable_{home}",
        "regulatory_friction": "dstri",
    }
    results = {h: rank_for_home(df, h, scored) for h in HOMES}
    res = results[HOME_DEFAULT]
    for c in ["score", "rank", "mc_top_share", "mc_rank_p10", "mc_rank_p50", "mc_rank_p90"] + ["pr_" + k for k in DIMENSIONS]:
        df[c] = res["table"][c]
    scheme_ranks = res["scheme_ranks"]
    spearman = res["spearman"]
    df = df.sort_values(["score"], ascending=False, na_position="last")

    # ---- Eurostat context (EU only, not scored) ----------------------------------
    es = json.loads(read_raw("eurostat_isoc_ec_ibos.json"))
    eu_rows = eurostat_rows(es)
    with open(OUT / "eu_crossborder.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(eu_rows[0].keys()))
        w.writeheader()
        w.writerows(eu_rows)
    eu_by_iso2 = {}
    for r in eu_rows:
        if r["year"] == 2023 and r["unit"] == "PC_IND":
            eu_by_iso2.setdefault(r["geo"], {})[r["indicator"]] = r["value"]

    # ---- Outputs ----------------------------------------------------------------
    cols = ["iso2", "name", "region", "income", "rank", "score",
            "population", "population_year", "pop_0_14_pct", "adults_15plus",
            "hfce_usd", "hfce_usd_year", "hfce_per_capita_usd",
            "online_buyers_pct", "online_buyers_pct_year", "online_buyers_m",
            "opportunity_usd_bn",
            "credit_card_pct", "credit_card_pct_year", "no_credit_card_pct",
            "debit_card_pct", "debit_card_pct_year",
            "cod_share_of_online_buyers_pct", "cod_share_of_online_buyers_pct_year",
            "internet_users_pct", "internet_users_pct_year",
            "dstri", "dstri_year", "dstri_payment", "dstri_etransactions",
            "wht_royalties_pct", "wht_technical_fees_pct", "wht_royalties_pct_year",
            "wht_treaty_USA", "wht_applicable_USA", "wht_basis_USA",
            "wht_treaty_GBR", "wht_applicable_GBR", "wht_basis_GBR",
            "pr_opportunity", "pr_payment_friction", "pr_tax_leakage", "pr_regulatory_friction",
            "mc_top_share", "mc_rank_p10", "mc_rank_p50", "mc_rank_p90"]
    out = df[cols].copy()
    out.index.name = "iso3"
    out.to_csv(OUT / "markets.csv", float_format="%.6g")

    markets = []
    for iso3, r in out.iterrows():
        rec = {"iso3": iso3}
        for c in cols:
            v = r[c]
            if isinstance(v, float) and math.isnan(v):
                v = None
            elif hasattr(v, "item"):
                v = v.item()
            rec[c] = v
        rec["scheme_ranks"] = {nm: (int(scheme_ranks[nm][iso3]) if iso3 in scheme_ranks[nm].index else None) for nm in SCHEMES}
        rec["by_home"] = {h: ({c: (results[h]["table"].at[iso3, c].item() if hasattr(results[h]["table"].at[iso3, c], "item") else results[h]["table"].at[iso3, c])
                               for c in ["rank", "score", "mc_top_share", "mc_rank_p10", "mc_rank_p50", "mc_rank_p90",
                                         "mc_top_share_b2c", "mc_rank_p10_b2c", "mc_rank_p90_b2c"]}
                              if iso3 in results[h]["table"].index else None) for h in HOMES}
        rec["eu_crossborder"] = eu_by_iso2.get(r["iso2"] if r["iso2"] != "GR" else "EL")
        markets.append(rec)

    manifest = json.loads((RAW / "manifest.json").read_text())
    payload = {
        "meta": {
            "retrieved_utc": manifest["retrieved_utc"],
            "universe_rule": f"Economies with household final consumption >= USD {UNIVERSE_MIN_HFCE_USD/1e9:.0f}bn "
                             f"(latest year {UNIVERSE_HFCE_MIN_YEAR}-2025) and complete data for every scored variable; "
                             "Russia excluded by judgement (see build log).",
            "n_markets": len(markets),
            "dimensions": scored,
            "default_weights": DEFAULT_WEIGHTS,
            "schemes": SCHEMES,
            "shortlist_n": SHORTLIST_N,
            "homes": HOMES,
            "home_default": HOME_DEFAULT,
            "spearman_by_home": {h: results[h]["spearman"].to_dict() for h in HOMES},
            "mc_draws": MC_DRAWS,
            "mc_constraint": "opportunity weight >= 0.20",
            "mc_b2c": "consumer-only seller: same draws without the withholding dimension (consumers do not withhold)",
            "spearman": spearman.to_dict(),
        },
        "markets": markets,
    }
    (OUT / "markets.json").write_text(json.dumps(payload, indent=1))
    # Browser bundle: one script so the dashboard also works from file:// and offline.
    curated = HERE / "curated"
    bundle = {
        "markets": payload,
        "scenarios": json.loads((curated / "scenarios.json").read_text()),
        "register": json.loads((curated / "register.json").read_text()),
        "variables": json.loads((curated / "variables.json").read_text()),
        "build_log": log,
    }
    (OUT / "data.js").write_text("/* Generated by pipeline/build.py. Do not edit by hand. */\nwindow.CB_DATA = "
                                 + json.dumps(bundle, separators=(",", ":")) + ";\n")
    (OUT / "build_log.json").write_text(json.dumps(log, indent=1))
    (OUT / "sensitivity.json").write_text(json.dumps({
        "schemes_by_home": {h: {nm: {i: int(v) for i, v in results[h]["scheme_ranks"][nm].sort_values().items()} for nm in SCHEMES} for h in HOMES},
        "spearman": spearman.to_dict(),
    }, indent=1))

    print(f"markets: {len(markets)}   log entries: {len(log)}")
    print(spearman)
    show = out[["name", "rank", "score", "online_buyers_m", "opportunity_usd_bn", "no_credit_card_pct",
                "wht_applicable_USA", "wht_basis_USA", "dstri", "mc_top_share", "mc_rank_p10", "mc_rank_p90",
                "online_buyers_pct_year", "credit_card_pct_year"]]
    with pd.option_context("display.width", 220, "display.max_rows", 80):
        print(show.round(2))


def rank_for_home(df: pd.DataFrame, home: str, scored: dict) -> dict:
    """Rank all markets except the merchant's home market (selling there is domestic)."""
    sub = df.drop(index=home, errors="ignore")
    cols = {k: v.format(home=home) for k, v in scored.items()}
    pr = pd.DataFrame({k: pct_rank(sub[v]) for k, v in cols.items()})
    raw_scored = sub[[cols[k] for k in DIMENSIONS]].copy()
    raw_scored.columns = DIMENSIONS
    spearman = raw_scored.corr(method="spearman").round(3)
    table = pd.DataFrame(index=sub.index)
    for k in DIMENSIONS:
        table["pr_" + k] = pr[k]
    table["score"] = score(pr, DEFAULT_WEIGHTS)
    table["rank"] = table["score"].round(9).rank(ascending=False, method="min").astype(int)
    scheme_ranks = {nm: score(pr, w).round(9).rank(ascending=False, method="min").astype(int) for nm, w in SCHEMES.items()}

    # Monte Carlo: weights drawn uniformly from the simplex (Dirichlet(1,...,1)), keeping
    # only draws with opportunity weight >= 0.2 so that pure-friction rankings (which would
    # favour small, hard markets with no prize) are not counted. Run twice with the same
    # seed: over all four dimensions (mixed B2B/B2C seller) and without withholding
    # (consumer-only seller: consumers do not withhold tax).
    def monte_carlo(dims):
        rng = random.Random(MC_SEED)
        hits = {i: 0 for i in sub.index}
        samples = {i: [] for i in sub.index}
        accepted = 0
        while accepted < MC_DRAWS:
            g = [rng.gammavariate(1.0, 1.0) for _ in dims]
            t = sum(g)
            w = {k: 0.0 for k in DIMENSIONS}
            w.update({k: g[j] / t for j, k in enumerate(dims)})
            if w["opportunity"] < 0.2:
                continue
            accepted += 1
            rk = score(pr, w).round(9).rank(ascending=False, method="min")
            for i in sub.index:
                samples[i].append(int(rk[i]))
                if rk[i] <= SHORTLIST_N:
                    hits[i] += 1
        return hits, samples

    def q(v, p):
        v = sorted(v)
        return v[min(len(v) - 1, max(0, int(math.floor(p * (len(v) - 1)))))]
    hits, samples = monte_carlo(DIMENSIONS)
    table["mc_top_share"] = pd.Series({i: hits[i] / MC_DRAWS for i in sub.index})
    for p in (10, 50, 90):
        table[f"mc_rank_p{p}"] = pd.Series({i: q(samples[i], p / 100) for i in sub.index})
    hits_b2c, samples_b2c = monte_carlo([k for k in DIMENSIONS if k != "tax_leakage"])
    table["mc_top_share_b2c"] = pd.Series({i: hits_b2c[i] / MC_DRAWS for i in sub.index})
    table["mc_rank_p10_b2c"] = pd.Series({i: q(samples_b2c[i], 0.10) for i in sub.index})
    table["mc_rank_p90_b2c"] = pd.Series({i: q(samples_b2c[i], 0.90) for i in sub.index})
    return {"table": table, "scheme_ranks": scheme_ranks, "spearman": spearman}


def eurostat_rows(es: dict) -> list:
    dims = es["id"]
    sizes = es["size"]
    idx = {d: {v: k for k, v in es["dimension"][d]["category"]["index"].items()} for d in dims}
    rows = []
    for flat, val in es["value"].items():
        n = int(flat)
        coord = {}
        for d, s in zip(reversed(dims), reversed(sizes)):
            coord[d] = idx[d][n % s]
            n //= s
        rows.append({"geo": coord["geo"], "year": int(coord["time"]), "indicator": coord["indic_is"],
                     "unit": coord["unit"], "value": val})
    rows.sort(key=lambda r: (r["geo"], r["indicator"], r["unit"], r["year"]))
    return rows


if __name__ == "__main__":
    main()
