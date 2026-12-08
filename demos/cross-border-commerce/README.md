# Cross-Border Commerce Intelligence

Which international markets should a merchant, and the infrastructure provider serving it, investigate first? And when does merchant-of-record or modular cross-border infrastructure create real economic value for that merchant?

An interactive one-screen dashboard on public World Bank and OECD data, with a reproducible pipeline, a tested merchant economics model and a documented method.

- **Dashboard:** [`index.html`](index.html) (static; open it in a browser, no build step or server needed)
- **Case study:** [`projects/cross-border-commerce.html`](../../projects/cross-border-commerce.html)
- **Method:** [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) · **Sources:** [`docs/SOURCES.md`](docs/SOURCES.md) · **QA:** [`docs/QA_REPORT.md`](docs/QA_REPORT.md)

> Independent portfolio project. Not affiliated with, commissioned or endorsed by any payments, tax or merchant-of-record provider. Market data are public; every commercial input in the simulator is hypothetical. The output is a shortlist for investigation, not an entry recommendation, and nothing here is tax or legal advice.

## Key finding

Market size and cross-border friction run in opposite directions: across 43 markets, the rank correlation between the consumer prize and payment friction is **−0.56**. Ranking by size points to markets where infrastructure adds least.

For a US-based seller, eight markets make the top eight in most of 10,000 random weightings: India (98%), China (90%), Saudi Arabia (82%), Poland (70%), Türkiye (67%), Brazil (65%), Argentina (64%) and Indonesia (61%). Of the five largest prizes, only China is on the list. For a consumer-only seller, who faces no withholding, the list is India, China, Poland, Indonesia, Türkiye and France. The ranking is stable when every market is re-scored on the same survey year (Spearman 0.99). A high rank marks a market to investigate: provider feasibility (licensing, payouts, FX controls) is not scored.

Whether infrastructure pays is a merchant-level question. In the hypothetical presets it ranges from +$11.9k a month (a subscription app needing a 1.4-point approval uplift) and +$25.3k (B2B software needing 2.9 points) to losses for card-mature and thin-margin merchants and infeasible for low-price, low-margin items. The one number no public dataset supplies, the cross-border approval gap, is the proposed next investigation.

## Run it

```bash
python3 -m pip install -r requirements.txt   # pandas, pytest
python3 pipeline/fetch.py                     # optional: re-download sources (network)
python3 pipeline/build.py                     # raw snapshot -> data/*.csv, *.json, data.js
python3 pipeline/vintage_check.py             # consistent-vintage sensitivity -> data/vintage_check.json
python3 pipeline/make_docs.py                 # registers -> docs/SOURCES.md
python3 -m pytest tests -q                    # 40 tests (parity and UI tests need Google Chrome)
python3 tests/qa_live_check.py > docs/qa_live_check.txt   # optional: live API and link check (network)
tests/render.sh out.png 1440 900 light 2      # screenshot with headless Chrome
```

`build.py` works offline from the committed snapshot in `pipeline/raw/`, whose hashes are checked by the tests.

## Structure

```
index.html, css/, js/        dashboard (plain HTML/CSS/JS, no dependencies)
  js/model.js                merchant economics model (browser)
  js/ranking.js              percentile scoring and ranking (browser)
  js/app.js                  interface
data/                        clean outputs: markets.csv/json, sensitivity.json, eu_crossborder.csv,
                             vintage_check.json, build_log.json, data.js (bundle the dashboard loads)
pipeline/
  fetch.py                   downloads 13 public API responses -> raw/ (+ manifest with SHA-256)
  build.py                   universe, joins, derived variables, scoring, 10,000-draw robustness test
  model.py                   independent Python reference implementation of the merchant model
  vintage_check.py           re-scores on a single Findex wave
  make_docs.py               renders docs/SOURCES.md from the curated registers
  curated/                   variables.json (variable register), register.json (market conditions),
                             scenarios.json (hypothetical merchant presets)
tests/                       data, model, Python/JS parity and UI tests; live check; render script
docs/                        methodology, source register, QA report, live-check output
```

## Data

World Bank WDI (population, age structure, household consumption, internet use), World Bank Global Findex (online buying, credit and debit cards, cash on delivery), OECD Digital STRI, OECD withholding-tax tables (statutory and treaty), and Eurostat cross-border online purchases (context only). Retrieved 8 December 2026. Every variable's URL, period, definition, denominator, unit, transformation, missing-data rule and limitation is in [`docs/SOURCES.md`](docs/SOURCES.md). Missing values are never imputed.

## Limitations

Public data cannot measure approval rates; provider feasibility is not scored; Findex mixes 2021 and 2024 waves; credit-card ownership is a proxy for payment friction; withholding covers royalties only and assumes treaty eligibility where a treaty rate is used; register VAT rates cover digital services only; China is not researched in the condition register. See [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md#6-what-the-method-cannot-do).

Built by Yernur Galym, with AI-assisted coding (Claude) under the author's direction and review.
