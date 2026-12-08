# Methodology

Independent portfolio project. Not affiliated with, commissioned or endorsed by any payments, tax or merchant-of-record provider. Market data are public; every commercial figure in the simulator is hypothetical. Not tax or legal advice.

## 1. The question, and why it is framed this way

> Which international markets should a merchant (and the infrastructure provider serving it) investigate first, and under what conditions does merchant-of-record or modular cross-border infrastructure create meaningful economic value for that merchant?

A size ranking answers a different question. Infrastructure earns its keep by removing friction: payments that fail or are not offered, tax that leaks or must be registered for, rules that restrict digital trade. Large, mature markets tend to have the least of all three. The project therefore separates:

1. **Where to look first**: an investigation shortlist that trades the prize against friction, and reports how much the shortlist depends on the weights.
2. **When it pays**: a merchant-level model that turns a market and a business model into the approval uplift and the fee level at which infrastructure beats the status quo.

The output is a list of markets to **investigate**, with the number each investigation must establish. It is not a recommendation to enter any market.

Three lenses are kept apart:

| Lens | Scored? | Measures |
|---|---|---|
| Merchant demand | yes | the consumer prize |
| Merchant friction | yes | payments, withholding (B2B only), digital-trade rules: where infrastructure can remove cost or failure |
| Provider feasibility | **no** | licensing or a local entity, acquiring access, payout rails, FX and capital controls, sanctions |

A high rank therefore says where infrastructure could add most value for merchants, not where a provider can launch. High regulatory friction cuts both ways: value for merchants, cost for the provider.

## 2. Universe

- Economies (World Bank country list, aggregates removed) with **household final consumption expenditure ≥ USD 150bn** in the latest year from 2023 to 2025.
- **Complete data** for every scored variable. Economies with a missing scored variable are dropped and logged in `data/build_log.json`; nothing is imputed. In this build: the UAE, Hong Kong SAR and Romania (no Digital STRI), and Bangladesh and Iran (no Digital STRI or withholding data).
- **Russia excluded by judgement**: Visa and Mastercard suspended operations in March 2022, and EU, UK and US financial sanctions apply.
- Result: **44 markets**. The seller's home market (United States by default, or United Kingdom) is removed from its own ranking, leaving 43.

## 3. Scored dimensions

| Dimension | Variable | Direction | Why |
|---|---|---|---|
| Consumer prize | Online-buying adults × household consumption per head (USD bn) | higher = better | A relative index of reachable consumer spending power. Not e-commerce turnover. |
| Payment friction | 100 − credit-card ownership (% of adults 15+) | higher = more friction = more value from infrastructure | Where cards are scarce, a cross-border card checkout fails more often and local methods matter more. |
| Withholding (B2B) | Royalty withholding rate a seller resident in the home country faces: treaty rate if the OECD records a treaty, else the statutory rate (%) | higher = more leakage | Relevant to B2B software sold across borders. Treaty-adjusted, because statutory rates overstate the burden where a treaty applies. |
| Digital-trade regulation | OECD Digital Services Trade Restrictiveness Index (0–1) | higher = more restrictive | Compliance burden that infrastructure can absorb. |

**Share is not size.** The share of adults who bought online is never used as a market size. It is multiplied by the adult population (population × (1 − share aged 0–14)) to give online buyers, and then by household consumption per head.

**Findex "not asked" zeros.** The 2024 Global Findex records questions not asked in an economy as 0. Credit-card ownership is exactly 0 for 42 high-income economies in 2024. Exact zeros are treated as missing and the previous wave (2021) is used; every substitution is logged. Values older than 2021 are not used.

Definitions, denominators, units, periods, transformations, missing-data rules and limitations for every variable are in [SOURCES.md](SOURCES.md).

## 4. Scoring

1. Each dimension is converted to a **percentile rank** across the markets in the ranking (average rank for ties, scaled 0–1). Percentile ranks remove units and the influence of extreme values such as the US or Chinese prize.
2. Score = 100 × Σ weightᵢ × percentileᵢ. Weights sum to 1.
3. **Default weights**: prize 0.50, payment friction 0.20, withholding 0.15, regulation 0.15. Five alternative schemes (equal, prize-led, friction-led, B2C without withholding, B2B withholding-led) and free sliders are offered.
4. Rank = competition ranking ("min") on scores rounded to 9 decimals, so Python and JavaScript agree on ties.

### Robustness (the shortlist)

- **10,000 random weightings**, drawn uniformly from the simplex (Dirichlet(1,1,1,1)) and kept only if the prize weight is ≥ 0.2, so that pure-friction rankings of small markets with no prize do not count. Seed 20261208.
- For each market: the share of weightings in which it ranks in the **top 8**, and its 10th, 50th and 90th percentile rank.
- **Robust** = top-8 share ≥ 50%. The robustness figure does not move with the sliders; it is a property of the data, not of one weighting.
- **Mixed vs consumer-only seller.** Withholding is a B2B-only friction: consumers do not withhold. The same draws are repeated without the withholding dimension. For a US seller the consumer-only robust set is India, China, Poland, Indonesia, Türkiye and France; Saudi Arabia (46%), Argentina and Brazil depend on withholding. Both shares are published (`mc_top_share`, `mc_top_share_b2c`) and shown in the dashboard.

### Correlation check

Spearman rank correlations between the four raw dimensions are reported (`data/sensitivity.json`). Prize against payment friction is **−0.56** for a US seller: the larger the prize, the less the payment friction. This is the central finding and the reason a size ranking misleads.

### Consistent-vintage check

Findex values mix the 2024 and 2021 waves. `pipeline/vintage_check.py` re-scores the same universe using the 2021 wave for every market (Mexico and Viet Nam have no 2021 value and drop out of this check). For a US seller, default scores correlate at 0.99 with the published ones and 7 of the 8 robust markets stay robust; Indonesia falls to 49%. For a UK seller, all 6 robust markets stay and Saudi Arabia joins. Output: `data/vintage_check.json`.

## 5. Merchant economics model

Two monthly set-ups for the same merchant and market:

- **A: status quo.** The merchant sells cross-border directly, with its own processor, FX and compliance.
- **B: infrastructure.** A merchant-of-record or modular arrangement with a service fee.

All inputs are editable and **hypothetical**. They are no provider's prices, volumes or results.

### Conventions (each tested)

| Item | Treatment |
|---|---|
| Orders | sessions × conversion × approval |
| Order value | VAT-inclusive (what the customer pays) |
| Revenue | gross ÷ (1 + VAT). VAT is never income. |
| Refunds | lose the margin on refunded revenue: margin × revenue × (1 − refund rate) is kept |
| Chargebacks | lose the full VAT-exclusive revenue of the order plus a per-chargeback fee. In B, can be absorbed by the provider (toggle). |
| Processing, FX, service fee | charged on the gross (VAT-inclusive) amount. In B, processing can be included in the fee (toggle). |
| Withholding | applied to retained revenue and treated as a full cost (it may in practice be creditable against home-country tax). In the B2B preset, linked to the OECD rate of the selected market **in both A and B**: a merchant-of-record does not remove withholding by itself. |
| Fixed compliance and operations | A: fixed cost. B: fixed cost × (1 − saving). Counted once. |
| Implementation | one-off. Used only in payback and the 12-month maximum fee. |

### Outputs

- Orders, VAT-exclusive revenue and contribution in A and B; incremental contribution per month and per year; year-one net of implementation.
- **Bridge** from A to B: extra orders valued at A's contribution per order, then each per-order cost difference applied to B's orders, then the fixed saving. The steps add exactly to the total.
- **Break-even approval** in B and the uplift over A. Contribution in B is affine in approval, so the root is exact. Status: `ok`; `always` (B wins at any approval); `unreachable` (needs approval above 100%); `infeasible` (each extra order loses money, so no approval rate helps).
- **Maximum fee** at which B still matches A, with and without repaying the implementation cost within 12 months.
- **Payback** in months, only when the monthly gain is positive.

### Presets (hypothetical)

| Preset | Monthly change | Break-even uplift | Note |
|---|---:|---:|---|
| Consumer subscription app, base case | +$11,944 | +1.4 pp | Maximum fee 6.4% |
| Card-mature market, small uplift | −$11,979 | +4.3 pp | Infrastructure does not pay at a small uplift |
| Thin-margin physical goods | −$20,413 | +14.4 pp | Implausible uplift; register VAT (digital services) not applied |
| Low-price, low-margin items | −$4,640 | none | Infeasible: each order loses money |
| B2B software, withholding market | +$25,309 | +2.9 pp | No VAT (customer self-accounts); same withholding rate in A and B; maximum fee 8.4% |

## 6. What the method cannot do

- **Approval rates are not public.** The cross-border approval gap is the variable that most often decides whether infrastructure pays, and no public dataset reports it. Hence the proposed next action: decline-code data from merchants already selling in the top market.
- Credit-card ownership proxies payment friction imperfectly. It understates friction where cards exist but local methods dominate (for example instant payments in Brazil), and overstates it where debit or wallets work well cross-border.
- Withholding covers royalties only. Whether software is a royalty, a technical service or business profit depends on the product and the country. Treaty rates apply only if the seller qualifies (tax residence certificate, beneficial ownership, limitation-on-benefits tests) and files the forms. Additional levies on royalty remittances (for example Brazil's contribution on remittances abroad) are not included, so some burdens are understated.
- Register VAT rates are for electronically supplied services. Physical goods face import VAT, customs duties and low-value thresholds that are not modelled.
- Provider feasibility is not scored (see section 1).
- The Digital STRI measures restrictions on digital services trade, not the full cost of compliance.
- The condition register is hand-researched for the US shortlist only; China is not researched, and rates not confirmed on an official page are marked as such rather than assumed.
