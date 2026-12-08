"""QA script (needs network; not part of the offline test suite).

1. Re-queries a sample of values from the live World Bank and OECD APIs and compares
   them with the stored snapshot that the dashboard is built from.
2. Requests every external link the dashboard and docs cite and reports its HTTP status.

Usage:  python3 tests/qa_live_check.py > docs/qa_live_check.txt
"""
import io
import json
import pathlib
import re
import urllib.request

import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[1]
UA = {"User-Agent": "Mozilla/5.0 (QA link check)"}
# full-precision values (markets.csv rounds to 6 significant digits for readability)
M = pd.DataFrame(json.loads((ROOT / "data" / "markets.json").read_text())["markets"]).set_index("iso3")


def get(url, timeout=60):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()


def wb(ind, iso, src):
    _, b = get(f"https://api.worldbank.org/v2/country/{iso}/indicator/{ind}?format=json&per_page=100&source={src}")
    return {int(x["date"]): x["value"] for x in json.loads(b)[1] if x["value"] is not None}


print("== Live re-query vs snapshot ==")
checks = [("fin26b", "online_buyers_pct", 28), ("fin10", "credit_card_pct", 28)]
ok = bad = 0
for iso in ["IND", "BRA", "SAU", "IDN", "POL", "TUR", "ARG", "DEU", "GBR", "JPN"]:
    for ind, col, src in checks:
        live = wb(ind, iso, src)
        yr = int(M.loc[iso, col + "_year"])
        same = abs(live.get(yr, float("nan")) - M.loc[iso, col]) < 1e-9
        ok += same; bad += (not same)
        print(f"{'OK ' if same else 'DIFF'} {iso} {ind} {yr}: snapshot {M.loc[iso, col]:.3f} live {live.get(yr)}")
    hf = wb("NE.CON.PRVT.CD", iso, 2)
    yr = int(M.loc[iso, "hfce_usd_year"])
    same = abs(hf.get(yr, 0) - M.loc[iso, "hfce_usd"]) / M.loc[iso, "hfce_usd"] < 1e-9
    ok += same; bad += (not same)
    print(f"{'OK ' if same else 'DIFF'} {iso} HFCE {yr}: snapshot {M.loc[iso, 'hfce_usd']:.4g} live {hf.get(yr)}")

_, b = get("https://sdmx.oecd.org/public/rest/data/OECD.TAD.TPD,DSD_STRI@DF_STRI_DIGITAL,1.0/all?startPeriod=2025&dimensionAtObservation=AllDimensions&format=csvfilewithlabels", timeout=120)
d = pd.read_csv(io.BytesIO(b))
d = d[(d["MEASURE"] == "STRI") & d["REF_AREA"].isin(["IND", "BRA", "SAU", "IDN", "POL", "TUR", "ARG", "CHN"])]
for _, r in d.iterrows():
    same = abs(r["OBS_VALUE"] - M.loc[r["REF_AREA"], "dstri"]) < 1e-9
    ok += same; bad += (not same)
    print(f"{'OK ' if same else 'DIFF'} {r['REF_AREA']} DSTRI {r['TIME_PERIOD']}: snapshot {M.loc[r['REF_AREA'], 'dstri']} live {r['OBS_VALUE']}")
print(f"-- {ok} match, {bad} differ")

print("\n== External links ==")
urls = set()
for f in ["pipeline/curated/variables.json", "pipeline/curated/register.json"]:
    urls |= set(re.findall(r'https?://[^"\s]+', (ROOT / f).read_text()))
page = ROOT.parents[1] / "projects" / "cross-border-commerce.html"
if page.exists():
    urls |= {u for u in re.findall(r'href="(https?://[^"]+)"', page.read_text())}
for u in sorted(urls):
    u_check = u
    try:
        st, body = get(u_check, timeout=45)
        print(f"{st}  {u}")
    except Exception as e:
        print(f"ERR  {u}  ({str(e)[:80]})")
