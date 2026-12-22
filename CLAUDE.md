# CLAUDE.md

Guide Claude Code (claude.ai/code) for this repo.

## Fork Identity

**Owner:** Victor (victor@sadasa.id)
**Forked from:** `virattt/dexter` (upstream — read-only ref, NO push there)
**Purpose:** Custom Indonesia sovereign macro intel — "Big Short Mode" / Silent Crisis Detector for ASEAN/IDR/IDX. Not general-purpose finance fork.
**Remote:** `origin` → `https://github.com/uradn/dex_indonesia.git`. Push via GITHUB_TOKEN in `.env` (never hardcode): `TOKEN=$(grep GITHUB_TOKEN .env | cut -d= -f2) && git remote set-url origin "https://uradn:${TOKEN}@github.com/uradn/dex_indonesia.git" && git push origin main; git remote set-url origin https://github.com/uradn/dex_indonesia.git`

## Commands

```bash
bun install          # install deps (also installs Playwright's Chromium via postinstall)
bun start            # run interactive CLI
bun dev              # watch mode
bun run typecheck    # tsc --noEmit
bun test             # run all tests
bun test --watch     # test watch mode
bun test src/gateway/utils.test.ts   # run single test file

# WhatsApp gateway
bun run gateway:login   # scan QR, link phone
bun run gateway         # start gateway server

# Evals
bun run src/evals/run.ts              # full eval suite
bun run src/evals/run.ts --sample 10  # random sample

# Macro scripts
bun scripts/morning-check.ts              # full 13-module morning brief (manual run)
bun scripts/check-m12-divergence.ts       # M12 divergence check (exit 0=ok, 1=stale, 2=keyword audit needed)
bun scripts/health-check.ts               # data freshness + env var audit (exit 1 if RED-tier gaps)
bun scripts/health-check.ts --all         # also list every fresh indicator
#   Baseline Sep 16 2026: 42 fresh | 0 aging | 1 stale (msci_classification 23d — quarterly lag, wajar) | 0 critical
bun scripts/brent-alert.ts               # manual Brent ICP threshold check ($99 default); crontab every 4h
bun scripts/msci-countdown.ts            # MSCI Nov 12 2026 countdown — macOS alert at T-60/T-30/T-7/T-0; crontab daily 08:00 WIB
bun scripts/scd-alert.ts                 # SCD RED alert — reads macro_scores DB, fires if SCD ≥75% or ≥3 RED modules; crontab 08:30 WIB after morning-check
bun scripts/idx-closing-check.ts         # IDX closing check: IHSG close + IDX foreign flow refresh; crontab 16:05 WIB Mon-Fri
#   Writes ihsg_close_daily + ihsg_volume_daily to macro_series; macOS alert if IHSG ±1.5% or circuit breaker territory (−7%)
#   IDX foreign flow bypass: Python curl_cffi chrome131 profile (pip install curl_cffi) → GetStockSummary Regular board
#   Source tagged `idx_direct_curl_cffi_regular_board` (~40-60% of headline; directionally correct, prevents 21d+ stale gap)
bun scripts/refresh-new-indicators.ts    # refresh all 13 new indicators added Dec 2026 (nickel/CDS1Y/IHSG vol/SBN%/FDI/PUAB/BPDPKS/DPR/conflict/press/retail/Gini)
#   Computes ihsg_realized_vol_30d_pct from ihsg_close_daily DB (requires ≥20 closes)
#   --dry-run: list last values only, no fetch. Run after morning-check or add to cron.
bun scripts/refresh-monthly-data.ts      # manual monthly data refresh (7 indicators: CPI/GDP/cadev/PMI/ULN/unemployment/subsidi)
bun scripts/backfill-srbi-history.ts    # backfill SRBI auction history Sep 2023→now from BI official pages (idempotent, Exa batch)
#   --dry-run: print URLs only | --from=YYYY-MM-DD: override start date
bun scripts/backfill-srbi-news.ts       # backfill srbi_bid_cover_ratio 2023-2025 gap via Exa media search (CNBC/Bisnis/Kontan)
#   complementary to backfill-srbi-history (media articles vs BI official pages)
#   --dry-run | --from=YYYY-MM-DD --to=YYYY-MM-DD | ran Sep 16 2026: 84 pts saved (Sep 2023–May 2025)
bun scripts/backfill-approval-history.ts   # backfill prabowo_approval_pct monthly time series (VPI M12)
#   Auto: Exa/Tavily media scrape (~60-70% hit last 9mo) | --interactive: prompt for gaps
#   --csv=path.csv: bulk import (date,value,source — date=YYYY-MM; no header required)
#   --dry-run | --from=YYYY-MM --to=YYYY-MM | --min-confidence=N (skip low-conf auto results)
#   Run once after setup; monthly cron not needed (morning-check auto-refreshes latest via VPI fetch)
bun scripts/backfill-announcement-outcomes.ts  # seed announcement_outcomes DB for Bayesian M6 credibility engine
#   27 records: BI rate guidance (11), Kemenkeu fiscal (8), ESDM BBM (5), MBG (3) — 2020–2026
#   --dry-run: print counts only. Run once; re-run is idempotent (INSERT OR REPLACE).
#   DB computed priors: BI 50% (n=4, 730d), ESDM 60% (n=3); Kemenkeu falls back to hard-coded 0.42.
bun scripts/backfill-apbn-spending-deficit-history.ts  # seed apbn_deficit_ytd_idr_t + apbn_spending_ytd_idr_t historical points
#   deficit: 2024=509.2T, 2025=695.1T, 2026-Oct=379.0T
#   spending: 2024-FY=3359.8T, 2025 Q1/Q2/Q3/FY + 2026-Oct=2763.1T
#   --dry-run: print only. Run once; re-run idempotent.

# Dashboard (localhost:6080)
bun scripts/dashboard.ts                  # start dashboard server (port 6080)
#   GET /          → main dashboard — all 13 module panels, charts, SCD gauge
#   GET /rr        → R&R / G-G framework page — Greenspan-Guidotti + 7 R&R live signals
#   GET /bs        → Big Short Thesis page — Burry-mode contrarian tracker
#   GET /pv        → Persona VI Strategic Actor Registry — P1-P7 focal point calendar + score table
#   GET /api/strategic-context → computeStrategicContext() JSON (all 7 P-modules unified)
#     Panels: divergence scanner (5 ranked gaps), trigger monitor (live ARMED/TRIGGERED),
#     transmission chain (7 nodes colored by module stress), timeline T+0/3/6/12,
#     kill switch status, market expression table, EV calculator, historical analog,
#     contrarian validation (3-question Burry method), archive of past theses
#     Actions: ARM THESIS (saves to macro_theses DB), KILL THESIS (records kill switch)
#   POST /api/thesis/arm   → compute thesis from live module scores → save to macro_theses
#   POST /api/thesis/kill/:id → mark thesis killed (kill switch fired)
#   GET /api/thesis/compute → compute thesis JSON (no DB write, no LLM)
#   GET /api/thesis/all    → all theses from DB (for archive + backtest)
#   POST /api/run-scd → trigger SCD scan (saves module scores to macro_scores DB)
# Module scores: written to macro_scores table after every SCD/morning-check run via
#   saveModuleScore() in time-series-db.ts; read by dashboard to show real engine scores
#   (not proxy). Dashboard SCD gauge uses weighted sum of stored module scores.
# Thesis lifecycle: armed → triggered (trigger fires) → confirmed/killed/closed
#   macro_theses table stores predictions + actuals for walk-forward backtest accuracy.
#   morning-check.ts auto-updates thesis status (armed→triggered) after each run.
bun scripts/check-thesis.ts               # T+3/T+6/T+12 milestone check + kill switch auto-detect
#   Compares actual CDS/IDR/SBN vs predicted at each milestone, writes accuracy to notes.
#   Kill switches (auto: #1/#3/#4; candidate only: #2):
#     #1 — political_risk < 55 sustained 14d (social stress eased)
#     #2 — BI coordinated stabilization package (Exa/Tavily detect; manual confirm before kill)
#     #3 — SBN foreign ownership > 15% (capital return; meaningful re-entry from depressed levels)
#     #4 — 3-signal WEIGHTED credit-market benign (kill fires ONLY if ALL 3 pass = 6/6):
#            s1 CDS 5Y persist <75bps last 3 consecutive (latest ≤10d fresh)   w=1
#            s2 SBN-UST 10Y spread <366bps (calibrated pre-crisis quiet median)  w=2
#            s3 IDR realized vol 30d ann <5% (below 2018 EM quiet baseline)      w=3
#          Thresholds calibrated vs 6 historical crises. Prevents single-source
#          manipulation (thin CDS or intervention-pinned spot) from wrongly killing.

# Cron job registration (run once; idempotent)
bun scripts/add-morning-brief-cron.ts     # daily 08:00 WIB Mon-Fri — 13 modules + SCD via asean-morning-brief skill
bun scripts/add-weekly-deepdive-cron.ts   # Monday 07:00 WIB — 13 modules + sovereign memo + Hormuz shock (Brent $105 + IDR 19,000)
bun scripts/add-monthly-deepdive-cron.ts  # 1st of month 08:00 WIB — 13 modules + APBN realisasi + ULN/DSR + compound shock (Brent $120 + IDR 20,500 + VIX 45) + backtest analog
bun scripts/add-thesis-check-cron.ts      # Monday 07:30 WIB — T+3/6/12 milestone check + kill switch auto-detect for armed/triggered theses
bun scripts/add-idx-closing-cron.ts       # 16:05 WIB Mon-Fri — IDX closing check (IHSG + foreign flow via curl_cffi Cloudflare bypass)
```

CI runs `bun run typecheck` + `bun test` every push/PR.

## Architecture

Dexter = CLI autonomous finance research agent. Runtime **Bun**. UI use `@mariozechner/pi-tui` (not React/Ink — AGENTS.md outdated). LangChain wrap all LLM providers.

### Core layers

**`src/agent/`** — agent loop (`agent.ts`). `Agent.run()` = async generator yields typed `AgentEvent`s for UI. Each turn: microcompact → strip old thinking → stream LLM → execute tools concurrent → check context threshold → drain queued msgs. Loop exit on: no tool calls (final answer), tool denied, max iterations, error.

**`src/model/llm.ts`** — multi-provider LLM abstraction. Provider inferred from model name prefix (see `src/providers.ts`): `claude-` → Anthropic, `gemini-` → Google, `grok-` → xAI, `kimi-` → Moonshot, `deepseek-` → DeepSeek, `openrouter:` → OpenRouter, `ollama:` → Ollama. No prefix = OpenAI. Default model: `gpt-5.5`. Fast/light variants per provider in `FAST_MODELS` map in `src/model/llm.ts`. Anthropic provider apply explicit `cache_control` on system prompt for prompt cache cost savings.

**`src/tools/registry.ts`** — tools conditionally registered by env vars. All tools must appear here to be agent-available. Tools tagged `concurrencySafe: true` (finance, search, browser, memory) run parallel via `src/agent/tool-executor.ts`; unsafe run serial.

**`src/tools/finance/`** — finance data tools: prices/news/insider trades (`get-market-data.ts`), income/balance/CF stmts + metrics (`get-financials.ts`), SEC filings (`read-filings.ts`), stock screener (`screen-stocks.ts`), ASEAN market data for IDX/Bursa/SGX/SET/PSE via Yahoo Finance (`get-asean-data.ts`).

**`src/memory/`** — persistent memory backed by SQLite (`better-sqlite3`) + hybrid vector/BM25 search. `MemoryManager` singleton. Files in `.dexter/memory/`. Embed provider auto-detected (OpenAI → Google → Ollama). Memory injected into system prompt at agent creation, flushed to disk when context exceed threshold.

**`src/gateway/`** — WhatsApp gateway via `@whiskeysockets/baileys`. Receive inbound msgs, route to agent sessions, send replies. Group chats: buffer msgs until bot @mentioned, then send buffered history as context. Sessions persist across restarts via `src/gateway/sessions/store.ts`.

**`src/cron/`** — scheduled task runner (`croner`). Heartbeat jobs probe agent on schedule. Cron jobs survive gateway restarts via SQLite store `.dexter/cron/jobs.json` (gitignored — local runtime state). Active macro schedule: daily morning brief (08:00 WIB Mon-Fri, `asean-morning-brief` skill, all 13 modules), weekly deep dive (Monday 07:00 WIB, adds sovereign memo + Hormuz shock), monthly deep dive (1st of month 08:00 WIB, adds APBN realisasi + ULN/DSR + compound shock + backtest analog). Register/update via `scripts/add-*-cron.ts`.

**`src/skills/`** — extensible workflows as `SKILL.md` files w/ YAML frontmatter (`name`, `description`). LLM invokes skills via `skill` tool. Each skill runs at most once per query. Add new skill: drop `SKILL.md` anywhere under `src/skills/`.

### Context management (3 layers)

1. **Microcompact** (`src/agent/microcompact.ts`) — light per-turn trim before each LLM call
2. **Full compaction** (`src/agent/compact.ts`) — LLM summarizes all tool results to dense summary; replaces msg array with `[SystemMessage, HumanMessage(query + summary)]`
3. **Hard truncation** — fallback: drop oldest AI+Tool msg rounds

### Config & state

- User config: `.dexter/settings.json` (model, provider, memory) — gitignored
- Scratchpad (debug): `.dexter/scratchpad/*.jsonl` — one file per query, JSONL w/ `init`/`tool_result`/`thinking` entries
- Memory files: `.dexter/memory/` — markdown + `index.sqlite`
- Gateway debug log: `.dexter/gateway-debug.log`

## Macro Intelligence System

**Full ref: [`docs/MACRO.md`](docs/MACRO.md)** — read for 13-module specs, sources, thresholds, SCD weights, R&R framework map, APBN 2026 constants, Regime + Threshold Monitor.

Quick map: M1 BoP · M2 Sovereign Risk · M3 FX Defense · M4 Commodity · M5 Foreign Flow · M6 Narrative Divergence · M7 ASEAN RV · M8 Banking · M9 Market Stress · M10 Fiscal · M11 Domestic Pressure · M12 Political Risk · M13 ULN. **Silent Crisis Detector** (`silent_crisis_detector`) aggregates 13, weights sum 1.00 (fx_defense 0.16 heaviest). Top: `src/tools/macro/{module}-engine.ts`, registered in `registry.ts`.

**Persona VI Strategic Actor Registry (P1–P7)** — `src/tools/macro/strategic-context.ts`

Game-theoretic layer tracking strategic actors on predictable calendars. Each P-module injects a `scoreAdj` into the relevant macro module + emits Persona VI flags. Morris-Shin amplifier: approaching calendar event = investor re-coordination focal point.

| P | Actor | Feeds | File | Score Cap |
|---|-------|-------|------|-----------|
| P1 | Government Structure (UUD 1945 Pasal 8 succession) | M12 | `government-structure-monitor.ts` | +75 |
| P2 | Rating Agencies (Fitch/S&P/Moody's lag model + DIM) | M2 | `rating-agency-monitor.ts` | +20 |
| P3 | OPEC+ Calendar (Saudi floor + Russia Cournot) | M4 | `opec-meeting-calendar.ts` | +10 |
| P4 | IMF Article IV (upstream sovereign signal + FCL game) | M2+M10 | `imf-article-iv-monitor.ts` | +12/+10 |
| P5 | Index Events (MSCI quarterly / LQ45 / FTSE EM) | M5 | `index-event-calendar.ts` | +5 |
| P6 | Major Event Calendar (Davos/G7/JH/IMF Annual/G20/ASEAN) | M12 | `major-event-calendar.ts` | +8 |
| P7 | BUMN/Danantara offshore + HSC reform | M5+M6 | `bumn-privatization-monitor.ts` | +8/+6 |

`computeStrategicContext()` — unified async entry point; calls P2 async (CDS from DB), rest sync. LLM tool: `persona_vi_strategic_context` (registered in `registry.ts`, `concurrencySafe: true`). `morning-check.ts` runs Persona VI section after Morris-Shin alert (after 13 modules complete so DB has fresh CDS/Brent). Convergence risk: `low/moderate/elevated/critical` based on active P-module count (3+ = elevated).

**APBN 2026 macro constants** — 3-layer architecture (UU → Lapsem → Realisasi):

| Layer | Kurs (IDR/USD) | ICP (USD/bbl) | Subsidi+Komp Energi | Status |
|---|---|---|---|---|
| **UU No.17/2025** (legal benchmark) | **16,500** | **$70** | Rp338T | Disahkan DPR 22 Okt 2025 |
| **Lapsem Jun 2026** (operational benchmark) | **17,500** | **$83** | **Rp500T** | Revisi via Laporan Semester I; disampaikan ke DPR Jun 2026; bukan UU baru (tidak ada APBN-P) |
| **Realisasi YTD Nov 2026** | **17,529** (avg) / **18,154** (EOP 12 Nov) | **$94.4** (avg Oct) | Rp415.8T (93% of Rp500T) | Sumber: Kemenkeu APBN KiTa Nov 13-14 2026 |

Verbatim Plt. DJA Hidayat Amir (APBN KiTa, Nov 14 2026): *"Yang menonjol adalah nilai tukar waktu itu. Dari Rp 16.500 menjadi Rp 17.500 dan juga harga minyak mentah dunia, dari US$ 70 per barel menjadi US$ 83 per barel."*

**Code uses Lapsem (17,500) as baseline** — not UU (16,500) — for all GDP USD conversions and stress comparisons. Narrative divergence engine (M6) keeps UU 16,500 as reference because divergence measures gap from original legislative commitment.

**Other APBN 2026 UU constants:** GDP growth 5.4% | CPI 2.5% | SBN 10Y 6.9% | Revenue 3,153.6T | Spending 3,842.7T | Deficit 2.68% GDP | Post-efisiensi spending ~3,534.7T | GDP 25,714.2T. BI Rate: 6.25% (Jul 2026: 5.50%→5.75%; Nov 17-18 2026 RDG: 5.75%→6.00% +25bps; Dec 15-16 2026 RDG: 6.00%→6.25% +25bps — rupiah defense). DFR 5.50%, LF 7.00%. Cumulative 2026 hikes: 150bps from 4.75% (Jan 2026). Term premium ~0.65% (APBN SBN 6.9% − BI Rate 6.25%); market ~1.46% (SBN 7.712% − 6.25%).

## Backtest System

Walk-forward historical validation vs 6 Indonesia crisis events (2013–2023). No lookahead bias — z-scores use only data up to date t.

**Run:** `bun scripts/run-backtest.ts [startDate] [endDate] [crisisId,...]`
Default range: 2012-01-01 → today. Crisis IDs: `taper_tantrum_2013`, `china_devaluation_2015`, `em_selloff_2018`, `covid_crash_2020`, `fed_tightening_2022`, `dollar_surge_2023`.

**Files under `src/tools/macro/backtest/`:**
- `crisis-calendar.ts` — 6 `CrisisEvent` records w/ startDate/peakDate/endDate/idrDepreciationPct
- `historical-loader.ts` — Yahoo Finance daily OHLCV for 11 indicators (7d cache) + WGB sovereign CDS (3d cache); both loaded parallel via `Promise.allSettled`
- `replay-engine.ts` — `computeSignals()` walk-forward z-score engine; produces `ModuleSignalAtDate[]`
- `signal-validator.ts` — `validateCrisis()` per crisis, 180d pre-crisis window; `formatBacktestReport()` markdown output
- `types.ts` — `CrisisEvent`, `BacktestPoint`, `ModuleSignalAtDate`, `CrisisValidation`, `BacktestResult`

**Replay engine composite weights (sum 1.0):**
FX Defense 0.30 | Commodity Cushion 0.25 | Foreign Flow 0.15 | Sovereign (CDS+SBN) 0.10 | VIX 0.10 | DXY 0.10

**Sovereign module (weight 0.10):** composite of 2 sources — CDS 5Y (60%) + SBN 10Y yield (40%). Both z-scored; z>0 = stress. When both avail (2018+): `round(cdsStress × 0.6 + sbnStress × 0.4)`. Pre-2018: SBN yield only. Neither: neutral 30.

**Sovereign data sources:**
- CDS 5Y: WorldGovernmentBonds.com (`fetchIndonesiaCdsHistoricalWgb`). Playwright intercepts POST to `wp-json/common/v1/historical`. ~2618 daily bars from 2018-09-20. Cache: `.dexter/cache/backtest/indonesia_cds_5y_bps_wgb` (3d TTL).
- SBN 10Y yield: WGB Playwright (`fetchSbn10yHistoricalWgb`, `bond-historical-data/indonesia/10-years/`), coverage from ~Sep 2016. Pre-2016 gap: no free API covers Indonesia 10Y history (Indonesia not OECD full member — FRED/World Bank lack series; Stooq/Investing.com need JS bot-protection bypass). Crises 2013/2015 pre-crisis use neutral sovereign baseline (30) — still caught via FX/commodity/flow modules. Cache: `.dexter/cache/backtest/indonesia_sbn10y_pct` (3d TTL).

**Alert thresholds in backtest:** composite ≥75 = RED, ≥55 = ORANGE, ≥35 = YELLOW. Pre-crisis validator window: 180d.

**Latest results (2026-09-16):** 100% hit rate (6/6 crises) | 173d avg YELLOW lead time | 4.9% false positive rate | Peak scores: 2013=81, 2015=75, 2018=91, 2020=96, 2022=91, 2023=89. Re-run (`bun scripts/run-backtest.ts`) only after changes to `backtest/historical-loader.ts`, `replay-engine.ts`, or `signal-validator.ts` — scores stable between engine changes.

## Environment variables

```
# LLM providers (at least one required)
OPENAI_API_KEY
ANTHROPIC_API_KEY
GOOGLE_API_KEY
XAI_API_KEY
OPENROUTER_API_KEY
OLLAMA_BASE_URL          # default: http://127.0.0.1:11434

# Financial data
FINANCIAL_DATASETS_API_KEY
EODHD_API_KEY              # EODHD — USDIDR tertiary fallback + IHSG price (IDR.FOREX, JKSE.INDX)

# Web search (Exa preferred, Tavily fallback, LangSearch last resort)
EXASEARCH_API_KEY
TAVILY_API_KEY

# Jina Reader — web_fetch fallback for 403/bot-protected pages + PDF parsing (r.jina.ai)
# Auto-triggered when direct fetch returns non-2xx or URL is a .pdf.
# Free tier: 200 req/day unauthenticated. Optional API key for higher limits.
JINA_API_KEY                 # optional — free tier works without it; r.jina.ai/APIKEY dashboard

# Social media (X/Twitter API v2 — Module 12 real-time unrest signal)
X_BEARER_TOKEN             # X API v2 Bearer Token; requires Basic plan ($100/mo) for recent search

# BBM price overrides — update immediately when Kepmen ESDM announces hike (no redeploy)
PERTALITE_PRICE_IDR        # default 10000 (Kepmen ESDM 245.K/MG.01/MEM.M/2022)
SOLAR_PRICE_IDR            # default 6800
PERTAMAX_PRICE_IDR         # default 16250 (non-subsidi, +Rp3,950 Jun 10 2026)
PERTAMAX_GREEN_PRICE_IDR   # default 17000 (RON 95, +Rp4,100 Jun 10 2026)

# Solar biodiesel blend + Russia crude discount — update when ESDM/APROBI announces realisasi
# B50 mandate Jul 1 2026 (Permen ESDM). FAME from CPO ($1,117/MT) costlier than MOPS Gasoil → B50 gap > B40.
SOLAR_BLEND_RATIO          # 0.40=B40, 0.45=B45 (de-facto), 0.50=B50 full mandate; used in M11 solar cost recovery
# Russia crude discount: Pertamina confirmed bulk ESPO/Urals delivery; update when Lemigas/ESDM confirms volume.
# Conservative est. $3.1/bbl (uncertain 20% share), full est. $6.25/bbl (50% confirmed). Default: 0 (no discount).
RUSSIA_CRUDE_DISCOUNT_USD  # USD/bbl effective discount on Pertamina crude input cost; used in domestic-pressure-engine

# BI DNDF outstanding — annual manual update (no automated scrape path exists)
# DNDF NOT in SULNI (SULNI = external debt stats only). DNDF is on BI's OWN balance sheet.
# Source: BI Laporan Keuangan Tahunan (LKT) — neraca BI + catatan instrumen derivatif.
#   Published Mar–Apr each year for prior fiscal year. Note number varies year-to-year.
#   Satu-satunya sumber resmi; tidak ada publikasi bulanan/mingguan DNDF outstanding.
# Historical: 2018 peak ~$17bn; 2023 ~$5-10bn; 2026 H1 (active IDR defense) est. $8-12bn.
# Update when BI publishes LKT (Mar/Apr annually for prior year). Current: est. Jun 2026.
BI_DNDF_OUTSTANDING_BN     # USD billion — effectiveReserves = cadev − DNDF in FX Defense engine

# M13 ULN manual pin — from BI SULNI quarterly press release (~6 wk after quarter end)
# World Bank API lags 12-18 months for Indonesia — env override is primary fresh source.
# Update when BI publishes SULNI quarterly (Q1→Jun, Q2→Sep, Q3→Dec, Q4→Mar).
ULN_DSR_PCT                # World Bank basis (DT.TDS.DECT.EX.ZS, exports+GNI denominator); threshold 25%; current 16.64 (WB 2025 — latest published)
                           # NOTE: ULN engine now prefers SULNI Tier-1 auto-fetch (sulni-dsr.ts). Set ULN_DSR_PCT only as WB-basis emergency pin.
                           # SULNI Tier-1 Q3-2026 = 13.31% — auto-fetched via ZIP; threshold 19.5% (calibrated = 25%/1.27).
ULN_SHORTTERM_PCT          # short-term debt as % of total ULN; current 15.74 (SULNI Q3 2026 Nov 16)
SULNI_DSR_TIER1_PCT        # EMERGENCY: SULNI TabI.7 DSR Tier-1 Annualized (%; calibrated threshold 19.5%); env-always-wins over ZIP auto-fetch
                           # Use ONLY when sulni-dsr.ts ZIP download fails (BI network block, ZIP format change). Normal path: auto-fetch.

# M5 MSCI classification manual pin — env ALWAYS WINS when set (DNDF pattern)
# Default (no env set): downgrade_risk — Standalone consultation launched Oct 15 2026.
# Set to 'confirmed' ONLY if MSCI explicitly reverses (P<15% per Thread 23).
# Values: 'confirmed' | 'under_review' | 'downgrade_risk'
# Standalone timeline: consultation→Apr 30 2027, decision→Jun 30 2027, impl→Sep-Dec 2027
MSCI_CLASSIFICATION_STATUS # current: downgrade_risk (Oct 15 2026 Standalone consultation)
# MSCI milestone countdown — update as milestones pass (msci-countdown.ts reads this)
# Nov 12 2026: MSCI November Index Review (confirm Standalone parameters)
# Apr 30 2027: consultation closes → MSCI_REVIEW_DATE=2027-04-30
# Jun 30 2027: final decision → MSCI_REVIEW_DATE=2027-06-30
MSCI_REVIEW_DATE           # ISO date for msci-countdown.ts milestone tracking; default 2026-11-12 then operator updates
MSCI_SAIR_DATE             # ISO date of current SAIR target; default 2026-11-12. After Nov 12 passes → set 2027-05-XX (May SAIR). Used by M5 sairBonus (+5/+10), M7 countdown chip, dashboard Kreps chip.
MSCI_REVERSAL_PROBABILITY_OVERRIDE  # decimal 0.00–1.00; env-always-wins over auto-formula (pReversal = 1 − (0.85 + 0.10 × consultationProgress))
                                    # Leave UNSET for auto. Set post-SAIR if language diverges from formula trajectory:
                                    #   SAIR confirms definitive timeline → 0.06–0.08 (faster decline)
                                    #   SAIR softens unexpectedly → 0.18–0.25 + set MSCI_CLASSIFICATION_STATUS=under_review
                                    # NOTE: dashboard P(reversal) now uses condition-based formula (see below); this override affects M5 engine only.

# M5 MSCI Reform Conditions — 5 conditions from Fernandez Nov 10 2026 Prabowo call (Bloomberg Nov 23 2026)
# Values: 'pending' | 'partial' | 'met' — env always wins; shown as status chips in /bs MSCI panel.
# P(reversal) dashboard formula: base(calendar) + met×7pp + partial×3pp + 5pp(Fernandez Nov10 confirmed)
# Update immediately when OJK/Presiden/MSCI announce concrete action on each condition.
# Default: all 'pending' — none confirmed as of Nov 23 2026.
MSCI_REFORM_OJK_BOARD      # Remove political affiliates from DK OJK (Fernandez direct condition)
MSCI_REFORM_INVESTOR_COMMS # Improve investor communication with foreign institutions (Fernandez direct)
MSCI_REFORM_HSC_RULES      # Clearer HSC disclosure rules (Fernandez direct)
MSCI_REFORM_LQ45           # Transparent LQ45 criteria/timing (Fernandez direct)
MSCI_REFORM_CRIMINAL       # Criminal cases beyond largest names (Mirae + Prabowo enforcement pledge)

# M5 SBN foreign ownership — DJPPR TCP-blocks non-Indonesian IPs intermittently (geo-IP / govt firewall).
# Source: DJPPR daily page https://djppr.kemenkeu.go.id/kepemilikansbndomestikyangdapatdiperdagangkan
# or Kemenkeu/BI press releases. Range 5–50%; current ~14% (mid-2026). Freshness target ≤5d.
# Update when Playwright DJPPR fetch fails (health-check shows sbn_foreign_ownership_pct YELLOW).
SBN_FOREIGN_OWNERSHIP_PCT  # % non-resident SBN holdings; e.g. 14.2; env wins over Playwright/PDF scrape

# M8 Banking manual pin — from OJK SPI monthly press release (~30-45 days after month end)
FINTECH_NPL_PCT            # P2P lending NPL gross %; OJK WAF blocks auto-scrape; current 5.0 (Jun 2026)
BANK_PDN_PCT               # OJK PDN (Posisi Devisa Neto) as % of regulatory capital; OJK WAF blocks scrape; Exa/Tavily miss Oct 2026+; source: OJK SPI monthly or bisnis.com/kontan.co.id; range 0–20%; env-always-wins

# New data sources — env always wins when set (mirrors DNDF pattern)
# M4 Commodity
CHINA_PMI_MANUFACTURING    # Caixin/NBS China mfg PMI (e.g. 49.5); set when Exa/Tavily parse fails; monthly release Caixin ~1st biz day, NBS ~last biz day
# M12 Political Risk
PRABOWO_APPROVAL_PCT       # EMERGENCY override only — VPI now auto-fetches 3m rolling median from DB (sources/approval-rating.ts).
                           # Set ONLY when Exa/Tavily parse fails AND no DB data for current month.
                           # Normal path: backfill-approval-history.ts populates DB; morning-check refreshes.
                           # Source hierarchy: env > DB cache (30d) > Exa media scrape > Tavily > null.
# M8 Banking — D-D depositor concentration
LPS_DEPOSIT_COVERAGE_PCT   # % of total deposit VALUE insured by LPS (e.g. 16.5); from LPS quarterly siaran pers; fires D-D condition when <15% (uninsured >85%); structural baseline ~16% → condition normally off
# M3 FX Defense — SRBI auction
SRBI_BID_COVER_RATIO       # bid-cover ratio (e.g. 2.1); emergency pin when Exa/Tavily parse fails; daily SRBI freshness gate 1d
# M5 Foreign Flow
USDIDR_NDF_1M_RATE         # offshore IDR NDF 1-month rate (IDR/USD, e.g. 18200); update when Exa parse fails
# M8 Banking
HIMBARA_AT1_SECONDARY_PCT  # HIMBARA AT1 secondary price (% of par, e.g. 87.5); <80=stress, <90=watch
# M8 D-D backstop precision (Gap D long-term) — from LPS Laporan Tahunan (lps.go.id), published ~Apr each year
# Historical: 2022=2.87%, 2023=2.94%, 2024=est.3.1% (trend rising). Threshold <2%=LOW backstop.
# OR backstop triggered by M10 fiscal stress (APBN deficit >4.5%) — whichever fires first.
LPS_FUND_ADEQUACY_PCT      # LPS "Tingkat Kecukupan Dana" %; updates M8 D-D condition 6 precision
# M8 Banking — IndONIA compounded 30d rate (BI direct, daily 19:30 WIB)
# Source: bi.go.id/en/fungsi-utama/moneter/indonia-jibor/default.aspx (Playwright)
# env-always-wins when Playwright fails. Last known: 6.18682% (Aug 11 2026, BI SEKI TABEL1_25_1.pdf).
# Update when morning-check Playwright run succeeds; or pin manually from BI JIBOR page.
BI_INDONIA_COMPOUNDED_30D_PCT  # e.g. 6.18682; env_manual source; range 2–12%
# M8 Banking — BI GWM (Giro Wajib Minimum) required reserve ratio
# Source: BI press release + Exa media. Time series stored in DB (bi_gwm_pct).
# Signal: level (<7%=loose, 7-9%=normal, >9%=tight) + direction (hike=stress, cut=relief) + LDR interaction.
# Latest: 7.0% (cut from 9.0% on Oct 23 2026). Update when BI announces GWM change.
BI_GWM_PCT                 # required reserve ratio %; env-always-wins over DB cache; e.g. 7.0
# M10 Fiscal — APBN KiTa monthly pressconf (env always wins; upsert to DB on engine run)
# Published ~10th of following month. Set from Kemenkeu konpers slides (Suahasil Nazara).
# Latest: Nov 2026 YTD — Deficit Rp464.7T (67.4% pagu), Spending Rp3,383.7T (88% pagu). Suahasil konpers Dec 14.
APBN_DEFICIT_YTD_IDR_T   # IDR triliun; e.g. 464.7; backfill via scripts/backfill-apbn-spending-deficit-history.ts
APBN_SPENDING_YTD_IDR_T  # IDR triliun; e.g. 3383.7; engine uses this if DB apbn_spending_monthly_trn unavail
# M9 Market Stress
IDX_LAST_CIRCUIT_BREAKER_DATE  # YYYY-MM-DD; update when circuit breaker fires (−8% intraday halt); flag active 30d
IDX_SHORT_SELL_VOLUME_IDR_BN   # IDR billions; manual pin when you see figure in media/terminal (IDX Oct 2026 feature, media coverage thin)
# IDX Cloudflare bypass — idx.co.id blocks headless Playwright ("Attention Required" tier)
# Run FlareSolverr then set this env for direct IDX page scraping:
#   docker run -p 8191:8191 ghcr.io/flaresolverr/flaresolverr:latest
FLARESOLVERR_URL               # e.g. http://localhost:8191 — enables fetchViaFlareSolverr() in idx-short-selling.ts + idx.ts (GetStockSummary)
# IDX Cloudflare bypass alternative (no Docker): pip install curl_cffi → python3 with chrome131 profile
# Used by idx.ts fetchIdxForeignFlowDirect() Path C. Verified bypass profile: chrome131 (Nov 2026).
# GetStockSummary: sums ForeignBuy×Close per stock (Regular board only). Non-regular aggregate (GetForeignSummary) = 503.

# ── New indicators (added Dec 2026) — env always wins when set ────────────────
# Run: bun scripts/refresh-new-indicators.ts (or add to cron after morning-check)
# M4 Commodity
NICKEL_LME_PRICE_USD_TON   # LME nickel spot USD/ton; Yahoo NI=F primary → Exa fallback; range 5,000–100,000
# M2 Sovereign
# cds_1y_bps: auto-fetched via WGB Playwright (fetchCds1yWgb in sovereign-scraper.ts). No env pin needed.
# M9 Market
# ihsg_volume_daily: written by idx-closing-check.ts cron (16:05 WIB Mon-Fri). No env pin.
# ihsg_realized_vol_30d_pct: computed from ihsg_close_daily DB (≥20 closes). No env pin.
# M10 Fiscal
SBN_YTD_ISSUANCE_PCT       # SBN YTD issuance as % annual target; DJPPR quarterly konpers; range 10–150%
BPDPKS_FUND_BALANCE_IDR_T  # BPDPKS CPO levy fund balance IDR triliun; B50 mandate sustainability; range 0.5–200
# M1 BOP
FDI_NET_BN_QUARTERLY       # BKPM net FDI inflows quarterly USD billion; range −50–100
# M8 Banking
BI_PUAB_ON_PCT             # BI PUAB overnight rate %; Exa primary → BI direct fallback; range 1–15
# M12 Political Risk
DPR_APPROVAL_PCT           # DPR institutional approval % (Indikator Politik/LSI monthly survey); range 10–90
REGIONAL_CONFLICT_SCORE    # Papua/separatism incident score 0–100 (incident count × 5, weekly Exa)
PRESS_FREEDOM_RANK         # RSF World Press Freedom Index rank (annual); Indonesia ~100/180; range 50–180
# M11 Domestic
BPS_RETAIL_SALES_GROWTH_PCT  # BI SPE retail sales growth YoY %; range −30–50
# M12 Social
GINI_COEFFICIENT           # BPS Gini coefficient (annual March survey); Indonesia ~0.37–0.40; range 0.25–0.65

# ── Persona VI Strategic Actor Registry (P1–P7) ──────────────────────────────
# Full docs in env.example. All optional — calendar inferred from defaults.
# Env always wins. Update immediately when each actor makes a material announcement.

# P1 Government Structure Monitor (M12 → +10/+20/+25/+75 max)
PRESIDENT_STATUS           # active | vacant | acting (default: active)
VP_STATUS                  # active | vacant | resigned (Gibran mundur Nov 2026 → resigned)
VP_VACANCY_DATE            # ISO date VP seat became vacant; default 2026-11-12 (Gibran); pattern: *_VACANCY_DATE for any official
CARETAKER_MODE             # true activates tripartite scoring (+25 M12)
MENKEU_NAME                # → M10; default: Suahasil Nazara (R6 Sep 14 2026)
MENKOPOLHUKAM_NAME         # → M12; default: Dudung Abdurachman (R7 Oct 1 2026)
MENKOPEREKONOMIAN_NAME     # → M10/M13; default: Airlangga Hartarto (unchanged)
MENKO_HILIRISASI_NAME      # → M4/M11 BBM/energi; default: Bahlil Lahadalia (R7 Oct 1 2026, merangkap ESDM)
BPI_DANANTARA_CHIEF        # → M5/M6 DIM offshore; default: Rosan Roeslani (unchanged)
# Reshuffle history Kabinet Merah Putih (update when reshuffle occurs):
# R1 Feb 19 2025 — Mendiktisaintek: Satryo → Brian Yuliarto
# R2 Sep 8  2025 — Menko Polkam: Budi Gunawan dicopot
# R3 Sep 17 2025 — Menko Polkam: Djamari Chaniago; Menpora: Erick Thohir
# R4 Oct    2025 — Wamen Dagri + Wamen Kesehatan
# R5 Apr 27 2026 — 6 jabatan (Menteri LH + others)
# R6 Sep 14 2026 — Menkeu: Purbaya → Suahasil Nazara
# R7 Oct 1  2026 — 18 pejabat: Menko Polkam Dudung Abdurachman, Menko Hilirisasi+ESDM Bahlil,
#                  Menko PMK Sugiono, Menlu Arrmanatha Nasir, Kapolri Suyudi Ario Seto,
#                  KSP Listyo Sigit Prabowo, Wamen Menkeu x2 (Nurkolisoh + Luky Afirman)

# P2 Rating Agency Monitor (M2 → cap +20) — update immediately on any rating action
FITCH_SOVEREIGN_RATING     # e.g. BBB | BBB- | BB+
FITCH_SOVEREIGN_OUTLOOK    # stable | negative | watch_negative | watch_positive | positive
FITCH_LAST_ACTION_DATE     # ISO date; default 2026-04-16; Fitch reviews Apr/Oct
SP_SOVEREIGN_RATING        # S&P Indonesia sovereign (note: SP_ prefix not S_P_)
SP_SOVEREIGN_OUTLOOK       # default: stable; S&P reviews May/Nov
SP_LAST_ACTION_DATE        # default 2026-05-21
MOODYS_SOVEREIGN_RATING    # Moody's scale (Baa2 ≈ BBB); auto-normalized internally
MOODYS_SOVEREIGN_OUTLOOK   # default: stable; Moody's reviews Jan/Jul
MOODYS_LAST_ACTION_DATE    # default 2026-07-15

# P3 OPEC+ Meeting Calendar (M4 → cap +10, floor −5)
OPEC_NEXT_MEETING_DATE     # ISO date; default 2027-06-02
OPEC_LAST_DECISION         # hold | cut | hike | extraordinary; default: hold
OPEC_LAST_DECISION_DATE    # default 2026-12-05
OPEC_CUTS_ACTIVE_MBPD      # active voluntary cuts vs Oct 2022 baseline; default 3.66
SAUDI_BREAKEVEN_USD        # Saudi fiscal spending breakeven USD/bbl; default 85
RUSSIA_CHEATING_SIGNAL     # true when tanker/satellite data confirm overproduction

# P4 IMF Article IV Monitor (M2 cap +12 + M10 cap +10)
IMF_ARTICLE4_LAST_REPORT_DATE   # default 2026-04-10
IMF_ARTICLE4_FISCAL_ASSESSMENT  # favorable | neutral | concerned | critical; default: neutral
IMF_ARTICLE4_GDP_FORECAST       # IMF GDP growth forecast %; default 5.1
IMF_FCL_ELIGIBLE                # true (Indonesia historically eligible)
IMF_FCL_REQUESTED               # false (distress signal if set true)

# P5 Index Event Calendar (M5 → cap +5) — update when IDX/MSCI formally announces
MSCI_NEXT_REBALANCING_DATE      # ISO date of next MSCI quarterly effective date
MSCI_NEXT_REBALANCING_AUM_USD_BN # est. passive outflow ($bn); set when MSCI announces
LQ45_NEXT_REBALANCING_DATE      # IDX LQ45 reconstitution effective date
LQ45_REMOVAL_TICKERS            # comma-separated tickers (e.g. GOTO,BUKA)
FTSE_NEXT_REBALANCING_DATE      # FTSE EM semi-annual reconstitution effective date
FTSE_REMOVAL_TICKERS            # comma-separated tickers removed from FTSE EM (e.g. MDKA,TINS)
MSCI_REMOVAL_TICKERS            # comma-separated tickers removed from MSCI index (e.g. BRPT,BRMS)
# watchTickers = union of LQ45+FTSE+MSCI removals — drives /ownership Anomalies badge + Network dashed ring

# P6 Major Event Calendar (M12 → cap +8) — calendar inferred; override when schedule confirmed
DAVOS_NEXT_DATE            # Davos/WEF Annual Meeting start; default ~Jan 20
G7_NEXT_SUMMIT_DATE        # G7 Leaders Summit; default ~Jun 8
JACKSON_HOLE_NEXT_DATE     # Jackson Hole Symposium; default ~Aug 21
IMF_WB_ANNUAL_DATE         # IMF/WB Annual Meetings; default ~Oct 13
G20_NEXT_SUMMIT_DATE       # G20 Leaders Summit; default ~Nov 18
ASEAN_NEXT_SUMMIT_DATE     # Next ASEAN Summit (nearest)

# P7 BUMN / Danantara / HSC Reform (M5 cap +8 + M6 divergence check)
DANANTARA_OFFSHORE_AUM_USD_BN  # $bn deployed offshore; update when Rosan announces
DANANTARA_OFFSHORE_DATE        # ISO date of latest offshore commitment
DANANTARA_DEPLOYMENT_STATUS    # announced | deploying | deployed | unknown
BUMN_IPO_PIPELINE              # TICKER:YYYY-MM-DD:sizeUsdBn,... (e.g. BBNI:2027-03-15:2.0)
# MSCI_REFORM_HSC_RULES already above (P7 reads that existing env var)

# Brent ICP threshold alert — crontab every 4h, macOS notification + flag file
BRENT_ALERT_THRESHOLD      # USD/bbl — default 99 (warn $1 before Bahlil $100 commitment breaks)
BRENT_ALERT_COOLDOWN_H     # hours between repeat alerts — default 12 (anti-spam)

# LangSmith tracing (optional)
LANGSMITH_API_KEY
LANGSMITH_ENDPOINT
LANGSMITH_PROJECT
LANGSMITH_TRACING

# Macro intelligence (optional — free sources used as fallback)
BLOOMBERG_API_URL        # Bloomberg B-PIPE REST proxy URL
BLOOMBERG_API_KEY        # Bearer token for Bloomberg proxy
REFINITIV_APP_KEY        # LSEG/Refinitiv app key
REFINITIV_USERNAME       # Refinitiv username
REFINITIV_PASSWORD       # Refinitiv password
BPS_API_KEY              # BPS WebAPI key (free at webapi.bps.go.id)
```

See `env.example` for full list.

## Conventions

- TypeScript ESM strict mode. No `any`.
- No logging unless requested.
- No README/docs files unless requested.
- CalVer versioning: `YYYY.M.D` (no zero-pad). Release via `bash scripts/release.sh [version]`.
- Tests colocated as `*.test.ts`, run via Bun built-in runner. Jest config exists for legacy only.