"""Step 1 of the pipeline: download raw public data and store an untouched snapshot.

Every source is an official, documented API. Each response is saved verbatim in
pipeline/raw/ (gzip-compressed, otherwise untouched) together with a manifest (URL, retrieval timestamp, SHA-256), so
build.py can be re-run offline and any later change in a source is detectable.

Usage:  python3 pipeline/fetch.py
"""
from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import json
import pathlib
import time
import urllib.request

RAW = pathlib.Path(__file__).resolve().parent / "raw"
UA = "cross-border-commerce-pipeline/1.0 (public-data research)"

# World Bank: World Development Indicators (source 2) and Global Findex (source 28)
WB_WDI = {
    "SP.POP.TOTL": "Population, total",
    "SP.POP.0014.TO.ZS": "Population ages 0-14 (% of total population)",
    "NE.CON.PRVT.CD": "Households and NPISHs final consumption expenditure (current US$)",
    "IT.NET.USER.ZS": "Individuals using the Internet (% of population)",
}
WB_FINDEX = {
    "fin26b": "Used a mobile phone or the internet to buy something online (% age 15+)",
    "fin10": "Owns a credit card (% age 15+)",
    "fin2.t.d": "Owns a debit card (% age 15+)",
    "fin27b.s": "Made a cash payment upon delivery for an online purchase (% of internet purchasers, age 15+)",
}

SOURCES = []
for code in WB_WDI:
    SOURCES.append((
        f"wb_wdi_{code}.json",
        f"https://api.worldbank.org/v2/country/all/indicator/{code}?format=json&per_page=20000&date=2015:2025&source=2",
    ))
for code in WB_FINDEX:
    SOURCES.append((
        f"wb_findex_{code}.json",
        f"https://api.worldbank.org/v2/country/all/indicator/{code}?format=json&per_page=20000&source=28",
    ))
SOURCES += [
    # Country metadata (region, income group, aggregate flag)
    ("wb_countries.json", "https://api.worldbank.org/v2/country?format=json&per_page=400"),
    # OECD Digital Services Trade Restrictiveness Index (overall + 5 policy areas)
    ("oecd_dstri.csv",
     "https://sdmx.oecd.org/public/rest/data/OECD.TAD.TPD,DSD_STRI@DF_STRI_DIGITAL,1.0/all"
     "?dimensionAtObservation=AllDimensions&format=csvfilewithlabels"),
    # OECD Corporate Tax Statistics: standard (statutory, non-treaty) withholding tax rates
    ("oecd_wht_standard.csv",
     "https://sdmx.oecd.org/public/rest/data/OECD.CTP.TPS,DSD_WHT@DF_WHT_STANDARD,1.0/all"
     "?dimensionAtObservation=AllDimensions&format=csvfilewithlabels"),
    # OECD Corporate Tax Statistics: treaty withholding rates where the payee is resident
    # in the United Kingdom or the United States (the two merchant home countries offered)
    ("oecd_wht_treaty_gbr_usa.csv",
     "https://sdmx.oecd.org/public/rest/data/OECD.CTP.TPS,DSD_WHT@DF_WHT_TREATY,1.0/.GBR+USA.A.WHT_ROY+WHT_TEC...."
     "?dimensionAtObservation=AllDimensions&format=csvfilewithlabels"),
    # Eurostat: internet purchases by origin of sellers (EU survey, 2020-2023)
    ("eurostat_isoc_ec_ibos.json",
     "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/isoc_ec_ibos"
     "?format=JSON&lang=EN&ind_type=IND_TOTAL&unit=PC_IND&unit=PC_IND_BUY3"
     "&indic_is=I_BPG_WRLD&indic_is=I_BPG_FOR&indic_is=I_BPG_EU&indic_is=I_BPG_DOM"),
]


def get(url: str, attempts: int = 4) -> bytes:
    last = None
    for i in range(attempts):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:  # network hiccups: retry with back-off
            last = e
            time.sleep(2 * (i + 1))
    raise RuntimeError(f"failed after {attempts} attempts: {url}: {last}")


def main() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    manifest = {"retrieved_utc": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "files": []}
    for name, url in SOURCES:
        body = get(url)
        # stored gzip-compressed, byte-for-byte identical once decompressed
        (RAW / (name + ".gz")).write_bytes(gzip.compress(body, mtime=0))
        manifest["files"].append({
            "file": name, "url": url, "bytes": len(body),
            "sha256_uncompressed": hashlib.sha256(body).hexdigest(),
        })
        print(f"ok  {name:38s} {len(body):>9,d} bytes")
    (RAW / "manifest.json").write_text(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
