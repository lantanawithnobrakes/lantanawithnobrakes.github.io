"""Consistent-vintage sensitivity check.

The main build uses the latest valid Global Findex wave per economy: 2024 for most,
2021 for high-income economies that were not asked in 2024. That mixes survey years.
This script re-scores the same market universe with the 2021 wave for every market
(online buyers and credit-card ownership), keeping every other input unchanged, and
compares the robust shortlist with the published one.

Run:  python3 pipeline/vintage_check.py      (after pipeline/build.py)
Writes data/vintage_check.json. No value is imputed: a market without a 2021 value
is reported and left out of the 2021 run.
"""
from __future__ import annotations

import json
import pathlib
import sys

import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build  # noqa: E402

WAVE = 2021


def wave_only(name: str, var: str) -> pd.Series:
    d = build.wb_series(name)
    d = d[(d["year"] == WAVE) & d["value"].notna() & (d["value"] != 0)]
    return d.set_index("iso3")["value"].rename(var)


def main() -> None:
    pub = pd.read_csv(build.OUT / "markets.csv").set_index("iso3")
    pub_json = {m["iso3"]: m for m in json.loads((build.OUT / "markets.json").read_text())["markets"]}

    df = pub.copy()
    online = wave_only("wb_findex_fin26b.json", "online_buyers_pct")
    credit = wave_only("wb_findex_fin10.json", "credit_card_pct")
    missing = sorted(set(df.index) - set(online.index) | set(df.index) - set(credit.index))
    df = df.drop(index=missing)
    df["online_buyers_pct"] = online.reindex(df.index)
    df["credit_card_pct"] = credit.reindex(df.index)
    df["online_buyers_m"] = df["adults_15plus"] * df["online_buyers_pct"] / 100 / 1e6
    df["opportunity_usd_bn"] = df["online_buyers_m"] * 1e6 * df["hfce_per_capita_usd"] / 1e9
    df["no_credit_card_pct"] = 100 - df["credit_card_pct"]

    scored = {"opportunity": "opportunity_usd_bn", "payment_friction": "no_credit_card_pct",
              "tax_leakage": "wht_applicable_{home}", "regulatory_friction": "dstri"}
    out = {"wave": WAVE, "markets_without_wave": missing, "by_home": {}}
    for home in build.HOMES:
        t = build.rank_for_home(df, home, scored)["table"]
        robust_2021 = sorted(t.index[t["mc_top_share"] >= 0.5], key=lambda i: -t.loc[i, "mc_top_share"])
        robust_pub = sorted([i for i, m in pub_json.items() if m["by_home"].get(home) and m["by_home"][home]["mc_top_share"] >= 0.5],
                            key=lambda i: -pub_json[i]["by_home"][home]["mc_top_share"])
        sp = t["score"].rank(ascending=False).corr(
            pd.Series({i: pub_json[i]["by_home"][home]["score"] for i in t.index}).rank(ascending=False), method="spearman")
        out["by_home"][home] = {
            "robust_published": robust_pub,
            "robust_2021_wave": robust_2021,
            "in_both": sorted(set(robust_pub) & set(robust_2021)),
            "only_published": sorted(set(robust_pub) - set(robust_2021)),
            "only_2021_wave": sorted(set(robust_2021) - set(robust_pub)),
            "top_share_2021": {i: round(float(t.loc[i, "mc_top_share"]), 3) for i in t.sort_values("mc_top_share", ascending=False).index[:12]},
            "spearman_default_score_vs_published": round(float(sp), 3),
        }
    (build.OUT / "vintage_check.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(json.dumps(out, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
