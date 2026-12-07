# Macro Intelligence System

Sovereign macro monitoring under `src/tools/macro/`. 13 modules + Regime + Threshold Monitor. SCD weights sum to 1.00 (see Silent Crisis Detector below).

**M1 — BoP Engine** (`bop_engine`): trade balance, import growth, FX reserves, CA, external funding dep. Reads `greenspan_guidotti` from DB (M13). Detects synthetic CAD (trade surplus + falling reserves). SCD 0.10.

**M2 — Sovereign Risk Engine** (`sovereign_risk_engine`): CDS 5Y, SBN 10Y, EMBI, foreign SBN ownership. **CDS velocity** `cds_velocity_bps_week` (21d window): GREEN ≤0, YELLOW 0–3, ORANGE 3–7, RED >7; `daysTo200` countdown. Fiscal Credibility = rating 50% + CDS 30% + debt/GDP 20%. Term premium (SBN 10Y − BI Rate) >3% = ORANGE; SBN-UST <200bps = carry unwind. CDS baseline floor: +1/bps above 60. Source: Bloomberg → Refinitiv → WGB Playwright; DJPPR PDF foreign SBN; TE SBN+BI Rate; IMF WEO debt/GDP. SCD 0.09.

**M3 — FX Defense Engine** (`fx_defense_engine`): USDIDR + 30d vol, reserves, SRBI, BI intervention, burn rate. Reads `uln_hedging_compliance_pct` + `greenspan_guidotti` (M13). Detects pseudo-stability (low vol + reserves deplete). **SRBI auction** (`sources/srbi-auction.ts`, Exa, 3d): `srbi_bid_cover_ratio` GREEN ≥2.5, YELLOW 1.5–2.5, ORANGE 1.0–1.5, RED <1.0. **DNDF tracker** (`sources/dndf.ts`, Exa/Tavily, 7d): off-balance-sheet USD; `effectiveReserves = cadev − DNDF`; ≥15% cadev = CRITICAL, 7–15% = note; shown on `/rr` as "GG Adjusted". SCD 0.16.

**M4 — Commodity Engine** (`commodity_engine`): export basket 8 commodities (coal KOL $24.5bn, CPO FCPO.KL $24.4bn, ferro/NPI SLX $15.9bn, nickel NI=F, LNG NG=F, copper HG=F, gold GC=F, aluminum ALI=F). Oil Brent BZ=F vs APBN $70/bbl (>20% = flag). Commodity Cushion + Oil Vulnerability (0–100). RED when ≥2 export commodities z<−2.5. **Russia deal (M4 note):** G2G ~150 juta barel ESPO crude via Lemigas (Apr–Sep 2026) **partially offsets Hormuz exposure** on the crude-import side — ESPO route (Kozmino, Pacific) bypasses Hormuz entirely; oil_vulnerability_score should be interpreted with this caveat for the Russia-supplied fraction. **ASEAN Joint Stockpile (M4 note, Nov 12 2026):** Indonesia + Thailand = ASEAN emergency fuel storage hubs; operator Indonesia = **PT Interport Mandiri Utama**; PNOC-EC (Filipina) MOU signing Nov 14 2026; operasional target early 2027; EU "ticket system" mechanism; ERIA (Japan METI) lead; Japan PM Takaichi announce Manila Nov 17. MEDIUM-TERM POSITIVE: reduces worst-case Hormuz G-G burn scenario. SHORT-TERM RISK: stockpile build 2027 = additional ASEAN demand → Brent upward pressure (Sawan thesis accelerant). Indonesia 21 hari cadangan vs IEA 90 hari — Sumatra storage (Mar 2026) prerequisite. Full analysis: `docs/ASEAN_OIL_STOCKPILE_NOV12_2026.md`. **B50 biodiesel** (`sources/biodiesel.ts`, 14d): `b50_status_numeric` (40/45/50), `biodiesel_quota_kl_m`, `biodiesel_subsidy_ytd_idr_t`; Jul 1 2026 mandate; CPO diversion → BoP, BPDPKS → M10, shortage → M11. **Coal DMO + PLN** (`sources/coal-dmo.ts`, 14d): `coal_dmo_compliance_pct`, `hba_price_usd_ton`, `pln_coal_secured_pct`; DMO $70/ton fixed vs HBA $84–122 → producer disincentive → PLN gap → TDL hike. **China PMI** (`sources/china-pmi.ts`, 35d): `china_pmi_manufacturing` (Caixin/NBS monthly, index_50); demand signal for coal/nickel/CPO export basket; score: >51 = −3pts, 50–51 = 0, 49–50 = +5, 48–49 = +10, <48 = +15; flag on PMI<49 "CHINA DEMAND CONTRACTION"; env `CHINA_PMI_MANUFACTURING`. Applied to `finalCushionScore`. SCD 0.07.

**M5 — Foreign Flow Engine** (`foreign_flow_engine`): EIDO, foreign SBN %, IDX net flow. Silent exit prob 0–95% composite: EIDO z<−2 (+25), SBN falling (+25), heavy IDX sell >2T (+20), absorption (+10), divergence (+10). SBN ownership thresholds: <12% watch, <10% elevated, <8% CRITICAL (+20pp). **MSCI** (`sources/msci-classification.ts`, 7d/30d): `msci_classification_numeric` (0=EM, 1=review, 2=standalone); downgrade +20, under_review +8. **Standalone consultation launched Oct 15 2026** (EM→Standalone, bypass Frontier; P(downgrade)~85%): +20 score bump + Bryant (1980) common-knowledge event tracker (fast-money T+0–4d / ETF-mechanics T+5–30d / mandate-rebalancing T+31–90d / structured-exit T+91d+). WAIT GAME phase (T+31–90d): two-sided market — mandate sellers vs reform speculators; `reformSpeculationProbability` field (0–75) = P(active reform speculators in market); base P(reversal)×100 + policy-response bonus (partial+12, full+25) + SBN-inflow bonus (+10) × mandate_rebalancing phase multiplier (×1.3); wait-game score discount −5 pts if reformProb>50. INFO ACQUISITION phase (T+91d+): reform evidence gathering. Decision Jun 30 2027; implementation Sep–Dec 2027. Nov 12 2026 SAIR confirms Standalone parameters (+10 score T-7d, +5 T-30d). `msciReversalProbability` field: P(reversal)≈15% at launch; flags <20% as MSCI COMMITMENT CREDIBLE. **KSEI supplementary** (`src/tools/ownership/ownership-db.ts`, `getInstitutionalFlowSignal()`): institution-level quality signal — 18 tracked institutions (GIC SWF + 10 AMs + 7 custodians); `dark_ratio` (% foreign holdings by anonymous SPV/nominees, structural 95%); `am_net_direction` BUYING/SELLING/NEUTRAL (Fidelity/Vanguard/Franklin/Aberdeen/Lazard/Wellington); `swf_direction` (GIC). NOT in SCD score weights yet — supplementary context only; shown in morning-check footnote + `/bs` Institutional Positioning panel + `/ownership` Institutions tab. Key finding Nov 2026: GIC holds ARTO 8.28% + MTEL 5.32% (MTEL = MSCI Nov 30 removal, GIC staying = strategic not ETF-mandated); Fidelity net +2.2% MoM (accumulating during stress); dark ratio 94.8→95.0% (slowly rising = marginal quality degradation). Separating equilibrium signal: strategic holders (GIC/Fidelity) staying ≠ passive ETF-mandated sellers (custodians reducing). SCD 0.09.

**M6 — Narrative Divergence Engine** (`narrative_divergence_engine`): 13 checks comparing official guidance vs market: (1) USDIDR vs 16,500 >10%; (2) Brent vs $70 >10%; (3) CDS vs "stable" >150bps; (4) term premium >2%; (5) reserves+SRBI vs "orderly"; (6) food CPI vs 3.75% (>6% or <0%); (7) compound IDR+oil overshoot >20%; (8) PPP misalignment (R&R Ch.4-5, Dornbusch); (9) BBM gap >IDR 2k/L vs "terjangkau" narrative; (10) Pertamax Jun 10 hike (+Rp3,950 RON92 / +Rp4,100 RON95) vs "stable energy"; (11) Dubai/Oman spot vs APBN ICP + Brent-Dubai spread >$10 (Haye/Hormuz); (12) BPS migas import bill 2026 ~$38.8B annualized vs APBN $25-27B implied; subsidi Q1 Rp 118.7T vs full-year Rp 105.4T = blow-through; (13) Morris-Shin signal precision CV across 4 oil belief levels ($70 APBN / $80 stale / ICP / full delivered). Score = 100 − avg_divergence. Sources: DB cross-feeds + Dubai crude (`sources/dubai-crude.ts`) + BPS HS27 hardcoded. SCD 0.02.

**M7 — ASEAN Relative Value Engine** (`asean_relative_value_engine`): peers USDMYR/SGD/THB/PHP. Idiosyncratic = IDR 1M − ASEAN median: >1% YELLOW, >3% ORANGE, >5% RED. USD strength flag when all ASEAN depreciate with idio <2%. Supplementary context — NOT in SCD weights, called in morning brief.

**M8 — Banking Stress Engine** (`banking_stress_engine`): NPL, LDR, CAR, IndONIA-BI corridor, ULN (shared), IHPR YoY, sector NPL. NPL tier: OJK SPI (Playwright, ~11mo lag) → World Bank API `FB.AST.NPER.ZS` (free, annual) → TE. 48h freshness gate. FSAP: `(sbn10y − 6.5%) × 6yr × 20% = CAR hit pp`. IndONIA corridor: DFR=BI−100, LF=BI+75; spread >30=Y, >50=O, >75=R. KLR: NPL >3% early, >5% acute; M2/reserves >3x watch, >5x critical. **BNPL** (`sources/ojk-iknb.ts`, 30d): signals `inclusion`/`distress`/`credit_cycle_turn`/`watch`; amplifier +8/+10/+5 on distress/credit_cycle_turn/watch; fintech NPL ~5% vs bank 1.96% = 2.5× ratio = 2-3Q leading indicator. **D-D (Diamond-Dybvig 1983)** conditions max 6.0 (5 full + 2 half-weight): NPL>3.5% + LDR>92% + IndONIA>40bps + fintechNPL>5%∧growing + CAR-hit>0.8pp + backstopStrained (APBN>4.5%∨LPS<2%; w=½) + depositorConcentration (uninsured share >85%; w=½); ≥3=elevated, ≥4=critical; score bump ×0.15. **LPS deposit coverage** (`sources/lps-deposit-coverage.ts`, 90d): `lps_deposit_coverage_value_pct` = % deposit VALUE insured by LPS (Rp2B ceiling); structural baseline ~16% → 84% uninsured; condition fires when <15% (>85% uninsured = large depositor first-mover advantage structurally elevated); env `LPS_DEPOSIT_COVERAGE_PCT`; Exa/Tavily quarterly siaran pers. **GWM signal** (`sources/bi-gwm.ts`): BI required reserve ratio — 3-dimensional: level (absolute position vs 9% normal anchor; <7%=loose/relief, 7-9%=normal, >9%=tight/stress), direction (hike=+10/+12 bump, cut=relief, sustained hike 60d=+8), LDR interaction (high LDR + high GWM = double funding squeeze, `effectiveLdrAdjPp`). Score bumps additive: level 0/8/12/15, direction 0/8/10/12. DB time series `bi_gwm_pct`; env `BI_GWM_PCT` wins always. Latest: 7.0% (cut Oct 23 2026 from 9.0%). OJK formal action tier discrimination: `kbmi-contagion.ts` classifies OJK actions as BPR (routine ~2/month, 0 bump) / commercial (+15) / HIMBARA (+25); prevents BPR Agritrans-type false positives. Sources: `ojk.ts`, `ojk-iknb.ts`, `sovereign-scraper.ts`, `bi-gwm.ts`, `kbmi-contagion.ts`. SCD 0.08.

**M9 — Market Stress Engine** (`market_stress_engine`): IHSG P/E (avg 14-16x, >22x elevated) + IDX advance/decline. Detects narrow leadership (elevated P/E + breadth collapse). **IHSG floor estimate** (`ihsgFloorEstimate`): current implied EPS × 7.0× trough P/E (COVID structural floor) = structural support level; near-floor flag fires within 20% above floor (below floor = earnings collapse priced in). **Stop-loss cascade** 5,000/4,800/4,500 pts (+10 each breached, max +30). Source: `sources/ihsg.ts` (TE). SCD 0.05.

**M10 — Fiscal Engine** (`fiscal_engine`): APBN 2026 realisasi vs targets (Revenue 3,154T | Spending 3,843T | Deficit 689T = 2.68% GDP per UU No.17/2025 → revised target 2.85% per Suahasil Nov 13 2026); **post-efisiensi spending ~3,534T = COSMETIC** — actual pagu confirmed Rp 3,842.7T (Oct realisasi 2,997.2T/0.78 = 3,842.6T), Nov-Dec projected 945.2T → total 3,942.4T = Rp 99.7T ABOVE original ceiling. Monthly realization from TE → YTD in DB → absorption rate. Flags: revenue <85% pace, spending >110% pace, deficit >3% GDP. **MBG tracker** (`sources/mbg.ts`, 30d): target Rp 335T (8.7% APBN); `mbgBurnRatePct = (YTD/months×12)/335×100`; ≥115% Y, ≥130% O+CRITICAL; weight 0.10 in fiscal stress. **B50 BPDPKS cross-feed** from M4 — Jul 1 2026 transition adds fiscal drag. Sources: `kemenkeu.ts` + `mbg.ts` + `biodiesel.ts`. SCD 0.09.

**M10 — APBN KiTa Historical Oct YTD Deficit (2018–2026):**

| Tahun | Defisit Oct YTD (Rp T) | % GDP Oct | % GDP Full Year | Konteks |
|-------|------------------------|-----------|-----------------|---------|
| 2018 | 236.9T | 1.60% | **1.72%** | Pre-COVID; fiscal disiplin; Q4 jump +0.12pp |
| 2019 | 289.1T | 1.80% | **2.20%** | Revenue miss; Q4 jump +0.40pp |
| 2020 | 764.9T | 4.67% | **~6.1%** | COVID darurat; Q4 jump +1.43pp |
| 2021 | 548.9T | 3.29% | **4.65%** | COVID recovery; Q4 jump +1.36pp |
| 2022 | 169.5T | 0.91% | **2.38%** | Commodity boom + BBM hike Sep → Q4 kompensasi booking Rp551T; Q4 jump **+1.47pp** |
| 2023 | 0.7T | 0.003% | **1.65%** | Post-commodity windfall; Q4 lump-sum kompensasi spike; Q4 jump **+1.65pp** |
| 2024 | 309.2T | 1.37% | **~2.3%** | Normal year; Q4 jump ~0.93pp |
| 2025 | 479.7T | 2.02% | **2.78%** | Efisiensi pressure; Q4 jump +0.76pp |
| **2026** | **379.3T** | **1.47%** | **2.85% (target)** | Hormuz crisis; subsidi 93% habis Oct; Q4 jump target **+1.38pp** |

**Q4 jump pattern (Nov-Des spike):** Kompensasi ke Pertamina/PLN dibukukan bulk di Q4. Normal years: +0.4-0.9pp. Energy crisis years (2022, 2023): +1.47-1.65pp. **2026 target +1.38pp** = energy crisis pattern. Jika 2026 ikuti 2022 analog: 1.47+1.47 = **2.94%** (just under 3%). Jika ikuti 2023 (worst case): 1.47+1.65 = **3.12%** → BREACH konstitusi 3%. Risk hanya dihindari jika sebagian kompensasi didefer ke 2027.

**M10 — Oct 2026 critical data (Nov 13 2026):**
- Subsidi+kompensasi Oct YTD: **Rp 415.8T = 93% of Rp 447T annual target** — only Rp 31.3T budget remaining for Nov-Dec; run-rate Rp 45.7T/month → Q4 shortfall Rp 60-91T certain
- Subsidi breakdown: Rp 261.4T (subsidi) + Rp 154.4T (kompensasi) = total Rp 415.8T (+32% YoY vs 2025 Rp 315T)
- BBM volume: 15.244 juta KL (+9.5% YoY) — shift ke subsidi akibat Solar B50 gap
- **Tax gap: Rp 514T dalam 2 bulan** — butuh Rp 257T/bulan vs rata-rata YTD Rp 179.7T/bulan (+43%); realistic miss Rp 40-50T → wider deficit
- PNBP windfall: Rp 551.8T = **120.2% target** — driven by ICP above $70 baseline (oil/gas royalties) + BI dividend surplus; ONE-OFF, tidak sustainable 2027
- Primary balance: **+Rp 114.8T** (window dressing — interest payments = Rp 494.1T YTD; annualized interest/revenue ~18.9%)
- Budget financing: Rp 595.2T (86.4%) → remaining SBN Nov-Dec ~Rp 93.7T
- **Efisiensi "sulapan" #1 (confirmed):** pagu Rp 3,842.7T = original APBN, bukan post-efisiensi Rp 3,534T
- **Suahasil bocoran harga asli BBM (Nov 13 2026):** Pertalite cost **Rp 18,102/L** (jual Rp 10,000; gap **Rp 8,102/L**); Solar cost **Rp 21,457/L** (jual Rp 6,800; gap **Rp 14,657/L**) — public disclosure, kemungkinan sinyal menuju hike pasca 31 Des 2026

**M11 — Domestic Pressure Engine** (`domestic_pressure_engine`): 10 PIHPS food commodities (beras medium, cabai merah/rawit, bawang merah/putih, daging sapi/ayam, telur, minyak goreng curah, gula). Food = ~30% CPI. Food Stress Index 0-100 via 90d z-score. Alert when ≥2 commodities z>1.5. Food CPI vs APBN implied 3.75%. **BBM subsidy gap:** Pertalite IDR 10,000/L (Kepmen ESDM 245.K) vs cost recovery `(max(0,Brent−russiaDiscount)/158.987)×USDIDR×1.40`; stores `bbm_cost_recovery_idr_liter`, `bbm_subsidy_gap_idr_liter`; >2k Y, >4k O, >7k R. **Formula factor 1.40 UNDERSTATES by ~18%** — Suahasil Nov 13 2026 confirmed official Pertalite cost = **Rp 18,102/L** at Brent ~$95-96; formula at same Brent gives ~Rp 15,316/L (factor 1.40); gap Rp 2,786/L unaccounted = distribution losses + non-eligible leakage + actual blend premium. Solar confirmed cost = **Rp 21,457/L** (selling Rp 6,800; gap **Rp 14,657/L** — B50 biodiesel mandate adds FAME premium over gasoil). Engine uses formula conservatively — for fiscal impact use official Suahasil figures. **Russia deal caveat:** formula pure Brent-based by default — overstates gap by ~Rp358–716/L at 25–50% ESPO supply share (at $95.5 Brent); set `RUSSIA_CRUDE_DISCOUNT_USD` env var (blended $/bbl) when bulk delivery confirmed. **ICP threshold:** Brent vs $100/bbl (Bahlil Apr 2026); <$80 G, 80-90 Y, 90-100 O, >100 R. Hormuz flag at Brent >$90. Env overrides: `PERTALITE_PRICE_IDR`, `RUSSIA_CRUDE_DISCOUNT_USD`. Chain: food+BBM → CPI → BI hike → SBN → outflow. Sources: hargapangan.id Playwright (daily) → TE meta scrape (fallback), `sources/pertamina.ts`. SCD 0.06.

**M12 — Political Risk Engine** (`political_risk_engine`): unemployment (BPS, TE, normal 4.8% / stress 6.5%) + 3-tier news signal: (1) Exa neural — food_pressure/social_unrest/political_stability, keyword-scored, no LLM; (2) Tavily fallback — Detik/Kompas/Tempo/Tribun/Antara/CNN ID portals; (3) X API v2 Bearer — 20 tweets/call. Blend: `max(exa, tavily, x×0.85)`. Stores `political_social_unrest_score`, `political_x_social_score`, `political_tavily_social_score`. Seasonal discount 30% (Iduladha/Lebaran). Two channels: (A) social contract — sembako + jobs → approval; (B) governance → CDS premium. **PHK + relokasi** (`sources/phk-relokasi.ts`, 3d): worker-count magnitude per event (regex "X.000 karyawan/ribu pekerja/PHK X"), 30d window, Detik/CNBC/Bisnis/Kompas via Exa+Tavily; `phk_workers_at_risk_30d` (max single-event) + `phk_events_30d_count`; ≥5,000 FDI exit signal, ≥1,000 watch. **PolEcon payoff matrix** (`polEconState`): Barro-Gordon/Kydland-Prescott BBM hike decision game (Kemenkeu × Masyarakat); `polEconAdj` 0–8 score pts; `polEconPResist` political resistance probability; states: `equilibrium_reform`/`populist_delay`/`technocratic_window`/`crisis_forced`. **Tsebelis VPI** (`sources/veto-player.ts`, 72h): `veto_player_friction_index` (0–100) — institutional capacity layer (distinct from PolEcon incentives); 3 components: presidential approval (w=0.40), coalition fragmentation (w=0.35, Exa keywords: koalisi retak/keluar), opposition activism (w=0.25, Exa: interpelasi/angket/judicial review); tiers: low +0, moderate +5, high +10 pts; env `PRABOWO_APPROVAL_PCT` (monthly from Poltracking/LSI/Indikator). Requires EXASEARCH_API_KEY; degrades to unemployment-only if all news keys absent. SCD 0.05.

**M13 — ULN Engine** (`uln_engine`): 3 domains: (A) Kemenkeu debt service vs fiscal; (B) BI macro-prudential — Greenspan-Guidotti (reserves/short-term ULN; <1.0 CRITICAL) + hedging compliance (PBI 21/14/2019: min 25% net ULN <3mo); (C) OJK private USD = NPL leading 2-3Q. 1997 transmission: low hedging + ULN growth > GDP + IDR weakening → forced USD buying loop. Indicators: `indonesia_external_debt_bn` (shared M8), `uln_shortterm_pct`, `uln_dsr_pct`, `greenspan_guidotti`, `uln_gdp_ratio_pct`, `uln_yoy_growth_pct`, `uln_hedging_compliance_pct`. Thresholds: ULN/GDP G<35 Y35-40 O40-45 R>45; DSR G<20 Y20-25 O25-30 R>30; GG G>2 O<1.5 R<1. Hedging amplifier: >85%=×1.00, 70-85%=×1.15, 55-70%=×1.30, <55%=×1.50, unknown=×1.10. Cross-feeds: GG→M1, hedging+GG→M3. Sources: TE quarterly (shared M8), WB API `DT.TDS.DECT.EX.ZS` + `DT.DOD.DSTC.ZS` (annual, free), BI SULNI Playwright + `sources/hedging-news.ts` Exa/Tavily fallback (90d). 48h gate. SCD 0.09.

**Architecture:**
- `src/tools/macro/types.ts` — shared types (AlertLevel, ModuleScoreCard, etc.)
- `src/tools/macro/time-series-db.ts` — SQLite time series store at `.dexter/macro/macro.db`
- `src/tools/macro/scoring.ts` — rolling z-score, composite scoring, alert classification (GREEN/YELLOW/ORANGE/RED)
- `src/tools/macro/sources/` — data adapters:
  - `yahoo-macro` — USDIDR spot/history, FX/ETF prices, realized vol
  - `bi` — BI website scraper: FX reserves (3-tier: BI SEKI → WB GEM non-zero → Trading Economics), SRBI outstanding, hedging compliance (SULNI)
  - `srbi-auction` — Exa/Tavily: hasil lelang SRBI (bid-cover, demand, allotment, cutoff rate); 3d freshness
  - `bps` — BPS WebAPI: trade balance, CPI, unemployment
  - `imf` — IMF Data API: GDP growth, inflation, debt/GDP (annual)
  - `bloomberg` — Bloomberg B-PIPE REST proxy (optional, premium)
  - `refinitiv` — LSEG/Refinitiv RDP OAuth2 (optional, premium)
  - `pertamina` — Kepmen ESDM hardcoded fuel prices + env var overrides; BBM cost recovery formula
  - `dubai-crude` — Exa/Tavily: Dubai/Oman spot price + Brent-Dubai spread; 3d freshness; feeds M6 check #11
  - `ojk` — OJK SPI scraper: bank NPL, CAR, LDR (Playwright, ~11mo lag)
  - `ojk-iknb` — Exa/Tavily: OJK IKNB fintech/P2P lending stats (outstanding, NPL, growth); 30d freshness
  - `sovereign-scraper` — WorldGovernmentBonds.com Playwright: CDS 5Y, SBN 10Y yield + rating
  - `ihsg` — Trading Economics: IHSG P/E ratio, IDX advance/decline breadth
  - `idx` — IDX API: daily foreign net buy/sell flow
  - `political-risk` — Exa + Tavily: 3-query political/social sentiment scoring (food_pressure, social_unrest, political_stability)
  - `political-risk-terms` — shared keyword constants for Exa + X scoring (no network calls)
  - `x-social` — X API v2 Bearer Token: real-time social unrest feed (20 tweets/call)
  - `ghost-transit` — Exa/Tavily: Hormuz dark/AIS-off tanker flow; 3d freshness; feeds M4 commodity engine
  - `dndf` — Exa/Tavily: BI DNDF outstanding (USD bn, off-balance-sheet); 7d freshness; feeds M3 FX defense
  - `msci-classification` — Exa/Tavily: MSCI Indonesia EM/Frontier/Standalone status; 7d/30d freshness; feeds M5 foreign flow. **Standalone consultation launched Oct 15 2026** — P(downgrade)~85%, decision Jun 30 2027, implementation Sep–Dec 2027. M5 emits +20 score + Bryant phase tracker; `msciReversalProbability` P(reversal)≈15%; Nov 12 2026 Index Review confirms parameters.
  - `mbg` — Exa/Tavily: Makan Bergizi Gratis YTD realisasi (Rp T) from Kemenkeu/news; 30d freshness; feeds M10 fiscal (8.7% APBN target Rp 335T)
  - `biodiesel` — Exa/Tavily: B50 mandate status (40/45/50), quota, BPDPKS insentif; 14d freshness; feeds M4 commodity + M10 fiscal
  - `coal-dmo` — Exa/Tavily: HBA, DMO compliance %, PLN coal secured %; 14d freshness; feeds M4 commodity (cross-feeds M10 TDL pressure, M11 input cost)
  - `phk-relokasi` — Exa/Tavily: worker-count extracted from PHK/relokasi events 30d window; 3d freshness; feeds M12 political risk
  - `hedging-news` — Exa/Tavily fallback for `uln_hedging_compliance_pct` when BI SULNI Playwright fails; 90d freshness; feeds M13 ULN
- `src/skills/macro/bop/SKILL.md` — BoP analysis workflow
- `src/skills/macro/fx-defense/SKILL.md` — FX Defense workflow
- `src/skills/macro/klr-ews/SKILL.md` — KLR EWS 21-indicator dual-crisis signal matrix (12 currency + 9 banking, includes Module 13 ULN signals)
- `src/skills/macro/shock-scenario/SKILL.md` — Forward-looking stress simulator (Before vs After per module)
- `src/skills/macro/rr-framework/SKILL.md` — Rivera-Batiz & Rivera-Batiz theoretical framework reference; invoke when user asks "why does this signal matter" or "theoretical basis for X"

**Alert levels (z-score based):** GREEN (z<1.5) → YELLOW (z≥1.5) → ORANGE (z≥2.0) → RED (z≥2.5). Score-based thresholds (for shock scenario / module scoring): GREEN <33, YELLOW 33–49, ORANGE 50–69, RED ≥70.

**Silent Crisis Detector** (`silent_crisis_detector` tool): aggregates all 13 modules, weights sum exactly 1.00. fx_defense 0.16, uln 0.09, bop 0.10, sovereign_risk 0.09, foreign_flow 0.09, banking 0.08, commodity 0.07, fiscal 0.09, market 0.05, domestic_pressure 0.06, political_risk 0.05, regime 0.05, narrative 0.02. Non-linear amplification when 3+ modules stressed (×1.2); 5+ modules (×1.4). Cap 95%.

**Research frameworks (embedded in Module 8 + skills):**
- **KLR EWS** — 21-indicator dual crisis matrix (12 currency + 9 banking); invoke via `klr-ews` skill
- **FSAP sovereign-bank nexus** — SBN yield → implied CAR erosion; live in `banking_stress_engine`
- **BI IndONIA corridor** — DFR = BI Rate −100bps, LF = BI Rate +75bps; breach = forced BI liquidity injection
- **Rivera-Batiz & Rivera-Batiz (R&R)** — 9 open-economy frameworks embedded across modules: PPP misalignment (M6), UIP carry (M7), Mundell-Fleming fiscal shock (stress-sim), Dornbusch overshoot (stress-sim), Trilemma/SRBI sterilization (M10), r-g debt dynamics (M13), 1st-gen shadow rate (M3), 2nd-gen confidence gate (M3), Sudden Stop SSVI (M5); invoke via `rr-framework` skill for theory → signal chain

**APBN 2026 macro constants** — 3-layer architecture:

| Layer | USDIDR | ICP | Subsidi+Komp Energi |
|---|---|---|---|
| **UU No.17/2025** (legal benchmark) | **16,500** | **$70/bbl** | Rp338T |
| **Lapsem Jun 2026** (operational) | **17,500** | **$83/bbl** | **Rp500T** |
| **Realisasi YTD** (APBN KiTa Nov 13) | **17,529** avg / 18,154 EOP | **$94.4** avg | Rp415.8T (93% of Rp500T) |

No APBN-P (UU baru) untuk 2026. Lapsem = mekanisme penyesuaian operasional via Laporan Semester ke DPR (Jun 2026). Sumber: Plt. DJA Hidayat Amir, konpers APBN KiTa 14 Nov 2026.

**Other UU constants:** GDP growth 5.4% | CPI 2.5% | SBN 10Y 6.9% | Revenue 3,153.6T | Spending 3,842.7T | Deficit 2.68% GDP → **revised target 2.85% (Suahasil Nov 13 2026)** | Post-efisiensi spending ~3,534.7T = **COSMETIC** (pagu confirmed still 3,842.7T; Nov-Dec projected spend 945.2T → total 3,942.4T, Rp99.7T above original ceiling) | GDP 25,714.2T. **Subsidi+kompensasi annual target: ~Rp 447T** (confirmed: Oct YTD Rp 415.8T = 93% of target). **Q4 fiscal cliff: Rp 60-91T subsidi overrun** expected Nov-Dec at current Brent. **2022 analog: Rp 551.2T full-year subsidi** (closest crisis year). **2026 risk: no hike + B50 mandate + IDR 18,215 → worse structural than 2022**. BI Rate: **6.00%** (Nov 17-18 2026 RDG: 5.75%→6.00% +25bps; DFR 5.25%, LF 6.75%); prior: Jun 5.50% → Jul 5.75% → held Jul–Nov. Term premium ~1.71% (SBN 7.712% − BI Rate 6.00%). Menkeu: Suahasil Nazara (dilantik 14 Sep 2026). BI Gov: Destry Damayanti (dilantik 2 Sep 2026). **Russia energy deal (Sep 2026):** framework MoU ~150 juta barel ESPO crude G2G via Lemigas + LPG; blended subsidi gap impact ~Rp485–975/L at 25–50% supply share — NOT reflected in M11 unless `RUSSIA_CRUDE_DISCOUNT_USD` env set.

**Regime Engine** (`regime_engine` tool, `regime-engine.ts`): Classifies Indonesia macro regime via Growth ROC × Inflation ROC quadrant framework. Regimes: Q1 Goldilocks (Growth↑ Inflation↓), Q2 Reflation (Growth↑ Inflation↑), Q3 Stagflation (Growth↓ Inflation↑ — worst for IDR), Q4 Contraction (Growth↓ Inflation↓). Inputs: IMF GDP growth rate-of-change, IMF/TE inflation ROC, PMI Manufacturing (TE scrape), IHSG/DXY/VIX from Yahoo. Computes shift probability + historical Indonesia analogs + asset implications per quadrant. SCD weight: 0.05. Feeds Domestic Pressure Engine as upstream signal.

**Macro Threshold Monitor** (`macro_threshold_monitor` tool, `macro-threshold-monitor.ts`): Fast fixed-threshold tripwire — no LLM call, no full engine runs. Fetches live spots (USDIDR, VIX, DXY, Brent, EIDO) and checks against static breach thresholds (VIX ≥35/45, DXY ≥108/112, Brent ±20% vs APBN $70, USDIDR daily move %). Returns breach list or "all clear" in seconds. Designed for intraday cron pre-screening before invoking `silent_crisis_detector`.

**Adding new modules:** create `src/tools/macro/{module}-engine.ts`, register in `registry.ts`, optionally add `src/skills/macro/{module}/SKILL.md`.

---

## Persona VI — Strategic Actor Registry (P1–P7)

Game-theoretic layer on top of M1–M13. Each P-module tracks a **strategic actor** with predictable calendars. P-modules inject `scoreAdj` into the relevant macro module + emit Persona VI flags. Morris-Shin amplifier: approaching calendar event = investor re-coordination focal point.

**Unified entry point:** `src/tools/macro/strategic-context.ts` → `computeStrategicContext(): Promise<StrategicContext>`. LLM tool: `persona_vi_strategic_context` (registered `concurrencySafe: true`). `morning-check.ts` runs Persona VI after all 13 modules complete (ensures DB has fresh CDS/Brent for P2 async lookup). Dashboard: `/pv` page; API: `GET /api/strategic-context`.

| P | Actor | Feeds | File | Score Cap | Notes |
|---|-------|-------|------|-----------|-------|
| P1 | Government Structure (UUD 1945 Pasal 8 succession) | M12 | `government-structure-monitor.ts` | +75 | Sync; VP_STATUS=resigned → +10; caretaker → +25 |
| P2 | Rating Agencies (Fitch/S&P/Moody's lag model + DIM) | M2 | `rating-agency-monitor.ts` | +20 | **Async** — reads CDS from DB; DIM (Downgrade Imminent) auto-estimated when CDS ≥120bps |
| P3 | OPEC+ Calendar (Saudi floor + Russia Cournot game) | M4 | `opec-meeting-calendar.ts` | +10 | Sync; OPEC_LAST_DECISION: cut +5, hike −5, punishment cut −8 |
| P4 | IMF Article IV (upstream sovereign signal + FCL game) | M2+M10 | `imf-article-iv-monitor.ts` | +12/+10 | Sync; FCL_REQUESTED=true = distress signal |
| P5 | Index Events (MSCI quarterly / LQ45 / FTSE EM) | M5 | `index-event-calendar.ts` | +5 | Sync; MSCI <14d +3 / outflow ≥$0.5B +2 / LQ45 removal +2 |
| P6 | Major Event Calendar (Davos/G7/JH/IMF Annual/G20/ASEAN) | M12 | `major-event-calendar.ts` | +8 | Sync; ≤7d +4 / ≤14d +3 / high-sig ≤30d +2 / medium-sig +1 |
| P7 | BUMN/Danantara offshore + HSC reform | M5+M6 | `bumn-privatization-monitor.ts` | +8/+6 | Sync; **unique**: injects `BumnM6DivergenceCheck` directly into M6 `checks[]` before avg computation |

**Env override pattern:** All P-modules follow BI_DNDF pattern — env always wins over DB/defaults. Update immediately when each actor makes a material announcement.

**Convergence risk levels** (based on active P-module count, i.e. modules with `scoreAdj > 0`):
- `critical` — ≥6 active
- `elevated` — ≥4 active
- `moderate` — ≥2 active
- `low` — 0–1 active

**Focal point timeline:** `buildFocalPointTimeline()` collects dated events from P2 (review dates), P3 (OPEC meeting), P4 (IMF consult), P5 (index rebalance), P6 (forums) — 90d horizon only. Returned as `focalPoints[]` in `StrategicContext`.

**P7 M6 injection design:** Unlike other P-modules that add a final `scoreAdj`, P7 pushes a `BumnM6DivergenceCheck` object to M6's internal `checks[]` array at the very top of `runNarrativeDivergenceEngine()` — before any async operations. This ensures the Danantara offshore/HSC divergence is included in `avgDivergence` computation (affects `alertLevel` and `narrativeCredibilityScore`).

**Score max (all P-modules firing simultaneously):** P1 +75 + P2 +20 + P3 +10 + P4 +22 + P5 +5 + P6 +8 + P7 +14 = **+154 synthetic max** across the 4 target modules (M12/M2/M4/M5/M10/M6). In practice capped per individual module threshold.
