# QA report

Build of 8 December 2026 (data retrieved 2026-12-08T17:03:29Z). Environment: macOS, Python 3.12.2, pandas 2.2.2, pytest 7.4.4, Google Chrome (headless) for parity, DOM and rendering checks.

## Summary

| Check | Result |
|---|---|
| Automated test suite (`python3 -m pytest tests`) | **40 passed**, 0 failed |
| Raw snapshot integrity (13 files, SHA-256) | all match the manifest |
| Python reference vs browser model, 306 vectors | all agree (relative tolerance 1e-6) |
| Python vs JavaScript ranking, both seller homes, all schemes | identical ranks |
| Live API re-query of 38 published values | **38 match**, 0 differ ([qa_live_check.txt](qa_live_check.txt)) |
| External links in registers, docs and pages | all source and register links resolve (two World Bank pages refuse scripts with 403 and were opened in a browser); GitHub and live-site links resolve only after publishing |
| Consistent-vintage re-score (2021 Findex for all) | Spearman 0.99 (US), 0.995 (UK); 7 of 8 US robust markets retained |
| Rendering | 1440×900 light and dark, 1280×800, 1024 wide, 375 wide: no overflow, no clipped text |
| Browser console | no errors on load or interaction |
| Company names | no provider is named in the dashboard, data or docs |

## 1. Data pipeline (`tests/test_data.py`)

- Snapshot hashes and byte counts match `pipeline/raw/manifest.json`.
- Universe: HFCE ≥ USD 150bn, 44 markets; Russia excluded by judgement and logged; five economies excluded for missing data and logged.
- No scored variable is missing, and no value is imputed: every scored value is traced to a raw observation.
- Findex zero rule: exactly 42 economies have credit-card ownership of exactly 0 in 2024; all fall back to 2021. Saudi Arabia and Poland, which received the full 2024 questionnaire, keep their 2024 values.
- Derived variables (adults, online buyers, prize, no-credit-card share, applicable withholding) recompute from their inputs.
- Units and ranges: shares within 0–100, DSTRI within 0–1, withholding within 0–50%, percentile ranks within 0–1.
- Withholding join: treaty rate where the OECD records one for the home country, else statutory; the basis is recorded per market.
- The seller's home market is never ranked against itself.
- Ranks follow scores, with ties sharing the lower rank.
- The robust shortlist is the published finding (guards against silent changes in a rebuild).
- Eurostat context covers EU members only, for 2023.
- The consistent-vintage output describes the current build and drops, rather than fills, markets without a 2021 value.

## 2. Merchant model (`tests/test_model.py`)

- **Hand-worked case**: A = 16,800, B = 18,535, Δ = 1,735 per month, computed by hand line by line.
- Break-even approval and maximum fee are exact roots: plugging them back gives Δ = 0 (to 1e-6).
- VAT is never income; changing VAT changes only gross-based costs.
- The fixed-cost saving is counted once.
- Toggles: fee includes processing; provider absorbs chargebacks.
- Refund and chargeback treatment; withholding on retained revenue.
- Edge cases: infeasible (each order loses money), unreachable (fee too high), no payback when Δ ≤ 0, zero sessions.
- Presets cover positive, negative and infeasible outcomes, and are labelled hypothetical.

## 3. Parity (`tests/test_parity.py`)

`tests/vectors.js` is generated from the Python reference (306 vectors: the default case, the five presets and 300 seeded random draws, including zero sessions and high withholding) and evaluated by `js/model.js` and `js/ranking.js` in headless Chrome via `tests/parity.html`.

- Every output of the browser model matches Python.
- The bridge steps add up exactly to Δ.
- Invalid inputs are rejected: zero order value, approval above 100%, negative sessions, non-numeric input, refunds plus chargebacks above 100%.
- Browser rankings match the pipeline for both homes and all six schemes.

## 4. Interface (`tests/test_ui.py` and manual checks)

Automated (headless Chrome DOM dump): all 43 ranked markets render; no `NaN`, `undefined` or `Infinity` appears; the finding, profile, simulator and next action are filled.

Manual checks in a browser:

- Selecting Saudi Arabia sets VAT to 15% (primary source); selecting India keeps the preset rate and shows "India rate not verified here".
- The B2B preset links withholding to the OECD rate in both A and B: 15% for a US seller and 8% for a UK seller in Saudi Arabia. VAT is 0 (business customers self-account).
- Saudi Arabia under a consumer preset carries a caution in the next action (top 8 in only 46% of consumer-only weightings).
- The physical-goods preset does not pick up the digital-services VAT rate.
- Switching the seller home to UK removes the UK from the ranking and gives 6 robust markets.
- Prize weight 0 reorders the ranking to pure friction (Pakistan first); robustness figures do not change, as designed.
- Empty and 120% inputs are flagged in place, and outputs are withheld.
- The method dialog renders every variable with no missing fields.
- Without JavaScript, a notice links to the methodology and the CSV.

Layouts: one-screen at ≥ 1200×760; stacked below, with the next action placed directly after the finding on phones. A horizontal-overflow bug on phones (grid column sized to content) was found and fixed; at 375 px the document width now equals the viewport.

## 5. Live checks (`tests/qa_live_check.py`, needs network)

38 values (Findex, HFCE and DSTRI for the shortlist, plus Germany, the UK and Japan) were re-queried from the live APIs and match the snapshot. Link check: every source and register link resolves. Problems found and fixed: a Brazilian government page had moved (URL updated); OECD pages blocked automated requests (replaced with OECD Data Explorer links). Two World Bank indicator pages and LinkedIn refuse scripted requests (403/999) and were confirmed in a browser. Links to the GitHub repository and the live case-study page return 404 until the release is pushed.

## 6. Errors found during development and fixed

| Problem | Fix | Guarded by |
|---|---|---|
| Statutory withholding overstated the burden where treaties apply (France, the US) | Treaty-adjusted rate per seller home | `test_withholding_join_treaty_else_statutory` |
| Findex codes "not asked" as 0 | Exact zeros treated as missing, 2021 wave used, logged | `test_findex_zero_rule_falls_back_to_2021` |
| Python and JavaScript ranked tied scores differently (floating-point noise) | Scores rounded to 9 decimals before ranking | `test_js_ranking_matches_pipeline` |
| Live check reported false differences from CSV rounding | Compare against full-precision JSON | live check |
| Default market was China, whose feasibility is unresearched | Default to the most robust market (India) | UI review |
| Mobile horizontal overflow | `minmax(0, 1fr)` grid column; adaptive bridge labels | manual check at 375 px |

## 7. Acceptance review (red team), December 2026

Four reviews before release: commercial, financial and regulatory, first-time founder, release. Material issues found and fixed:

| Issue | Why it mattered | Fix |
|---|---|---|
| The robust shortlist mixed a B2B-only friction (withholding) into a consumer-demand ranking | Saudi Arabia, Argentina and Brazil owe their place partly to withholding, which consumer sellers never face | Robustness now also computed without withholding (`mc_top_share_b2c`); finding, KPIs, profile and next action show both; tested |
| The B2B preset assumed infrastructure cuts customer withholding from 15% to 3% | A merchant-of-record does not remove withholding by itself; the assumption drove most of the +$114.8k result | Same OECD rate in A and B; preset now +$25.3k, break-even +2.9 pp; tested |
| Register VAT rates (digital services) were applied to a physical-goods preset | Goods face import VAT and duties, not the digital-services regime | Goods preset flagged; rate not applied; disclosed |
| Treaty eligibility, product characterisation and creditability of withholding were under-disclosed | A treaty rate is not automatic; withholding may be creditable | Disclosed in the variable register, method dialog, methodology and case study |
| A high rank could read as a launch recommendation | Provider feasibility (licensing, payouts, FX controls, sanctions) is not scored | Three lenses stated in the dashboard caption, method dialog, methodology and case study |
| On phones the next action sat below the whole simulator | A first-time reader would miss the action | Reordered under the finding on small screens; subtitle now states the decision |

All published scores, ranks and mixed robustness shares are unchanged by these fixes (verified against the previous build).

## 8. Known limitations (not defects)

- Public data cannot measure cross-border approval rates.
- Findex mixes 2021 and 2024 waves (quantified in the vintage check).
- Credit-card ownership is an imperfect proxy for payment friction.
- Royalty withholding only, assuming treaty eligibility where a treaty rate is used; additional remittance levies (for example in Brazil) are not included.
- Provider feasibility is not scored.
- China is not researched in the condition register; several rates are marked not verified.
- Checked in Chrome only; not tested in Safari or Firefox.
