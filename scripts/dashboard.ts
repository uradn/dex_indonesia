/**
 * Dexter Macro Dashboard — localhost:6080
 * Bun HTTP server reading directly from .dexter/macro/macro.db
 * Run: bun scripts/dashboard.ts
 */
import { Database } from 'bun:sqlite';
import { join, dirname } from 'node:path';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import YahooFinance from 'yahoo-finance2';
import { silentCrisisDetector } from '../src/tools/macro/silent-crisis-detector.ts';
import { computeStrategicContext } from '../src/tools/macro/strategic-context.ts';
import {
  saveThesis, updateThesisStatus, getLatestThesis, getAllTheses,
  getLatestModuleScores, getModuleScoreHistory,
  computeCredibilityPrior, getAnnouncementOutcomes,
} from '../src/tools/macro/time-series-db.ts';
import type { ThesisRecord } from '../src/tools/macro/time-series-db.ts';
import {
  getHoldersForEmiten, getEmitenForInvestor, getForeignOwnershipSummary,
  getDeltaForEmiten, getAnomalies, getCrossHolderNetwork, getOwnershipStats,
  getEmitenHistory, getForeignMovers, getConcentrationRanking, getStateHoldings,
  getVelocityFlippers, getEntityGroups, getWashScreener,
  getInstitutionalSummary, getInstitutionalTimeline, getInstitutionalHoldings,
  getKnownVsDarkForeign, getInstitutionalFlowSignal, TRACKED_INSTITUTIONS,
  getFlagVelocity, getOwnershipFlagDiff, getCoordinationScore,
  getCoordinatedExits, getBlockTrades, getStateForeignDivergence,
  getForeignMarketTrend,
  getDailyForeignFlowSummary,
} from '../src/tools/ownership/ownership-db.ts';

const DB_PATH = join(import.meta.dir, '../.dexter/macro/macro.db');
const PORT = 6080;

// ── News cache (live Exa scan) ────────────────────────────────────────────────

type NewsHeadline = { headline: string; date: string; url: string; source: string };
type NewsCategory = 'political' | 'fiscal' | 'market' | 'fx' | 'banking';
type NewsCache = { updatedAt: string; headlines: Record<NewsCategory, NewsHeadline[]> };

const NEWS_CACHE_PATH = join(import.meta.dir, '../.dexter/macro/news-cache.json');
const NEWS_QUERIES: Record<NewsCategory, string> = {
  political: 'Indonesia demo protest Prabowo mahasiswa jurnalis unrest',
  fiscal: 'Indonesia APBN defisit fiskal Kemenkeu Suahasil',
  market: 'Indonesia IHSG JCI rupiah IDR foreign flow',
  fx: 'Indonesia rupiah Bank Indonesia cadev intervensi',
  banking: 'Indonesia bank NPL CAR SBN yield perbankan',
};

let newsCache: NewsCache | null = null;
let newsRefreshing = false;

// ── Ownership API caches (expensive full ownership_delta scans) ───────────────
let _coordScoreCache: { data: unknown; expireAt: number } | null = null;
const COORD_SCORE_TTL_MS = 5 * 60_000; // 5 min — 3 full table scans
let _institutionsCache: { data: unknown; expireAt: number } | null = null;
const INSTITUTIONS_TTL_MS = 5 * 60_000; // 5 min — monthly data, stable

// ── MSCI rebalancing news watch ──────────────────────────────────────────────
const MSCI_REBAL_CACHE_PATH = join(import.meta.dir, '../.dexter/cache/msci-rebal-news.json');
const MSCI_REBAL_CACHE_TTL_MS = 4 * 3_600_000; // 4h

const MSCI_REBAL_QUERIES: Record<string, string> = {
  BRPT: 'BRPT "Barito Pacific" MSCI rebalancing asing sell IDX November 2026',
  BRMS: 'BRMS "Bumi Resources Minerals" MSCI rebalancing sell November 2026',
  AVIA: 'AVIA MSCI Indonesia rebalancing November 2026 small cap',
  CTRA: 'CTRA Citraland MSCI rebalancing Indonesia November 2026',
  MTEL: 'MTEL Mitratel MSCI rebalancing Indonesia November 2026',
  EMTK: 'EMTK Elang Mahkota MSCI Indonesia November 2026',
  RAJA: 'RAJA Rukun Raharja MSCI Indonesia rebalancing 2026',
  WIFI: 'WIFI Solusi Sinergi MSCI Indonesia rebalancing 2026',
  _general: 'MSCI Indonesia rebalancing November 30 2026 IDX foreign sell outflow',
};

type MsciRebalCache = { updatedAt: string; results: Record<string, NewsHeadline[]> };
let msciRebalCache: MsciRebalCache | null = null;

function loadMsciRebalCache(): MsciRebalCache | null {
  if (msciRebalCache) return msciRebalCache;
  try {
    const raw = readFileSync(MSCI_REBAL_CACHE_PATH, 'utf8');
    msciRebalCache = JSON.parse(raw) as MsciRebalCache;
    return msciRebalCache;
  } catch { return null; }
}

async function getMsciRebalNews(code: string): Promise<NewsHeadline[]> {
  const cached = loadMsciRebalCache();
  const now = Date.now();
  const stale = !cached || (now - new Date(cached.updatedAt).getTime()) > MSCI_REBAL_CACHE_TTL_MS;
  if (!stale && cached!.results[code]) return cached!.results[code];

  const query = MSCI_REBAL_QUERIES[code] ?? MSCI_REBAL_QUERIES._general;
  const headlines = await fetchExa(query, 14);

  const existing = (stale ? {} : cached!.results) as Record<string, NewsHeadline[]>;
  existing[code] = headlines;
  const updated: MsciRebalCache = { updatedAt: new Date().toISOString(), results: existing };
  try {
    const dir = dirname(MSCI_REBAL_CACHE_PATH);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(MSCI_REBAL_CACHE_PATH, JSON.stringify(updated, null, 2));
  } catch {}
  msciRebalCache = updated;
  return headlines;
}

function loadNewsCache(): NewsCache | null {
  if (newsCache) return newsCache;
  try {
    newsCache = JSON.parse(readFileSync(NEWS_CACHE_PATH, 'utf8')) as NewsCache;
    return newsCache;
  } catch { return null; }
}

async function fetchExa(query: string, daysBack = 5): Promise<NewsHeadline[]> {
  const key = process.env.EXASEARCH_API_KEY;
  if (!key) return [];
  const end = new Date();
  const start = new Date(Date.now() - daysBack * 86400_000);
  const body = {
    query, numResults: 8, type: 'auto',
    startPublishedDate: start.toISOString().slice(0, 10),
    endPublishedDate: end.toISOString().slice(0, 10),
  };
  try {
    const res = await fetch('https://api.exa.ai/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify(body),
    });
    if (!res.ok) return [];
    const j = await res.json() as any;
    return ((j.results as any[]) ?? []).slice(0, 4).map(r => {
      let host = '';
      try { host = new URL(r.url ?? '').hostname.replace(/^www\./, ''); } catch {}
      return {
        headline: String(r.title ?? '').slice(0, 180),
        date: String(r.publishedDate ?? '').slice(0, 10),
        url: String(r.url ?? ''),
        source: host,
      };
    }).filter(r => r.headline);
  } catch { return []; }
}

async function refreshNews(): Promise<NewsCache> {
  const entries = await Promise.all(
    (Object.entries(NEWS_QUERIES) as [NewsCategory, string][])
      .map(async ([cat, q]) => [cat, await fetchExa(q)] as const)
  );
  const headlines = Object.fromEntries(entries) as Record<NewsCategory, NewsHeadline[]>;
  const cache: NewsCache = { updatedAt: new Date().toISOString(), headlines };
  const dir = dirname(NEWS_CACHE_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(NEWS_CACHE_PATH, JSON.stringify(cache, null, 2));
  newsCache = cache;
  return cache;
}

function briefHeadline(h?: NewsHeadline): string {
  if (!h || !h.headline) return '';
  const src = h.source ? ` (${h.source}${h.date ? `, ${h.date}` : ''})` : '';
  return `"${h.headline}"${src}`;
}

// ── SCD on-demand state ───────────────────────────────────────────────────────

type ScdStatus = 'idle' | 'running' | 'done' | 'error';
let scdState: { status: ScdStatus; result?: string; error?: string; startedAt?: string; completedAt?: string } = { status: 'idle' };

function triggerScd(): void {
  if (scdState.status === 'running') return;
  scdState = { status: 'running', startedAt: new Date().toISOString() };
  (silentCrisisDetector as any).invoke({ query: 'full silent crisis scan' })
    .then((raw: string) => {
      let result = raw;
      try { const p = JSON.parse(raw); if (p?.data?.analysis) result = p.data.analysis; } catch {}
      scdState = { status: 'done', result, startedAt: scdState.startedAt, completedAt: new Date().toISOString() };
    })
    .catch((e: Error) => {
      scdState = { status: 'error', error: String(e), startedAt: scdState.startedAt, completedAt: new Date().toISOString() };
    });
}

// ── Price impact cache (Yahoo Finance, 7d TTL) ────────────────────────────────

const _yf = new YahooFinance({ suppressNotices: ['yahooSurvey'] });
const _priceCache = new Map<string, { pct: number | null; fetchedAt: number }>();
const PRICE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function fetchPriceImpact(codes: string[], snapshotDate: string): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  const dateMs = new Date(snapshotDate).getTime();
  const period1 = new Date(dateMs - 35 * 86400_000);
  const period2 = new Date(Math.min(dateMs + 2 * 86400_000, Date.now()));

  await Promise.allSettled(codes.map(async (code) => {
    const key = code + '|' + snapshotDate;
    const cached = _priceCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < PRICE_CACHE_TTL_MS) { out[code] = cached.pct; return; }
    try {
      const chart = await _yf.chart(code + '.JK', { period1, period2, interval: '1d' });
      const quotes = (chart.quotes ?? []).filter(q => q.close != null);
      if (quotes.length < 2) { out[code] = null; _priceCache.set(key, { pct: null, fetchedAt: Date.now() }); return; }
      const first = quotes[0].close!;
      const last = quotes[quotes.length - 1].close!;
      const pct = first === 0 ? null : Math.round((last / first - 1) * 1000) / 10;
      out[code] = pct;
      _priceCache.set(key, { pct, fetchedAt: Date.now() });
    } catch {
      out[code] = null;
      _priceCache.set(key, { pct: null, fetchedAt: Date.now() });
    }
  }));

  return out;
}

// ── DB helpers ────────────────────────────────────────────────────────────────

function openDb(): Database {
  return new Database(DB_PATH, { readonly: true });
}

function getLatest(db: Database, indicators: string[]): Record<string, { value: number; date: string; unit: string }> {
  const result: Record<string, { value: number; date: string; unit: string }> = {};
  for (const ind of indicators) {
    const row = db.query<{ value: number; date: string; unit: string }, string>(
      `SELECT value, date, unit FROM macro_series WHERE indicator = ? ORDER BY date DESC, fetched_at DESC LIMIT 1`
    ).get(ind);
    if (row) result[ind] = row;
  }
  return result;
}

function getSeries(db: Database, indicator: string, days = 90): Array<{ date: string; value: number }> {
  const since = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  return db.query<{ date: string; value: number }, [string, string]>(
    `SELECT date, AVG(value) as value FROM macro_series WHERE indicator = ? AND date >= ? GROUP BY date ORDER BY date ASC`
  ).all(indicator, since);
}

// ── Snapshot API ──────────────────────────────────────────────────────────────

const SNAPSHOT_INDICATORS = [
  'usdidr_spot', 'bi_rate_pct', 'sbn_10y_yield_pct', 'indonesia_cds_5y_bps',
  'cds_velocity_bps_week', 'dxy_index', 'vix_level', 'ust_10y_yield_pct',
  'eido_price', 'idx_foreign_net_buy_idr_bn', 'sbn_foreign_ownership_pct',
  'srbi_bid_cover_ratio', 'srbi_outstanding_trn_idr',
  'brent_price_usd', 'dubai_crude_spot_usd', 'brent_dubai_spread_usd',
  'bbm_subsidy_gap_idr_liter', 'bbm_cost_recovery_idr_liter',
  'solar_subsidy_gap_idr_liter', 'solar_cost_recovery_idr_liter',
  'pertalite_price_idr_liter', 'solar_price_idr_liter', 'pertamax_price_idr_liter', 'pertamax_green_price_idr_liter',
  'bi_fx_reserves_bn', 'trade_balance_bn', 'exports_bn', 'imports_bn',
  'bank_npl_gross_pct', 'bank_car_pct', 'bank_ldr_pct', 'indonia_3m_pct', 'indonia_compounded_30d_pct',
  'unemployment_rate_pct', 'inflation_cpi_pct', 'gdp_growth_pct',
  'greenspan_guidotti', 'uln_dsr_pct', 'uln_gdp_ratio_pct',
  'pihps_beras_medium_idr', 'pihps_cabai_rawit_merah_idr', 'pihps_cabai_merah_kriting_idr',
  'pihps_bawang_merah_idr', 'pihps_minyak_goreng_idr', 'pihps_telur_ayam_idr',
  'pihps_daging_sapi_idr', 'pihps_gula_pasir_idr',
  'nickel_price_usd', 'coal_etf_usd', 'cpo_price_myr', 'gold_price_usd',
  'copper_price_usd', 'silver_price_usd', 'natgas_price_usd',
  'steel_etf_usd', 'aluminum_price_usd', 'wti_price_usd',
  'fintech_npl_pct', 'ihsg_pe_ratio', 'idx_advance_decline_ratio',
  'asean_pe_ewm', 'asean_pe_ews', 'asean_pe_thd', 'asean_pe_ephe',
  // political risk (m12)
  'political_social_unrest_score', 'political_food_stress_score', 'political_stability_stress_score',
  'political_x_social_score', 'political_tavily_social_score',
  // asean fx (IDR + 5 peers)
  'usdmyr_spot', 'usdsgd_spot', 'usdthb_spot', 'usdphp_spot', 'usdvnd_spot',
  // asean fx drivers (unique)
  'usdidr_vol_30d', 'indonesia_pmi_manufacturing', 'indonesia_debt_gdp_pct',
  // m12 macro context (unique)
  'food_inflation_yoy_pct',
  // uln/gg page — full indicator set
  'uln_shortterm_pct', 'indonesia_external_debt_bn',
  'uln_yoy_growth_pct', 'uln_hedging_compliance_pct',
  // m10 subsidi realisasi
  'subsidi_energi_ytd_idr_t', 'subsidi_pupuk_ytd_idr_t',
  // m6 morris-shin signal precision
  'narrative_ms_cv_pct',
  // m4 eia inventory + rubber + hormuz ghost transit
  'us_crude_stocks_mmbbl', 'natural_rubber_price_usd',
  'hormuz_visible_traffic_pct_prewar', 'hormuz_ghost_transit_mbpd',
  // m8 bnpl/fintech lending (npl leading indicator 2-3q lag)
  'fintech_lending_outstanding_idr_t', 'fintech_lending_growth_yoy_pct',
  // m10 fiscal monthly realisasi + APBN KiTa YTD pressconf
  'apbn_revenue_monthly_trn', 'apbn_spending_monthly_trn', 'apbn_budget_balance_monthly_trn',
  'apbn_deficit_ytd_idr_t', 'apbn_spending_ytd_idr_t',
  // regime engine
  'ihsg_level',
  // m3 dndf — off-balance-sheet FX contingent liability
  'bi_dndf_outstanding_bn',
  // m5 msci classification — auto-detected post-Jun23 (0=confirmed, 1=under_review, 2=frontier)
  'msci_classification_numeric',
  // m10 MBG (Makan Bergizi Gratis) — Rp 335T APBN, 8.7% spending
  'mbg_realisasi_ytd_idr_t',
  // m4 + m10 biodiesel — B50 Jul 1 2026 mandate
  'b50_status_numeric', 'biodiesel_quota_kl_m', 'biodiesel_subsidy_ytd_idr_t',
  // m4 coal DMO + PLN supply
  'hba_price_usd_ton', 'coal_dmo_compliance_pct', 'pln_coal_secured_pct',
  // m12 PHK + relokasi
  'phk_workers_at_risk_30d', 'phk_events_30d_count', 'phk_ytd_kemnaker',
  // m12 presidential approval rating (VPI)
  'prabowo_approval_pct',
  // ks#2 policy response level (0=none,1=isolated,2=partial,3=full_package)
  'policy_response_level',
  // m4 china pmi — 6-8w lead signal for coal/nickel/CPO export demand
  'china_pmi_manufacturing',
  // m10 fiscal deficit — used on /rr page r-g section
  'apbn_deficit_pct_gdp',
  // m8 b-p spiral: AT1 secondary price; m7 written: asean pe discount
  'himbara_at1_secondary_pct', 'asean_pe_discount_pct',
];

const CHART_INDICATORS = [
  'usdidr_spot', 'indonesia_cds_5y_bps', 'sbn_10y_yield_pct',
  'eido_price', 'bbm_subsidy_gap_idr_liter', 'brent_price_usd',
  'bi_fx_reserves_bn', 'sbn_foreign_ownership_pct',
  'srbi_outstanding_trn_idr', 'srbi_bid_cover_ratio',
  'trade_balance_bn',
];

const ASEAN_FX = ['usdidr_spot', 'usdmyr_spot', 'usdsgd_spot', 'usdthb_spot', 'usdphp_spot', 'usdvnd_spot'];
const ASEAN_LABELS: Record<string, string> = { usdidr_spot: 'IDR', usdmyr_spot: 'MYR', usdsgd_spot: 'SGD', usdthb_spot: 'THB', usdphp_spot: 'PHP', usdvnd_spot: 'VND' };

function get30dAgo(db: Database, indicator: string): number | null {
  const since = new Date(Date.now() - 35 * 86400_000).toISOString().slice(0, 10);
  const until = new Date(Date.now() - 25 * 86400_000).toISOString().slice(0, 10);
  const row = db.query<{ value: number }, [string, string, string]>(
    `SELECT value FROM macro_series WHERE indicator = ? AND date BETWEEN ? AND ? ORDER BY date DESC LIMIT 1`
  ).get(indicator, since, until);
  return row?.value ?? null;
}

function buildSnapshot() {
  const db = openDb();
  try {
    const data = getLatest(db, SNAPSHOT_INDICATORS);
    // derived monetary
    const sbn = data['sbn_10y_yield_pct']?.value ?? null;
    const bi = data['bi_rate_pct']?.value ?? null;
    const termPremium = sbn !== null && bi !== null ? +(sbn - bi).toFixed(2) : null;
    const cds = data['indonesia_cds_5y_bps']?.value ?? null;
    const ust = data['ust_10y_yield_pct']?.value ?? null;
    const sbnUstSpread = sbn !== null && ust !== null ? Math.round((sbn - ust) * 100) : null;
    const usdidr = data['usdidr_spot']?.value ?? null;
    const usdidrVsApbn = usdidr !== null ? +(((usdidr - 16500) / 16500) * 100).toFixed(1) : null;
    // ASEAN FX 30d changes
    const aseanFx: Record<string, { current: number | null; prior30d: number | null; changePct: number | null; label: string }> = {};
    for (const ind of ASEAN_FX) {
      const current = data[ind]?.value ?? null;
      const prior = get30dAgo(db, ind);
      const changePct = current !== null && prior !== null && prior !== 0
        ? +((current - prior) / prior * 100).toFixed(2) : null;
      aseanFx[ind] = { current, prior30d: prior, changePct, label: ASEAN_LABELS[ind] };
    }
    const envFlags = {
      hasX: !!process.env.X_BEARER_TOKEN,
      hasTavily: !!process.env.TAVILY_API_KEY,
      hasExa: !!process.env.EXASEARCH_API_KEY,
      circuitBreakerDate: process.env.IDX_LAST_CIRCUIT_BREAKER_DATE ?? null,
      shortSellVol: process.env.IDX_SHORT_SELL_VOLUME_IDR_BN ? parseFloat(process.env.IDX_SHORT_SELL_VOLUME_IDR_BN) : null,
      sairDate: process.env.MSCI_SAIR_DATE ?? '2026-11-12',
      sbnForeignOwnershipPct: process.env.SBN_FOREIGN_OWNERSHIP_PCT ? parseFloat(process.env.SBN_FOREIGN_OWNERSHIP_PCT) : null,
      msciReformOjkBoard:      process.env.MSCI_REFORM_OJK_BOARD      ?? 'pending',
      msciReformInvestorComms: process.env.MSCI_REFORM_INVESTOR_COMMS  ?? 'pending',
      msciReformHscRules:      process.env.MSCI_REFORM_HSC_RULES       ?? 'pending',
      msciReformLq45:          process.env.MSCI_REFORM_LQ45            ?? 'pending',
      msciReformCriminal:      process.env.MSCI_REFORM_CRIMINAL        ?? 'pending',
      msciNov30RebalUsdMn:     process.env.MSCI_NOV2026_REBALANCING_OUTFLOW_USD_BN
                                 ? Math.round(parseFloat(process.env.MSCI_NOV2026_REBALANCING_OUTFLOW_USD_BN) * 1000)
                                 : 270,
    };
    // Read latest module scores from DB (written by SCD / morning-check)
    const moduleScores: Record<string, { score: number; alertLevel: string; computedAt: string; flags: string[] }> = {};
    try {
      const rows = db.query<{ module: string; score: number; alert_level: string; computed_at: string; components: string }>(
        `SELECT module, score, alert_level, computed_at, components FROM macro_scores
         WHERE (module, score_date) IN (SELECT module, MAX(score_date) FROM macro_scores GROUP BY module)`
      ).all();
      for (const r of rows) {
        let flags: string[] = [];
        let extra: Record<string, unknown> = {};
        try {
          const comp = JSON.parse(r.components || '{}');
          if (Array.isArray(comp.flags)) flags = comp.flags;
          const { flags: _f, ...rest } = comp;
          extra = rest;
        } catch {}
        moduleScores[r.module] = { score: r.score, alertLevel: r.alert_level, computedAt: r.computed_at, flags, ...extra };
      }
    } catch {}
    return { indicators: data, derived: { termPremium, sbnUstSpread, usdidrVsApbn, cds }, aseanFx, envFlags, moduleScores, ts: new Date().toISOString() };
  } finally {
    db.close();
  }
}

// ── Big Short Thesis Computation ──────────────────────────────────────────────

interface Divergence {
  id: string; label: string; market: string; structural: string;
  gap: number; unit: string; cls: string;
}

interface ComputedThesis {
  primaryDivergence: string;
  thesisStatement: string;
  triggerIndicator: string;
  triggerThreshold: number;
  triggerDirection: 'above' | 'below';
  triggerLabel: string;
  triggerFired: boolean;
  predictedCdsBps: number | null;
  predictedUsdidr: number | null;
  predictedSbn10y: number | null;
  crisisProbability: number;
  evEstimate: number;
  killConditions: string[];
  divergences: Divergence[];
  transmissionChain: Array<{ module: string; score: number; cls: string; label: string }>;
  marketExpression: Array<{ instrument: string; direction: string; rationale: string; carry: string; liq: string }>;
  contrarian: { consensus: string; whyWrong: string; whyNotPriced: string };
  conviction: number;
  analog: { name: string; year: string; similarity: string };
  newsSnapshot: {
    updatedAt: string | null;
    political: NewsHeadline[];
    fiscal: NewsHeadline[];
    market: NewsHeadline[];
    fx: NewsHeadline[];
    banking: NewsHeadline[];
  };
  chainReadings: Record<string, string>;
}

function computeThesis(snap: ReturnType<typeof buildSnapshot>): ComputedThesis {
  const ms = snap.moduleScores ?? {};
  const ind = snap.indicators ?? {};
  const der = snap.derived ?? {};

  const FINANCIAL = ['fx_defense','uln','bop','sovereign_risk','foreign_flow','banking','commodity','fiscal','market'];
  const financialScores = FINANCIAL.map(m => ms[m]?.score).filter((s): s is number => s != null);
  const financialAvg = financialScores.length
    ? Math.round(financialScores.reduce((a, b) => a + b, 0) / financialScores.length) : 0;

  const polScore   = ms['political_risk']?.score ?? 0;
  const narScore   = ms['narrative']?.score ?? 0;
  const fiscalScore = ms['fiscal']?.score ?? 0;
  const cds        = der.cds ?? null;
  const usdidr     = ind['usdidr_spot']?.value ?? null;
  const sbn        = ind['sbn_10y_yield_pct']?.value ?? null;
  const sbnOwn     = ind['sbn_foreign_ownership_pct']?.value ?? null;
  const srbiB      = ind['srbi_sterilization_burden_pct']?.value ?? null;
  const usdidrVsApbn = der.usdidrVsApbn ?? null;

  // ── Build divergence list ────────────────────────────────────────────────────
  const divs: Divergence[] = [];

  const polGap = polScore - financialAvg;
  const polLevel = polScore > 60 ? 'RED' : polScore > 40 ? 'ORANGE' : polScore > 25 ? 'YELLOW' : 'GREEN';
  divs.push({
    id: 'political_financial_gap',
    label: 'Political vs Financial',
    market: `Financial avg ${financialAvg}/100`,
    structural: `Political risk ${polScore}/100 ${polLevel}`,
    gap: polGap,
    unit: 'pp',
    cls: polGap > 40 ? 'red' : polGap > 25 ? 'orange' : polGap > 10 ? 'yellow' : 'green',
  });

  if (usdidrVsApbn !== null) {
    const g = Math.abs(usdidrVsApbn);
    divs.push({
      id: 'idr_apbn_gap',
      label: 'IDR vs APBN UU 16,500',
      market: 'UU target 16,500 (Lapsem: 17,500)',
      structural: `Actual ${usdidr ? Math.round(usdidr).toLocaleString('id') : '—'} (+${g.toFixed(1)}%)`,
      gap: g,
      unit: '%',
      cls: g > 15 ? 'red' : g > 10 ? 'orange' : g > 5 ? 'yellow' : 'green',
    });
  }

  if (narScore > 0) {
    divs.push({
      id: 'narrative_credibility',
      label: 'Narrative vs Market',
      market: `Credibility ${100 - narScore}/100`,
      structural: `${narScore} stress pts vs official claims`,
      gap: narScore,
      unit: '/100',
      cls: narScore > 60 ? 'red' : narScore > 40 ? 'orange' : 'yellow',
    });
  }

  if (cds !== null) {
    const g = Math.max(0, cds - 60);
    divs.push({
      id: 'cds_narrative_gap',
      label: 'CDS vs "Stable Macro"',
      market: 'BI claims macro stable',
      structural: `CDS ${cds.toFixed(0)}bps (+${g.toFixed(0)}bps above stable baseline)`,
      gap: g,
      unit: 'bps',
      cls: cds > 150 ? 'red' : cds > 100 ? 'orange' : cds > 70 ? 'yellow' : 'green',
    });
  }

  if (sbnOwn !== null) {
    const g = 25 - sbnOwn;
    divs.push({
      id: 'sbn_foreign_exit',
      label: 'SBN Foreign Exit',
      market: `Current ownership ${sbnOwn.toFixed(1)}%`,
      structural: `Peak 25% in 2019; exit ${g.toFixed(1)}pp`,
      gap: Math.max(0, g),
      unit: 'pp',
      cls: sbnOwn < 10 ? 'red' : sbnOwn < 12 ? 'orange' : sbnOwn < 15 ? 'yellow' : 'green',
    });
  }

  divs.sort((a, b) => b.gap - a.gap);
  const primary = divs[0] ?? { id: 'political_financial_gap', label: '—', gap: 0, unit: '', market: '', structural: '', cls: 'green' };

  // ── Thesis & trigger from primary divergence ─────────────────────────────────
  let thesisStatement = '';
  let triggerIndicator = 'political_risk_score';
  let triggerThreshold = 75;
  let triggerDirection: 'above' | 'below' = 'above';
  let triggerLabel = '';

  // Live news blurbs (from Exa cache) — replaces static "Demo BBM 12 Jun 2026" hardcodes
  const news = loadNewsCache();
  const polTop     = news?.headlines.political?.[0];
  const fiscalTop  = news?.headlines.fiscal?.[0];
  const marketTop  = news?.headlines.market?.[0];
  const fxTop      = news?.headlines.fx?.[0];
  const bankingTop = news?.headlines.banking?.[0];
  const polBlurb    = polTop    ? briefHeadline(polTop)    : 'no fresh political scan (run Refresh News)';
  const fiscalBlurb = fiscalTop ? briefHeadline(fiscalTop) : 'no fresh fiscal scan';
  const marketBlurb = marketTop ? briefHeadline(marketTop) : 'no fresh market scan';

  if (primary.id === 'political_financial_gap') {
    thesisStatement = `Market prices Indonesia sovereign risk at ${financialAvg}/100 while political stress reads ${polScore}/100 — ${polGap}pp divergence. Live signal: ${polBlurb}. Political stress historically leads financial repricing 2-3 quarters.`;
    triggerIndicator = 'political_risk_score'; triggerThreshold = 75; triggerDirection = 'above';
    triggerLabel = 'Political risk score stays >75 for 30d OR SBN foreign ownership <11%';
  } else if (primary.id === 'idr_apbn_gap') {
    thesisStatement = `IDR trading ${usdidrVsApbn?.toFixed(1)}% above APBN UU 16,500 (${usdidrVsApbn !== null ? Math.max(0, usdidrVsApbn - ((17500 - 16500) / 16500 * 100)).toFixed(1) : '—'}% above Lapsem 17,500). Fiscal math built on stale FX rate; each +1,000 IDR/USD adds ~IDR 4-5T to debt service. Convergence requires either fiscal rebase or IDR crash.`;
    triggerIndicator = 'usdidr_spot'; triggerThreshold = 19000; triggerDirection = 'above';
    triggerLabel = 'USDIDR breaks above 19,000 (APBN +15.2%)';
  } else if (primary.id === 'cds_narrative_gap') {
    thesisStatement = `Indonesia CDS at ${cds?.toFixed(0)}bps while BI claims macro stability. Market already pricing stress the official narrative denies. CDS velocity positive — momentum toward repricing.`;
    triggerIndicator = 'indonesia_cds_5y_bps'; triggerThreshold = 150; triggerDirection = 'above';
    triggerLabel = 'CDS breaks above 150bps (S&P watch zone)';
  } else {
    thesisStatement = `${primary.label}: market at ${primary.market} vs structural reality ${primary.structural}. Gap ${primary.gap.toFixed(1)}${primary.unit} exceeds noise threshold — repricing risk elevated.`;
    triggerLabel = `${primary.label} gap widens further`;
  }

  // Live trigger check vs current indicators
  const triggerCurrentVal = triggerIndicator === 'political_risk_score'
    ? (ms['political_risk']?.score ?? 0)
    : (ind[triggerIndicator]?.value ?? 0);
  const primaryTriggerFired = triggerDirection === 'above'
    ? triggerCurrentVal >= triggerThreshold
    : triggerCurrentVal <= triggerThreshold;

  // Secondary trigger: subsidi energi run rate >135% of APBN target (Rp87T)
  // Fires when oil shock forces fiscal rescue beyond APBN subsidi allocation
  const subsidiBbmLpgYtd = ind['subsidi_energi_ytd_idr_t']?.value ?? null;
  const subsidyMonthsNow = new Date().getMonth() + 1; // 1-12
  const subsidyRunRatePct = subsidiBbmLpgYtd !== null && subsidyMonthsNow > 0
    ? (subsidiBbmLpgYtd / subsidyMonthsNow * 12) / 87 * 100
    : null;
  const subsidyTriggerFired = subsidyRunRatePct !== null && subsidyRunRatePct >= 135;

  // Tertiary trigger: BI Governor vacancy — institutional credibility shock
  // Set BI_GOVERNOR_VACANT=true in .env when governor resigns/not yet replaced
  const biGovernorVacant = (process.env.BI_GOVERNOR_VACANT ?? '').toLowerCase() === 'true';
  const biVacancyTriggerFired = biGovernorVacant;

  const triggerFired = primaryTriggerFired || subsidyTriggerFired || biVacancyTriggerFired;
  if (subsidyTriggerFired) {
    triggerLabel += ` | Subsidi energi run rate ${subsidyRunRatePct!.toFixed(0)}% (>135% FIRED — fiscal rescue underway)`;
  }
  if (biVacancyTriggerFired) {
    triggerLabel += ` | BI GOVERNOR VACANT — check BI_GOVERNOR_VACANT env flag`;
  }

  // ── SCD-based crisis probability ─────────────────────────────────────────────
  // political_risk: dynamic weight — leading indicator; escalates at Thesis trigger threshold
  const W_BASE2: Record<string, number> = {
    fx_defense:0.16,uln:0.09,bop:0.10,sovereign_risk:0.09,foreign_flow:0.09,
    banking:0.08,commodity:0.07,fiscal:0.09,market:0.05,domestic_pressure:0.06,
    political_risk:0.05,regime:0.05,narrative:0.02,
  };
  let wsum = 0, wtotal = 0;
  for (const [mod, baseW] of Object.entries(W_BASE2)) {
    if (!ms[mod]) continue;
    const s = ms[mod].score;
    const w = mod === 'political_risk' ? (s >= 90 ? 0.12 : s >= 75 ? 0.09 : 0.05) : baseW;
    wsum += s * w; wtotal += w;
  }
  const stressed = Object.values(ms).filter(m => m.score >= 50).length;
  const amp = stressed >= 5 ? 1.4 : stressed >= 3 ? 1.2 : stressed >= 2 ? 1.1 : 1.0;
  // BI vacancy adds +15pp to crisis probability — policy vacuum = undefended IDR window
  const biVacancyBoost = biGovernorVacant ? 15 : 0;
  const crisisProbability = Math.min(95, Math.round((wtotal > 0 ? wsum / wtotal : 30) * amp) + biVacancyBoost);

  // ── EV estimate (blended 4-instrument portfolio) ─────────────────────────────
  // Carry: CDS ~8bps/mo + EIDO borrow ~0.25%/mo + NDF ~0.5%/mo → blended ~0.12%/mo
  // Stress (partial): +8% | Crisis (full): CDS 97→200 + IDR 18→20k + EIDO -30% ≈ +25%
  const p = crisisProbability / 100;
  const pStress = 0.20;
  const pBase = Math.max(0, 1 - p - pStress);
  const evEstimate = Math.round((pBase * -1.44 + pStress * 8 + p * 25) * 10) / 10;

  // ── Kill conditions ───────────────────────────────────────────────────────────
  const killConditions = [
    `#1 — Political risk < 55 sustained 14d (social contract stress eased; BBM demo resolves)`,
    `#2 — BI announces coordinated stabilization package (fiscal letter + reserves defense ≥$5bn + rate guidance) [MANUAL CONFIRM]`,
    `#3 — SBN foreign ownership > 15% (capital return; meaningful re-entry from depressed levels)`,
    `#4 — ALL 3 credit signals benign: CDS 5Y <75bps + SBN-UST <366bps + IDR vol <5% (6/6 required)`,
    ...(biGovernorVacant ? [`#5 — BI Governor dilantik + rate guidance definitif diumumkan (institutional vacuum resolved) [MANUAL CONFIRM]`] : []),
  ];

  // ── Transmission chain ────────────────────────────────────────────────────────
  const CHAIN = [
    { module: 'political_risk', label: 'M12 Political' },
    { module: 'domestic_pressure', label: 'M11 Food/BBM' },
    { module: 'fiscal', label: 'M10 Fiscal' },
    { module: 'sovereign_risk', label: 'M2 Sovereign' },
    { module: 'foreign_flow', label: 'M5 Foreign Flow' },
    { module: 'fx_defense', label: 'M3 FX Defense' },
    { module: 'banking', label: 'M8 Banking' },
  ];
  const transmissionChain = CHAIN.map(({ module, label }) => {
    const score = ms[module]?.score ?? 0;
    const c = score >= 70 ? 'red' : score >= 50 ? 'orange' : score >= 33 ? 'yellow' : 'green';
    return { module, score, cls: c, label };
  });

  // ── Market expression ─────────────────────────────────────────────────────────
  // P/E ASEAN discount for market expression
  const peId = ind['ihsg_pe_ratio']?.value ?? null;
  const pePeerVals = ['asean_pe_ewm', 'asean_pe_ews', 'asean_pe_thd', 'asean_pe_ephe']
    .map(k => ind[k]?.value).filter((v): v is number => v != null);
  const peMedian = pePeerVals.length > 0
    ? parseFloat(([...pePeerVals].sort((a, b) => a - b)[Math.floor(pePeerVals.length / 2)]!).toFixed(1))
    : null;
  const peDisc = peId !== null && peMedian !== null && peMedian > 0
    ? parseFloat(((peMedian - peId) / peMedian * 100).toFixed(1))
    : null;

  const marketExpression = [
    {
      instrument: 'Indonesia CDS 5Y',
      direction: 'Long protection (buyer)',
      rationale: `Entry ~${cds?.toFixed(0) ?? '97'}bps → target 200bps. Implied P(crisis) ${crisisProbability}%`,
      carry: `~${cds ? (cds/12).toFixed(0) : '8'}bps/mo`,
      liq: '~$50m/day',
    },
    {
      instrument: 'EIDO ETF',
      direction: 'Short',
      rationale: `IDX foreign exit proxy. MSCI uncertainty + passive outflow.${peDisc !== null ? ` P/E discount ${peDisc.toFixed(1)}% vs ASEAN peers — deep discount = capital avoidance, not value opportunity` : ''}`,
      carry: '~0.25%/mo borrow',
      liq: '~$15m/day',
    },
    {
      instrument: 'USDIDR NDF 6M',
      direction: 'Long USD',
      rationale: `IDR ${usdidrVsApbn ? usdidrVsApbn.toFixed(1)+'% above APBN' : 'elevated vs APBN'}. Political→fiscal transmission → depreciation`,
      carry: '~0.5%/mo NDF premium',
      liq: '>$500m/day',
    },
    {
      instrument: 'SBN 10Y duration',
      direction: 'Underweight',
      rationale: `Yield ${sbn?.toFixed(2) ?? '7.3'}%. Foreign exit + fiscal deficit → yield spike. Term premium borderline ORANGE`,
      carry: 'Negative (yield holder)',
      liq: 'Domestic only',
    },
  ];

  // ── Contrarian validation ─────────────────────────────────────────────────────
  const contrarian = {
    consensus: `BI: macro stable; IDR weakness is global DXY story not ID-specific. Markets price CDS ${cds?.toFixed(0) ?? '97'}bps = moderate risk, not crisis. S&P/Fitch maintain BBB- stable. Bloomberg consensus: no sovereign event 12mo.`,
    whyWrong: `Political risk ${polScore}/100 ${polLevel} vs financial avg ${financialAvg}/100 — ${polGap}pp divergence ignored by financial models. Political live: ${polBlurb} = social contract stress visible now. Fiscal live: ${fiscalBlurb}. Market live: ${marketBlurb}. SRBI sterilization ${srbiB ? srbiB.toFixed(0)+'%' : '36%'} of FX reserves = pseudo-stability masking reserve depletion.`,
    whyNotPriced: `Three structural lags: (1) Political leads financial 2-3 quarters — sell-side models are financial-first, political risk treated as exogenous noise; (2) MSCI Standalone consultation (Oct 15) — forced-sell is execution-phase but timeline extends Jun 30 2027; mandate rebalancing in progress, not front-loaded; (3) BI SRBI program maintains surface IDR calm through sterilization, hiding reserve depletion from casual observers.`,
  };

  // ── Historical analog ─────────────────────────────────────────────────────────
  // Simple rule: political stress dominant → 2018 EM selloff analog (EM-specific, not global)
  // If fiscal > 60 + political > 70 → 2022 (fiscal + rate shock combo)
  const analog = fiscalScore > 60 && polScore > 70
    ? { name: '2022 Fed Tightening Cycle', year: '2022', similarity: 'Fiscal stress + IDR depreciation + rate shock. SCD peaked at 90/100. IDR −9.6%.' }
    : polScore > 75
    ? { name: '2018 EM Selloff', year: '2018', similarity: 'Political uncertainty + capital outflow + IDR pressure. SCD peaked at 84/100. IDR −5.8%.' }
    : { name: '2013 Taper Tantrum', year: '2013', similarity: 'SBN yield spike + foreign exit + IDR weakness. SCD peaked at 81/100. IDR −20.8%.' };

  // Conviction = crisis probability amplified by political-financial divergence
  const conviction = Math.min(95, Math.round(crisisProbability * (1 + polGap / 200)));

  const newsSnapshot = {
    updatedAt: news?.updatedAt ?? null,
    political: news?.headlines.political ?? [],
    fiscal:    news?.headlines.fiscal    ?? [],
    market:    news?.headlines.market    ?? [],
    fx:        news?.headlines.fx        ?? [],
    banking:   news?.headlines.banking   ?? [],
  };
  const chainReadings: Record<string, string> = {};
  const fmtRead = (h?: NewsHeadline) => h ? `${h.headline} (${h.source}, ${h.date})` : '';
  if (polTop)     chainReadings.political_risk    = fmtRead(polTop);
  if (fiscalTop)  chainReadings.fiscal            = fmtRead(fiscalTop);
  if (marketTop)  chainReadings.foreign_flow      = fmtRead(marketTop);
  if (fxTop)      chainReadings.fx_defense        = fmtRead(fxTop);
  if (bankingTop) chainReadings.banking           = fmtRead(bankingTop);

  // Live DB readings — override CHAIN_META hardcodes for modules without fresh news
  // Priority: news headline (above) > DB live reading > CHAIN_META static string
  const _n = (v: number | undefined | null, d = 1) => v != null ? v.toFixed(d) : null;
  const dbR: Record<string, string | null> = {
    political_risk: (() => {
      const unrest = _n(ind['political_social_unrest_score']?.value, 0);
      const food   = _n(ind['political_food_stress_score']?.value, 0);
      const appr   = _n(ind['prabowo_approval_pct']?.value, 1);
      const ms12   = ms['political_risk']?.score;
      return [unrest && 'Unrest ' + unrest + '/100', food && 'Food stress ' + food + '/100', appr && 'Approval ' + appr + '%', ms12 != null && 'M12 score ' + ms12 + '/100'].filter(Boolean).join(' | ') || null;
    })(),
    domestic_pressure: (() => {
      const gap  = ind['bbm_subsidy_gap_idr_liter']?.value;
      const food = _n(ind['political_food_stress_score']?.value, 0);
      const ms11 = ms['domestic_pressure']?.score;
      return [gap && 'BBM gap Rp' + Math.round(gap).toLocaleString('id') + '/L', food && 'Food stress ' + food + '/100', ms11 != null && 'M11 score ' + ms11 + '/100'].filter(Boolean).join(' | ') || null;
    })(),
    fiscal: (() => {
      const def  = _n(ind['apbn_deficit_pct_gdp']?.value, 2);
      const brent = _n(ind['brent_price_usd']?.value, 1);
      const ms10 = ms['fiscal']?.score;
      return [def && 'Deficit ' + def + '% GDP', brent && 'Brent $' + brent, ms10 != null && 'M10 score ' + ms10 + '/100'].filter(Boolean).join(' | ') || null;
    })(),
    sovereign_risk: (() => {
      const cds  = _n(ind['indonesia_cds_5y_bps']?.value, 1);
      const sbn  = _n(ind['sbn_10y_yield_pct']?.value, 3);
      const tp   = _n(der.termPremium, 2);
      const ms2  = ms['sovereign_risk']?.score;
      return [cds && 'CDS ' + cds + 'bps', sbn && 'SBN ' + sbn + '%', tp && 'Term prem ' + tp + '%', ms2 != null && 'M2 score ' + ms2 + '/100'].filter(Boolean).join(' | ') || null;
    })(),
    foreign_flow: (() => {
      const sbnOwn = _n(ind['sbn_foreign_ownership_pct']?.value, 2);
      const idxFlow = ind['idx_foreign_net_buy_idr_bn']?.value;
      const ms5  = ms['foreign_flow']?.score;
      return [sbnOwn && 'SBN own ' + sbnOwn + '%', idxFlow != null && 'IDX flow ' + idxFlow.toFixed(0) + 'bn IDR', ms5 != null && 'M5 score ' + ms5 + '/100'].filter(Boolean).join(' | ') || null;
    })(),
    fx_defense: (() => {
      const usdidr = ind['usdidr_spot']?.value;
      const vol    = _n(ind['usdidr_vol_30d']?.value, 2);
      const srbi   = _n(ind['srbi_outstanding_trn_idr']?.value, 0);
      const ms3    = ms['fx_defense']?.score;
      return [usdidr && 'USDIDR ' + Math.round(usdidr).toLocaleString('id'), vol && 'Vol ' + vol + '%', srbi && 'SRBI ' + srbi + 'T IDR', ms3 != null && 'M3 score ' + ms3 + '/100'].filter(Boolean).join(' | ') || null;
    })(),
    banking: (() => {
      const npl  = _n(ind['bank_npl_gross_pct']?.value, 2);
      const car  = _n(ind['bank_car_pct']?.value, 1);
      const ldr  = _n(ind['bank_ldr_pct']?.value, 2);
      const ms8  = ms['banking']?.score;
      return [npl && 'NPL ' + npl + '%', car && 'CAR ' + car + '%', ldr && 'LDR ' + ldr + '%', ms8 != null && 'M8 score ' + ms8 + '/100'].filter(Boolean).join(' | ') || null;
    })(),
  };
  for (const [mod, dbStr] of Object.entries(dbR)) {
    if (!chainReadings[mod] && dbStr) chainReadings[mod] = dbStr;
  }

  return {
    primaryDivergence: primary.id,
    thesisStatement, triggerIndicator, triggerThreshold, triggerDirection, triggerLabel, triggerFired,
    predictedCdsBps: cds ? Math.round(cds * 2) : 200,
    predictedUsdidr: usdidr ? Math.round(usdidr * 1.12) : 20000,
    predictedSbn10y: sbn ? +(sbn + 1.5).toFixed(2) : 8.8,
    crisisProbability, evEstimate, killConditions,
    divergences: divs, transmissionChain, marketExpression, contrarian,
    conviction, analog,
    newsSnapshot, chainReadings,
  };
}

function buildCharts() {
  const db = openDb();
  try {
    const result: Record<string, Array<{ date: string; value: number }>> = {};
    for (const ind of CHART_INDICATORS) result[ind] = getSeries(db, ind);
    return result;
  } finally {
    db.close();
  }
}

// ── HTML ──────────────────────────────────────────────────────────────────────

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dexter — Indonesia Macro Dashboard</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js"></script>
<style>
  :root {
    --bg: #0d1117; --surface: #161b22; --border: #30363d;
    --text: #e6edf3; --muted: #8b949e; --accent: #58a6ff;
    --green: #3fb950; --yellow: #d29922; --orange: #e3721c; --red: #f85149;
    --green-bg: rgba(63,185,80,.12); --yellow-bg: rgba(210,153,34,.12);
    --orange-bg: rgba(227,114,28,.12); --red-bg: rgba(248,81,73,.12);
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--text); font-family: 'SF Mono', ui-monospace, monospace; font-size: 12px; line-height: 1.45; font-feature-settings: 'tnum'; }
  header { padding: 14px 20px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  header h1 { font-size: 15px; font-weight: 600; letter-spacing: -.01em; }
  #last-updated { color: var(--muted); font-size: 11px; margin-left: auto; }
  #refresh-btn { padding: 3px 10px; background: var(--surface); border: 1px solid var(--border); color: var(--text); border-radius: 5px; cursor: pointer; font-family: inherit; font-size: 11px; transition: background .15s; }
  #refresh-btn:hover { background: var(--border); }
  .layout { display: grid; grid-template-columns: 340px 1fr; gap: 0; height: calc(100vh - 53px); overflow: hidden; }
  .sidebar { border-right: 1px solid var(--border); overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
  .main { overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; overflow-wrap: break-word; word-break: break-word; min-width: 0; }
  .card-title { font-size: 10px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); font-weight: 600; padding-bottom: 6px; border-bottom: 1px solid rgba(48,54,61,.5); margin-bottom: 10px; }
  .kv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 8px; }
  .kv { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; padding: 3px 0; border-bottom: 1px solid var(--border); }
  .kv:last-child { border-bottom: none; }
  .kv-label { color: var(--muted); font-size: 11px; flex: 1; min-width: 0; overflow-wrap: break-word; line-height: 1.4; }
  .kv-val { font-size: 12px; font-weight: 600; flex-shrink: 0; text-align: right; max-width: 55%; overflow-wrap: break-word; }
  .tag { display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700; white-space: nowrap; }
  .green { color: var(--green); } .yellow { color: var(--yellow); } .orange { color: var(--orange); } .red { color: var(--red); }
  .tag.green { background: var(--green-bg); color: var(--green); }
  .tag.yellow { background: var(--yellow-bg); color: var(--yellow); }
  .tag.orange { background: var(--orange-bg); color: var(--orange); }
  .tag.red { background: var(--red-bg); color: var(--red); }
  .scd-gauge { text-align: center; padding: 8px 0; }
  .scd-number { font-size: 48px; font-weight: 700; line-height: 1; }
  .scd-label { font-size: 11px; color: var(--muted); margin-top: 4px; }
  .doom-item { display: flex; justify-content: space-between; align-items: center; padding: 3px 0; border-bottom: 1px solid var(--border); font-size: 11px; }
  .doom-item:last-child { border-bottom: none; }
  .doom-score { font-size: 20px; font-weight: 700; }
  .charts-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
  .chart-card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }
  .chart-title { font-size: 9px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); margin-bottom: 4px; }
  .chart-current { font-size: 16px; font-weight: 700; margin-bottom: 4px; }
  .chart-sparse { font-size: 10px; color: var(--muted); margin-top: 4px; font-style: italic; }
  canvas { min-height: 180px; max-height: 180px; }
  .food-grid { width: 100%; border-collapse: collapse; }
  .food-grid td { padding: 3px 4px 3px 0; font-size: 11px; border-bottom: 1px solid var(--border); }
  .food-grid td.food-label { color: var(--muted); white-space: nowrap; }
  .food-grid td.food-val { font-weight: 700; white-space: nowrap; text-align: right; }
  .food-grid tr:last-child td { border-bottom: none; }
  .top-panels { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .bar-row { display: flex; align-items: center; gap: 8px; margin-bottom: 5px; font-size: 11px; }
  .bar-label { width: 46px; color: var(--muted); flex-shrink: 0; font-size: 10px; }
  .bar-track { flex: 1; height: 14px; background: rgba(255,255,255,.06); border-radius: 2px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 2px; transition: width .3s; }
  .bar-val { width: 56px; text-align: right; font-weight: 700; flex-shrink: 0; font-size: 11px; }
  .template98-item { display: flex; justify-content: space-between; padding: 2px 0; font-size: 11px; border-bottom: 1px solid var(--border); }
  .template98-item:last-child { border-bottom: none; }
  /* pastel panel cards */
  .card.polrisk-card { background: rgba(248,81,73,.08); border-color: rgba(248,81,73,.28); }
  .card.polrisk-card .card-title { color: rgba(248,81,73,.7); }
  .card.asean-card { background: rgba(63,185,80,.08); border-color: rgba(63,185,80,.28); }
  .card.asean-card .card-title { color: rgba(63,185,80,.7); }
  a.nav-link { font-size:11px; color:var(--muted); text-decoration:none; padding:3px 10px; border:1px solid var(--border); border-radius:5px; white-space:nowrap; transition:color .15s,border-color .15s; }
  a.nav-link:hover { color:var(--text); border-color:rgba(139,148,158,.5); }
  .scd-run-btn { margin-top: 8px; padding: 6px 14px; background: #1f2937; border: 1px solid var(--border); color: var(--text); border-radius: 5px; cursor: pointer; font-family: inherit; font-size: 11px; width: 100%; transition: background .15s; }
  .scd-run-btn:hover { background: var(--border); }
  .scd-run-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  #scd-result-panel { margin-top: 10px; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 12px; display: none; max-height: 55vh; overflow-y: auto; }
  #scd-result-panel .scd-md { font-size: 11px; color: var(--text); line-height: 1.6; }
  #scd-result-panel .scd-md h2 { font-size: 13px; margin: 8px 0 4px; border-bottom: 1px solid var(--border); padding-bottom: 3px; }
  #scd-result-panel .scd-md h3 { font-size: 12px; color: var(--muted); margin: 6px 0 2px; }
  #scd-result-panel .scd-md .tbl-row { display: flex; gap: 6px; padding: 2px 0; border-bottom: 1px solid rgba(48,54,61,.6); font-size: 10px; }
  #scd-result-panel .scd-md .tbl-row span { flex: 1; }
  #scd-result-panel .scd-md .tbl-row.tbl-header { font-weight: 700; color: var(--muted); border-bottom: 1px solid var(--border); }
  #scd-result-panel .scd-md ul { padding-left: 14px; margin: 3px 0; }
  #scd-result-panel .scd-md li { margin: 1px 0; font-size: 10px; }
  #scd-result-panel .scd-md p { margin: 3px 0; font-size: 10px; }
  #scd-result-panel .scd-md b { color: var(--text); }
</style>
</head>
<body>
<header>
  <h1>🇮🇩 Dexter — Indonesia Macro Dashboard</h1>
  <span id="msci-overhang" style="font-size:10px;padding:3px 8px;border-radius:3px;display:none"></span>
  <span id="last-updated">—</span>
  <button id="refresh-btn" onclick="refresh()">↻ Refresh</button>
  <a href="/rr" class="nav-link" style="margin-left:auto">R&amp;R / G-G →</a>
  <a href="/bs" class="nav-link">Big Short →</a>
  <a href="/pv" class="nav-link">Signal Desk →</a>
  <a href="/ownership" class="nav-link">Shareholder Intel →</a>
</header>
<div class="layout">
  <div class="sidebar">
    <div class="card">
      <div class="card-title">Silent Crisis Detector</div>
      <div class="scd-gauge">
        <div class="scd-number" id="scd-score">—</div>
        <div class="scd-label">SCD Score (0-100)</div>
        <div id="scd-alert" style="margin-top:6px"></div>
      <div style="font-size:10px;color:var(--muted);margin-top:6px">↑ proxy heuristic — indicators only</div>
      </div>
      <button class="scd-run-btn" id="scd-btn" onclick="runScd()">▶ Run Full SCD (13 modules ~60-120s)</button>
      <div id="scd-status" style="font-size:10px;color:var(--muted);margin-top:4px;text-align:center"></div>
    </div>

    <div id="scd-result-panel">
      <div class="card-title" style="margin-bottom:6px">Full SCD Result</div>
      <div id="scd-result-content" class="scd-md"></div>
    </div>

    <div class="card">
      <div class="card-title">Monetary & FX</div>
      <div id="panel-monetary"></div>
    </div>

    <div class="card">
      <div class="card-title">Capital Flow</div>
      <div id="panel-flow"></div>
    </div>

    <div class="card">
      <div class="card-title">Fiscal & External</div>
      <div id="panel-fiscal"></div>
    </div>

    <div class="card">
      <div class="card-title">Banking</div>
      <div id="panel-banking"></div>
    </div>

    <div class="card">
      <div class="card-title">Doom Loop Tracker</div>
      <div style="display:flex;align-items:baseline;gap:8px;margin-bottom:8px">
        <span class="doom-score" id="doom-score">—</span>
        <span id="doom-label" style="font-size:11px;color:var(--muted)"></span>
      </div>
      <div id="panel-doom"></div>
    </div>

    <div class="card">
      <div class="card-title">Food Stress (PIHPS)</div>
      <table class="food-grid" id="panel-food"></table>
    </div>

    <div class="card">
      <div class="card-title">BoP — Balance of Payments (M1)</div>
      <div id="panel-bop"></div>
    </div>

    <div class="card">
      <div class="card-title">Commodity — Export Cushion (M4)</div>
      <div id="panel-commodity"></div>
    </div>

    <div class="card">
      <div class="card-title">Narrative Divergence (M6)</div>
      <div id="panel-narrative"></div>
    </div>

    <div class="card">
      <div class="card-title">Market Stress (M9)</div>
      <div id="panel-market"></div>
    </div>

    <div class="card">
      <div class="card-title">External Debt — ULN (M13)</div>
      <div id="panel-uln"></div>
    </div>
  </div>

  <div class="main">
    <div class="top-panels">
      <div class="card polrisk-card">
        <div class="card-title">Political Risk — Unrest Monitor (M12)</div>
        <div style="display:flex;align-items:baseline;gap:8px;margin-bottom:8px">
          <span class="doom-score" id="polrisk-score">—</span>
          <span id="polrisk-label" style="font-size:11px;color:var(--muted)"></span>
          <span style="font-size:10px;color:var(--muted);margin-left:auto">1998 template: <span id="template98-score" style="font-weight:700">—</span>/5</span>
        </div>
        <div id="panel-polrisk"></div>
      </div>
      <div class="card asean-card">
        <div class="card-title">ASEAN FX Peers — IDR Idiosyncratic Check (M7)</div>
        <div style="font-size:10px;color:var(--muted);margin-bottom:6px">30d change — positive = depreciation vs USD</div>
        <div id="panel-asean"></div>
        <div style="margin-top:8px;font-size:10px;color:var(--muted)" id="asean-narrative"></div>
      </div>
    </div>
    <div class="charts-grid" id="charts-grid"></div>
  </div>
</div>

<script>
let snapshot = null;
let charts = null;
let chartInstances = {};

const CHART_CONFIGS = [
  { key: 'usdidr_spot', label: 'USDIDR', color: '#e3721c', fmt: v => v.toLocaleString('id') },
  { key: 'indonesia_cds_5y_bps', label: 'CDS 5Y (bps)', color: '#f85149', fmt: v => v.toFixed(1)+'bps' },
  { key: 'sbn_10y_yield_pct', label: 'SBN 10Y Yield', color: '#d29922', fmt: v => v.toFixed(2)+'%' },
  { key: 'eido_price', label: 'EIDO ETF (USD)', color: '#58a6ff', fmt: v => '$'+v.toFixed(2) },
  { key: 'bbm_subsidy_gap_idr_liter', label: 'BBM Subsidy Gap (IDR/L)', color: '#ff7b72', fmt: v => 'Rp'+Math.round(v).toLocaleString('id') },
  { key: 'brent_price_usd', label: 'Brent (USD/bbl)', color: '#ffa657', fmt: v => '$'+v.toFixed(1) },
  { key: 'srbi_outstanding_trn_idr', label: 'SRBI Outstanding (T IDR)', color: '#3fb950', fmt: v => 'Rp'+v.toFixed(0)+'T' },
  { key: 'sbn_foreign_ownership_pct', label: 'SBN Foreign Ownership %', color: '#bc8cff', fmt: v => v.toFixed(2)+'%' },
];

function alertClass(val, thresholds) {
  // thresholds: { yellow, orange, red } — higher = worse (default)
  // or { yellow, orange, red, inverse: true } — lower = worse
  if (!thresholds) return '';
  const { yellow, orange, red, inverse } = thresholds;
  if (!inverse) {
    if (val >= red) return 'red';
    if (val >= orange) return 'orange';
    if (val >= yellow) return 'yellow';
    return 'green';
  } else {
    if (val <= red) return 'red';
    if (val <= orange) return 'orange';
    if (val <= yellow) return 'yellow';
    return 'green';
  }
}

function fmtNum(v, decimals=2) { return v != null ? (+v).toFixed(decimals) : '—'; }
function fmtK(v) { return v != null ? Math.round(v).toLocaleString('id') : '—'; }

function kv(label, value, cls='', tag=false) {
  const valHtml = tag ? \`<span class="tag \${cls}">\${value}</span>\` : \`<span class="kv-val \${cls}">\${value}</span>\`;
  return \`<div class="kv"><span class="kv-label">\${label}</span>\${valHtml}</div>\`;
}

// Returns stale warning suffix if date older than thresholdDays
function stale(dateStr, thresholdDays=180) {
  if (!dateStr) return '';
  const ageDays = Math.round((Date.now() - new Date(dateStr).getTime()) / 86400000);
  if (ageDays <= thresholdDays) return '';
  const color = ageDays > 365 ? 'var(--orange)' : 'var(--muted)';
  return \` <span style="font-size:9px;color:\${color}">⚠ \${ageDays}d old</span>\`;
}

function renderMonetary(d) {
  const { indicators: ind, derived } = d;
  const usdidr = ind['usdidr_spot']?.value;
  const bi = ind['bi_rate_pct']?.value;
  const sbn = ind['sbn_10y_yield_pct']?.value;
  const cds = ind['indonesia_cds_5y_bps']?.value;
  const cdvelo = ind['cds_velocity_bps_week']?.value;
  const dxy = ind['dxy_index']?.value;
  const vix = ind['vix_level']?.value;
  const tp = derived.termPremium;
  const spread = derived.sbnUstSpread;
  const usdidrGap = derived.usdidrVsApbn;

  const usdidrCls = usdidr ? alertClass(usdidr, { yellow: 17000, orange: 18000, red: 19500 }) : '';
  const cdsCls = cds ? alertClass(cds, { yellow: 100, orange: 150, red: 200 }) : '';
  const vixCls = vix ? alertClass(vix, { yellow: 25, orange: 35, red: 45 }) : '';
  const tpCls = tp ? alertClass(tp, { yellow: 1.8, orange: 2.0, red: 3.0 }) : '';
  const spreadCls = spread ? alertClass(spread, { yellow: 250, orange: 300, red: 350, inverse: false }) : '';
  const spreadLowCls = spread ? alertClass(200 - (spread || 999), { yellow: 0, orange: 20, red: 50 }) : '';

  return [
    kv('USDIDR', fmtK(usdidr), usdidrCls),
    kv('vs APBN UU 16,500', usdidrGap != null ? (usdidrGap > 0 ? '+' : '') + usdidrGap + '%' : '—', usdidrGap > 9 ? 'orange' : usdidrGap > 6 ? 'yellow' : 'green'),
    kv('BI Rate', bi ? fmtNum(bi, 2) + '%' : '—', bi >= 5.5 ? 'orange' : ''),
    kv('SBN 10Y', sbn ? fmtNum(sbn, 2) + '%' : '—', sbn >= 7.5 ? 'orange' : sbn >= 7.0 ? 'yellow' : ''),
    kv('Term Premium', tp != null ? fmtNum(tp, 2) + '%' : '—', tpCls),
    kv('CDS 5Y', cds ? fmtNum(cds, 1) + 'bps' : '—', cdsCls),
    kv('CDS Velocity', cdvelo != null ? (cdvelo > 0 ? '+' : '') + fmtNum(cdvelo, 1) + 'bps/wk' : '—', cdvelo > 7 ? 'red' : cdvelo > 3 ? 'orange' : cdvelo > 0 ? 'yellow' : 'green'),
    kv('SBN-UST Spread', spread != null ? spread + 'bps' : '—', spread < 200 ? 'red' : spread < 250 ? 'orange' : ''),
    kv('DXY', dxy ? fmtNum(dxy, 1) : '—', dxy > 108 ? 'orange' : ''),
    kv('VIX', vix ? fmtNum(vix, 1) : '—', vixCls),
  ].join('');
}

function renderFlow(d) {
  const ind = d.indicators;
  const eido = ind['eido_price']?.value;
  const idxFlow = ind['idx_foreign_net_buy_idr_bn']?.value;
  const sbnOwn = ind['sbn_foreign_ownership_pct']?.value;
  const srbiCover = ind['srbi_bid_cover_ratio']?.value;
  const srbiOuts = ind['srbi_outstanding_trn_idr']?.value;
  const msciClass = ind['msci_classification_numeric']?.value;
  const ihsgLevel = ind['ihsg_level']?.value ?? null;
  const ihsgPe    = ind['ihsg_pe_ratio']?.value ?? null;

  let msciRow = '';
  let bryantRow = '';
  let floorRow = '';
  if (msciClass === 2) {
    const cStart = new Date('2026-10-15').getTime();
    const cEnd = new Date('2027-04-30').getTime();
    const pRev = Math.round(100 - Math.min(95, 85 + 10 * Math.min(1, Math.max(0, (Date.now() - cStart) / (cEnd - cStart)))));
    msciRow = kv('MSCI P(reversal)', pRev + '%', pRev < 10 ? 'red' : pRev < 20 ? 'orange' : 'yellow');

    // Bryant phase + IHSG floor (Thread 24 two-sided market)
    const daysSince = Math.max(0, Math.round((Date.now() - cStart) / 86400000));
    const bPhase = daysSince <= 4 ? 'fast money' : daysSince <= 30 ? 'ETF mechanics' : daysSince <= 90 ? 'wait game' : 'info acquisition';
    const bCls   = daysSince <= 30 ? 'red' : daysSince <= 90 ? 'orange' : 'yellow';
    bryantRow = kv('Bryant Phase', 'T+' + daysSince + 'd ' + bPhase, bCls);

    if (ihsgLevel && ihsgPe && ihsgPe > 0) {
      const peRev  = pRev / 100 * 12.0 + (1 - pRev / 100) * 5.5;
      const floor  = Math.round(ihsgLevel / ihsgPe * peRev);
      const downPct = Math.round((ihsgLevel - floor) / ihsgLevel * 100);
      const floorCls = downPct > 25 ? 'red' : downPct > 15 ? 'orange' : 'yellow';
      floorRow = kv('IHSG Floor (2-sided)', floor.toLocaleString('id') + ' (−' + downPct + '%)', floorCls);
    }
  }

  return [
    kv('EIDO ETF', eido ? '$' + fmtNum(eido, 2) : '—', eido < 10 ? 'red' : eido < 12 ? 'orange' : ''),
    kv('IDX Net Foreign', idxFlow != null ? (idxFlow < 0 ? '' : '+') + fmtK(idxFlow) + 'T' : '—', idxFlow < -2000 ? 'red' : idxFlow < -500 ? 'orange' : idxFlow < 0 ? 'yellow' : 'green'),
    kv('SBN Foreign Own', sbnOwn ? fmtNum(sbnOwn, 2) + '%' : '—', sbnOwn < 10 ? 'red' : sbnOwn < 12 ? 'orange' : sbnOwn < 14 ? 'yellow' : 'green'),
    kv('SRBI Bid-Cover', srbiCover ? fmtNum(srbiCover, 2) + 'x' : '—', srbiCover < 1.0 ? 'red' : srbiCover < 1.5 ? 'orange' : srbiCover < 2.5 ? 'yellow' : 'green'),
    kv('SRBI Outstanding', srbiOuts ? fmtNum(srbiOuts, 0) + 'T IDR' : '—'),
    msciRow,
    bryantRow,
    floorRow,
  ].join('');
}

function renderFiscal(d) {
  const ind = d.indicators;
  const fiscalFlags = (d.moduleScores && d.moduleScores.fiscal && d.moduleScores.fiscal.flags) || [];
  const fiscalLowConf = fiscalFlags.find(f => f.startsWith('LOW CONFIDENCE'));
  const fiscalBanner = fiscalLowConf
    ? \`<div class="tag red" style="display:block;padding:6px 8px;font-size:10px;line-height:1.3;white-space:normal;margin-bottom:6px">⚠ \${fiscalLowConf}</div>\`
    : '';
  const deficitYtd   = ind['apbn_deficit_ytd_idr_t']?.value ?? null;
  const deficitYtdDt = ind['apbn_deficit_ytd_idr_t']?.date ?? null;
  const spendingYtd  = ind['apbn_spending_ytd_idr_t']?.value ?? null;
  const spendingYtdDt= ind['apbn_spending_ytd_idr_t']?.date ?? null;
  const DEFICIT_CEILING = 689.15;
  const SPENDING_PAGU   = 3842.73;
  // Deficit pace: (ytd / ceiling) / (month_of_data / 12) × 100
  const deficitMonth = deficitYtdDt ? parseInt(deficitYtdDt.slice(5,7)) : null;
  const deficitPace  = (deficitYtd != null && deficitMonth) ? Math.round((deficitYtd / DEFICIT_CEILING) / (deficitMonth / 12) * 100) : null;
  const deficitPctPagu  = deficitYtd != null ? Math.round(deficitYtd / DEFICIT_CEILING * 100) : null;
  const spendingPctPagu = spendingYtd != null ? Math.round(spendingYtd / SPENDING_PAGU * 100) : null;
  const brent    = ind['brent_price_usd']?.value;
  const gap        = ind['bbm_subsidy_gap_idr_liter']?.value;
  const cr         = ind['bbm_cost_recovery_idr_liter']?.value;
  const solarGap   = ind['solar_subsidy_gap_idr_liter']?.value;
  const solarCr    = ind['solar_cost_recovery_idr_liter']?.value;
  const pertalite  = ind['pertalite_price_idr_liter']?.value;
  const solar      = ind['solar_price_idr_liter']?.value;
  const pertamax  = ind['pertamax_price_idr_liter']?.value;
  const pertamaxG = ind['pertamax_green_price_idr_liter']?.value;
  const reserves = ind['bi_fx_reserves_bn']?.value;
  const resDate  = ind['bi_fx_reserves_bn']?.date;
  const trade    = ind['trade_balance_bn']?.value;
  const gg       = ind['greenspan_guidotti']?.value;
  const dsr      = ind['uln_dsr_pct']?.value;
  const dsrDate  = ind['uln_dsr_pct']?.date;

  return fiscalBanner + [
    kv('Brent', brent ? '$' + fmtNum(brent, 1) + '/bbl' : '—', brent > 100 ? 'red' : brent > 90 ? 'orange' : brent > 80 ? 'yellow' : 'green'),
    kv('Pertalite Gap', gap ? 'Rp' + fmtK(gap) + '/L' : '—', gap > 7000 ? 'red' : gap > 4000 ? 'orange' : gap > 2000 ? 'yellow' : 'green'),
    kv('Pertalite CR', cr ? 'Rp' + fmtK(cr) + '/L' : '—'),
    kv('Pertalite', pertalite ? 'Rp' + Math.round(pertalite).toLocaleString('id') + '/L' : '—'),
    kv('Solar Gap (MOPS)', solarGap ? 'Rp' + fmtK(solarGap) + '/L' : '—', solarGap > 7000 ? 'red' : solarGap > 4000 ? 'orange' : solarGap > 2000 ? 'yellow' : 'green'),
    kv('Solar CR (MOPS≈)', solarCr ? 'Rp' + fmtK(solarCr) + '/L' : '—'),
    kv('Solar B50', solar ? 'Rp' + Math.round(solar).toLocaleString('id') + '/L' : '—'),
    kv('Pertamax', pertamax ? 'Rp' + Math.round(pertamax).toLocaleString('id') + '/L' : '—'),
    kv('Pertamax Green', pertamaxG ? 'Rp' + Math.round(pertamaxG).toLocaleString('id') + '/L' : '—'),
    kv('FX Reserves', reserves ? '$' + fmtNum(reserves, 1) + 'bn' + stale(resDate, 90) : '—', reserves < 100 ? 'red' : reserves < 120 ? 'orange' : reserves < 130 ? 'yellow' : 'green'),
    kv('Trade Balance', trade != null ? (trade > 0 ? '+' : '') + fmtNum(trade, 1) + 'bn' : '—', trade < -5 ? 'red' : trade < 0 ? 'orange' : 'green'),
    kv('G-G Ratio', gg ? fmtNum(gg, 2) + 'x' : '—', gg < 1.0 ? 'red' : gg < 1.5 ? 'orange' : gg < 2.0 ? 'yellow' : 'green'),
    kv('ULN DSR', dsr ? fmtNum(dsr, 1) + '%' + stale(dsrDate, 365) : '—', dsr > 30 ? 'red' : dsr > 25 ? 'orange' : dsr > 20 ? 'yellow' : 'green'),
    deficitYtd != null ? (() => {
      const paceColor = deficitPace > 100 ? 'var(--red)' : deficitPace > 85 ? 'var(--orange)' : deficitPace > 66 ? 'var(--yellow)' : 'var(--green)';
      const barFill = deficitPace != null ? Math.min(100, deficitPace) : 0;
      const barHtml = deficitPace != null
        ? \`<span style="display:inline-flex;align-items:center;gap:4px">Rp\${fmtNum(deficitYtd,0)}T (\${deficitPctPagu}% pagu)\${stale(deficitYtdDt,90)}<span style="display:inline-block;vertical-align:middle;width:50px;height:7px;background:var(--border);border-radius:3px;overflow:hidden;margin-left:2px"><span style="display:block;height:100%;width:\${barFill}%;background:\${paceColor};border-radius:3px"></span></span><span style="font-size:9px;color:\${paceColor};font-weight:700">\${deficitPace}%</span></span>\`
        : \`Rp\${fmtNum(deficitYtd,0)}T (\${deficitPctPagu}% pagu)\`;
      return kv('Deficit Pace', barHtml, deficitPace > 100 ? 'red' : deficitPace > 85 ? 'orange' : 'green');
    })() : '',
    spendingYtd != null ? (() => {
      const spColor = spendingPctPagu > 90 ? 'var(--red)' : spendingPctPagu > 80 ? 'var(--orange)' : 'var(--green)';
      const spFill  = Math.min(100, spendingPctPagu ?? 0);
      const spHtml  = \`<span style="display:inline-flex;align-items:center;gap:4px">Rp\${fmtNum(spendingYtd,0)}T\${stale(spendingYtdDt,90)}<span style="display:inline-block;vertical-align:middle;width:50px;height:7px;background:var(--border);border-radius:3px;overflow:hidden;margin-left:2px"><span style="display:block;height:100%;width:\${spFill}%;background:\${spColor};border-radius:3px"></span></span><span style="font-size:9px;color:\${spColor};font-weight:700">\${spendingPctPagu}%</span></span>\`;
      return kv('Spending YTD', spHtml, spendingPctPagu > 90 ? 'red' : spendingPctPagu > 80 ? 'orange' : 'green');
    })() : '',
  ].join('');
}

function renderBanking(d) {
  const ind = d.indicators;
  const npl     = ind['bank_npl_gross_pct']?.value;
  const nplDate = ind['bank_npl_gross_pct']?.date;
  const car     = ind['bank_car_pct']?.value;
  const carDate = ind['bank_car_pct']?.date;
  const ldr     = ind['bank_ldr_pct']?.value;
  const ldrDate = ind['bank_ldr_pct']?.date;
  const indonia     = ind['indonia_compounded_30d_pct']?.value ?? ind['indonia_3m_pct']?.value;
  const indoniaDate = ind['indonia_compounded_30d_pct']?.date ?? ind['indonia_3m_pct']?.date;
  const fintechNpl = ind['fintech_npl_pct']?.value;
  const pe = ind['ihsg_pe_ratio']?.value;
  const ad = ind['idx_advance_decline_ratio']?.value;

  // Low-confidence banner: surface engine staleness flags written by SCD via macro_scores.components
  const flags = (d.moduleScores && d.moduleScores.banking && d.moduleScores.banking.flags) || [];
  const lowConf = flags.find(f => f.startsWith('LOW CONFIDENCE'));
  const banner = lowConf
    ? \`<div class="tag red" style="display:block;padding:6px 8px;font-size:10px;line-height:1.3;white-space:normal;margin-bottom:6px">⚠ \${lowConf}</div>\`
    : '';

  return banner + [
    kv('NPL Gross', npl ? fmtNum(npl, 2) + '%' + stale(nplDate, 365) : '—', npl > 5 ? 'red' : npl > 3 ? 'orange' : npl > 2 ? 'yellow' : 'green'),
    kv('CAR', car ? fmtNum(car, 1) + '%' + stale(carDate, 270) : '—', car < 14 ? 'red' : car < 16 ? 'orange' : car < 18 ? 'yellow' : 'green'),
    kv('LDR', ldr ? fmtNum(ldr, 1) + '%' + stale(ldrDate, 180) : '—', ldr > 92 ? 'red' : ldr > 85 ? 'orange' : ldr > 78 ? 'yellow' : 'green'),
    kv('IndONIA 3M', indonia ? fmtNum(indonia, 2) + '%' + stale(indoniaDate, 180) : '—'),
    kv('Fintech NPL', fintechNpl ? fmtNum(fintechNpl, 1) + '%' : '—', fintechNpl > 5 ? 'orange' : fintechNpl > 3 ? 'yellow' : 'green'),
    kv('IHSG P/E', pe ? fmtNum(pe, 1) + 'x' : '—', pe > 12 ? 'orange' : pe > 10 ? 'yellow' : ''),
    kv('A/D Ratio', ad ? fmtNum(ad, 2) : '—', ad < 0.5 ? 'red' : ad < 0.67 ? 'orange' : ad < 0.8 ? 'yellow' : 'green'),
  ].join('');
}

function computeDoomLoop(d) {
  const ind = d.indicators;
  const items = [];

  const eido = ind['eido_price']?.value;
  const idxFlow = ind['idx_foreign_net_buy_idr_bn']?.value;
  items.push({ label: 'Foreign outflows continuing', active: (idxFlow != null && idxFlow < -1000) || (eido != null && eido < 12) });

  const reserves = ind['bi_fx_reserves_bn']?.value;
  items.push({ label: 'FX reserves declining', active: reserves != null && reserves < 140 });

  const cdvelo = ind['cds_velocity_bps_week']?.value;
  items.push({ label: 'CDS widening', active: cdvelo != null && cdvelo > 1 });

  const sbn = ind['sbn_10y_yield_pct']?.value;
  items.push({ label: 'SBN yields rising', active: sbn != null && sbn > 7.0 });

  const gap = ind['bbm_subsidy_gap_idr_liter']?.value;
  const brent = ind['brent_price_usd']?.value;
  items.push({ label: 'Fiscal pressures rising', active: (gap != null && gap > 4000) || (brent != null && brent > 90) });

  const unemp = ind['unemployment_rate_pct']?.value;
  items.push({ label: 'Labor market deteriorating', active: unemp != null && unemp > 5.0, detail: unemp != null ? unemp.toFixed(2)+'% (>5.0%)' : null });

  const npl      = ind['bank_npl_gross_pct']?.value;
  const nplDate  = ind['bank_npl_gross_pct']?.date ?? null;
  const nplStale = nplDate ? (Date.now() - new Date(nplDate).getTime()) > 365*86400_000 : false;
  const nplDetail = npl != null ? npl.toFixed(2)+'%' + (nplStale ? ' ⚠ stale ('+nplDate+')' : '') : null;
  items.push({ label: 'Credit stress building', active: npl != null && npl > 3.0, detail: nplDetail });

  const chinaPmi = ind['china_pmi_manufacturing']?.value;
  const chinaPmiDate = ind['china_pmi_manufacturing']?.date ?? null;
  const chinaPmiDetail = chinaPmi != null ? chinaPmi.toFixed(1) + (chinaPmi < 48 ? ' DEMAND DESTRUCTION' : chinaPmi < 50 ? ' contracting' : ' neutral') + (chinaPmiDate ? ' ['+chinaPmiDate.slice(0,7)+']' : '') + ' · 6-8w lead' : null;
  items.push({ label: 'China PMI demand signal', active: chinaPmi != null && chinaPmi < 50, detail: chinaPmiDetail });

  const phkYtdDoom = ind['phk_ytd_kemnaker']?.value ?? null;
  const phkYtdDetail = phkYtdDoom != null ? Math.round(phkYtdDoom).toLocaleString('id') + ' workers YTD JKP' + (phkYtdDoom > 75000 ? ' CRITICAL' : ' ELEVATED') : null;
  items.push({ label: 'PHK YTD systemic (>50k)', active: phkYtdDoom != null && phkYtdDoom > 50000, detail: phkYtdDetail });

  const score = items.filter(i => i.active).length;
  return { items, score };
}

function renderDoom(d) {
  const { items, score } = computeDoomLoop(d);
  document.getElementById('doom-score').textContent = score;
  const label = score >= 7 ? 'DOOM LOOP RISK' : score >= 5 ? 'Stress' : score >= 3 ? 'Watch' : 'Normal';
  const cls = score >= 7 ? 'red' : score >= 5 ? 'orange' : score >= 3 ? 'yellow' : 'green';
  document.getElementById('doom-label').innerHTML = \`<span class="tag \${cls}">\${label}</span>\`;

  return items.map(item =>
    \`<div class="doom-item">
      <span style="flex:1">\${item.label}</span>
      \${item.detail ? \`<span style="color:var(--muted);font-size:9px;flex:1;text-align:center;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">\${item.detail}</span>\` : ''}
      <span class="\${item.active ? 'red' : 'green'}" style="flex:0 0 42px;text-align:right">\${item.active ? '▲ YES' : '○ no'}</span>
    </div>\`
  ).join('');
}

function renderFood(d) {
  const ind = d.indicators;
  const foods = [
    { key: 'pihps_beras_medium_idr', label: 'Beras Medium', fmt: v => 'Rp'+fmtK(v)+'/kg' },
    { key: 'pihps_cabai_rawit_merah_idr', label: 'Cabai Rawit', fmt: v => 'Rp'+fmtK(v)+'/kg' },
    { key: 'pihps_cabai_merah_kriting_idr', label: 'Cabai Merah', fmt: v => 'Rp'+fmtK(v)+'/kg' },
    { key: 'pihps_bawang_merah_idr', label: 'Bawang Merah', fmt: v => 'Rp'+fmtK(v)+'/kg' },
    { key: 'pihps_minyak_goreng_idr', label: 'Minyak Goreng', fmt: v => 'Rp'+fmtK(v)+'/kg' },
    { key: 'pihps_telur_ayam_idr', label: 'Telur Ayam', fmt: v => 'Rp'+fmtK(v)+'/kg' },
    { key: 'pihps_daging_sapi_idr', label: 'Daging Sapi', fmt: v => 'Rp'+fmtK(v)+'/kg' },
    { key: 'pihps_gula_pasir_idr', label: 'Gula Pasir', fmt: v => 'Rp'+fmtK(v)+'/kg' },
  ];
  const rows = foods.map(f => {
    const v = ind[f.key]?.value;
    return '<tr><td class="food-label">' + f.label + '</td><td class="food-val">' + (v != null ? f.fmt(v) : '—') + '</td></tr>';
  });
  return '<tbody>' + rows.join('') + '</tbody>';
}

// SCD score computed from key indicators (simplified proxy — no engine run)
function computeScdProxy(d) {
  const ind = d.indicators;
  const signals = [];
  const usdidr = ind['usdidr_spot']?.value;
  if (usdidr) signals.push(usdidr > 19500 ? 3 : usdidr > 18000 ? 2 : usdidr > 17000 ? 1 : 0);
  const cds = ind['indonesia_cds_5y_bps']?.value;
  if (cds) signals.push(cds > 200 ? 3 : cds > 150 ? 2 : cds > 100 ? 1 : 0);
  const sbn = ind['sbn_10y_yield_pct']?.value;
  if (sbn) signals.push(sbn > 8.5 ? 3 : sbn > 7.5 ? 2 : sbn > 7.0 ? 1 : 0);
  const eido = ind['eido_price']?.value;
  if (eido) signals.push(eido < 10 ? 3 : eido < 12 ? 2 : eido < 13 ? 1 : 0);
  const reserves = ind['bi_fx_reserves_bn']?.value;
  if (reserves) signals.push(reserves < 100 ? 3 : reserves < 120 ? 2 : reserves < 135 ? 1 : 0);
  const npl = ind['bank_npl_gross_pct']?.value;
  if (npl) signals.push(npl > 5 ? 3 : npl > 3 ? 2 : npl > 2 ? 1 : 0);
  const gap = ind['bbm_subsidy_gap_idr_liter']?.value;
  if (gap) signals.push(gap > 7000 ? 3 : gap > 4000 ? 2 : gap > 2000 ? 1 : 0);

  if (!signals.length) return null;
  const avg = signals.reduce((a,b)=>a+b,0) / signals.length;
  return Math.min(100, Math.round(avg / 3 * 100));
}

function moduleScoreBadge(d, moduleKey) {
  const ms = d.moduleScores?.[moduleKey];
  if (!ms) return '';
  const c = ms.score >= 70 ? 'red' : ms.score >= 50 ? 'orange' : ms.score >= 33 ? 'yellow' : 'green';
  const age = ms.computedAt ? Math.round((Date.now() - new Date(ms.computedAt).getTime()) / 3600000) : null;
  const ageTxt = age !== null ? (age < 1 ? ' <1h ago' : age+'h ago') : '';
  return \`<span class="tag \${c}" style="font-size:9px;margin-left:6px">\${ms.score}/100\${ageTxt}</span>\`;
}

function renderScd(d) {
  const ms = d.moduleScores ?? {};
  let score, label, cls;
  // Prefer engine-computed composite stored as scd_composite (exact value, no proxy drift)
  if (ms['scd_composite']) {
    score = ms['scd_composite'].score;
    const latest = ms['scd_composite'];
    const age = Math.round((Date.now() - new Date(latest.computedAt).getTime()) / 3600000);
    const ageTxt = age < 1 ? ' · <1h ago' : ' · ' + age + 'h ago';
    label = (score >= 70 ? '🔴 RED — CRISIS RISK' : score >= 50 ? '🟠 ORANGE — ELEVATED' : score >= 33 ? '🟡 YELLOW — WATCH' : '🟢 GREEN — NORMAL') + ageTxt;
  } else if (Object.keys(ms).length > 0) {
    // Fallback: replicate SCD weighted sum when scd_composite not yet stored
    const W_BASE = { fx_defense:0.16, uln:0.09, bop:0.10, sovereign_risk:0.09, foreign_flow:0.09,
                banking:0.08, commodity:0.07, fiscal:0.09, market:0.05, domestic_pressure:0.06,
                political_risk:0.05, regime:0.05, narrative:0.02 };
    let wsum = 0, wtotal = 0;
    for (const [mod, baseW] of Object.entries(W_BASE)) {
      if (!ms[mod]) continue;
      const s = ms[mod].score;
      const w = mod === 'political_risk' ? (s >= 90 ? 0.12 : s >= 75 ? 0.09 : 0.05) : baseW;
      wsum += s * w; wtotal += w;
    }
    const stressed = Object.values(ms).filter(m => m.score >= 50).length;
    const amp = stressed >= 5 ? 1.4 : stressed >= 3 ? 1.2 : stressed >= 2 ? 1.05 : 1.0;
    score = Math.min(95, Math.round((wtotal > 0 ? wsum / wtotal : 0) * amp));
    const policyRespLevel = d.indicators?.['policy_response_level']?.value ?? 0;
    const policyReduction = policyRespLevel >= 3 ? 8 : policyRespLevel >= 2 ? 4 : 0;
    score = Math.max(0, score - policyReduction);
    const latest = Object.values(ms).sort((a,b) => b.computedAt.localeCompare(a.computedAt))[0];
    const age = latest ? Math.round((Date.now() - new Date(latest.computedAt).getTime()) / 3600000) : null;
    const ageTxt = age !== null ? (age < 1 ? ' · <1h ago' : ' · '+age+'h ago') : '';
    const reductionTag = policyReduction > 0 ? ' · −' + policyReduction + 'pp coordinated response' : '';
    label = (score >= 70 ? '🔴 RED — CRISIS RISK' : score >= 50 ? '🟠 ORANGE — ELEVATED' : score >= 33 ? '🟡 YELLOW — WATCH' : '🟢 GREEN — NORMAL') + ageTxt + reductionTag + ' (est)';
  } else {
    score = computeScdProxy(d);
    label = score == null ? '—' : (score >= 70 ? '🔴 RED — CRISIS RISK' : score >= 50 ? '🟠 ORANGE — ELEVATED' : score >= 33 ? '🟡 YELLOW — WATCH' : '🟢 GREEN — NORMAL') + ' (proxy)';
    if (score == null) { document.getElementById('scd-score').textContent = '?'; return; }
  }
  cls = score >= 70 ? 'red' : score >= 50 ? 'orange' : score >= 33 ? 'yellow' : 'green';
  const el = document.getElementById('scd-score');
  el.textContent = score + '%';
  el.className = 'scd-number ' + cls;

  // P8: LOW CONFIDENCE badge — count modules with degraded data
  const degradedModules = Object.entries(ms)
    .filter(([, m]) => m.flags && m.flags.some(f => f.startsWith('LOW CONFIDENCE')))
    .map(([mod]) => mod.replace(/_/g, ' '));
  const degradedBadge = degradedModules.length > 0
    ? \`<div style="margin-top:5px;font-size:10px;color:var(--orange);line-height:1.4">⚠ \${degradedModules.length} module\${degradedModules.length > 1 ? 's' : ''} degraded: \${degradedModules.join(', ')}</div>\`
    : '';

  document.getElementById('scd-alert').innerHTML = \`<span class="tag \${cls}">\${label}</span>\${degradedBadge}\`;
}

function renderCharts(chartsData) {
  const grid = document.getElementById('charts-grid');
  grid.innerHTML = '';
  for (const cfg of CHART_CONFIGS) {
    const series = chartsData[cfg.key] || [];
    const latest = series.length ? series[series.length - 1].value : null;
    const div = document.createElement('div');
    div.className = 'chart-card';
    const canvasId = 'chart-' + cfg.key;
    div.innerHTML = \`
      <div class="chart-title">\${cfg.label}</div>
      <div class="chart-current">\${latest != null ? cfg.fmt(latest) : '—'}</div>
      <canvas id="\${canvasId}"></canvas>
    \`;
    grid.appendChild(div);

    if (chartInstances[canvasId]) { chartInstances[canvasId].destroy(); delete chartInstances[canvasId]; }

    if (series.length >= 2) {
      const ctx = div.querySelector('canvas').getContext('2d');
      chartInstances[canvasId] = new Chart(ctx, {
        type: 'line',
        data: {
          labels: series.map(p => p.date.slice(5)),
          datasets: [{
            data: series.map(p => p.value),
            borderColor: cfg.color,
            backgroundColor: cfg.color + '22',
            fill: true,
            tension: 0.3,
            pointRadius: series.length < 10 ? 3 : 0,
            borderWidth: 1.5,
          }]
        },
        options: {
          responsive: true,
          animation: false,
          plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false } },
          scales: {
            x: { ticks: { color: '#8b949e', font: { size: 9 }, maxTicksLimit: 6 }, grid: { color: '#30363d' } },
            y: { ticks: { color: '#8b949e', font: { size: 9 }, maxTicksLimit: 5 }, grid: { color: '#30363d' } }
          }
        }
      });
      if (series.length < 10) {
        const sparse = div.querySelector('canvas').insertAdjacentElement('afterend', document.createElement('div'));
        sparse.className = 'chart-sparse';
        sparse.textContent = series.length + ' data points — run morning brief to populate history';
      }
    } else if (series.length === 1) {
      const canvas = div.querySelector('canvas');
      canvas.style.display = 'none';
      const msg = document.createElement('div');
      msg.style.cssText = 'height:180px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;';
      msg.innerHTML = \`<span style="font-size:28px;font-weight:700;color:\${cfg.color}">\${cfg.fmt(series[0].value)}</span><span class="chart-sparse">1 data point (\${series[0].date}) — no history yet</span>\`;
      canvas.parentNode.insertBefore(msg, canvas);
    } else {
      const canvas = div.querySelector('canvas');
      canvas.style.display = 'none';
      const msg = document.createElement('div');
      msg.style.cssText = 'height:180px;display:flex;align-items:center;justify-content:center;';
      msg.innerHTML = \`<span class="chart-sparse">No series data — run morning brief to populate</span>\`;
      canvas.parentNode.insertBefore(msg, canvas);
    }
  }
}

function renderMsciBadge(snap) {
  const el = document.getElementById('msci-overhang');
  if (!el) return;
  const ind = snap.indicators?.['msci_classification_numeric'];
  if (!ind) { el.style.display = 'none'; return; }
  const BRYANT_EVENT = new Date('2026-10-15');
  const daysSinceBryant = Math.max(0, Math.round((Date.now() - BRYANT_EVENT.getTime()) / 86400000));
  const status = ind.value === 2 ? 'STANDALONE CONSULTATION' : ind.value === 1 ? 'UNDER REVIEW' : 'EM CONFIRMED';
  const cls = ind.value === 2 ? 'red' : ind.value === 1 ? 'orange' : 'green';
  let txt;
  if (ind.value === 2) {
    const phase = daysSinceBryant <= 4 ? 'fast money' : daysSinceBryant <= 30 ? 'ETF mechanics' : daysSinceBryant <= 90 ? 'mandate rebalancing' : 'structured exit';
    const cStart = new Date('2026-10-15').getTime();
    const cEnd = new Date('2027-04-30').getTime();
    const pRev = Math.round(100 - Math.min(95, 85 + 10 * Math.min(1, Math.max(0, (Date.now() - cStart) / (cEnd - cStart)))));
    txt = '🔴 MSCI STANDALONE — Bryant T+' + daysSinceBryant + 'd (' + phase + ') | P(reversal)=' + pRev + '%';
  } else if (ind.value === 1) {
    txt = '🟠 MSCI UNDER REVIEW';
  } else {
    txt = '🟢 MSCI: EM confirmed (Jun 23 2026)';
  }
  el.textContent = txt;
  el.className = 'tag ' + cls;
  el.style.display = 'inline-block';
  el.title = 'MSCI Standalone consultation launched Oct 15 2026 (EM→Standalone, bypass Frontier). Decision Jun 30 2027. P(downgrade) ~85%. Outflow at risk: $3–15B. Bryant (1980) common knowledge event fired.';
}

async function refresh() {
  document.getElementById('last-updated').textContent = 'Loading...';
  try {
    const [snap, chrt] = await Promise.all([
      fetch('/api/snapshot').then(r => r.json()),
      fetch('/api/charts').then(r => r.json()),
    ]);
    snapshot = snap;
    charts = chrt;

    renderMsciBadge(snapshot);
    renderScd(snapshot);
    document.getElementById('panel-monetary').innerHTML = renderMonetary(snapshot);
    document.getElementById('panel-flow').innerHTML = renderFlow(snapshot);
    document.getElementById('panel-fiscal').innerHTML = renderFiscal(snapshot);
    document.getElementById('panel-banking').innerHTML = renderBanking(snapshot);
    document.getElementById('panel-doom').innerHTML = renderDoom(snapshot);
    document.getElementById('panel-food').innerHTML = renderFood(snapshot);
    document.getElementById('panel-polrisk').innerHTML = renderPolRisk(snapshot);
    document.getElementById('panel-asean').innerHTML = renderAsean(snapshot);
    document.getElementById('panel-bop').innerHTML = renderBoP(snapshot);
    // Load trade trend asynchronously for sparkline
    fetch('/api/trade-trend').then(r => r.json()).then(t => {
      const el = document.getElementById('panel-bop-trade-trend');
      if (el && t.balance && t.balance.length > 0) el.innerHTML = renderTradeTrendSparkline(t);
    }).catch(() => {});
    document.getElementById('panel-commodity').innerHTML = renderCommodity(snapshot);
    document.getElementById('panel-narrative').innerHTML = renderNarrative(snapshot);
    document.getElementById('panel-market').innerHTML = renderMarket(snapshot);
    document.getElementById('panel-uln').innerHTML = renderUln(snapshot);
    renderCharts(charts);

    // Inject module score badges into sidebar card titles
    const MODULE_TITLES = {
      sovereign_risk:    'Monetary & FX',
      fx_defense:        'Monetary & FX',
      foreign_flow:      'Capital Flow',
      fiscal:            'Fiscal & External',
      banking:           'Banking',
      bop:               'BoP — Balance of Payments (M1)',
      commodity:         'Commodity — Export Cushion (M4)',
      narrative:         'Narrative Divergence (M6)',
      market:            'Market Stress (M9)',
      uln:               'External Debt — ULN (M13)',
      domestic_pressure: 'Doom Loop Tracker',
      political_risk:    'Political Risk — Unrest Monitor (M12)',
      asean_rv:          'ASEAN FX Peers — IDR Idiosyncratic Check (M7)',
    };
    document.querySelectorAll('.card-title').forEach(el => {
      el.querySelectorAll('.mod-badge').forEach(b => b.remove());
      const text = el.textContent.trim();
      for (const [mod, title] of Object.entries(MODULE_TITLES)) {
        if (text === title) {
          const badge = document.createElement('span');
          badge.innerHTML = moduleScoreBadge(snapshot, mod);
          badge.className = 'mod-badge';
          el.appendChild(badge);
        }
      }
    });

    document.getElementById('last-updated').textContent = 'Updated: ' + new Date().toLocaleTimeString('id-ID');
  } catch (e) {
    document.getElementById('last-updated').textContent = 'Error: ' + e.message;
  }
}

// ── Political Risk Panel ──────────────────────────────────────────────────────
function renderPolRisk(d) {
  const ind = d.indicators;
  const unrest  = ind['political_social_unrest_score']?.value ?? null;
  const food    = ind['political_food_stress_score']?.value ?? null;
  const stab    = ind['political_stability_stress_score']?.value ?? null;
  const unemp   = ind['unemployment_rate_pct']?.value ?? null;
  const usdidr  = ind['usdidr_spot']?.value ?? null;
  const gap     = ind['bbm_subsidy_gap_idr_liter']?.value ?? null;

  // Use module score from DB if available (accurate), else compute proxy from raw indicators
  const msPolRisk = d.moduleScores?.['political_risk'];
  const composite = msPolRisk ? msPolRisk.score
    : (() => { const s = [unrest, food, stab ? (100-stab) : null].filter(x=>x!==null); return s.length ? Math.round(s.reduce((a,b)=>a+b,0)/s.length) : null; })();

  const scoreEl = document.getElementById('polrisk-score');
  const labelEl = document.getElementById('polrisk-label');
  if (composite !== null) {
    scoreEl.textContent = composite.toString();
    const cls = composite >= 70 ? 'red' : composite >= 50 ? 'orange' : composite >= 33 ? 'yellow' : 'green';
    scoreEl.className = 'doom-score ' + cls;
    const lbl = composite >= 70 ? 'HIGH RISK' : composite >= 50 ? 'Elevated' : composite >= 33 ? 'Watch' : 'Stable';
    const src = msPolRisk ? '' : ' <span style="font-size:9px;color:var(--muted)">(proxy)</span>';
    labelEl.innerHTML = \`<span class="tag \${cls}">\${lbl}</span>\${src}\`;
  } else {
    scoreEl.textContent = '?';
  }

  const unempDate  = ind['unemployment_rate_pct']?.date ?? null;
  const unrestDate = ind['political_social_unrest_score']?.date ?? null;
  const cds        = ind['indonesia_cds_5y_bps']?.value ?? null;
  const eido       = ind['eido_price']?.value ?? null;
  const idxFlow    = ind['idx_foreign_net_buy_idr_bn']?.value ?? null;

  // 1998 analog: 5 distinct macro conditions (none overlap with M12 score bars above)
  const t98 = [
    { label: 'Food unaffordable',      detail: food != null ? 'food stress '+food+'/100' : '—',                                                             active: (food ?? 0) > 50 },
    { label: 'IDR lemah (>17,000)',    detail: usdidr != null ? fmtK(usdidr) : '',                                                                            active: (usdidr ?? 0) > 17000 },
    { label: 'Pengangguran naik',       detail: unemp != null ? fmtNum(unemp,2)+'% ['+(unempDate ?? 'n/a')+'] BPS' : 'BPS quarterly',                         active: (unemp ?? 0) > 4.8 },
    { label: 'CDS widening (>100bps)', detail: cds != null ? fmtNum(cds,1)+'bps' : '—',                                                                      active: (cds ?? 0) > 100 },
    { label: 'Capital exit signal',    detail: eido != null ? 'EIDO $'+fmtNum(eido,2) : idxFlow != null ? fmtK(idxFlow)+'B IDR' : '—',                       active: (eido ?? 999) < 12 || (idxFlow ?? 0) < -1000 },
  ];
  const t98score = t98.filter(x => x.active).length;
  const t98cls = t98score >= 4 ? 'red' : t98score >= 3 ? 'orange' : t98score >= 2 ? 'yellow' : 'green';
  document.getElementById('template98-score').className = t98cls;
  document.getElementById('template98-score').textContent = t98score.toString();

  // All bars: raw stress score 0-100, higher = worse (consistent direction)
  const scoreRows = [
    { label: 'Social Unrest', val: unrest, date: unrestDate },
    { label: 'Food Stress',   val: food,   date: ind['political_food_stress_score']?.date ?? null },
    { label: 'Stab Stress',   val: stab,   date: ind['political_stability_stress_score']?.date ?? null },
  ].map(({ label, val, date }) => {
    if (val === null) return \`<div class="bar-row"><span class="bar-label">\${label}</span><span style="color:var(--muted)">n/a</span></div>\`;
    const cls   = val >= 70 ? 'red' : val >= 50 ? 'orange' : val >= 33 ? 'yellow' : 'green';
    const color = val >= 70 ? 'var(--red)' : val >= 50 ? 'var(--orange)' : val >= 33 ? 'var(--yellow)' : 'var(--green)';
    const dateStr = date ? date.slice(5) : '';
    return \`<div class="bar-row">
      <span class="bar-label">\${label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:\${val}%;background:\${color}"></div></div>
      <span style="font-size:9px;color:var(--muted);flex-shrink:0;width:32px;text-align:right">\${dateStr}</span>
      <span class="bar-val \${cls}" style="width:36px">\${val}/100</span>
    </div>\`;
  }).join('');

  const t98rows = t98.map(item =>
    \`<div class="template98-item">
      <span style="flex:1">\${item.label}</span>
      <span style="color:var(--muted);font-size:9px;flex:1;text-align:center;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">\${item.detail}</span>
      <span class="\${item.active ? 'red' : 'green'}" style="flex:0 0 42px;text-align:right">\${item.active ? '▲ YES' : '○ no'}</span>
    </div>\`
  ).join('');

  // Economic Context — unique signals not shown in other panels
  const inflCpi    = ind['inflation_cpi_pct']?.value ?? null;
  const inflDate   = ind['inflation_cpi_pct']?.date ?? null;
  const gdpGrowth  = ind['gdp_growth_pct']?.value ?? null;
  const gdpDate    = ind['gdp_growth_pct']?.date ?? null;
  const foodInfl   = ind['food_inflation_yoy_pct']?.value ?? null;
  const pmi        = ind['indonesia_pmi_manufacturing']?.value ?? null;
  const now = new Date(), mo = now.getMonth()+1, dy = now.getDate(), yr = now.getFullYear();
  const seasonal = (yr===2026 && mo===6 && dy>=1 && dy<=15) ? 'Iduladha Jun 1–15'
                 : (yr===2027 && mo===5 && dy>=22) || (yr===2027 && mo===6 && dy<=5) ? 'Iduladha 2027'
                 : (mo===12 && dy>=20) || (mo===1 && dy<=7) ? 'Natal/Tahun Baru' : null;

  const inflCls    = inflCpi !== null ? (inflCpi > 5 ? 'red' : inflCpi > 3.5 ? 'orange' : inflCpi > 2.5 ? 'yellow' : 'green') : '';
  const gdpCls     = gdpGrowth !== null ? (gdpGrowth < 4 ? 'red' : gdpGrowth < 4.5 ? 'orange' : 'green') : '';
  const foodInflCls = foodInfl !== null ? (foodInfl > 7 ? 'red' : foodInfl > 5 ? 'orange' : foodInfl > 3.75 ? 'yellow' : 'green') : '';
  const pmiCls     = pmi !== null ? (pmi < 48 ? 'red' : pmi < 50 ? 'orange' : pmi < 51 ? 'yellow' : 'green') : '';

  const approval      = ind['prabowo_approval_pct']?.value ?? null;
  const approvalDate  = ind['prabowo_approval_pct']?.date ?? null;
  const approvalCls   = approval !== null ? (approval < 50 ? 'red' : approval < 60 ? 'orange' : approval < 70 ? 'yellow' : 'green') : '';
  const approvalFlags = msPolRisk?.flags?.filter(f => f.includes('APPROVAL') || f.includes('approval')) ?? [];
  const approvalTrend = approvalFlags.find(f => f.includes('DECLINING')) ? ' ▼ falling' : approvalFlags.find(f => f.includes('RISING') || f.includes('rising')) ? ' ▲ rising' : '';

  const phkYtd     = ind['phk_ytd_kemnaker']?.value ?? null;
  const phkYtdDate = ind['phk_ytd_kemnaker']?.date ?? null;
  const phkYtdCls  = phkYtd !== null ? (phkYtd > 75000 ? 'red' : phkYtd > 50000 ? 'orange' : phkYtd > 25000 ? 'yellow' : 'green') : '';
  const phkYtdLbl  = phkYtd !== null ? (phkYtd > 75000 ? ' CRITICAL' : phkYtd > 50000 ? ' ELEVATED' : '') : '';

  const ctxSection = \`
    <div style="margin-top:8px;border-top:1px solid var(--border);padding-top:6px">
      <div style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin-bottom:4px">Macro Context</div>
      \${approval !== null ? kv('Prabowo Approval', fmtNum(approval,1)+'%'+stale(approvalDate,45)+approvalTrend+' <span style="color:var(--muted)">(VPI)</span>', approvalCls) : ''}
      \${phkYtd !== null ? kv('PHK YTD (Kemnaker JKP)', Math.round(phkYtd).toLocaleString('id')+' workers'+stale(phkYtdDate,50)+phkYtdLbl, phkYtdCls) : ''}
      \${kv('CPI Inflation', inflCpi !== null ? fmtNum(inflCpi,1)+'%'+stale(inflDate,90)+' <span style="color:var(--muted)">(target 2.5%)</span>' : '—', inflCls)}
      \${kv('Food Inflation', foodInfl !== null ? fmtNum(foodInfl,2)+'% YoY' : '—', foodInflCls)}
      \${kv('GDP Growth', gdpGrowth !== null ? fmtNum(gdpGrowth,1)+'%'+stale(gdpDate,90) : '—', gdpCls)}
      \${kv('PMI Manufaktur', pmi !== null ? fmtNum(pmi,1)+(pmi >= 50 ? ' ▲ ekspansi' : ' ▼ kontraksi') : '—', pmiCls)}
      \${seasonal ? \`<div style="margin-top:4px;font-size:9px;color:var(--yellow);padding:2px 5px;background:rgba(210,153,34,.08);border-radius:2px;border:1px solid rgba(210,153,34,.15)">⚡ \${seasonal}: food stress −30% seasonal discount active</div>\` : ''}
    </div>
  \`;

  const env = d.envFlags ?? {};
  const missingFeed = [];
  if (!env.hasX) missingFeed.push('X (real-time demo)');
  if (!env.hasTavily) missingFeed.push('Tavily (Detik/Kompas/Tempo)');
  const feedWarning = missingFeed.length > 0
    ? \`<div style="margin-top:6px;font-size:9px;color:var(--orange);padding:3px 6px;background:rgba(227,114,28,.08);border-radius:3px;border:1px solid rgba(227,114,28,.2)">⚠ Feed offline: \${missingFeed.join(', ')}. Unrest score may be understated.\${!env.hasX ? ' Set X_BEARER_TOKEN for minute-zero demo detection.' : ''}</div>\`
    : \`<div style="margin-top:6px;font-size:9px;color:var(--green);padding:3px 6px;background:rgba(63,185,80,.08);border-radius:3px;border:1px solid rgba(63,185,80,.2)">✓ All 3 sources active: Exa + Tavily + X</div>\`;

  // PolEcon badge — mirrors engine logic (pResist from unrest signal, holdEV Brent-adjusted)
  const brent    = ind['brent_price_usd']?.value ?? 85;
  const pResist  = (unrest ?? 0) >= 70 ? 0.85 : (unrest ?? 0) >= 45 ? 0.65 : 0.40;
  const holdEV   = brent > 100 ? -28 : brent > 90 ? -22 : -18;
  const hikeEV   = parseFloat(((1 - pResist) * 15 + pResist * (-25)).toFixed(1));
  const evSpread = hikeEV - holdEV;
  const peState  = Math.abs(evSpread) < 5 ? 'TRAPPED'
                 : evSpread < -5 && pResist > 0.60 ? 'FORCED HOLD'
                 : evSpread > 5  && pResist > 0.60 ? 'RISKY HIKE'
                 : 'STABLE';
  const peCls    = peState === 'TRAPPED' ? 'red' : peState === 'FORCED HOLD' ? 'orange' : peState === 'RISKY HIKE' ? 'orange' : 'green';
  const peAdj    = peState === 'TRAPPED' ? '+8' : peState === 'FORCED HOLD' ? '+6' : peState === 'RISKY HIKE' ? '+5' : '+0';
  const peBadge  = \`<div style="margin-top:8px;border-top:1px solid var(--border);padding-top:6px">
    <div style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin-bottom:4px">PolEcon — BBM Hike Game</div>
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
      <span class="tag \${peCls}" style="font-size:10px;font-weight:700">\${peState}</span>
      <span style="font-size:10px;color:var(--muted)">score adj <span class="\${peCls}">\${peAdj}</span></span>
      <span style="font-size:10px;color:var(--muted)">P(resist)=<span style="color:var(--fg)">\${(pResist*100).toFixed(0)}%</span></span>
      <span style="font-size:10px;color:var(--muted)">hikeEV=<span style="color:var(--fg)">\${hikeEV}</span></span>
      <span style="font-size:10px;color:var(--muted)">holdEV=<span style="color:var(--fg)">\${holdEV}</span> <span style="color:var(--muted)">(Brent $\${brent.toFixed(0)})</span></span>
    </div>
  </div>\`;

  return \`
    \${scoreRows}
    <div style="margin-top:8px;font-size:10px;color:var(--muted);margin-bottom:4px;text-transform:uppercase;letter-spacing:.06em">1998 Template Checklist</div>
    \${t98rows}
    \${ctxSection}
    \${peBadge}
    \${feedWarning}
  \`;
}

// ── ASEAN FX Peers Panel ──────────────────────────────────────────────────────
function fmtSpot(v, label) {
  if (label === 'IDR' || label === 'VND') return Math.round(v).toLocaleString('id');
  if (v >= 10) return v.toFixed(2);
  return v.toFixed(4);
}

function renderAsean(d) {
  const { aseanFx } = d;
  if (!aseanFx) return '<span style="color:var(--muted)">No data</span>';

  const entries = Object.values(aseanFx);
  entries.sort((a,b) => (b.changePct ?? -999) - (a.changePct ?? -999));

  // ASEAN median 30d change (excl IDR)
  const peerChanges = entries.filter(e => e.label !== 'IDR').map(e => e.changePct).filter(x => x !== null);
  const sortedPeers = [...peerChanges].sort((a,b) => a-b);
  const median = sortedPeers.length ? sortedPeers[Math.floor(sortedPeers.length/2)] : null;
  const idrChange = aseanFx['usdidr_spot']?.changePct ?? null;
  const idiosync = idrChange !== null && median !== null ? +(idrChange - median).toFixed(2) : null;

  // Summary stats
  const validEntries = entries.filter(e => e.changePct !== null);
  const depreciating = validEntries.filter(e => (e.changePct ?? 0) > 0.5).length;
  const appreciating = validEntries.filter(e => (e.changePct ?? 0) < -0.5).length;
  const allDepreciating = validEntries.length > 0 && validEntries.every(e => (e.changePct ?? 0) > 0);

  // IDR rank (1 = most depreciated)
  const idrEntry = entries.find(e => e.label === 'IDR');
  const idrRank = idrEntry ? entries.filter(e => e.changePct !== null).findIndex(e => e.label === 'IDR') + 1 : null;

  // ASEAN stress mode [SOUL.md Persona V]
  const aseanStressMode = allDepreciating ? 'regional' :
    (idiosync !== null && idiosync > 3 && depreciating < 2) ? 'idiosyncratic' : 'mixed';
  const stressModeCls = aseanStressMode === 'regional' ? 'yellow' : aseanStressMode === 'idiosyncratic' ? 'red' : '';
  const stressModeLabel = aseanStressMode === 'regional' ? 'REGIONAL EM' : aseanStressMode === 'idiosyncratic' ? 'IDIOSYNCRATIC IDR' : 'MIXED';
  const stressModeHtml = \`<div style="margin-bottom:6px"><span class="tag \${stressModeCls}" style="font-size:9px;padding:2px 6px">\${stressModeLabel}</span></div>\`;

  // Summary header bar
  const idiosCls = idiosync === null ? '' : Math.abs(idiosync) >= 3 ? 'red' : Math.abs(idiosync) >= 1 ? 'orange' : 'green';
  const summaryHtml = \`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-bottom:8px">
    <div style="background:rgba(255,255,255,.04);border-radius:3px;padding:4px 6px;text-align:center">
      <div style="font-size:18px;font-weight:700;color:var(--text)">\${idrRank ?? '?'}<span style="font-size:10px;color:var(--muted)">/\${validEntries.length}</span></div>
      <div style="font-size:9px;color:var(--muted)">IDR rank</div>
    </div>
    <div style="background:rgba(255,255,255,.04);border-radius:3px;padding:4px 6px;text-align:center">
      <div style="font-size:18px;font-weight:700" class="\${idiosCls}">\${idiosync !== null ? (idiosync > 0 ? '+' : '')+idiosync+'%' : '—'}</div>
      <div style="font-size:9px;color:var(--muted)">IDR idiosync</div>
    </div>
    <div style="background:rgba(255,255,255,.04);border-radius:3px;padding:4px 6px;text-align:center">
      <div style="font-size:18px;font-weight:700;color:var(--orange)">\${depreciating}<span style="font-size:10px;color:var(--muted)">/\${validEntries.length}</span></div>
      <div style="font-size:9px;color:var(--muted)">depreciating</div>
    </div>
  </div>\`;

  // Bars with spot rate
  const maxAbs = Math.max(1, ...entries.map(e => Math.abs(e.changePct ?? 0)));
  const bars = entries.map(e => {
    const pct = e.changePct;
    const isIdr = e.label === 'IDR';
    if (pct === null) return \`<div class="bar-row">
      <span class="bar-label" style="\${isIdr ? 'color:var(--text);font-weight:700' : ''}">\${e.label}</span>
      <div class="bar-track"></div>
      <span style="font-size:10px;color:var(--muted);width:52px;text-align:right">n/a</span>
    </div>\`;
    const cls = pct >= 5 ? 'red' : pct >= 3 ? 'orange' : pct >= 1 ? 'yellow' : pct <= -1 ? 'green' : '';
    const color = pct >= 5 ? 'var(--red)' : pct >= 3 ? 'var(--orange)' : pct >= 1 ? 'var(--yellow)' : pct <= -1 ? 'var(--green)' : 'var(--muted)';
    const widthPct = Math.min(100, Math.abs(pct) / maxAbs * 100);
    const spotStr = e.current !== null ? fmtSpot(e.current, e.label) : '';
    return \`<div class="bar-row" style="margin-bottom:4px">
      <span class="bar-label" style="\${isIdr ? 'color:var(--text);font-weight:700' : ''}">\${e.label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:\${widthPct}%;background:\${color}"></div></div>
      <span style="font-size:9px;color:var(--muted);width:48px;text-align:right;flex-shrink:0">\${spotStr}</span>
      <span class="bar-val \${cls}" style="width:48px">\${pct > 0 ? '+' : ''}\${pct.toFixed(2)}%</span>
    </div>\`;
  }).join('');

  // Narrative — rendered inline, clear the external div
  let narrativeTxt = '';
  if (idiosync !== null && median !== null) {
    narrativeTxt = \`ASEAN median 30d: <b>\${median > 0 ? '+' : ''}\${median.toFixed(2)}%</b> (\${depreciating} depresiasi, \${appreciating} apresiasi).\`;
    if (allDepreciating && Math.abs(idiosync) < 1.5) narrativeTxt += \` <span class="yellow">DXY broad — bukan ID-specific.</span>\`;
    else if (idiosync >= 3) narrativeTxt += \` <span class="red">IDR ID-specific pressure (+\${idiosync}% vs median).</span>\`;
    else if (idiosync <= -2) narrativeTxt += \` <span class="green">IDR outperform peers.</span>\`;
    else narrativeTxt += \` IDR inline dengan peers.\`;
  }
  const narrativeHtml = narrativeTxt
    ? \`<div style="font-size:9px;color:var(--muted);margin:6px 0 2px;line-height:1.5">\${narrativeTxt}</div>\`
    : '';
  document.getElementById('asean-narrative').innerHTML = '';

  // FX Drivers — unique signals not shown in Monetary panel
  const ind = d.indicators;
  const bi    = ind['bi_rate_pct']?.value ?? null;
  const ust   = ind['ust_10y_yield_pct']?.value ?? null;
  const carry = bi !== null && ust !== null ? +(bi - ust).toFixed(2) : null;
  const idrVol = ind['usdidr_vol_30d']?.value ?? null;
  const pmi    = ind['indonesia_pmi_manufacturing']?.value ?? null;
  const debtGdp = ind['indonesia_debt_gdp_pct']?.value ?? null;

  const carryCls  = carry !== null ? (carry < 0.5 ? 'red' : carry < 1.0 ? 'orange' : carry < 1.5 ? 'yellow' : 'green') : '';
  const idrVolCls = idrVol !== null ? (idrVol > 15 ? 'red' : idrVol > 10 ? 'orange' : idrVol > 7 ? 'yellow' : 'green') : '';
  const pmiCls    = pmi !== null ? (pmi < 48 ? 'red' : pmi < 50 ? 'orange' : pmi < 51 ? 'yellow' : 'green') : '';

  const fxDrivers = \`
    <div style="margin-top:8px;border-top:1px solid var(--border);padding-top:8px">
      <div style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);margin-bottom:6px">IDR Risk Factors</div>
      \${kv('Carry (BI−UST)',   carry   != null ? (carry > 0 ? '+' : '')+fmtNum(carry,2)+'%'  : '—', carryCls)}
      \${kv('UST 10Y',          ust     ? fmtNum(ust,3)+'%'                                   : '—')}
      \${kv('IDR 30d Vol',      idrVol  ? fmtNum(idrVol,1)+'% ann.'                           : '—', idrVolCls)}
      \${kv('PMI Manufaktur',   pmi     ? fmtNum(pmi,1)+(pmi >= 50 ? ' ▲' : ' ▼')            : '—', pmiCls)}
      \${kv('Debt/GDP',         debtGdp ? fmtNum(debtGdp,1)+'%'                               : '—', debtGdp > 60 ? 'red' : debtGdp > 50 ? 'orange' : debtGdp > 40 ? 'yellow' : 'green')}
    </div>
  \`;

  const coverageNote = \`<div style="margin-top:6px;font-size:9px;color:var(--muted);padding:2px 4px">Coverage: 6 dari 10 ASEAN — 4 lainnya: BND=SGD peg, MMK/KHR/LAK non-float</div>\`;

  return stressModeHtml + summaryHtml + bars + narrativeHtml + fxDrivers + coverageNote;
}

// ── BoP Panel (M1) ───────────────────────────────────────────────────────────
function renderBoP(d) {
  const ind = d.indicators;
  const trade    = ind['trade_balance_bn']?.value ?? null;
  const tradeDate= ind['trade_balance_bn']?.date ?? null;
  const tradeSrc = ind['trade_balance_bn']?.source ?? '';
  const exports_ = ind['exports_bn']?.value ?? null;
  const expDate  = ind['exports_bn']?.date ?? null;
  const imports_ = ind['imports_bn']?.value ?? null;
  const impDate  = ind['imports_bn']?.date ?? null;
  const reserves = ind['bi_fx_reserves_bn']?.value ?? null;
  const resDate  = ind['bi_fx_reserves_bn']?.date ?? null;
  const gg       = ind['greenspan_guidotti']?.value ?? null;
  const dndf     = ind['bi_dndf_outstanding_bn']?.value ?? null;
  const effRes   = reserves !== null && dndf !== null ? +(reserves - dndf).toFixed(1) : reserves;
  const ms = d.moduleScores?.['bop'];
  const scoreLine = ms ? kv('M1 BoP Score', ms.score + '/100', ms.score >= 70 ? 'red' : ms.score >= 50 ? 'orange' : ms.score >= 33 ? 'yellow' : 'green') : '';

  // Cross-check consistency: if exports - imports ≠ trade_balance ± $2bn, flag it
  const teInconsistent = exports_ !== null && imports_ !== null && trade !== null &&
    Math.abs((exports_ - imports_) - trade) > 2.0;
  const consistencyNote = teInconsistent
    ? \`<div style="font-size:9px;color:var(--orange);margin-top:3px">⚑ TE period mismatch: exp-imp ≠ balance — exports/imports from different TE update cycle</div>\`
    : '';

  const sourceTag = tradeSrc.includes('exa') || tradeSrc.includes('tavily')
    ? \`<span style="font-size:8px;color:var(--green);margin-left:4px">BPS</span>\`
    : \`<span style="font-size:8px;color:var(--muted);margin-left:4px">TE</span>\`;

  return [
    scoreLine,
    kv('Trade Balance', trade !== null ? (trade >= 0 ? '+' : '') + fmtNum(trade,1) + 'bn' + stale(tradeDate,60) + sourceTag : '—', trade !== null && trade < -2 ? 'red' : trade !== null && trade < 0 ? 'orange' : 'green'),
    exports_ !== null ? kv('Exports', \`$\${fmtNum(exports_,1)}bn\${stale(expDate,60)}\`, exports_ < 10 ? 'orange' : 'green') : '',
    imports_ !== null ? kv('Imports', \`$\${fmtNum(imports_,1)}bn\${stale(impDate,60)}\`, imports_ > 28 ? 'orange' : imports_ > 25 ? 'yellow' : 'green') : '',
    consistencyNote,
    \`<div id="panel-bop-trade-trend" style="margin-top:4px"></div>\`,
    kv('FX Reserves', reserves !== null ? '$' + fmtNum(reserves,1) + 'bn' + stale(resDate,90) : '—', reserves !== null && reserves < 100 ? 'red' : reserves !== null && reserves < 120 ? 'orange' : reserves !== null && reserves < 130 ? 'yellow' : 'green'),
    dndf !== null ? kv('DNDF Contingent', '$' + fmtNum(dndf,1) + 'bn', dndf > 12 ? 'orange' : 'yellow') : '',
    effRes !== null && dndf !== null ? kv('Effective Reserves', '$' + fmtNum(effRes,1) + 'bn', effRes < 90 ? 'red' : effRes < 110 ? 'orange' : effRes < 125 ? 'yellow' : 'green') : '',
    kv('G-G Ratio', gg !== null ? fmtNum(gg,2) + 'x' : '—', gg !== null && gg < 1.0 ? 'red' : gg !== null && gg < 1.5 ? 'orange' : gg !== null && gg < 2.0 ? 'yellow' : 'green'),
  ].join('');
}

function renderTradeTrendSparkline(t) {
  const rows = (t.balance || []).slice().reverse(); // oldest first
  if (rows.length < 2) return '';
  const vals = rows.map(r => r.value);
  const max = Math.max(...vals.map(Math.abs)) || 1;
  const W = 160, H = 30, barW = Math.floor(W / rows.length) - 1;
  const bars = rows.map((r, i) => {
    const pct = Math.min(r.value / max, 1);
    const h = Math.max(2, Math.abs(pct) * H);
    const y = r.value >= 0 ? (H - h) : H;
    const col = r.value < -2 ? '#e74c3c' : r.value < 0 ? '#e67e22' : r.value < 1 ? '#f1c40f' : '#27ae60';
    const x = i * (barW + 1);
    const lbl = r.date ? r.date.slice(5, 7) + '/' + r.date.slice(2, 4) : '';
    return \`<rect x="\${x}" y="\${y}" width="\${barW}" height="\${h}" fill="\${col}" opacity="0.85"/><text x="\${x + barW/2}" y="\${H+9}" text-anchor="middle" font-size="5" fill="#888">\${lbl}</text>\`;
  }).join('');
  const latest = rows[rows.length - 1];
  return \`<div style="margin-top:2px"><div style="font-size:9px;color:var(--muted);margin-bottom:2px">Trade balance trend (USD bn)</div><svg width="\${W}" height="\${H+12}" style="overflow:visible">\${bars}</svg><div style="font-size:9px;color:var(--muted);margin-top:1px">Latest: \${latest.value >= 0 ? '+' : ''}\${latest.value.toFixed(1)}bn (\${latest.date ?? ''})</div></div>\`;
}

// ── Commodity Panel (M4) ──────────────────────────────────────────────────────
function renderCommodity(d) {
  const ind = d.indicators;
  const brent     = ind['brent_price_usd']?.value ?? null;
  const dubai     = ind['dubai_crude_spot_usd']?.value ?? null;
  const nickel    = ind['nickel_price_usd']?.value ?? null;
  const hba       = ind['hba_price_usd_ton']?.value ?? null;
  const hbaDate   = ind['hba_price_usd_ton']?.date ?? null;
  const cpo       = ind['cpo_price_myr']?.value ?? null;
  const cpoDate   = ind['cpo_price_myr']?.date ?? null;
  const hormuz    = ind['hormuz_visible_traffic_pct_prewar']?.value ?? null;
  const chinaPmi  = ind['china_pmi_manufacturing']?.value ?? null;
  const pmiDate   = ind['china_pmi_manufacturing']?.date ?? null;
  const ms = d.moduleScores?.['commodity'];
  const scoreLine = ms ? kv('M4 Commodity Score', ms.score + '/100', ms.score >= 70 ? 'red' : ms.score >= 50 ? 'orange' : ms.score >= 33 ? 'yellow' : 'green') : '';
  return [
    scoreLine,
    brent !== null ? kv('Brent', '$' + fmtNum(brent,1) + '/bbl', brent > 100 ? 'red' : brent > 90 ? 'orange' : brent > 80 ? 'yellow' : 'green') : '',
    dubai !== null ? kv('Dubai Crude', '$' + fmtNum(dubai,1) + '/bbl') : '',
    nickel !== null ? kv('Nickel', '$' + fmtNum(nickel,0) + '/t', nickel < 14000 ? 'red' : nickel < 16000 ? 'orange' : nickel < 18000 ? 'yellow' : 'green') : '',
    hba !== null ? kv('HBA Coal', '$' + fmtNum(hba,1) + '/t' + stale(hbaDate,60), hba < 80 ? 'red' : hba < 100 ? 'orange' : 'green') : '',
    cpo !== null ? kv('CPO (MYR/t)', 'MYR ' + fmtNum(cpo,0) + stale(cpoDate,30)) : '',
    hormuz !== null ? kv('Hormuz Traffic', fmtNum(hormuz,0) + '% pre-war', hormuz < 10 ? 'red' : hormuz < 30 ? 'orange' : hormuz < 60 ? 'yellow' : 'green') : '',
    chinaPmi !== null ? kv('China PMI', fmtNum(chinaPmi,1) + (chinaPmi < 50 ? ' ▼' : ' ▲') + stale(pmiDate,45), chinaPmi < 48 ? 'red' : chinaPmi < 50 ? 'orange' : 'green') : '',
  ].join('');
}

// ── Narrative Divergence Panel (M6) ──────────────────────────────────────────
function renderNarrative(d) {
  const ind = d.indicators;
  const cv     = ind['narrative_ms_cv_pct']?.value ?? null;
  const cvDate = ind['narrative_ms_cv_pct']?.date ?? null;
  const ms = d.moduleScores?.['narrative'];
  const scoreLine = ms ? kv('M6 Narrative Score', ms.score + '/100', ms.score >= 70 ? 'red' : ms.score >= 50 ? 'orange' : ms.score >= 33 ? 'yellow' : 'green') : '';
  const flags = ms?.flags ?? [];
  const flagHtml = flags.length
    ? flags.slice(0,3).map(f => \`<div style="font-size:9px;color:var(--orange);margin-top:3px">⚑ \${f}</div>\`).join('')
    : '';
  const cvHtml = cv !== null
    ? kv('Morris-Shin CV%', fmtNum(cv,1) + '%' + stale(cvDate,30), cv > 40 ? 'red' : cv > 25 ? 'orange' : cv > 15 ? 'yellow' : 'green')
    : kv('Morris-Shin CV%', '— not computed');
  const cvNote = \`<div style="font-size:9px;color:var(--muted);margin-top:4px">CV = disagreement spread. High CV → narrative divergence → panic amplification risk (Morris-Shin 2000).</div>\`;
  return scoreLine + cvHtml + flagHtml + cvNote;
}

// ── Market Stress Panel (M9) ──────────────────────────────────────────────────
function renderMarket(d) {
  const ind = d.indicators;
  const ihsg   = ind['ihsg_level']?.value ?? null;
  const ihsgDate = ind['ihsg_level']?.date ?? null;
  const pe     = ind['ihsg_pe_ratio']?.value ?? null;
  const ad     = ind['idx_advance_decline_ratio']?.value ?? null;
  const vix    = ind['vix_level']?.value ?? null;
  const vixDate= ind['vix_level']?.date ?? null;
  const env    = d.envFlags ?? {};
  const cbDate = env.circuitBreakerDate ?? null;
  const ssVol  = env.shortSellVol ?? null;
  const cbAge  = cbDate ? Math.round((Date.now() - new Date(cbDate).getTime()) / 86400000) : null;
  const cbActive = cbAge !== null && cbAge <= 30;
  const ms = d.moduleScores?.['market'];
  const scoreLine = ms ? kv('M9 Market Score', ms.score + '/100', ms.score >= 70 ? 'red' : ms.score >= 50 ? 'orange' : ms.score >= 33 ? 'yellow' : 'green') : '';
  return [
    scoreLine,
    ihsg !== null ? kv('IHSG', ihsg.toLocaleString('id') + stale(ihsgDate,3)) : '',
    pe !== null ? kv('IHSG P/E', fmtNum(pe,1) + 'x', pe > 12 ? 'orange' : pe > 10 ? 'yellow' : 'green') : '',
    ad !== null ? kv('A/D Ratio', fmtNum(ad,2), ad < 0.5 ? 'red' : ad < 0.67 ? 'orange' : ad < 0.8 ? 'yellow' : 'green') : '',
    vix !== null ? kv('VIX', fmtNum(vix,1) + stale(vixDate,3), vix > 35 ? 'red' : vix > 25 ? 'orange' : vix > 20 ? 'yellow' : 'green') : '',
    cbDate ? kv('Circuit Breaker', cbDate + (cbActive ? \` (\${cbAge}d ago)\` : ' >30d'), cbActive ? 'red' : 'yellow') : '',
    ssVol !== null ? kv('Short-Sell Vol', fmtNum(ssVol,0) + 'B IDR', ssVol > 500 ? 'red' : ssVol > 200 ? 'orange' : 'yellow') : '',
  ].join('');
}

// ── ULN Panel (M13) ───────────────────────────────────────────────────────────
function renderUln(d) {
  const ind = d.indicators;
  const dsr       = ind['uln_dsr_pct']?.value ?? null;
  const dsrDate   = ind['uln_dsr_pct']?.date ?? null;
  const stPct     = ind['uln_shortterm_pct']?.value ?? null;
  const stDate    = ind['uln_shortterm_pct']?.date ?? null;
  const extDebt   = ind['indonesia_external_debt_bn']?.value ?? null;
  const extDate   = ind['indonesia_external_debt_bn']?.date ?? null;
  const gdpRatio  = ind['uln_gdp_ratio_pct']?.value ?? null;
  const yoy       = ind['uln_yoy_growth_pct']?.value ?? null;
  const ms = d.moduleScores?.['uln'];
  const scoreLine = ms ? kv('M13 ULN Score', ms.score + '/100', ms.score >= 70 ? 'red' : ms.score >= 50 ? 'orange' : ms.score >= 33 ? 'yellow' : 'green') : '';
  const flags = ms?.flags ?? [];
  const flagHtml = flags.filter(f => f.startsWith('LOW CONFIDENCE')).length
    ? \`<div class="tag red" style="display:block;padding:4px 6px;font-size:9px;margin-bottom:4px">⚠ \${flags.find(f => f.startsWith('LOW CONFIDENCE'))}</div>\`
    : '';
  return flagHtml + scoreLine + [
    dsr !== null ? kv('DSR', fmtNum(dsr,1) + '%' + stale(dsrDate,365), dsr > 30 ? 'red' : dsr > 25 ? 'orange' : dsr > 20 ? 'yellow' : 'green') : '',
    stPct !== null ? kv('Short-Term %', fmtNum(stPct,1) + '%' + stale(stDate,365), stPct > 25 ? 'red' : stPct > 20 ? 'orange' : stPct > 15 ? 'yellow' : 'green') : '',
    extDebt !== null ? kv('External Debt', '$' + fmtNum(extDebt,0) + 'bn' + stale(extDate,180)) : '',
    gdpRatio !== null ? kv('ULN/GDP', fmtNum(gdpRatio,1) + '%', gdpRatio > 40 ? 'red' : gdpRatio > 35 ? 'orange' : gdpRatio > 30 ? 'yellow' : 'green') : '',
    yoy !== null ? kv('ULN YoY', (yoy >= 0 ? '+' : '') + fmtNum(yoy,1) + '%', yoy > 8 ? 'orange' : yoy > 5 ? 'yellow' : 'green') : '',
  ].join('');
}

// ── Markdown → HTML (minimal, SCD-tuned) ─────────────────────────────────────
function mdToHtml(md) {
  const esc = s => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const colorize = s => s
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\b(RED|CRISIS)\b/g, '<span class="red">$1</span>')
    .replace(/\b(ORANGE|ELEVATED)\b/g, '<span class="orange">$1</span>')
    .replace(/\b(YELLOW|WATCH)\b/g, '<span class="yellow">$1</span>')
    .replace(/\b(GREEN|NORMAL|STABLE)\b/g, '<span class="green">$1</span>');

  const lines = md.split('\\n');
  const out = [];
  let inTable = false;
  let tableRowCount = 0;
  let inList = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    // Table rows
    if (line.startsWith('|')) {
      const cells = line.split('|').filter((_,j,a) => j > 0 && j < a.length - 1).map(c => c.trim());
      if (cells.every(c => /^[-:]+$/.test(c))) continue; // separator row
      if (!inTable) { out.push('<div class="tbl">'); inTable = true; tableRowCount = 0; }
      const isHeader = tableRowCount === 0;
      const cellHtml = cells.map(c => \`<span>\${colorize(esc(c))}</span>\`).join('');
      out.push(\`<div class="tbl-row\${isHeader ? ' tbl-header' : ''}">\${cellHtml}</div>\`);
      tableRowCount++;
      continue;
    }
    if (inTable) { out.push('</div>'); inTable = false; tableRowCount = 0; }

    // List items
    if (/^[-*] /.test(line)) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(\`<li>\${colorize(esc(line.slice(2)))}</li>\`);
      continue;
    }
    if (inList) { out.push('</ul>'); inList = false; }

    if (!line) continue;
    if (line.startsWith('### ')) { out.push(\`<h3>\${colorize(esc(line.slice(4)))}</h3>\`); continue; }
    if (line.startsWith('## ')) { out.push(\`<h2>\${colorize(esc(line.slice(3)))}</h2>\`); continue; }
    if (line.startsWith('# ')) { out.push(\`<h2>\${colorize(esc(line.slice(2)))}</h2>\`); continue; }
    // blockquote
    if (line.startsWith('> ')) { out.push(\`<p style="border-left:2px solid var(--border);padding-left:8px;color:var(--muted)">\${colorize(esc(line.slice(2)))}</p>\`); continue; }
    out.push(\`<p>\${colorize(esc(line))}</p>\`);
  }

  if (inTable) out.push('</div>');
  if (inList) out.push('</ul>');
  return out.join('\\n');
}

// ── SCD on-demand ────────────────────────────────────────────────────────────
let scdPollTimer = null;

async function runScd() {
  const btn = document.getElementById('scd-btn');
  const status = document.getElementById('scd-status');
  btn.disabled = true;
  btn.textContent = '⏳ Running...';
  status.textContent = 'Starting SCD scan...';

  try {
    await fetch('/api/run-scd', { method: 'POST' });
    scdPollTimer = setInterval(pollScdResult, 5000);
    pollScdResult();
  } catch (e) {
    btn.disabled = false;
    btn.textContent = '▶ Run Full SCD (13 modules ~60-120s)';
    status.textContent = 'Error: ' + e.message;
  }
}

async function pollScdResult() {
  const btn = document.getElementById('scd-btn');
  const statusEl = document.getElementById('scd-status');
  const panel = document.getElementById('scd-result-panel');
  const content = document.getElementById('scd-result-content');

  try {
    const r = await fetch('/api/scd-result').then(x => x.json());
    if (r.status === 'running') {
      const elapsed = r.startedAt ? Math.round((Date.now() - new Date(r.startedAt).getTime()) / 1000) : '?';
      statusEl.textContent = \`Running... \${elapsed}s elapsed\`;
      return;
    }
    if (scdPollTimer) { clearInterval(scdPollTimer); scdPollTimer = null; }
    btn.disabled = false;
    btn.textContent = '▶ Run Full SCD (13 modules ~60-120s)';

    if (r.status === 'done') {
      statusEl.textContent = 'Completed at ' + new Date(r.completedAt).toLocaleTimeString('id-ID');
      panel.style.display = 'block';
      content.innerHTML = mdToHtml(r.result || '(no result)');
    } else if (r.status === 'error') {
      statusEl.textContent = '❌ Error: ' + r.error;
    }
  } catch (e) {
    statusEl.textContent = 'Poll error: ' + e.message;
  }
}

refresh();
setInterval(refresh, 60_000);
</script>
</body>
</html>`;

// ── R&R / G-G Framework Page ─────────────────────────────────────────────────

const RR_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dexter — R&R / G-G Framework</title>
<style>
  :root {
    --bg:#0d1117; --surface:#161b22; --border:#30363d; --fg:#e6edf3;
    --muted:#8b949e; --accent:#58a6ff;
    --green:#3fb950; --yellow:#d29922; --orange:#e3721c; --red:#f85149;
  }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { background:var(--bg); color:var(--fg); font-family:'SF Mono',monospace; font-size:12px; line-height:1.45; font-feature-settings:'tnum'; }
  header { padding:14px 24px; border-bottom:1px solid var(--border); display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
  header h1 { font-size:15px; font-weight:600; letter-spacing:-.01em; }
  a.back { font-size:11px; color:var(--muted); text-decoration:none; padding:3px 10px; border:1px solid var(--border); border-radius:5px; transition:color .15s,border-color .15s; }
  a.back:hover { color:var(--fg); border-color:rgba(139,148,158,.5); }
  .page { display:grid; grid-template-columns:1fr 1fr; gap:16px; padding:16px 24px; max-width:1500px; margin:0 auto; }
  .card { background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:14px; overflow-wrap:break-word; word-break:break-word; min-width:0; }
  .card-title { font-size:10px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); font-weight:600; padding-bottom:8px; border-bottom:1px solid rgba(48,54,61,.5); margin-bottom:14px; }
  .big-num { font-size:36px; font-weight:700; line-height:1; letter-spacing:-.02em; }
  .tag { font-size:10px; padding:2px 7px; border-radius:3px; font-weight:600; text-transform:uppercase; white-space:nowrap; }
  .green { color:var(--green); } .yellow { color:var(--yellow); } .orange { color:var(--orange); } .red { color:var(--red); }
  .tag.green { background:rgba(63,185,80,.12); } .tag.yellow { background:rgba(210,153,34,.12); }
  .tag.orange { background:rgba(227,114,28,.12); } .tag.red { background:rgba(248,81,73,.12); }
  .kv { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; padding:4px 0; border-bottom:1px solid var(--border); font-size:11px; }
  .kv:last-child { border-bottom:none; }
  .kv-label { color:var(--muted); flex:1; min-width:0; overflow-wrap:break-word; line-height:1.45; }
  .kv-val { font-weight:600; text-align:right; flex-shrink:0; max-width:55%; overflow-wrap:break-word; line-height:1.45; }
  .section-title { font-size:10px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); margin:10px 0 6px; border-top:1px solid var(--border); padding-top:8px; }
  .fw-table { width:100%; border-collapse:collapse; margin-top:4px; }
  .fw-table th { font-size:9px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); text-align:left; padding:4px 6px; border-bottom:1px solid var(--border); font-weight:400; white-space:nowrap; }
  .fw-table td { padding:5px 6px; border-bottom:1px solid rgba(48,54,61,.5); font-size:11px; vertical-align:middle; }
  .fw-table tr:last-child td { border-bottom:none; }
  .fw-theory { font-size:9px; color:var(--muted); font-style:italic; display:block; margin-top:1px; }
  .gauge-wrap { display:flex; align-items:center; gap:16px; margin-bottom:12px; }
  .gauge-arc { position:relative; width:80px; height:44px; overflow:visible; }
  .hist-note { margin-top:8px; font-size:9px; color:var(--muted); padding:4px 6px; background:rgba(48,54,61,.4); border-radius:3px; border-left:2px solid var(--border); }
  #last-updated-rr { font-size:10px; color:var(--muted); margin-left:auto; }
</style>
</head>
<body>
<header>
  <h1>🇮🇩 R&R / G-G — Theoretical Framework Monitor</h1>
  <span id="last-updated-rr">—</span>
  <a href="/" class="back">← Dashboard</a>
  <a href="/bs" class="back" style="margin-left:6px">Big Short →</a>
  <a href="/pv" class="back" style="margin-left:6px">Signal Desk →</a>
  <a href="/ownership" class="back" style="margin-left:6px">Shareholder Intel →</a>
</header>
<div class="page">
  <div class="card" id="panel-gg">
    <div class="card-title">G-G Shield — Greenspan-Guidotti Ratio</div>
    <div style="color:var(--muted)">Loading…</div>
  </div>
  <div class="card" id="panel-rr">
    <div class="card-title">R&R Open Economy — 7 Frameworks Live</div>
    <div style="color:var(--muted)">Loading…</div>
  </div>
  <div class="card" id="panel-msci-reforms">
    <div class="card-title">MSCI Standalone Consultation Tracker</div>
    <div style="color:var(--muted)">Loading…</div>
  </div>
  <div class="card" id="panel-rg">
    <div class="card-title">r − g Debt Dynamics — Blanchard / R&R Ch.13</div>
    <div style="color:var(--muted)">Loading…</div>
  </div>
  <div class="card" id="panel-capital-flow" style="grid-column:span 2">
    <div class="card-title">Capital Flow Pressure — IDX Foreign Flow & IHSG Close</div>
    <div style="color:var(--muted)">Loading…</div>
  </div>
  <div class="card" id="panel-trade-trend" style="grid-column:span 2">
    <div class="card-title">Trade Balance Trend — BoP External Position (M1)</div>
    <div style="color:var(--muted)">Loading…</div>
  </div>
  <div class="card" id="panel-monetary" style="grid-column:span 2">
    <div class="card-title">Monetary Aggregates — KLR M2/Reserves · DPK Components · M2 Growth (Kaminsky-Reinhart-Lizondo 1998 EWS)</div>
    <div style="color:var(--muted)">Loading…</div>
  </div>
</div>
<script>
function fmtNum(v,d=2){ return v != null ? (+v).toFixed(d) : '—'; }
function fmtK(v){ return v != null ? (v/1000).toFixed(1)+'k' : '—'; }
function cls(v, g, y, o){ return v >= o ? 'red' : v >= y ? 'orange' : v >= g ? 'yellow' : 'green'; }
function clsInv(v, g, y, o){ return v <= o ? 'red' : v <= y ? 'orange' : v <= g ? 'yellow' : 'green'; }
function kv(label,val,c=''){ return \`<div class="kv"><span class="kv-label">\${label}</span><span class="kv-val \${c}">\${val}</span></div>\`; }
function tag(label,c){ return \`<span class="tag \${c}">\${label}</span>\`; }

function renderGG(d) {
  const ind = d.indicators;
  const ulnFlags = (d.moduleScores && d.moduleScores.uln && d.moduleScores.uln.flags) || [];
  const ulnLowConf = ulnFlags.find(f => f.startsWith('LOW CONFIDENCE'));
  const ulnBanner = ulnLowConf
    ? \`<div class="tag red" style="display:block;padding:6px 8px;font-size:10px;line-height:1.3;white-space:normal;margin-bottom:6px">⚠ \${ulnLowConf}</div>\`
    : '';
  const gg      = ind['greenspan_guidotti']?.value ?? null;
  const res     = ind['bi_fx_reserves_bn']?.value ?? null;
  const dndf    = ind['bi_dndf_outstanding_bn']?.value ?? null;
  const effRes  = (res != null && dndf != null) ? +(res - dndf).toFixed(1) : null;
  const dsr     = ind['uln_dsr_pct']?.value ?? null;
  const ulnGdp  = ind['uln_gdp_ratio_pct']?.value ?? null;
  const stPct   = ind['uln_shortterm_pct']?.value ?? null;
  const sbn     = ind['sbn_10y_yield_pct']?.value ?? null;
  const gdp     = ind['gdp_growth_pct']?.value ?? null;
  const rg      = (sbn != null && gdp != null) ? +(sbn - gdp).toFixed(2) : null;
  const debtGdp = ind['indonesia_debt_gdp_pct']?.value ?? null;
  // P12: primary surplus required to stabilize debt/GDP [R&R Ch.14-16]
  // s* = (r - g) × d  — if r > g, debt/GDP expands without primary surplus ≥ s*
  const sPrimary = (rg !== null && debtGdp !== null) ? +(rg * debtGdp / 100).toFixed(2) : null;
  // APBN 2026 structural primary balance: Revenue 3153.6T - Non-interest spending (3842.7T - 552.7T interest) = -136.4T = -0.53% GDP
  // M10 projected trajectory (deficit 4.23% GDP - interest 2.15% GDP) ≈ -2.08% primary deficit
  const APBN_PRIMARY_STRUCTURAL = -0.53;  // % GDP, APBN 2026 budget
  const APBN_PRIMARY_PROJECTED  = -2.08;  // % GDP, M10 fiscal stress trajectory
  const primaryGapStructural = sPrimary !== null ? +(sPrimary - APBN_PRIMARY_STRUCTURAL).toFixed(2) : null;
  const primaryGapProjected  = sPrimary !== null ? +(sPrimary - APBN_PRIMARY_PROJECTED).toFixed(2) : null;
  const extDebt = ind['indonesia_external_debt_bn']?.value ?? null;
  const stDebt  = (extDebt != null && stPct != null) ? +(extDebt * stPct / 100).toFixed(1) : null;
  // Adjusted GG using effective reserves (cadev − DNDF)
  const adjGG   = (effRes != null && stDebt != null && stDebt > 0) ? +(effRes / stDebt).toFixed(2) : null;
  const adjGGCls = adjGG != null ? (adjGG < 1.0 ? 'red' : adjGG < 1.5 ? 'orange' : adjGG < 2.0 ? 'yellow' : 'green') : '';

  const ggCls  = gg != null ? (gg < 1.0 ? 'red' : gg < 1.5 ? 'orange' : gg < 2.0 ? 'yellow' : 'green') : '';
  const ggLbl  = gg != null ? (gg < 1.0 ? 'KRITIS' : gg < 1.5 ? 'Elevated' : gg < 2.0 ? 'Watch' : 'Aman') : '—';
  const dsrCls = dsr != null ? (dsr > 30 ? 'red' : dsr > 25 ? 'orange' : dsr > 20 ? 'yellow' : 'green') : '';
  const rgCls  = rg != null ? (rg > 3 ? 'red' : rg > 2 ? 'orange' : rg > 1 ? 'yellow' : 'green') : '';
  const rgLbl  = rg != null ? (rg > 2 ? '▲ snowball risk' : rg > 1 ? '▲ watch' : '✓ ok') : '';

  // SVG semi-circle gauge for G-G
  const pct = gg != null ? Math.min(gg / 3, 1) : 0;
  const angle = pct * 180;
  const rad   = (180 - angle) * Math.PI / 180;
  const cx = 40, cy = 40, r = 34;
  const x = cx + r * Math.cos(rad);
  const y = cy - r * Math.sin(rad);
  const arc = gg != null ? \`M\${cx-r},\${cy} A\${r},\${r} 0 0,1 \${x.toFixed(1)},\${y.toFixed(1)}\` : '';
  const gaugeColor = gg != null ? (gg < 1.0 ? 'var(--red)' : gg < 1.5 ? 'var(--orange)' : gg < 2.0 ? 'var(--yellow)' : 'var(--green)') : 'var(--muted)';

  const gauge = \`<svg width="80" height="44" viewBox="0 0 80 44">
    <path d="M6,40 A34,34 0 0,1 74,40" fill="none" stroke="var(--border)" stroke-width="6" stroke-linecap="round"/>
    \${arc ? \`<path d="\${arc}" fill="none" stroke="\${gaugeColor}" stroke-width="6" stroke-linecap="round"/>\` : ''}
    <line x1="\${x.toFixed(1)}" y1="\${y.toFixed(1)}" x2="\${cx}" y2="\${cy}" stroke="\${gaugeColor}" stroke-width="1.5" opacity=".6"/>
    <text x="\${cx}" y="38" text-anchor="middle" font-size="9" fill="var(--muted)">0</text>
  </svg>\`;

  return ulnBanner + \`
    <div class="gauge-wrap">
      \${gauge}
      <div>
        <div class="big-num \${ggCls}">\${gg != null ? fmtNum(gg,2)+'x' : '—'}</div>
        <div style="margin-top:4px">\${tag(ggLbl, ggCls)}</div>
        <div style="font-size:9px;color:var(--muted);margin-top:3px">Threshold kritis: &lt;1.0x</div>
      </div>
    </div>
    \${kv('FX Reserves (published)', res ? '$'+fmtNum(res,1)+'bn' : '—')}
    \${dndf != null ? kv('DNDF Outstanding', '-$'+fmtNum(dndf,1)+'bn (off-balance-sheet)', 'orange') : ''}
    \${effRes != null ? kv('Effective Reserves', '$'+fmtNum(effRes,1)+'bn (cadev − DNDF)', effRes < 100 ? 'red' : effRes < 120 ? 'orange' : 'green') : ''}
    \${adjGG != null ? kv('GG Adjusted (eff.)', fmtNum(adjGG,2)+'x vs published '+fmtNum(gg,2)+'x', adjGGCls) : ''}
    \${kv('External Debt', extDebt ? '$'+fmtNum(extDebt,1)+'bn' : '—')}
    \${kv('Short-term ULN', stDebt ? '$'+fmtNum(stDebt,1)+'bn ('+fmtNum(stPct,1)+'%)' : stPct ? stPct+'%' : '—')}
    \${kv('ULN DSR', dsr ? fmtNum(dsr,2)+'%' : '—', dsrCls)}
    \${kv('ULN / GDP', ulnGdp ? fmtNum(ulnGdp,1)+'%' : '—', ulnGdp > 45 ? 'red' : ulnGdp > 40 ? 'orange' : ulnGdp > 35 ? 'yellow' : 'green')}
    <div class="section-title">r − g Debt Dynamics [R&amp;R Ch.14–16]</div>
    \${kv('SBN 10Y (r — nominal)', sbn ? fmtNum(sbn,2)+'%' : '—')}
    \${kv('GDP Growth (g — real)', gdp ? fmtNum(gdp,1)+'%' : '—')}
    \${kv('r − g spread', rg != null ? (rg > 0 ? '+' : '')+fmtNum(rg,2)+'% '+rgLbl : '—', rgCls)}
    \${debtGdp != null ? kv('Debt / GDP', fmtNum(debtGdp,1)+'%', debtGdp > 60 ? 'red' : debtGdp > 50 ? 'orange' : debtGdp > 40 ? 'yellow' : 'green') : ''}
    \${sPrimary !== null ? \`
    <div style="margin:8px 0 4px;border-top:1px solid var(--border);padding-top:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <span style="font-size:10px;font-weight:600">Primary Surplus Required (s*)</span>
        <span class="\${sPrimary > 0 ? 'orange' : 'green'}" style="font-size:13px;font-weight:700">\${sPrimary > 0 ? '+' : ''}\${fmtNum(sPrimary,2)}% GDP</span>
      </div>
      <div style="font-size:9px;color:var(--muted);margin-bottom:8px">s* = (r−g) × d = \${rg > 0 ? '+' : ''}\${fmtNum(rg,2)}% × \${fmtNum(debtGdp,1)}% — \${sPrimary > 0 ? 'primary surplus needed to stop debt/GDP expanding' : 'debt/GDP self-stabilizing at current r−g'}</div>
      <div class="section-title" style="margin-bottom:4px;font-size:8px">Current vs Required Primary Balance</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:6px">
        <div style="border:1px solid var(--border);border-radius:4px;padding:5px 7px">
          <div style="font-size:8px;color:var(--muted)">APBN 2026 structural</div>
          <div class="orange" style="font-size:12px;font-weight:700;margin-top:2px">\${fmtNum(APBN_PRIMARY_STRUCTURAL,2)}% GDP</div>
          <div style="font-size:8px;color:var(--muted);margin-top:1px">gap vs s*: +\${fmtNum(primaryGapStructural,2)}pp</div>
        </div>
        <div style="border:1px solid var(--red);border-radius:4px;padding:5px 7px">
          <div style="font-size:8px;color:var(--muted)">M10 projected trajectory</div>
          <div class="red" style="font-size:12px;font-weight:700;margin-top:2px">\${fmtNum(APBN_PRIMARY_PROJECTED,2)}% GDP</div>
          <div style="font-size:8px;color:var(--muted);margin-top:1px">gap vs s*: +\${fmtNum(primaryGapProjected,2)}pp</div>
        </div>
      </div>
      <div style="background:var(--surface);border-radius:3px;height:5px;overflow:hidden;margin-bottom:3px">
        <div style="height:100%;width:\${Math.min(100, Math.abs(APBN_PRIMARY_PROJECTED) / (Math.abs(APBN_PRIMARY_PROJECTED) + sPrimary) * 100).toFixed(0)}%;background:var(--red);border-radius:3px"></div>
      </div>
      <div style="font-size:8px;color:var(--muted)">← required \${fmtNum(sPrimary,2)}% surplus | current \${fmtNum(APBN_PRIMARY_PROJECTED,2)}% deficit → fiscal adjustment needed: \${fmtNum(primaryGapProjected,2)}pp GDP</div>
    </div>\` : ''}
    <div class="hist-note">1997 analog: GG ratio Indonesia ~0.4x saat krisis — reserves depleted vs ST debt. Saat ini 2.09x (Oct 2026: cadev $146.3bn / ST debt ~$70.1bn) = buffer signifikan, tapi DSR 24.69% naik (2022→2023→2024: 23.3%→20.3%→24.7%). r−g adverse = debt/GDP expands mechanically tanpa primary surplus ≥s* [Chatib Basri 2026; R&amp;R Ch.14-16].</div>
  \`;
}

function renderRR(d) {
  const ind = d.indicators;
  const bi       = ind['bi_rate_pct']?.value ?? null;
  const ust      = ind['ust_10y_yield_pct']?.value ?? null;
  const carry    = (bi != null && ust != null) ? +(bi - ust).toFixed(2) : null;
  const usdidr   = ind['usdidr_spot']?.value ?? null;
  const apbnRate = 17500; // Lapsem Jun 2026 operational anchor (R&R stress = deviation from active fiscal plan, not UU 16,500)
  const pppDev   = usdidr != null ? +(((usdidr - apbnRate) / apbnRate) * 100).toFixed(1) : null;
  const sbn      = ind['sbn_10y_yield_pct']?.value ?? null;
  const gdp      = ind['gdp_growth_pct']?.value ?? null;
  const rg       = (sbn != null && gdp != null) ? +(sbn - gdp).toFixed(2) : null;
  const srbi     = ind['srbi_outstanding_trn_idr']?.value ?? null;
  const sbnOwn   = ind['sbn_foreign_ownership_pct']?.value ?? null;
  const cdsVelo  = ind['cds_velocity_bps_week']?.value ?? null;
  const cds      = ind['indonesia_cds_5y_bps']?.value ?? null;
  const idrVol   = ind['usdidr_vol_30d']?.value ?? null;

  const carryCls  = carry != null ? (carry < 0.5 ? 'red' : carry < 1.0 ? 'orange' : carry < 1.5 ? 'yellow' : 'green') : '';
  const pppCls    = pppDev != null ? (pppDev > 15 ? 'red' : pppDev > 9 ? 'orange' : pppDev > 5 ? 'yellow' : 'green') : '';
  const rgCls     = rg != null ? (rg > 3 ? 'red' : rg > 2 ? 'orange' : rg > 1 ? 'yellow' : 'green') : '';
  const srnCls    = srbi != null ? (srbi > 1200 ? 'orange' : srbi > 800 ? 'yellow' : 'green') : '';
  const ssCls     = sbnOwn != null ? (sbnOwn < 10 ? 'red' : sbnOwn < 12 ? 'orange' : sbnOwn < 14 ? 'yellow' : 'green') : '';
  const cdsCls    = cdsVelo != null ? (cdsVelo > 7 ? 'red' : cdsVelo > 3 ? 'orange' : cdsVelo > 0 ? 'yellow' : 'green') : '';
  const volCls    = idrVol != null ? (idrVol > 15 ? 'red' : idrVol > 10 ? 'orange' : idrVol > 7 ? 'yellow' : 'green') : '';

  const frameworks = [
    {
      fw: 'UIP / Carry Trade',
      theory: 'Uncovered Interest Parity — carry tipis → unwind risk',
      signal: carry != null ? (carry > 0 ? '+' : '')+fmtNum(carry,2)+'% (BI '+fmtNum(bi,2)+'% − UST '+fmtNum(ust,3)+'%)' : '—',
      cls: carryCls,
      label: carry != null ? (carry < 0.5 ? 'CRITICAL' : carry < 1.0 ? 'THIN' : carry < 1.5 ? 'WATCH' : 'OK') : '—',
    },
    {
      fw: 'PPP Misalignment',
      theory: 'Purchasing Power Parity — IDR vs Lapsem 17,500 anchor (UU orig: 16,500)',
      signal: pppDev != null ? (pppDev > 0 ? '+' : '')+fmtNum(pppDev,1)+'% (IDR '+Math.round(usdidr).toLocaleString('id')+')' : '—',
      cls: pppCls,
      label: pppDev != null ? (pppDev > 15 ? 'VERY WEAK' : pppDev > 9 ? 'WEAK' : pppDev > 5 ? 'WATCH' : 'OK') : '—',
    },
    {
      fw: 'r − g Debt Dynamics',
      theory: 'r > g → debt/GDP naik otomatis (Blanchard, R&R Ch.13)',
      signal: rg != null ? (rg > 0 ? '+' : '')+fmtNum(rg,2)+'% (r='+fmtNum(sbn,2)+'% g='+fmtNum(gdp,1)+'%)' : '—',
      cls: rgCls,
      label: rg != null ? (rg > 2 ? 'SNOWBALL' : rg > 1 ? 'WATCH' : rg > 0 ? 'BORDERLINE' : 'FAVORABLE') : '—',
    },
    {
      fw: 'Trilemma / Sterilisation',
      theory: 'SRBI = sterilisation cost — higher = trilemma tightening',
      signal: srbi != null ? fmtNum(srbi,0)+'T IDR outstanding' : '—',
      cls: srnCls,
      label: srbi != null ? (srbi > 1200 ? 'HIGH' : srbi > 800 ? 'WATCH' : 'NORMAL') : '—',
    },
    {
      fw: 'Sudden Stop (SSVI)',
      theory: 'SBN foreign ownership falling = sudden stop risk (R&R Ch.6)',
      signal: sbnOwn != null ? fmtNum(sbnOwn,2)+'% foreign ownership (warning <12%)' : '—',
      cls: ssCls,
      label: sbnOwn != null ? (sbnOwn < 10 ? 'CRITICAL' : sbnOwn < 12 ? 'WATCH' : sbnOwn < 14 ? 'MONITOR' : 'OK') : '—',
    },
    {
      fw: '1st-Gen Shadow Rate',
      theory: 'CDS velocity = market pricing default before BI intervenes',
      signal: cdsVelo != null ? (cdsVelo > 0 ? '+' : '')+fmtNum(cdsVelo,1)+' bps/wk (CDS '+fmtNum(cds,1)+'bps)' : '—',
      cls: cdsCls,
      label: cdsVelo != null ? (cdsVelo > 7 ? 'ACCEL' : cdsVelo > 3 ? 'WIDENING' : cdsVelo > 0 ? 'WATCH' : 'STABLE') : '—',
    },
    {
      fw: 'Dornbusch Overshoot',
      theory: 'IDR vol high = overshooting — reverts to fundamental',
      signal: idrVol != null ? fmtNum(idrVol,1)+'% annualized 30d realized vol' : '—',
      cls: volCls,
      label: idrVol != null ? (idrVol > 15 ? 'OVERSHOOT' : idrVol > 10 ? 'ELEVATED' : idrVol > 7 ? 'WATCH' : 'NORMAL') : '—',
    },
  ];

  const rows = frameworks.map(f => \`<tr>
    <td><b>\${f.fw}</b><span class="fw-theory">\${f.theory}</span></td>
    <td>\${f.signal}</td>
    <td><span class="tag \${f.cls}">\${f.label}</span></td>
  </tr>\`).join('');

  const stressed = frameworks.filter(f => ['red','orange','yellow'].includes(f.cls)).length;
  const stressedCls = stressed >= 5 ? 'red' : stressed >= 3 ? 'orange' : stressed >= 2 ? 'yellow' : 'green';

  return \`
    <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:10px">
      <span class="big-num \${stressedCls}">\${stressed}/7</span>
      <span style="color:var(--muted);font-size:11px">frameworks dalam stress zone</span>
    </div>
    <table class="fw-table">
      <thead><tr><th>Framework (R&R)</th><th>Signal Live</th><th>Status</th></tr></thead>
      <tbody>\${rows}</tbody>
    </table>
    <div class="hist-note" style="margin-top:10px">Mundell-Fleming &amp; 2nd-gen confidence gate: hanya tersedia via stress-sim (bukan live signal). Invoke skill <code>shock-scenario</code> untuk analisis.</div>
  \`;
}

function renderMsciReforms(d) {
  const ind = d.indicators ?? {};
  const env = d.envFlags ?? {};
  const status = ind['msci_classification_numeric']?.value;

  const BRYANT_EVENT    = new Date('2026-10-15');
  const CONSULT_END     = new Date('2027-04-30');
  const DECISION_DATE   = new Date('2027-06-30');
  const daysSinceBryant = Math.max(0, Math.round((Date.now() - BRYANT_EVENT.getTime()) / 86400000));
  const daysToDecision  = Math.round((DECISION_DATE.getTime() - Date.now()) / 86400000);
  const consultTotal    = Math.round((CONSULT_END.getTime() - BRYANT_EVENT.getTime()) / 86400000);
  const consultPct      = Math.min(100, Math.round(daysSinceBryant / consultTotal * 100));

  // 5 reform conditions — 4 from Fernandez (Nov 10 call) + 1 enforcement (Mirae/Prabowo pledge)
  const conditions = [
    { key: 'msciReformOjkBoard',
      label: 'OJK Board Political Affiliates Removed',
      src: 'Fernandez direct',
      detail: 'Remove people with political affiliations from DK OJK. MSCI: OJK "conflicted and should be taking more robust action."',
      watch: 'Keppres reshuffle DK OJK — monitor BPKN/Presiden announcement; check if Dewan Komisioner new composition published' },
    { key: 'msciReformInvestorComms',
      label: 'Investor Communication Improved',
      src: 'Fernandez direct',
      detail: 'Clearer, timely communication with foreign institutional investors on market integrity progress and reform timeline.',
      watch: 'OJK press releases; IDX/Danantara investor roundtables; MSCI consultation response (due Apr 30 2027)' },
    { key: 'msciReformHscRules',
      label: 'HSC Disclosure Rules Clearer',
      src: 'Fernandez direct',
      detail: 'Clearer rules for High Shareholding Concentration (HSC) list — OJK POJK beneficial ownership enforcement. Cross-ref: /ownership Concentration tab.',
      watch: 'OJK enforcement bulletin HSC cases; watch /ownership Concentration tab for threshold/criteria changes' },
    { key: 'msciReformLq45',
      label: 'LQ45 Criteria / Timing Transparent',
      src: 'Fernandez direct',
      detail: 'Transparent, documented criteria and timing for LQ45 constituent changes — no undisclosed discretionary adjustments. Context: Dian Swastatika/Supra probe.',
      watch: 'BEI LQ45 methodology publication; audit trail for index changes (Kontan/CNBC BEI announcements)' },
    { key: 'msciReformCriminal',
      label: 'Criminal Cases — Beyond Largest Names',
      src: 'Mirae + Prabowo pledge',
      detail: 'Criminal referrals to Kejagung for coordinated trading beyond top targets. Mirae: "criminal cases beyond the largest names." Prabowo: "pledged greater enforcement."',
      watch: 'OJK enforcement → Kejagung referrals; Kontan/CNBC criminal indictments; Trimegah: "game changer if execution good"' },
  ];

  const condMet     = conditions.filter(function(c){ return (env[c.key] ?? 'pending') === 'met'; }).length;
  const condPartial = conditions.filter(function(c){ return (env[c.key] ?? 'pending') === 'partial'; }).length;

  // P(reversal): base calendar + per-condition uplift + Fernandez Nov10 confirmed (+5pp)
  const baseRev   = Math.max(5, Math.round((1 - (0.85 + 0.10 * consultPct / 100)) * 100));
  const pReversal = Math.min(55, baseRev + condMet * 7 + condPartial * 3 + 5);
  const pDowngrade = 100 - pReversal;

  const bryantPhase = daysSinceBryant <= 4  ? 'FAST MONEY (T+0–4d)'
    : daysSinceBryant <= 30 ? 'ETF MECHANICS (T+5–30d)'
    : daysSinceBryant <= 90 ? 'MANDATE REBALANCING (T+31–90d)'
    : 'STRUCTURED EXIT (T+90d+)';
  const bryantCls = daysSinceBryant <= 4 ? 'red' : daysSinceBryant <= 30 ? 'orange' : 'yellow';

  const statusLabel = status === 2 ? 'STANDALONE CONSULTATION' : status === 1 ? 'UNDER REVIEW' : 'EM CONFIRMED';
  const statusCls   = status === 2 ? 'red' : status === 1 ? 'orange' : 'green';
  const pRevCls     = pReversal < 10 ? 'red' : pReversal < 20 ? 'orange' : pReversal < 35 ? 'yellow' : 'green';

  const m5Score   = d.moduleScores?.['foreign_flow']?.score;
  const m5Alert   = d.moduleScores?.['foreign_flow']?.alertLevel;
  const m5Cls     = m5Alert === 'red' ? 'red' : m5Alert === 'orange' ? 'orange' : m5Alert === 'yellow' ? 'yellow' : 'green';
  const m5Display = m5Score != null ? m5Score + '/100 ' + (m5Alert || '').toUpperCase() : '—';

  const statusChip = function(s) {
    return s === 'met'     ? '<span style="color:var(--green);font-weight:700;font-size:11px">✓ MET</span>'
         : s === 'partial' ? '<span style="color:var(--orange);font-weight:700;font-size:11px">◑ PARTIAL</span>'
         :                   '<span style="color:var(--red);font-weight:700;font-size:11px">● PENDING</span>';
  };

  const condRows = conditions.map(function(c) {
    const st = env[c.key] ?? 'pending';
    return '<div style="border-bottom:1px solid var(--border);padding:8px 0">'
      + '<div style="display:flex;align-items:center;gap:8px;margin-bottom:3px">'
      + statusChip(st)
      + '<span style="font-weight:600">' + c.label + '</span>'
      + '<span style="font-size:9px;color:var(--muted);margin-left:auto">' + c.src + '</span>'
      + '</div>'
      + '<div style="font-size:10px;margin-bottom:2px">' + c.detail + '</div>'
      + '<div style="font-size:10px;color:var(--muted)"><b>Watch:</b> ' + c.watch + '</div>'
      + '</div>';
  }).join('');

  const statusColor = statusCls === 'red' ? 'var(--red)' : statusCls === 'orange' ? 'var(--orange)' : 'var(--green)';
  return '<div style="margin-bottom:10px">'
    + '<div style="font-size:18px;font-weight:700;line-height:1.15;letter-spacing:-.01em;color:' + statusColor + '">' + statusLabel + '</div>'
    + '<div style="font-size:10px;color:var(--muted);margin-top:3px">Oct 15 2026 — EM→Standalone (bypass Frontier)</div>'
    + '</div>'
    // Fernandez Nov 10 callout — confirmed fact (Bloomberg, Nov 23 2026)
    + '<div style="background:rgba(188,140,255,0.08);border:1px solid rgba(188,140,255,0.3);border-radius:6px;padding:10px;margin-bottom:10px;font-size:11px">'
    + '<div style="font-weight:700;color:var(--accent);margin-bottom:5px">🤝 Nov 10 2026 — Fernandez + Prabowo Direct Call (brokered by Dalio)</div>'
    + '<div style="margin-bottom:3px"><b>Participants:</b> MSCI CEO Henry Fernandez · President Prabowo · Ray Dalio (Bridgewater) · Rosan Roeslani (Danantara CEO) · minders/aides</div>'
    + '<div style="margin-bottom:3px"><b>Fernandez:</b> MSCI <i style="color:var(--accent)">"did not necessarily intend to downgrade Indonesia"</i> — willing to consider alternatives to two-step downgrade.</div>'
    + '<div style="margin-bottom:3px"><b>Dalio:</b> Spoke on behalf of JPMorgan, Goldman Sachs, Jane Street. Views MSCI move as <i>"overreaction."</i></div>'
    + '<div style="color:var(--muted)">Market reveal (Nov 23): IHSG −1.6% → <b style="color:var(--green)">+1.9%</b> · IDR → <b style="color:var(--green)">18,200</b> · '
    + '<a href="https://www.bloomberg.com/news/articles/2026-11-23/msci-discussed-avoiding-indonesia-downgrade-with-prabowo-dalio" target="_blank" style="color:var(--accent);text-decoration:none">Bloomberg Nov 23 ↗</a></div>'
    + '</div>'
    + kv('Bryant Phase · T+' + daysSinceBryant + 'd', bryantPhase, bryantCls)
    + kv('P(Downgrade)', pDowngrade + '% [cal ' + (100-baseRev) + '% − uplift]', 'red')
    + kv('P(Reversal)', pReversal + '% [base ' + baseRev + '% +' + (condMet*7+condPartial*3) + 'pp cond +5pp Nov10]', pRevCls)
    + kv('Consultation', consultPct + '% of 197d (ends Apr 30 2027)', consultPct > 50 ? 'red' : 'orange')
    + kv('Decision Date', daysToDecision + 'd — Jun 30 2027 → impl Sep–Dec 2027', 'orange')
    + kv('Outflow at Risk', '$3–15B (Mirae $3B / GS $7.8–13B)', 'red')
    + kv('M5 Foreign Flow', m5Display, m5Cls)
    + '<div class="section-title" style="margin-top:10px">5 Reform Conditions (Fernandez Nov 10 2026)</div>'
    + '<div style="font-size:10px;color:var(--muted);margin-bottom:6px">' + condMet + '/5 MET · ' + condPartial + ' PARTIAL · P(reversal) uplift: +' + (condMet*7+condPartial*3) + 'pp conditions + 5pp Fernandez</div>'
    + condRows
    + '<div class="hist-note" style="margin-top:8px">Mirae base case remains standalone ($11B at risk) — revisit only if OJK board reformed <b>AND</b> criminal cases beyond largest names (Mirae, Nov 23). Trimegah: <i>"game changer if execution good."</i><br>Standalone = di bawah Frontier — tidak masuk MSCI index manapun. Precedents: Russia 2022 (geopolitik), Argentina 2021 (capital controls). Indonesia = satu-satunya EM→Standalone karena governance/market integrity.</div>';
}

function renderRG(d) {
  const ind = d.indicators;
  const sbn      = ind['sbn_10y_yield_pct']?.value ?? null;
  const gdp      = ind['gdp_growth_pct']?.value ?? null;
  const biRate   = ind['bi_rate_pct']?.value ?? null;
  const debtGdp  = ind['indonesia_debt_gdp_pct']?.value ?? null;
  const cds      = ind['indonesia_cds_5y_bps']?.value ?? null;
  const defGdp   = ind['apbn_deficit_pct_gdp']?.value ?? null;

  const rg       = (sbn != null && gdp != null) ? +(sbn - gdp).toFixed(2) : null;
  const rgCls    = rg != null ? (rg > 3 ? 'red' : rg > 2 ? 'orange' : rg > 1 ? 'yellow' : rg > 0 ? 'yellow' : 'green') : '';
  const rgLbl    = rg != null ? (rg > 3 ? 'SNOWBALL KRITIS' : rg > 2 ? 'Snowball Risk' : rg > 1 ? 'Watch' : rg > 0 ? 'Borderline' : 'Favorable') : '—';

  // Term premium = SBN 10Y − BI Rate (policy anchor)
  const termPrem = (sbn != null && biRate != null) ? +(sbn - biRate).toFixed(2) : null;
  const tpCls    = termPrem != null ? (termPrem > 2.5 ? 'red' : termPrem > 2.0 ? 'orange' : termPrem > 1.5 ? 'yellow' : 'green') : '';

  // Debt snowball accumulation: if r > g, every 1% spread ≈ debt/GDP rises ~(debt_gdp * rg / 100) ppt/yr
  const snowballPpt = (rg != null && debtGdp != null && rg > 0) ? +(debtGdp * rg / 100).toFixed(2) : null;

  // Blanchard condition: deficit/(g-r) = stable debt level; g>r = sustainable any primary deficit
  const blanchardOk = rg != null ? rg < 0 : null;

  // Fiscal space = primary balance needed to stabilize debt (rough: primary_balance = (r-g)*debt_gdp/100)
  const primaryBalanceNeeded = (rg != null && debtGdp != null) ? +(rg * debtGdp / 100).toFixed(2) : null;

  // Mini sparkline via inline SVG: hardcode key r-g data points 2020-2026 (from APBN/BI records)
  // r = SBN 10Y average; g = GDP growth; r-g spread
  const histPoints = [
    { yr: '2020', r: 7.2, g: -2.1 }, // COVID crash
    { yr: '2021', r: 6.4, g: 3.7  },
    { yr: '2022', r: 7.1, g: 5.3  },
    { yr: '2023', r: 6.7, g: 5.1  },
    { yr: '2024', r: 7.0, g: 5.0  },
    { yr: '2025', r: 7.1, g: 4.9  }, // est
    { yr: 'Now',  r: sbn ?? 7.1, g: gdp ?? 5.0 },
  ];
  const spreads = histPoints.map(p => +(p.r - p.g).toFixed(2));
  const maxS = Math.max(...spreads, 0.1);
  const minS = Math.min(...spreads, -5);
  const range = maxS - minS || 1;
  const W = 260, H = 60, pad = 4;
  const pts = spreads.map((s, i) => {
    const x = pad + (i / (spreads.length - 1)) * (W - 2 * pad);
    const y = pad + (1 - (s - minS) / range) * (H - 2 * pad);
    return [x.toFixed(1), y.toFixed(1)];
  });
  const polyline = pts.map(p => p.join(',')).join(' ');
  const zeroY = (pad + (1 - (0 - minS) / range) * (H - 2 * pad)).toFixed(1);
  const nowX = pts[pts.length - 1][0];
  const nowY = pts[pts.length - 1][1];
  const nowSpread = spreads[spreads.length - 1];
  const nowSpreadCls = nowSpread > 2 ? 'var(--orange)' : nowSpread > 1 ? 'var(--yellow)' : nowSpread > 0 ? 'var(--yellow)' : 'var(--green)';

  const spark = \`<div style="margin:10px 0 6px">
    <div style="font-size:9px;color:var(--muted);margin-bottom:3px">r − g spread 2020→Now (%)</div>
    <svg width="\${W}" height="\${H}" viewBox="0 0 \${W} \${H}" style="display:block;overflow:visible">
      <line x1="\${pad}" y1="\${zeroY}" x2="\${W-pad}" y2="\${zeroY}" stroke="var(--border)" stroke-width="1" stroke-dasharray="3,2"/>
      <polyline points="\${polyline}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-linejoin="round"/>
      <circle cx="\${nowX}" cy="\${nowY}" r="3" fill="\${nowSpreadCls}"/>
      \${histPoints.map((p, i) => {
        const [x] = pts[i];
        return \`<text x="\${x}" y="\${H+1}" text-anchor="middle" font-size="7" fill="var(--muted)">\${p.yr}</text>\`;
      }).join('')}
      <text x="\${+nowX+5}" y="\${+nowY+3}" font-size="8" fill="\${nowSpreadCls}">\${nowSpread > 0 ? '+' : ''}\${nowSpread}%</text>
    </svg>
  </div>\`;

  return \`
    <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:10px">
      <span class="big-num \${rgCls}">\${rg != null ? (rg > 0 ? '+' : '')+fmtNum(rg,2)+'%' : '—'}</span>
      <div>
        <div>\${tag(rgLbl, rgCls)}</div>
        <div style="font-size:9px;color:var(--muted);margin-top:3px">r=SBN10Y \${sbn ? fmtNum(sbn,2)+'%' : '—'} | g=GDP \${gdp ? fmtNum(gdp,1)+'%' : '—'}</div>
      </div>
    </div>
    \${spark}
    <div class="section-title">Komponen</div>
    \${kv('SBN 10Y yield (r)', sbn ? fmtNum(sbn,2)+'%' : '—', sbn > 8 ? 'red' : sbn > 7.5 ? 'orange' : sbn > 7 ? 'yellow' : 'green')}
    \${kv('GDP Growth (g)', gdp ? fmtNum(gdp,1)+'%' : '—', gdp < 4 ? 'red' : gdp < 4.5 ? 'orange' : gdp < 5 ? 'yellow' : 'green')}
    \${kv('r − g spread', rg != null ? (rg > 0 ? '+' : '')+fmtNum(rg,2)+'%' : '—', rgCls)}
    \${kv('Term Premium (SBN − BI Rate)', termPrem != null ? (termPrem > 0 ? '+' : '')+fmtNum(termPrem,2)+'%' : '—', tpCls)}
    \${kv('CDS 5Y (risk premium)', cds ? fmtNum(cds,0)+'bps' : '—', cds > 200 ? 'red' : cds > 150 ? 'orange' : cds > 100 ? 'yellow' : 'green')}
    <div class="section-title">Implikasi Fiskal</div>
    \${kv('Debt / GDP', debtGdp ? fmtNum(debtGdp,1)+'%' : '—', debtGdp > 60 ? 'red' : debtGdp > 50 ? 'orange' : debtGdp > 40 ? 'yellow' : 'green')}
    \${defGdp != null ? kv('APBN Deficit / GDP', (defGdp > 0 ? '-' : '')+fmtNum(defGdp,2)+'%', defGdp > 3 ? 'red' : defGdp > 2.5 ? 'orange' : 'yellow') : ''}
    \${snowballPpt != null && rg != null && rg > 0 ? kv('Snowball Akumulasi', '+'+fmtNum(snowballPpt,2)+'ppt/yr (otomatis tanpa defisit)', rgCls) : ''}
    \${primaryBalanceNeeded != null ? kv('Primary Balance Needed', (rg != null && rg <= 0 ? 'surplus tidak perlu (g>r)' : fmtNum(primaryBalanceNeeded,2)+'% GDP untuk stabilisasi'), rg != null && rg <= 0 ? 'green' : rgCls) : ''}
    \${blanchardOk === true ? '<div class="hist-note" style="border-left-color:var(--green)">✓ Blanchard Condition terpenuhi: g > r → debt/GDP stabil organik tanpa perlu surplus primer. Fiskal space paling luas.</div>'
      : blanchardOk === false ? '<div class="hist-note" style="border-left-color:var(--orange)">⚠ Blanchard Condition breach: r > g → debt/GDP naik otomatis meskipun APBN berimbang. Perlu primary surplus untuk stabilisasi.</div>'
      : ''}
    <div class="hist-note">Ref: Blanchard (2019) JEP "Public Debt and Low Interest Rates" | R&R Ch.13-16. Threshold kritis: r-g >3% = snowball accelerating; >2% = watch; 0-2% = borderline. Indonesia 2013 Taper Tantrum: r-g >4% selama >6mo → crisis catalyst.</div>
  \`;
}

function renderTradeTrend(t, snap) {
  if (!t || !t.balance || t.balance.length === 0) return '<div style="color:var(--muted);font-size:11px">Data tidak tersedia</div>';
  const rows = t.balance.slice().reverse(); // oldest → newest

  const latestTb  = t.balance[0];
  const latestExp = t.exports?.[0] ?? null;
  const latestImp = t.imports?.[0] ?? null;
  const prevTb    = t.balance[1] ?? null;

  const tbCls  = latestTb.value >= 2 ? 'green' : latestTb.value >= 0 ? 'yellow' : latestTb.value >= -2 ? 'orange' : 'red';
  const expCls = latestExp && latestExp.value > 15 ? 'green' : latestExp && latestExp.value > 10 ? 'yellow' : 'orange';
  const impCls = latestImp && latestImp.value > 28 ? 'orange' : 'green';
  const trendArrow = prevTb ? (latestTb.value > prevTb.value ? ' ↑' : latestTb.value < prevTb.value ? ' ↓' : ' →') : '';

  // ── Live Brent impact & oil import bill ──────────────────────────────────
  // Indonesia: net oil importer ~15M bbl/month crude + refined/LPG
  // Empirical: Δ$10/bbl Brent ≈ ±$1.5–2bn/month trade balance (BPS Apr 2026 = $4.6B/mo)
  // Oil import bill ~ brent × 15M bbl × 1.15 (refined premium) ÷ 1e9
  const OIL_VOL_MBL = 15;      // million barrels/month net import
  const ICP_APBN    = 70;      // APBN 2026 ICP assumption USD/bbl — UU No.17/2025 (legal benchmark); Lapsem Jun 2026 revised to $83/bbl. Oil bill gap shown vs UU $70 to reflect full fiscal deviation from original plan.
  const brent       = snap?.indicators?.['brent_price_usd']?.value ?? null;
  const usdidr      = snap?.indicators?.['usdidr_spot']?.value ?? null;

  const oilBillMonthly = brent !== null ? +(brent * OIL_VOL_MBL * 1.15 / 1000).toFixed(1) : null;
  const oilBillApbn    = +(ICP_APBN * OIL_VOL_MBL * 1.15 / 1000).toFixed(1);
  const oilBillGap     = oilBillMonthly !== null ? +(oilBillMonthly - oilBillApbn).toFixed(1) : null;
  const oilBillAnnGap  = oilBillGap !== null ? +(oilBillGap * 12).toFixed(0) : null;

  const oilBillCls = oilBillGap === null ? 'muted' : oilBillGap > 2 ? 'red' : oilBillGap > 1 ? 'orange' : oilBillGap > 0 ? 'yellow' : 'green';

  // ── CAD quarterly ────────────────────────────────────────────────────────
  const cadQtr    = snap?.indicators?.['current_account_pct_gdp_quarterly']?.value ?? null;
  const cadQtrBn  = snap?.indicators?.['current_account_quarterly_bn']?.value ?? null;
  const cadCls    = cadQtr === null ? 'muted' : cadQtr < -4 ? 'red' : cadQtr < -3 ? 'orange' : cadQtr < -2 ? 'yellow' : 'green';

  // ── Scenario table: trade balance sensitivity to Brent ───────────────────
  // Model: TB(Brent) ≈ TB_base + (Brent_base − Brent) × sensitivity
  // sensitivity = 0.175 bn per $1/bbl (empirical ~$1.5–2bn per $10)
  const SENS = 0.175; // bn per $1/bbl
  const TB_BASE  = latestTb.value;
  const BRT_BASE = brent ?? 91.6;
  const scenarios = [70, 91, 100, 110, 120].map(b => {
    const tb = +(TB_BASE + (BRT_BASE - b) * SENS).toFixed(1);
    const cls = tb >= 2 ? 'green' : tb >= 0 ? 'yellow' : tb >= -2 ? 'orange' : 'red';
    return { brent: b, tb, cls };
  });

  // ── SVG bar chart ────────────────────────────────────────────────────────
  const W = 420, H = 55, n = rows.length;
  const vals   = rows.map(r => r.value);
  const maxAbs = Math.max(...vals.map(Math.abs), 1);
  const barW   = Math.floor(W / (n || 7)) - 2;
  const monthNames = ['','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  const barsSvg = rows.map((r, i) => {
    const pct = Math.abs(r.value) / maxAbs;
    const h   = Math.max(2, Math.round(pct * (H - 16)));
    const x   = i * (barW + 2) + 1;
    const y   = H - h - 12;
    const col = r.value < -2 ? 'var(--red)' : r.value < 0 ? 'var(--orange)' : r.value < 1 ? 'var(--yellow)' : 'var(--green)';
    const monthNum = r.date ? parseInt(r.date.slice(5, 7)) : 0;
    const lbl = monthNames[monthNum] ?? '';
    const valLbl = (r.value >= 0 ? '+' : '') + r.value.toFixed(1);
    return \`<rect x="\${x}" y="\${y}" width="\${barW}" height="\${h}" fill="\${col}" opacity="0.75"/>\` +
      \`<text x="\${x + barW / 2}" y="\${H - 1}" text-anchor="middle" font-size="7" fill="var(--muted)">\${lbl}</text>\` +
      \`<text x="\${x + barW / 2}" y="\${y - 3}" text-anchor="middle" font-size="7" fill="\${col}">\${valLbl}</text>\`;
  }).join('');

  // ── Threshold marker at zero ─────────────────────────────────────────────
  const zeroY = H - 12;
  const zeroLine = \`<line x1="0" y1="\${zeroY}" x2="\${W}" y2="\${zeroY}" stroke="var(--border)" stroke-width="0.5" stroke-dasharray="3,2"/>\`;

  // ── Source badge ─────────────────────────────────────────────────────────
  const srcBadge = latestExp?.source
    ? \`<span style="font-size:8px;color:\${latestExp.source.includes('exa') || latestExp.source.includes('tavily') ? 'var(--green)' : 'var(--muted)'}">[\${latestExp.source.includes('exa') || latestExp.source.includes('tavily') ? 'BPS' : 'TE'}]</span>\`
    : '';

  return \`
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px">
      <div style="background:var(--bg);border-radius:6px;padding:8px">
        <div style="font-size:9px;color:var(--muted);margin-bottom:3px">Trade Balance</div>
        <div class="big-num \${tbCls}" style="font-size:18px">\${latestTb.value >= 0 ? '+' : ''}\${latestTb.value.toFixed(2)}bn\${trendArrow}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">\${latestTb.date ?? ''}</div>
      </div>
      <div style="background:var(--bg);border-radius:6px;padding:8px">
        <div style="font-size:9px;color:var(--muted);margin-bottom:3px">Exports \${srcBadge}</div>
        <div class="big-num \${expCls}" style="font-size:18px">\${latestExp ? '$' + latestExp.value.toFixed(1) + 'bn' : '—'}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">\${latestExp?.date ?? ''}</div>
      </div>
      <div style="background:var(--bg);border-radius:6px;padding:8px">
        <div style="font-size:9px;color:var(--muted);margin-bottom:3px">Imports</div>
        <div class="big-num \${impCls}" style="font-size:18px">\${latestImp ? '$' + latestImp.value.toFixed(1) + 'bn' : '—'}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">\${latestImp?.date ?? ''}</div>
      </div>
      <div style="background:var(--bg);border-radius:6px;padding:8px">
        <div style="font-size:9px;color:var(--muted);margin-bottom:3px">Oil Import Gap vs APBN</div>
        <div class="big-num \${oilBillCls}" style="font-size:18px">\${oilBillGap !== null ? (oilBillGap >= 0 ? '+' : '') + oilBillGap.toFixed(1) + 'bn/mo' : '—'}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">\${oilBillMonthly !== null ? '$' + oilBillMonthly + 'bn actual vs $' + oilBillApbn + 'bn APBN ($' + ICP_APBN + '/bbl ICP)' : ''}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:2fr 1fr;gap:12px;margin-bottom:12px">
      <div>
        <div style="font-size:9px;color:var(--muted);margin-bottom:4px">Trade Balance Bulanan (USD bn)</div>
        <svg width="\${W}" height="\${H}" viewBox="0 0 \${W} \${H}" style="display:block;overflow:visible">
          \${zeroLine}
          \${barsSvg}
        </svg>
      </div>
      <div style="background:var(--bg);border-radius:6px;padding:10px">
        <div style="font-size:9px;color:var(--muted);margin-bottom:6px">CAD Quarterly vs R&R Threshold</div>
        \${cadQtr !== null ? \`
          <div class="big-num \${cadCls}" style="font-size:20px">\${cadQtr.toFixed(1)}% GDP</div>
          <div style="font-size:8px;color:var(--muted);margin-top:2px">\${cadQtrBn !== null ? '$' + cadQtrBn.toFixed(1) + 'bn (BI NPI quarterly)' : ''}</div>
          <div style="margin-top:6px;font-size:8px">
            <div style="color:\${cadQtr < -3 ? 'var(--red)' : 'var(--muted)'}">R&R threshold: −3.0% → \${cadQtr < -3 ? '🔴 BREACHED' : '🟢 OK'}</div>
            <div style="color:\${cadQtr < -4 ? 'var(--red)' : 'var(--muted)'};margin-top:2px">Crisis zone: −4.0% (2013 peak: −4.4%)</div>
          </div>
        \` : '<div style="color:var(--muted)">No quarterly CAD data</div>'}
      </div>
    </div>

    <div style="margin-bottom:8px">
      <div style="font-size:9px;color:var(--muted);margin-bottom:5px">Sensitivitas Brent → Trade Balance (model: Δ$10/bbl ≈ ±$1.75bn/mo, 15M bbl net import)\${brent !== null ? ' · current Brent $' + brent.toFixed(1) : ''}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        \${scenarios.map(s => \`
          <div style="background:var(--bg);border-radius:4px;padding:5px 8px;text-align:center;\${s.brent === Math.round(BRT_BASE) ? 'border:1px solid var(--border)' : ''}">
            <div style="font-size:8px;color:var(--muted)">Brent $\${s.brent}</div>
            <div style="font-size:11px;font-weight:600;color:\${s.cls === 'green' ? 'var(--green)' : s.cls === 'yellow' ? 'var(--yellow)' : s.cls === 'orange' ? 'var(--orange)' : 'var(--red)'}">\${s.tb >= 0 ? '+' : ''}\${s.tb.toFixed(1)}bn</div>
          </div>
        \`).join('')}
        \${oilBillAnnGap !== null ? \`<div style="background:var(--bg);border-radius:4px;padding:5px 8px;border-left:2px solid var(--orange);margin-left:4px"><div style="font-size:8px;color:var(--muted)">Oil gap vs APBN/yr</div><div style="font-size:11px;font-weight:600;color:var(--orange)">+$\${oilBillAnnGap}bn</div></div>\` : ''}
      </div>
    </div>

    <div style="font-size:8px;color:var(--muted)">M1 BoP · BPS siaran pers (Exa/Tavily) → TE fallback · Cross-validation ±$2bn guard · Sensitivity: empirical BPS Apr 2026 ($4.6B/mo at Brent $107)</div>
  \`;
}

function renderCapitalFlow(flow) {
  if (!flow) return '<div style="color:var(--muted);font-size:11px">Data tidak tersedia</div>';
  const history = flow.history || [];
  const closes = flow.closes || [];
  const prevMedia = flow.prevMedia ?? null;

  const latest = history[0] ?? null;
  const latestVal = latest ? latest.value : null;
  const latestDate = latest ? latest.date : null;
  const latestSrc = latest ? latest.source : '';
  const flowCls = latestVal === null ? 'muted' : latestVal >= 0 ? 'green' : 'red';
  const flowSign = latestVal !== null && latestVal >= 0 ? '+' : '';

  const ihsgClose = closes[0] ?? null;
  const ihsgPrev = closes[1] ?? null;
  const ihsgPct = ihsgClose && ihsgPrev && ihsgPrev.value ? ((ihsgClose.value - ihsgPrev.value) / ihsgPrev.value * 100) : null;
  const ihsgCls = ihsgPct === null ? 'muted' : ihsgPct >= 0 ? 'green' : 'red';

  const prevVal = prevMedia?.value ?? null;
  const prevDate = prevMedia?.date ?? null;
  const prevCls = prevVal === null ? 'muted' : prevVal >= 0 ? 'green' : 'red';
  const prevSign = prevVal !== null && prevVal >= 0 ? '+' : '';

  const bars = history.slice(0, 7).reverse();
  const maxAbs = bars.length ? Math.max(...bars.map(b => Math.abs(b.value)), 1) : 1;
  const W = 280, H = 50, barW = Math.floor(W / (bars.length || 7)) - 2;
  const barsSvg = bars.map((b, i) => {
    const pct = Math.abs(b.value) / maxAbs;
    const h = Math.max(2, Math.round(pct * (H - 14)));
    const x = i * (barW + 2) + 1;
    const y = H - h - 10;
    const col = b.value >= 0 ? 'var(--green)' : 'var(--red)';
    const lbl = b.date ? b.date.slice(5) : '';
    return \`<rect x="\${x}" y="\${y}" width="\${barW}" height="\${h}" fill="\${col}" opacity="0.7"/>\` +
      \`<text x="\${x + barW/2}" y="\${H}" text-anchor="middle" font-size="7" fill="var(--muted)">\${lbl}</text>\` +
      \`<text x="\${x + barW/2}" y="\${y - 2}" text-anchor="middle" font-size="7" fill="\${col}">\${b.value >= 0 ? '+' : ''}\${b.value.toFixed(0)}</text>\`;
  }).join('');

  return \`
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:12px">
      <div style="background:var(--bg);border-radius:6px;padding:8px">
        <div style="font-size:9px;color:var(--muted);margin-bottom:3px">IDX Flow (Hari Ini)</div>
        <div class="big-num \${flowCls}" style="font-size:18px">\${latestVal !== null ? flowSign+latestVal.toFixed(1)+' T' : '—'}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">\${latestDate ?? ''}</div>
      </div>
      <div style="background:var(--bg);border-radius:6px;padding:8px">
        <div style="font-size:9px;color:var(--muted);margin-bottom:3px">IHSG Close</div>
        <div class="big-num \${ihsgCls}" style="font-size:18px">\${ihsgClose ? ihsgClose.value.toLocaleString('id-ID') : '—'}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">\${ihsgPct !== null ? (ihsgPct >= 0 ? '+' : '')+ihsgPct.toFixed(2)+'% vs prev' : ''}</div>
      </div>
      <div style="background:var(--bg);border-radius:6px;padding:8px">
        <div style="font-size:9px;color:var(--muted);margin-bottom:3px">Media Prev</div>
        <div class="big-num \${prevCls}" style="font-size:18px">\${prevVal !== null ? prevSign+prevVal.toFixed(1)+' T' : '—'}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">\${prevDate ?? 'IDR bn'}</div>
      </div>
    </div>
    <div style="font-size:9px;color:var(--muted);margin-bottom:4px">7-Hari Terakhir (IDR Triliun)</div>
    <svg width="\${W}" height="\${H}" viewBox="0 0 \${W} \${H}" style="display:block;overflow:visible">
      <line x1="0" y1="\${H-10}" x2="\${W}" y2="\${H-10}" stroke="var(--border)" stroke-width="0.5"/>
      \${barsSvg}
    </svg>
    <div style="font-size:8px;color:var(--muted);margin-top:6px">Sumber: \${latestSrc || 'idx'} · Regular board only (~40-60% headline)</div>
  \`;
}

function renderMonetary(data, snap) {
  if (!data || data.error) return '<div style="color:var(--muted);font-size:11px">Data tidak tersedia</div>';
  const monthNames = ['','Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  const fmtMonth = (d) => { if (!d) return '—'; const m = parseInt(d.slice(5,7)); return monthNames[m] + ' ' + d.slice(2,4); };

  // ── Latest M2 & DPK values ──────────────────────────────────────────────
  const m2Latest  = data.m2  && data.m2.length  > 0 ? data.m2[0]  : null;
  const dpkLatest = data.dpk && data.dpk.length > 0 ? data.dpk[0] : null;
  const depLatest = data.deposito && data.deposito.length > 0 ? data.deposito[0] : null;
  const tabLatest = data.tabungan  && data.tabungan.length  > 0 ? data.tabungan[0]  : null;
  const girLatest = data.giro      && data.giro.length      > 0 ? data.giro[0]      : null;
  const m1m2Val   = data.m1m2 ? data.m1m2.value : null;
  const savRat    = data.savingsRatio ? data.savingsRatio.value : null;

  // ── KLR: M2 (IDR bn) ÷ USDIDR ÷ reserves (USD bn) ──────────────────────
  const usdidr  = snap && snap.indicators ? (snap.indicators['usdidr_spot']?.value ?? null) : null;
  const reserves = snap && snap.indicators ? (snap.indicators['bi_fx_reserves_bn']?.value ?? null) : null;
  const m2Idr   = m2Latest ? m2Latest.value : null;
  const m2Usd   = (m2Idr != null && usdidr != null && usdidr > 0) ? +(m2Idr / usdidr).toFixed(1) : null;
  const klr     = (m2Usd != null && reserves != null && reserves > 0) ? +(m2Usd / reserves).toFixed(2) : null;
  const klrCls  = klr == null ? '' : klr >= 5 ? 'red' : klr >= 3 ? 'orange' : klr >= 2 ? 'yellow' : 'green';
  const klrLbl  = klr == null ? '—' : klr >= 5 ? 'KRITIS' : klr >= 3 ? 'Watch' : klr >= 2 ? 'Elevated' : 'Aman';

  // ── M2 YoY growth bar chart ─────────────────────────────────────────────
  const m2Series  = (data.m2 || []).slice().reverse(); // oldest→newest
  const yoyData   = m2Series.map((p, i) => {
    if (i < 12) return null;
    const base = m2Series[i - 12];
    if (!base || base.value <= 0) return null;
    return { date: p.date, yoy: +((p.value / base.value - 1) * 100).toFixed(2) };
  }).filter(Boolean).slice(-12);

  const W = 480, H = 55;
  const n = yoyData.length || 1;
  const barW = Math.floor(W / n) - 2;
  const yoyVals = yoyData.map(p => p.yoy);
  const maxY = Math.max(...yoyVals.map(Math.abs), 1);
  const barsSvg = yoyData.map((p, i) => {
    const pct = Math.abs(p.yoy) / maxY;
    const h   = Math.max(2, Math.round(pct * (H - 14)));
    const x   = i * (barW + 2) + 1;
    const y   = H - h - 10;
    const col = p.yoy >= 10 ? 'var(--orange)' : p.yoy >= 6 ? 'var(--yellow)' : p.yoy >= 3 ? 'var(--green)' : 'var(--muted)';
    const mn  = monthNames[parseInt(p.date.slice(5,7))] ?? '';
    return \`<rect x="\${x}" y="\${y}" width="\${barW}" height="\${h}" fill="\${col}" opacity="0.75"/>
      <text x="\${x + barW/2}" y="\${H-1}" text-anchor="middle" font-size="7" fill="var(--muted)">\${mn}</text>
      <text x="\${x + barW/2}" y="\${y-3}" text-anchor="middle" font-size="7" fill="\${col}">\${p.yoy.toFixed(1)}%</text>\`;
  }).join('');

  const threshLine = \`<line x1="0" y1="\${H-10}" x2="\${W}" y2="\${H-10}" stroke="var(--border)" stroke-width="0.5" stroke-dasharray="3,2"/>\`;
  const m2Chart = yoyData.length > 0
    ? \`<svg width="\${W}" height="\${H}" style="max-width:100%">\${threshLine}\${barsSvg}</svg>\`
    : \`<div style="font-size:10px;color:var(--muted)">Belum cukup data 24mo untuk YoY</div>\`;

  // ── DPK components table ────────────────────────────────────────────────
  const dpkTotal = dpkLatest ? dpkLatest.value : null;
  const depPct  = (depLatest && dpkTotal) ? +(depLatest.value / dpkTotal * 100).toFixed(1) : null;
  const tabPct  = (tabLatest && dpkTotal) ? +(tabLatest.value / dpkTotal * 100).toFixed(1) : null;
  const girPct  = (girLatest && dpkTotal) ? +(girLatest.value / dpkTotal * 100).toFixed(1) : null;

  return \`
    <div style="display:grid;grid-template-columns:auto 1fr 1fr 1fr 1fr;gap:16px;align-items:start;margin-bottom:14px">
      <div style="text-align:center;min-width:80px">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">KLR Ratio</div>
        <div class="big-num \${klrCls}" style="font-size:28px">\${klr != null ? klr+'x' : '—'}</div>
        <div style="margin-top:4px"><span class="tag \${klrCls}">\${klrLbl}</span></div>
        <div style="font-size:8px;color:var(--muted);margin-top:4px">Watch ≥3x · Kritis ≥5x</div>
      </div>
      <div style="background:var(--bg);border-radius:5px;padding:7px 10px">
        <div style="font-size:8px;color:var(--muted);margin-bottom:2px">M2 Supply</div>
        <div style="font-size:14px;font-weight:700">Rp\${m2Idr ? (m2Idr/1000).toFixed(0)+'T' : '—'}</div>
        <div style="font-size:8px;color:var(--muted)">≈ $\${m2Usd ? (m2Usd/1000).toFixed(1)+'T' : '—'} · \${m2Latest ? fmtMonth(m2Latest.date) : '—'}</div>
      </div>
      <div style="background:var(--bg);border-radius:5px;padding:7px 10px">
        <div style="font-size:8px;color:var(--muted);margin-bottom:2px">DPK Total</div>
        <div style="font-size:14px;font-weight:700">Rp\${dpkTotal ? (dpkTotal/1000).toFixed(0)+'T' : '—'}</div>
        <div style="font-size:8px;color:var(--muted)">\${dpkLatest ? fmtMonth(dpkLatest.date) : '—'}</div>
      </div>
      <div style="background:var(--bg);border-radius:5px;padding:7px 10px">
        <div style="font-size:8px;color:var(--muted);margin-bottom:2px">M1/M2 Ratio</div>
        <div class="\${m1m2Val ? (m1m2Val < 35 ? 'red' : m1m2Val < 40 ? 'orange' : 'green') : ''}" style="font-size:14px;font-weight:700">\${m1m2Val ? m1m2Val.toFixed(1)+'%' : '—'}</div>
        <div style="font-size:8px;color:var(--muted)">Normal 45–52%</div>
      </div>
      <div style="background:var(--bg);border-radius:5px;padding:7px 10px">
        <div style="font-size:8px;color:var(--muted);margin-bottom:2px">Savings/Dep Ratio</div>
        <div style="font-size:14px;font-weight:700">\${savRat ? savRat.toFixed(1)+'%' : '—'}</div>
        <div style="font-size:8px;color:var(--muted)">Deposito dominance</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
      <div>
        <div style="font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:6px">M2 YoY Growth (last 12 months)</div>
        \${m2Chart}
        <div style="font-size:8px;color:var(--muted);margin-top:3px">≥10% = orange (excess liquidity risk). M2/Reserves = KLR EWS threshold.</div>
      </div>
      <div>
        <div style="font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin-bottom:6px">DPK Composition · \${dpkLatest ? fmtMonth(dpkLatest.date) : '—'}</div>
        \${kv('Deposito', depLatest ? 'Rp'+(depLatest.value/1000).toFixed(0)+'T ('+depPct+'%)' : '—', 'orange')}
        \${kv('Tabungan', tabLatest ? 'Rp'+(tabLatest.value/1000).toFixed(0)+'T ('+tabPct+'%)' : '—', 'yellow')}
        \${kv('Giro', girLatest ? 'Rp'+(girLatest.value/1000).toFixed(0)+'T ('+girPct+'%)' : '—', 'green')}
        \${kv('Total DPK', dpkTotal ? 'Rp'+(dpkTotal/1000).toFixed(0)+'T' : '—', 'green')}
        <div style="margin-top:8px;font-size:9px;color:var(--muted)">KLR calc: M2 IDR\${m2Idr ? ' '+( m2Idr/1000).toFixed(0)+'T' : ''} ÷ USDIDR\${usdidr ? ' '+usdidr.toFixed(0) : ''} ÷ Cadev\${reserves ? ' $'+reserves.toFixed(1)+'bn' : ''} = \${klr != null ? klr+'x' : '—'}</div>
        <div style="margin-top:4px;font-size:8px;color:var(--muted)">Source: BI SEKI TABEL1_1.xls (monthly). Thresholds: Kaminsky-Reinhart-Lizondo (1998) EWS.</div>
      </div>
    </div>\`;
}

async function refresh() {
  const [snap, flow, trade, monetary] = await Promise.all([
    fetch('/api/snapshot').then(r => r.json()),
    fetch('/api/idx-flow').then(r => r.json()).catch(() => null),
    fetch('/api/trade-trend').then(r => r.json()).catch(() => null),
    fetch('/api/monetary-aggregates').then(r => r.json()).catch(() => null),
  ]);
  document.getElementById('panel-gg').innerHTML = '<div class="card-title">G-G Shield — Greenspan-Guidotti Ratio</div>' + renderGG(snap);
  document.getElementById('panel-rr').innerHTML = '<div class="card-title">R&R Open Economy — 7 Frameworks Live</div>' + renderRR(snap);
  document.getElementById('panel-msci-reforms').innerHTML = '<div class="card-title">MSCI Standalone Consultation Tracker</div>' + renderMsciReforms(snap);
  document.getElementById('panel-rg').innerHTML = '<div class="card-title">r − g Debt Dynamics — Blanchard / R&R Ch.13</div>' + renderRG(snap);
  document.getElementById('panel-capital-flow').innerHTML = '<div class="card-title">Capital Flow Pressure — IDX Foreign Flow & IHSG Close</div>' + renderCapitalFlow(flow);
  document.getElementById('panel-trade-trend').innerHTML = '<div class="card-title">Trade Balance Trend — BoP External Position (M1)</div>' + renderTradeTrend(trade, snap);
  document.getElementById('panel-monetary').innerHTML = '<div class="card-title">Monetary Aggregates — KLR M2/Reserves · DPK Components · M2 Growth (Kaminsky-Reinhart-Lizondo 1998 EWS)</div>' + renderMonetary(monetary, snap);
  document.getElementById('last-updated-rr').textContent = 'Updated ' + new Date().toLocaleTimeString('id-ID');
}

refresh();
setInterval(refresh, 60_000);
</script>
</body>
</html>`;

// ── Big Short Dashboard Page ──────────────────────────────────────────────────

const BS_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dexter — Big Short Thesis</title>
<style>
  :root {
    --bg:#0d1117; --surface:#161b22; --border:#30363d; --fg:#e6edf3;
    --muted:#8b949e; --accent:#58a6ff;
    --green:#3fb950; --yellow:#d29922; --orange:#e3721c; --red:#f85149;
  }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { background:var(--bg); color:var(--fg); font-family:'SF Mono',monospace; font-size:12px; line-height:1.45; font-feature-settings:'tnum'; }
  header { padding:12px 20px; border-bottom:1px solid var(--border); display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
  header h1 { font-size:14px; font-weight:600; letter-spacing:-.01em; }
  .nav-links { display:flex; gap:6px; margin-left:auto; align-items:center; }
  a.nav { font-size:11px; color:var(--muted); text-decoration:none; padding:3px 10px; border:1px solid var(--border); border-radius:5px; transition:color .15s,border-color .15s; }
  a.nav:hover { color:var(--fg); border-color:rgba(139,148,158,.5); }
  a.nav.active { color:var(--fg); border-color:var(--fg); background:rgba(255,255,255,.04); }
  .conviction-bar { padding:10px 20px; background:var(--surface); border-bottom:1px solid var(--border); display:flex; align-items:center; gap:16px; }
  .conv-gauge { position:relative; }
  .conv-num { font-size:28px; font-weight:700; line-height:1; letter-spacing:-.02em; }
  .conv-label { font-size:9px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); margin-top:2px; }
  .thesis-status { font-size:11px; padding:4px 10px; border-radius:5px; font-weight:600; }
  .thesis-status.armed { background:rgba(210,153,34,.15); color:var(--yellow); border:1px solid rgba(210,153,34,.3); }
  .thesis-status.triggered { background:rgba(248,81,73,.15); color:var(--red); border:1px solid rgba(248,81,73,.3); }
  .thesis-status.killed { background:rgba(139,148,158,.1); color:var(--muted); border:1px solid var(--border); }
  .thesis-status.none { background:rgba(139,148,158,.1); color:var(--muted); border:1px solid var(--border); }
  .page { display:grid; grid-template-columns:1fr 1.4fr 1fr; gap:12px; padding:14px 20px; max-width:1600px; margin:0 auto; }
  .col { display:flex; flex-direction:column; gap:10px; min-width:0; }
  .card { background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:12px; overflow-wrap:break-word; word-break:break-word; min-width:0; }
  .card-title { font-size:10px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); font-weight:600; padding-bottom:8px; border-bottom:1px solid rgba(48,54,61,.5); margin-bottom:12px; }
  .tag { font-size:10px; padding:2px 7px; border-radius:3px; font-weight:600; text-transform:uppercase; white-space:nowrap; }
  .green { color:var(--green); } .yellow { color:var(--yellow); } .orange { color:var(--orange); } .red { color:var(--red); }
  .tag.green { background:rgba(63,185,80,.12); } .tag.yellow { background:rgba(210,153,34,.12); }
  .tag.orange { background:rgba(227,114,28,.12); } .tag.red { background:rgba(248,81,73,.12); }
  .kv { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; padding:4px 0; border-bottom:1px solid var(--border); font-size:11px; }
  .kv:last-child { border-bottom:none; }
  .kv-label { color:var(--muted); flex:1; min-width:0; overflow-wrap:break-word; line-height:1.45; }
  .kv-val { font-weight:600; text-align:right; flex-shrink:0; max-width:55%; overflow-wrap:break-word; line-height:1.45; }
  /* Divergence bars */
  .div-row { margin-bottom:8px; }
  .div-header { display:flex; justify-content:space-between; font-size:11px; margin-bottom:3px; }
  .div-bar-bg { height:6px; background:rgba(48,54,61,.8); border-radius:3px; overflow:hidden; }
  .div-bar { height:6px; border-radius:3px; transition:width .4s; }
  .div-sub { font-size:9px; color:var(--muted); margin-top:2px; }
  /* Transmission chain — vertical stepper */
  .chain-step { display:flex; gap:0; }
  .chain-spine { display:flex; flex-direction:column; align-items:center; flex-shrink:0; width:28px; }
  .chain-num { width:22px; height:22px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:10px; font-weight:700; border:1px solid transparent; }
  .chain-num.green { background:rgba(63,185,80,.15); border-color:rgba(63,185,80,.4); color:var(--green); }
  .chain-num.yellow { background:rgba(210,153,34,.15); border-color:rgba(210,153,34,.4); color:var(--yellow); }
  .chain-num.orange { background:rgba(227,114,28,.2); border-color:rgba(227,114,28,.5); color:var(--orange); }
  .chain-num.red { background:rgba(248,81,73,.2); border-color:rgba(248,81,73,.5); color:var(--red); }
  .chain-connector { width:2px; flex:1; min-height:10px; margin:2px 0; border-radius:1px; }
  .chain-connector.green { background:rgba(63,185,80,.2); }
  .chain-connector.yellow { background:rgba(210,153,34,.25); }
  .chain-connector.orange { background:rgba(227,114,28,.5); }
  .chain-connector.red { background:rgba(248,81,73,.6); }
  .chain-body { flex:1; padding:0 0 10px 10px; position:relative; }
  .chain-row { display:flex; align-items:center; justify-content:space-between; gap:6px; }
  .chain-label { font-size:11px; font-weight:600; }
  .chain-score-badge { font-size:10px; font-weight:700; padding:2px 6px; border-radius:3px; }
  .chain-status { font-size:9px; text-transform:uppercase; letter-spacing:.05em; }
  /* Tooltip */
  .chain-wrap { position:relative; cursor:default; }
  .chain-tip {
    display:none; position:absolute; left:0; top:100%; margin-top:4px; z-index:200;
    background:#1c2128; border:1px solid var(--border); border-radius:6px;
    padding:10px 12px; width:260px; font-size:10px; line-height:1.55;
    box-shadow:0 6px 20px rgba(0,0,0,.6); pointer-events:none;
  }
  .chain-wrap:hover .chain-tip { display:block; }
  .chain-tip-row { margin-bottom:5px; }
  .chain-tip-row:last-child { margin-bottom:0; }
  .chain-tip-label { font-size:9px; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); margin-bottom:1px; }
  .chain-tip-val { color:var(--fg); }
  .chain-node.red { background:rgba(248,81,73,.1); border-color:rgba(248,81,73,.3); color:var(--red); }
  .chain-arrow { color:var(--muted); font-size:10px; }
  /* Market expression table */
  .mkt-table { width:100%; border-collapse:collapse; }
  .mkt-table th { font-size:9px; text-transform:uppercase; color:var(--muted); text-align:left; padding:3px 5px; border-bottom:1px solid var(--border); font-weight:400; }
  .mkt-table td { padding:5px 5px; border-bottom:1px solid rgba(48,54,61,.4); font-size:10px; vertical-align:top; }
  .mkt-table tr:last-child td { border-bottom:none; }
  /* Kill switches */
  .kill-row { display:flex; gap:8px; align-items:flex-start; padding:5px 0; border-bottom:1px solid var(--border); font-size:11px; }
  .kill-row:last-child { border-bottom:none; }
  .kill-icon { flex-shrink:0; font-size:13px; }
  /* EV calculator */
  .ev-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:8px; }
  .ev-cell { background:rgba(48,54,61,.4); border-radius:4px; padding:6px 8px; }
  .ev-cell-label { font-size:9px; color:var(--muted); text-transform:uppercase; letter-spacing:.05em; }
  .ev-cell-val { font-size:16px; font-weight:700; margin-top:2px; }
  .ev-total { background:rgba(48,54,61,.6); border-radius:4px; padding:8px 10px; text-align:center; border:1px solid var(--border); }
  .ev-total-label { font-size:9px; color:var(--muted); text-transform:uppercase; }
  .ev-total-val { font-size:22px; font-weight:700; margin-top:2px; }
  /* Archive table */
  .arch-table { width:100%; border-collapse:collapse; }
  .arch-table th { font-size:9px; text-transform:uppercase; color:var(--muted); text-align:left; padding:3px 5px; border-bottom:1px solid var(--border); font-weight:400; }
  .arch-table td { padding:4px 5px; border-bottom:1px solid rgba(48,54,61,.4); font-size:10px; }
  .arch-table tr:last-child td { border-bottom:none; }
  /* Timeline */
  .timeline { display:flex; flex-direction:column; gap:6px; }
  .tl-row { display:flex; gap:10px; align-items:flex-start; }
  .tl-dot { width:8px; height:8px; border-radius:50%; flex-shrink:0; margin-top:3px; }
  .tl-dot.past { background:var(--green); }
  .tl-dot.now { background:var(--yellow); }
  .tl-dot.future { background:var(--border); }
  .tl-content { flex:1; }
  .tl-label { font-size:10px; font-weight:600; color:var(--muted); }
  .tl-text { font-size:11px; margin-top:2px; }
  /* Analog */
  .analog-box { background:rgba(48,54,61,.3); border-radius:4px; padding:8px 10px; border-left:3px solid var(--yellow); }
  .analog-name { font-size:12px; font-weight:600; margin-bottom:4px; }
  .analog-sim { font-size:10px; color:var(--muted); }
  /* Contrarian / Burry Method */
  .burry-quote { font-style:italic; font-size:11px; color:var(--muted); border-left:3px solid var(--yellow);
    padding:6px 10px; margin-bottom:12px; background:rgba(210,153,34,.05); border-radius:0 4px 4px 0; line-height:1.5; }
  .burry-quote cite { display:block; font-style:normal; font-size:9px; color:var(--muted); margin-top:4px; }
  .ctr-block { margin-bottom:8px; }
  .ctr-block:last-child { margin-bottom:0; }
  .ctr-q { font-size:9px; text-transform:uppercase; letter-spacing:.07em; margin-bottom:4px; font-weight:600; }
  .ctr-q.q1 { color:var(--muted); }
  .ctr-q.q2 { color:var(--orange); }
  .ctr-q.q3 { color:var(--red); }
  .ctr-a { font-size:11px; line-height:1.55; padding:6px 8px; border-radius:4px; }
  .ctr-a.q1 { color:var(--fg); background:rgba(48,54,61,.3); }
  .ctr-a.q2 { color:var(--fg); background:rgba(227,114,28,.07); border-left:2px solid rgba(227,114,28,.5); }
  .ctr-a.q3 { color:var(--fg); background:rgba(248,81,73,.07); border-left:2px solid rgba(248,81,73,.5); }
  /* Research Foundation */
  .research-item { padding:6px 0; border-bottom:1px solid rgba(48,54,61,.6); }
  .research-item:last-child { border-bottom:none; }
  .research-cat { font-size:9px; text-transform:uppercase; letter-spacing:.07em; color:var(--muted); margin-bottom:3px; }
  .research-title { font-size:11px; font-weight:500; line-height:1.4; }
  .research-meta { font-size:9px; color:var(--muted); margin-top:2px; }
  .research-link { font-size:9px; color:var(--yellow); text-decoration:none; }
  .research-link:hover { text-decoration:underline; }
  /* ARM/KILL inline buttons */
  .action-btn { padding:5px 12px; border-radius:5px; border:none; font-size:11px; font-weight:600;
    font-family:inherit; cursor:pointer; transition:.15s; white-space:nowrap; }
  .action-btn.arm { background:rgba(210,153,34,.2); color:var(--yellow); border:1px solid rgba(210,153,34,.4); }
  .action-btn.arm:hover { background:rgba(210,153,34,.35); }
  .action-btn.kill { background:rgba(248,81,73,.1); color:var(--red); border:1px solid rgba(248,81,73,.3); }
  .action-btn.kill:hover { background:rgba(248,81,73,.2); }
  /* Archive full-width */
  .archive-row { padding:10px 20px 20px; max-width:1500px; margin:0 auto; }
  #ts { font-size:10px; color:var(--muted); }
  #action-msg-bar { font-size:10px; color:var(--muted); }
</style>
</head>
<body>
<header>
  <h1>🇮🇩 Big Short — Indonesia Contrarian Thesis</h1>
  <span id="ts">—</span>
  <span id="news-ts" style="font-size:10px;color:var(--muted);margin-left:8px">News: —</span>
  <button id="news-refresh-btn" onclick="refreshNews()" class="action-btn arm" style="padding:3px 8px;font-size:10px;margin-left:6px">↻ Refresh News</button>
  <div class="nav-links">
    <a href="/" class="nav">Dashboard</a>
    <a href="/rr" class="nav">R&amp;R / G-G</a>
    <a href="/bs" class="nav active">Big Short</a>
    <a href="/pv" class="nav">Signal Desk</a>
    <a href="/ownership" class="nav">Shareholder Intel</a>
  </div>
</header>

<!-- Conviction bar -->
<div class="conviction-bar">
  <div class="conv-gauge">
    <div class="conv-num" id="conv-num" style="color:var(--yellow)">—</div>
    <div class="conv-label">Conviction / 95</div>
  </div>
  <div style="flex:1;padding:0 14px">
    <div id="thesis-stmt" style="font-size:11px;line-height:1.55;color:var(--fg)">Loading thesis…</div>
  </div>
  <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;flex-shrink:0">
    <div style="display:flex;align-items:center;gap:8px">
      <span id="thesis-badge" class="thesis-status none">No Active Thesis</span>
      <div id="conv-actions" style="display:flex;gap:6px"></div>
    </div>
    <span id="action-msg-bar"></span>
  </div>
</div>

<div class="page">
  <!-- ── Left column ──────────────────────────────────────────────────────── -->
  <div class="col">
    <div class="card">
      <div class="card-title">Divergence Scanner — 5 Ranked Gaps</div>
      <div id="panel-divs">Loading…</div>
    </div>
    <div class="card">
      <div class="card-title">Kill Switch Status</div>
      <div id="panel-kill">Loading…</div>
    </div>
    <div class="card" style="border-left:3px solid var(--accent)">
      <div class="card-title" style="color:var(--accent)">Velocity ETA — Thesis Targets</div>
      <div id="panel-velocity">Loading…</div>
    </div>
    <div class="card">
      <div class="card-title">IDX Flow Today — Foreign Net & IHSG Close</div>
      <div id="panel-idx-flow">Loading…</div>
    </div>
    <div class="card" style="border-left:3px solid var(--orange)">
      <div class="card-title" style="color:var(--orange)">Haye Oil Framework — Delivered Cost & BoP Drain</div>
      <div id="panel-haye">Loading…</div>
    </div>
    <div class="card">
      <div class="card-title">Historical Analog</div>
      <div id="panel-analog">Loading…</div>
    </div>
  </div>

  <!-- ── Center column ────────────────────────────────────────────────────── -->
  <div class="col">
    <div class="card">
      <div class="card-title">Trigger Monitor</div>
      <div id="panel-trigger">Loading…</div>
    </div>
    <div class="card">
      <div class="card-title">Transmission Chain</div>
      <div id="panel-chain">Loading…</div>
    </div>
    <div class="card" style="border-left:3px solid var(--orange)">
      <div class="card-title" style="color:var(--orange)">Strategic Behavior Layer <span style="font-size:9px;font-weight:400;color:var(--muted);text-transform:uppercase;letter-spacing:.06em">Game Theory / GT</span></div>
      <div id="panel-gt">Loading…</div>
    </div>
    <div class="card">
      <div class="card-title">Timeline — T+0 / T+3 / T+6 / T+12</div>
      <div id="panel-timeline">Loading…</div>
    </div>
    <div class="card" style="border-left:3px solid var(--yellow)">
      <div class="card-title" style="color:var(--yellow)">Burry Method — Contrarian Validation</div>
      <div id="panel-ctr">Loading…</div>
    </div>
  </div>

  <!-- ── Right column ─────────────────────────────────────────────────────── -->
  <div class="col">
    <div class="card">
      <div class="card-title">Market Expression</div>
      <div id="panel-mkt">Loading…</div>
    </div>
    <div class="card">
      <div class="card-title">Expected Value Calculator</div>
      <div id="panel-ev">Loading…</div>
    </div>
    <div class="card" style="border-left:3px solid var(--accent)">
      <div class="card-title" style="color:var(--accent)">Institutional Positioning Intel <span style="font-size:9px;color:var(--muted);font-weight:400">KSEI &gt;1%</span></div>
      <div id="panel-inst-pos">Loading…</div>
    </div>
    <div class="card">
      <div class="card-title">Research Foundation</div>
      <div id="panel-research">Loading…</div>
    </div>
    <div class="card" style="border-left:3px solid var(--yellow)">
      <div class="card-title" style="color:var(--yellow)">Live News Feed — Exa scan</div>
      <div id="panel-news">Loading…</div>
    </div>
  </div>
</div>

<!-- ── Archive full-width ────────────────────────────────────────────────── -->
<div class="archive-row">
  <div class="card">
    <div class="card-title">Archive — Thesis Lifecycle & Backtest Record</div>
    <div id="panel-archive">Loading…</div>
  </div>
</div>

<script>
let currentThesis = null;
let activeArmed = null;

function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function fmt(v,d=2){ return v!=null ? (+v).toFixed(d) : '—'; }
function cls(v,g,y,o){ return v>=o?'red':v>=y?'orange':v>=g?'yellow':'green'; }
function tag(l,c){ return \`<span class="tag \${c}">\${esc(l)}</span>\`; }
function kv(l,v,c=''){ return \`<div class="kv"><span class="kv-label">\${esc(l)}</span><span class="kv-val \${c}">\${v}</span></div>\`; }

function renderDivs(t) {
  if (!t || !t.divergences || !t.divergences.length) return '<span style="color:var(--muted)">No module scores — run SCD first</span>';
  const maxGap = Math.max(...t.divergences.map(d => d.gap), 1);
  return t.divergences.map((d, i) => {
    const pct = Math.min(100, Math.round(d.gap / maxGap * 100));
    const barColor = d.cls === 'red' ? 'var(--red)' : d.cls === 'orange' ? 'var(--orange)' : d.cls === 'yellow' ? 'var(--yellow)' : 'var(--green)';
    const isPrimary = i === 0;
    return \`<div class="div-row">
      <div class="div-header">
        <span class="\${d.cls}" style="font-weight:\${isPrimary?'700':'400'}">\${esc(d.label)}\${isPrimary?' ★':''}</span>
        <span class="\${d.cls}" style="font-weight:600">\${fmt(d.gap,1)}\${esc(d.unit)}</span>
      </div>
      <div class="div-bar-bg"><div class="div-bar" style="width:\${pct}%;background:\${barColor}"></div></div>
      <div class="div-sub">\${esc(d.market)} → \${esc(d.structural)}</div>
    </div>\`;
  }).join('');
}

function renderTrigger(t) {
  if (!t) return '—';
  const fired = t.triggerFired;
  const fireColor = fired ? 'var(--red)' : 'var(--yellow)';
  const fireIcon = fired ? '🔴' : '🟡';
  const fireStatus = fired ? 'FIRED — Thesis TRIGGERED' : 'ARMED — Monitoring';
  return \`
    <div style="text-align:center;padding:8px 0;margin-bottom:10px">
      <div style="font-size:24px">\${fireIcon}</div>
      <div style="font-size:13px;font-weight:700;color:\${fireColor};margin-top:4px">\${fireStatus}</div>
    </div>
    \${kv('Trigger Condition', esc(t.triggerLabel), fired ? 'red' : 'yellow')}
    \${kv('Indicator', esc(t.triggerIndicator), 'kv-val')}
    \${kv('Threshold', fmt(t.triggerThreshold, 0) + ' (' + t.triggerDirection + ')')}
    \${kv('Target CDS', fmt(t.predictedCdsBps, 0) + ' bps')}
    \${kv('Target IDR', t.predictedUsdidr ? Math.round(t.predictedUsdidr).toLocaleString('id') : '—')}
    \${kv('Target SBN 10Y', fmt(t.predictedSbn10y, 2) + '%')}
  \`;
}

const CHAIN_META = {
  political_risk: {
    tracks: 'Social unrest, demo massa, food affordability, Prabowo approval',
    readings: 'Unemployment 4.68% | Unrest 30/30 | Demo BBM Jakarta+Makassar 12 Jun',
    fires: 'Social contract fractures → govt forced into fiscal response (subsidi, bansos)',
    lag: 'Leads financial modules by 2-3 quarters historically',
  },
  domestic_pressure: {
    tracks: 'PIHPS food basket (10 commodities), BBM subsidy gap, ICP threshold',
    readings: 'Food Stress 60/100 | BBM gap Rp7,899/L | 4 komoditas spiked',
    fires: 'Food+energy spike → CPI overshoot → BI terpaksa hike → SBN yield naik',
    lag: 'Contemporaneous signal; feeds Narrative & Regime engines',
  },
  fiscal: {
    tracks: 'APBN deficit trajectory, revenue absorption, S&P interest/revenue ratio',
    readings: 'Deficit 4.23% GDP | S&P ratio 20.5% (threshold 15%) | Overrun 179%',
    fires: 'Deficit >3% GDP (constitutional limit) → S&P negative watch → CDS repricing',
    lag: '~1-2 quarters to S&P action; deficit realization is monthly',
  },
  sovereign_risk: {
    tracks: 'CDS 5Y velocity, SBN 10Y yield, EMBI spread, foreign SBN ownership cliff',
    readings: 'CDS 103bps (+vel. +4.4bps/wk) | SBN 7.643% | Term premium 1.89%',
    fires: 'CDS >150bps → S&P watch zone → panic exit → yield spiral → rollover stress',
    lag: 'CDS reprices within days; S&P action ~1 quarter after fiscal deterioration',
  },
  foreign_flow: {
    tracks: 'EIDO ETF, SBN foreign ownership %, IDX daily net sell, silent exit prob.',
    readings: 'SBN ownership 12.6% | IDX net sell −2,750bn IDR | MSCI review pending',
    fires: 'Ownership <10% → sudden stop risk | BI/bank absorption fails → yield spike',
    lag: 'DJPPR data monthly lag; EIDO = daily proxy; sudden stop = days not weeks',
  },
  fx_defense: {
    tracks: 'USDIDR spot+vol, FX reserves burn, SRBI sterilization burden, confidence gate',
    readings: 'USDIDR 18,150 | Vol 7.25% (z=3.61) | SRBI 36% of FX reserves | GG 2.09',
    fires: 'Reserves depleted by SRBI cost → Morris-Shin confidence gate tips → IDR attack',
    lag: 'Self-fulfilling once confidence breaks; no advance warning by design (2nd-gen model)',
  },
  banking: {
    tracks: 'NPL, CAR, LDR, SBN-nexus CAR erosion, fintech NPL leading indicator',
    readings: 'NPL 1.96% | CAR 25.8% | SBN nexus −0.9pp CAR | Fintech NPL 5.0% (2.5× banks)',
    fires: 'SBN yield spike → CAR erosion → NPL rise; fintech NPL = 2-3Q leading indicator',
    lag: 'Longest lag in chain — banking stress lags sovereign/FX by 2-4 quarters',
  },
};

const STATUS_LABEL = { red: 'FIRED', orange: 'ACTIVATED', yellow: 'WARMING', green: 'DORMANT' };

function renderGameTheory(thesis, snap, dbRecord) {
  const ind = snap?.indicators ?? {};
  const ms  = snap?.moduleScores ?? {};

  // Bryant phase [Thread 24]
  const BRYANT_EVENT    = new Date('2026-10-15');
  const daysSinceBryant = Math.max(0, Math.round((Date.now() - BRYANT_EVENT.getTime()) / 86400000));
  const bryantIdx = daysSinceBryant <= 4 ? 0 : daysSinceBryant <= 30 ? 1 : daysSinceBryant <= 90 ? 2 : 3;
  const BPHASES = [
    { label: 'FAST MONEY',         sub: 'T+0–4d · hedge funds',       cls: 'red',    range: 'T+0–4d'   },
    { label: 'ETF MECHANICS',      sub: 'T+5–30d · passive sell',      cls: 'orange', range: 'T+5–30d'  },
    { label: 'MANDATE REBAL.',     sub: 'T+31–90d · systematic',       cls: 'yellow', range: 'T+31–90d' },
    { label: 'STRUCTURED EXIT',    sub: 'T+91d+',                      cls: 'yellow', range: 'T+91d+'   },
  ];
  const bCls  = BPHASES[bryantIdx].cls;
  const bLeft = bryantIdx === 0 ? (4 - daysSinceBryant) : bryantIdx === 1 ? (30 - daysSinceBryant) : bryantIdx === 2 ? (90 - daysSinceBryant) : 0;

  // Kreps P(downgrade) [Thread 23]
  const CONSULT_END    = new Date('2027-04-30');
  const consultElapsed = Math.max(0, Date.now() - BRYANT_EVENT.getTime());
  const consultWindow  = CONSULT_END.getTime() - BRYANT_EVENT.getTime();
  const consultPct     = Math.round(Math.min(1, consultElapsed / consultWindow) * 100);
  const pDowngrade     = Math.round((0.85 + 0.10 * consultPct / 100) * 100);

  // Morris-Shin CV% from 4-Level Belief Stack
  const brent = ind['brent_price_usd']?.value  ?? null;
  const dubai = ind['dubai_crude_spot_usd']?.value ?? null;
  const L3 = brent, L4 = dubai !== null ? dubai + 20 : null;
  let cvPct = null;
  if (L3 !== null && L4 !== null) {
    const vals = [70, 83, L3, L4];  // L1=APBN UU, L2=Lapsem operational
    const mean = vals.reduce((a, b) => a + b, 0) / 4;
    const std  = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / 4);
    cvPct = (std / mean * 100).toFixed(1);
  }
  const cvF   = cvPct !== null ? parseFloat(cvPct) : null;
  const cvCls = cvF !== null && cvF > 25 ? 'red' : cvF !== null && cvF > 15 ? 'orange' : 'yellow';

  // Morris-Shin confidence gate + signal precision — read actual zone from engine (via DB components)
  const m3Score   = ms['fx_defense']?.score ?? 0;
  const rawGate   = ms['fx_defense']?.gateZone ?? null;
  const gateNet   = ms['fx_defense']?.gateNet ?? null;
  const gateState = rawGate === 'attack'    ? 'ATTACK ZONE'
                  : rawGate === 'safe'      ? 'SAFE'
                  : rawGate === 'vulnerable' ? 'VULN. ZONE'
                  : m3Score >= 50 ? 'VULN. ZONE' : m3Score >= 33 ? 'WATCH' : 'STABLE';
  const gateCls   = rawGate === 'attack' ? 'red' : rawGate === 'safe' ? 'green' : m3Score >= 50 ? 'orange' : m3Score >= 33 ? 'yellow' : 'green';
  const gateNetStr = gateNet !== null ? (gateNet > 0 ? '+' + gateNet : String(gateNet)) : '';
  const pe        = ind['ihsg_pe_ratio']?.value ?? null;
  const peDisc    = pe !== null ? ((14.8 - pe) / 14.8 * 100).toFixed(1) : null;
  const precCls   = peDisc !== null && parseFloat(peDisc) > 35 ? 'red' : peDisc !== null && parseFloat(peDisc) > 20 ? 'orange' : 'green';

  // Barro-Gordon
  const fiscalScore = ms['fiscal']?.score ?? 0;
  const bgLabel = fiscalScore >= 70 ? 'HIGH — time inconsistency ACTIVE' : fiscalScore >= 50 ? 'ELEVATED' : 'MODERATE';
  const bgCls   = fiscalScore >= 70 ? 'red' : fiscalScore >= 50 ? 'orange' : 'yellow';

  // Equilibrium state
  const chain      = thesis?.transmissionChain ?? [];
  const firedCount = chain.filter(n => n.cls === 'red' || n.cls === 'orange').length;
  const eqLabel    = firedCount >= 5 ? 'CRISIS EQUILIBRIUM' : firedCount >= 3 ? 'COORDINATION FAILURE' : 'FRAGILE STABILITY';
  const eqDesc     = firedCount >= 5 ? 'Multiple equilibria collapsed — self-reinforcing bad outcome'
    : firedCount >= 3 ? 'Multiple equilibria active — small shock can tip to crisis'
    : 'Vulnerable but stable — coordination not yet triggered';
  const eqCls      = firedCount >= 5 ? 'red' : firedCount >= 3 ? 'orange' : 'yellow';
  const eqBg       = eqCls === 'red' ? 'rgba(220,50,50,.1)' : eqCls === 'orange' ? 'rgba(230,162,60,.1)' : 'rgba(210,153,34,.08)';

  // Actor strategies
  const cds    = ind['indonesia_cds_5y_bps']?.value ?? 0;
  const usdidr = ind['usdidr_spot']?.value ?? 0;
  const biVerb   = (cds > 100 || usdidr > 18000) ? 'DEFEND' : 'HOLD';
  const biDetail = (cds > 100 || usdidr > 18000) ? 'Raise DFR + spot intervention (Stackelberg dominant)' : 'Maintain 6.00% — monitor next RDG';
  const biCls    = (cds > 100 || usdidr > 18000) ? 'red' : 'yellow';
  const kmkVerb   = fiscalScore >= 70 ? 'TRAPPED' : 'DEFER';
  const kmkDetail = fiscalScore >= 70 ? 'Hike BBM (political cost) OR absorb deficit (credibility cost) — no dominant strategy' : 'Hold subsidi through 31 Des';
  const kmkCls    = fiscalScore >= 70 ? 'red' : 'orange';
  const fgnVerb   = daysSinceBryant <= 30 ? 'SELL' : 'REDUCE';
  const fgnDetail = daysSinceBryant <= 4  ? 'Fast money coordination DONE — IHSG −11% Oct 16'
    : daysSinceBryant <= 30 ? 'ETF mechanics: passive redemptions in progress (' + (30 - daysSinceBryant) + 'd left)'
    : 'Mandate-driven systematic exit';
  const fgnCls = daysSinceBryant <= 30 ? 'red' : 'orange';

  // PolEcon Payoff Matrix [M12 + M10]
  // Game: Kemenkeu (HIKE BBM | HOLD SUBSIDI) vs Masyarakat (ACCEPT | RESIST)
  // P(RESIST | hike) driven by M12 unrest signal
  const m12Score = ms['political_risk']?.score ?? 0;
  const m6Score  = ms['narrative']?.score      ?? 0;
  const pResist  = m12Score >= 85 ? 0.85 : m12Score >= 65 ? 0.65 : 0.40;
  // Payoffs for Kemenkeu (fiscal_benefit − political_cost)
  const hikeAcceptEV = 15;   // +35 fiscal relief − 20 political cost
  const hikeResistEV = -25;  // +35 fiscal relief − 60 political cost (protests)
  const holdEV       = -18;  // −30 fiscal drain + 10 political buffer (net)
  const hikeEV = (1 - pResist) * hikeAcceptEV + pResist * hikeResistEV;
  const kmkDom = hikeEV > holdEV ? 'HIKE' : 'HOLD';
  const kmkDomCls = hikeEV > holdEV ? 'orange' : 'red';
  // Cell highlighting: current most likely outcome
  const cellHikeAccept = !!(kmkDom === 'HIKE' && pResist < 0.5);
  const cellHikeResist = !!(kmkDom === 'HIKE' && pResist >= 0.5);
  const cellHoldAny    = !!(kmkDom === 'HOLD');

  // Bayesian M6 Posterior — narrative divergence updates crisis P
  // Prior: thesis crisisProbability (from /api/thesis/compute)
  const crisisPrior = thesis?.crisisProbability ?? 64;
  // Likelihood ratio from M6 score — calibrated from 6-crisis backtest:
  // M6 > 60: 5/6 crises showed elevated narrative gap → LR+ 4.0
  // M6 40-60: 3/6 → LR+ 1.8   M6 < 40: 1/6 → LR+ 0.5
  const m6LR = m6Score > 60 ? 4.0 : m6Score > 40 ? 1.8 : 0.5;
  const priorOdds = crisisPrior / (100 - crisisPrior);
  const postOdds  = m6LR * priorOdds;
  const crisisPost = Math.round(postOdds / (1 + postOdds) * 100);
  const m6BayCls  = crisisPost >= 80 ? 'red' : crisisPost >= 60 ? 'orange' : 'yellow';
  const m6LRlabel = m6LR >= 3 ? 'strong ↑' : m6LR >= 1.5 ? 'moderate ↑' : 'weak ↓';

  // Signaling Game — SBN Issuance [Spence 1973 / Cho-Kreps D1]
  const sbnYield     = ind['sbn_10y_yield_pct']?.value ?? null;
  const ustYield     = ind['ust_10y_yield_pct']?.value ?? null;
  const sbnOwnPct    = ind['sbn_foreign_ownership_pct']?.value ?? null;
  const sbnSpreadBps = (sbnYield !== null && ustYield !== null) ? Math.round((sbnYield - ustYield) * 100) : null;
  let sigScore = 100;
  if (cds > 150) sigScore -= 35; else if (cds > 100) sigScore -= 20; else if (cds > 75) sigScore -= 10;
  if (sbnSpreadBps !== null && sbnSpreadBps > 450) sigScore -= 25; else if (sbnSpreadBps !== null && sbnSpreadBps > 366) sigScore -= 12;
  if (sbnOwnPct !== null && sbnOwnPct < 10) sigScore -= 20; else if (sbnOwnPct !== null && sbnOwnPct < 13) sigScore -= 10;
  sigScore = Math.max(0, sigScore);
  const sigEq    = sigScore >= 65 ? 'SEPARATING' : sigScore >= 40 ? 'DETERIORATING' : 'POOLING';
  const sigCls   = sigScore >= 65 ? 'green' : sigScore >= 40 ? 'orange' : 'red';
  const sigDesc  = sigScore >= 65
    ? 'D1 holds — quality types credibly signal. Market distinguishes Indonesia risk.'
    : sigScore >= 40
    ? 'Signal noise rising — pooling pressure. Investors price all types at stress spread.'
    : 'Adverse selection trap — good/bad types pooled at crisis spread. Lemon problem active.';
  const cdsSigCls   = cds > 150 ? 'red' : cds > 100 ? 'orange' : cds > 75 ? 'yellow' : 'green';
  const cdsSigLbl   = cds > 150 ? 'CRISIS' : cds > 100 ? 'STRESS' : cds > 75 ? 'WATCH' : 'OK';
  const sbnSpreadCls = sbnSpreadBps !== null && sbnSpreadBps > 450 ? 'red' : sbnSpreadBps !== null && sbnSpreadBps > 366 ? 'orange' : 'green';
  const sbnSpreadLbl = sbnSpreadBps !== null && sbnSpreadBps > 450 ? 'POOL' : sbnSpreadBps !== null && sbnSpreadBps > 366 ? 'WATCH' : 'OK';
  const sbnOwnCls  = sbnOwnPct !== null && sbnOwnPct < 10 ? 'red' : sbnOwnPct !== null && sbnOwnPct < 13 ? 'orange' : 'green';
  const sbnOwnLbl  = sbnOwnPct !== null && sbnOwnPct < 10 ? 'EXIT' : sbnOwnPct !== null && sbnOwnPct < 15 ? 'DECLINING' : 'STABLE';

  // Multi-player Sovereign Repo Equilibrium [Bryant 1980 / Diamond-Dybvig 1983]
  const m5Score    = ms['foreign_flow']?.score ?? 0;
  const K_STAR     = 0.70;
  let exitPress    = 0;
  if (cds > 100) exitPress += 0.20;
  if (daysSinceBryant >= 5 && daysSinceBryant <= 30) exitPress += 0.25;
  if (m5Score > 60) exitPress += 0.15;
  if (sbnOwnPct !== null && sbnOwnPct < 15) exitPress += 0.10;
  exitPress = Math.min(exitPress, 0.95);
  const expectedRoll = Math.round((1 - exitPress) * 100);
  const kStarPct   = Math.round(K_STAR * 100);
  const repoRegime = expectedRoll >= kStarPct + 5 ? 'STABLE ROLL'
    : expectedRoll >= kStarPct - 10 ? 'FRAGILE'
    : 'COORDINATION FAILURE';
  const repoCls    = repoRegime === 'STABLE ROLL' ? 'green' : repoRegime === 'FRAGILE' ? 'orange' : 'red';
  const repoBg     = repoCls === 'red' ? 'rgba(220,50,50,.1)' : repoCls === 'orange' ? 'rgba(230,162,60,.1)' : 'rgba(60,180,60,.06)';
  const repoBarBg  = repoCls === 'red' ? '#dc3232' : repoCls === 'orange' ? '#e6a23c' : '#3ab97a';
  const repoDesc   = repoRegime === 'STABLE ROLL'
    ? 'Critical mass secure — self-fulfilling rollover stable.'
    : repoRegime === 'FRAGILE'
    ? 'Near k*=' + kStarPct + '% — one large exit can tip coordination failure.'
    : 'Below k*=' + kStarPct + '% — exit dominates regardless of fundamentals.';
  const exitPressPct = Math.round(exitPress * 100);
  const exitK30Pct   = Math.round((1 - K_STAR) * 100);
  const cdsPressLbl  = cds > 100 ? '+20%' : '+0%';
  const etfPressLbl  = daysSinceBryant >= 5 && daysSinceBryant <= 30 ? '+25%' : '+0%';
  const m5PressLbl   = m5Score > 60 ? '+15%' : '+0%';
  const ownPressLbl  = sbnOwnPct !== null && sbnOwnPct < 15 ? '+10%' : '+0%';
  const cdsPressActive  = cds > 100;
  const etfPressActive  = daysSinceBryant >= 5 && daysSinceBryant <= 30;
  const m5PressActive   = m5Score > 60;
  const ownPressActive  = sbnOwnPct !== null && sbnOwnPct < 15;

  // Build Bryant phase boxes (string concat — no nested backticks needed)
  let phaseBoxes = '';
  for (let i = 0; i < BPHASES.length; i++) {
    const p = BPHASES[i];
    const isNow  = i === bryantIdx;
    const isPast = i < bryantIdx;
    const bdr = isNow ? 'var(--' + p.cls + ')' : isPast ? 'var(--green)' : 'var(--border)';
    const bg  = isNow ? (p.cls === 'red' ? 'rgba(220,50,50,.1)' : 'rgba(230,162,60,.1)') : 'transparent';
    const tc  = isNow ? 'var(--' + p.cls + ')' : isPast ? 'var(--green)' : 'var(--muted)';
    const prefix = isPast ? '✓ ' : isNow ? '▶ ' : '';
    const nowTxt = isNow ? '<div style="font-size:8px;color:' + tc + ';margin-top:2px">T+' + daysSinceBryant + 'd now' + (bLeft > 0 ? ' · ' + bLeft + 'd left' : ' · ends today') + '</div>' : '';
    phaseBoxes += '<div style="border:1px solid ' + bdr + ';border-radius:4px;padding:5px 6px;background:' + bg + '">'
      + '<div style="font-size:9px;font-weight:700;color:' + tc + '">' + prefix + p.label + '</div>'
      + '<div style="font-size:8px;color:var(--muted);margin-top:1px">' + p.range + '</div>'
      + nowTxt + '</div>';
  }

  return \`
    <div style="background:\${eqBg};border:1px solid var(--\${eqCls});border-radius:6px;padding:10px 12px;margin-bottom:12px">
      <div style="display:flex;align-items:baseline;gap:8px">
        <span class="\${eqCls}" style="font-size:15px;font-weight:700;letter-spacing:.04em">\${eqLabel}</span>
        <span style="font-size:9px;color:var(--muted)">\${firedCount}/7 nodes · \${(() => { const tb = dbRecord?.triggeredAt ?? dbRecord?.thesisDate; const d = tb ? Math.round((Date.now() - new Date(tb).getTime()) / 864e5) : null; return dbRecord?.id ? 'Thesis #' + dbRecord.id + (dbRecord.status === 'triggered' ? ' TRIGGERED' : ' ARMED') + (d !== null ? ' d' + d : '') : 'No active thesis'; })()}</span>
      </div>
      <div style="font-size:10px;color:var(--muted);margin-top:3px">\${eqDesc}</div>
    </div>

    <div class="section-title">Bryant (1980) — Common Knowledge Exit Phase</div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-bottom:12px">
      \${phaseBoxes}
    </div>

    <div class="section-title">Kreps (1982) — MSCI Credible Commitment · P(Downgrade)</div>
    <div style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
        <span class="red" style="font-size:14px;font-weight:700">\${pDowngrade}%</span>
        <span style="font-size:9px;color:var(--muted)">consultation \${consultPct}% elapsed · rises to ~95% by Apr 30 2027</span>
      </div>
      <div style="background:var(--surface);border-radius:3px;height:7px;overflow:hidden">
        <div style="height:100%;width:\${pDowngrade}%;background:var(--red);border-radius:3px"></div>
      </div>
      <div style="font-size:9px;color:var(--muted);margin-top:4px">Oct 15 2026 → Apr 30 2027 comment close → Jun 30 2027 decision (T-254d)</div>
      <div style="display:flex;gap:5px;margin-top:6px;align-items:center">
        <div style="background:rgba(220,50,50,.12);border:1px solid var(--red);border-radius:3px;padding:3px 7px;font-size:9px">
          <span class="red" style="font-weight:700">SAIR \${snap?.envFlags?.sairDate ?? '2027-05-01'}</span>
          <span style="color:var(--muted);margin-left:4px">T-\${Math.max(0, Math.round((new Date(snap?.envFlags?.sairDate ?? '2027-05-01').getTime() - Date.now()) / 86400000))}d · next stage-gate: free-float exclusions + Standalone stage 2</span>
        </div>
        \${(function(){
          const nov30 = new Date('2026-11-30T16:00:00+07:00');
          const daysLeft = Math.round((nov30.getTime() - Date.now()) / 86400000);
          const rebUsd = snap?.envFlags?.msciNov30RebalUsdMn ?? 270;
          if (daysLeft < -7) return '';
          const cls = daysLeft <= 0 ? 'green' : daysLeft <= 3 ? 'red' : 'orange';
          const label = daysLeft <= 0 ? 'NOV 30 REBAL ✓ DONE' : 'NOV 30 REBAL T-' + daysLeft + 'd';
          const detail = daysLeft <= 0
            ? 'BRPT full exit + BRMS→SmCap + SmCap del: AVIA CTRA MTEL EMTK RAJA WIFI ($' + rebUsd + 'mn) — executed'
            : 'BRPT full exit + BRMS→SmCap + SmCap del: AVIA CTRA MTEL EMTK RAJA WIFI — forced-sell ~$' + rebUsd + 'mn at close';
          return '<div style="background:rgba(230,162,60,.1);border:1px solid var(--' + cls + ');border-radius:3px;padding:3px 7px;font-size:9px"><span class="' + cls + '" style="font-weight:700">' + label + '</span><span style="color:var(--muted);margin-left:4px">' + detail + '</span></div>';
        })()}
      </div>
    </div>

    <div class="section-title">Morris-Shin (1998) — Confidence &amp; Attack Coordination</div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px;margin-bottom:12px">
      <div style="border:1px solid var(--\${gateCls});border-radius:4px;padding:7px 8px">
        <div style="font-size:8px;color:var(--muted);text-transform:uppercase">Confidence Gate</div>
        <div class="\${gateCls}" style="font-size:12px;font-weight:700;margin-top:3px">\${gateState}\${gateNetStr ? ' (DC' + gateNetStr + ')' : ''}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">M3 FX Defense \${m3Score}/100 · \${rawGate === 'attack' ? 'attack regardless of coordination' : rawGate === 'safe' ? 'defense dominant — no attack rational' : 'coordination required to attack'}</div>
      </div>
      <div style="border:1px solid var(--\${precCls});border-radius:4px;padding:7px 8px">
        <div style="font-size:8px;color:var(--muted);text-transform:uppercase">Signal Precision</div>
        <div class="\${precCls}" style="font-size:12px;font-weight:700;margin-top:3px">\${peDisc !== null ? peDisc + '%' : '—'}</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">P/E discount vs Thailand</div>
      </div>
      <div style="border:1px solid var(--\${cvCls});border-radius:4px;padding:7px 8px">
        <div style="font-size:8px;color:var(--muted);text-transform:uppercase">Belief Dispersion</div>
        <div class="\${cvCls}" style="font-size:12px;font-weight:700;margin-top:3px">\${cvPct !== null ? cvPct + '%' : '—'} CV</div>
        <div style="font-size:8px;color:var(--muted);margin-top:2px">L1=$70 L2=$83 L3=$\${L3 != null ? L3.toFixed(0) : '—'} L4=$\${L4 != null ? L4.toFixed(0) : '—'}</div>
      </div>
    </div>

    \${kv('Barro-Gordon (1983) — Fiscal Credibility', bgLabel + ' · M10 ' + fiscalScore + '/100 · hike BBM vs absorb deficit', bgCls)}

    <div class="section-title" style="margin-top:12px">Dominant Strategy Matrix</div>
    <table style="width:100%;border-collapse:collapse;font-size:10px;margin-bottom:6px">
      <tr style="border-bottom:1px solid var(--border)">
        <td style="padding:3px 5px;font-size:8px;color:var(--muted);text-transform:uppercase;width:28%">Actor</td>
        <td style="padding:3px 5px;font-size:8px;color:var(--muted);text-transform:uppercase;width:15%">Action</td>
        <td style="padding:3px 5px;font-size:8px;color:var(--muted);text-transform:uppercase">Rationale</td>
      </tr>
      <tr style="border-bottom:1px solid rgba(48,54,61,.4)">
        <td style="padding:4px 5px;color:var(--muted);font-size:9px">BI (Stackelberg)</td>
        <td style="padding:4px 5px" class="\${biCls}"><b>\${biVerb}</b></td>
        <td style="padding:4px 5px;font-size:9px">\${biDetail}</td>
      </tr>
      <tr style="border-bottom:1px solid rgba(48,54,61,.4)">
        <td style="padding:4px 5px;color:var(--muted);font-size:9px">Kemenkeu (Barro-Gordon)</td>
        <td style="padding:4px 5px" class="\${kmkCls}"><b>\${kmkVerb}</b></td>
        <td style="padding:4px 5px;font-size:9px">\${kmkDetail}</td>
      </tr>
      <tr style="border-bottom:1px solid rgba(48,54,61,.4)">
        <td style="padding:4px 5px;color:var(--muted);font-size:9px">Foreign Funds (Bryant)</td>
        <td style="padding:4px 5px" class="\${fgnCls}"><b>\${fgnVerb}</b></td>
        <td style="padding:4px 5px;font-size:9px">\${fgnDetail}</td>
      </tr>
      <tr>
        <td style="padding:4px 5px;color:var(--muted);font-size:9px">Domestic (Morris-Shin)</td>
        <td style="padding:4px 5px" class="orange"><b>HERD</b></td>
        <td style="padding:4px 5px;font-size:9px">Follow DC signal — attack profitable when DC-AC &gt; 0 at M3 \${m3Score}</td>
      </tr>
    </table>
    <div class="section-title" style="margin-top:12px">PolEcon Payoff Matrix — Kemenkeu vs Masyarakat [M12]</div>
    <table style="width:100%;border-collapse:collapse;font-size:10px;margin-bottom:4px">
      <tr style="border-bottom:1px solid var(--border)">
        <td style="padding:3px 6px;font-size:8px;color:var(--muted);width:28%"></td>
        <td style="padding:3px 6px;font-size:8px;color:var(--muted);text-align:center;width:36%">Masyarakat: ACCEPT</td>
        <td style="padding:3px 6px;font-size:8px;color:var(--muted);text-align:center">Masyarakat: RESIST</td>
      </tr>
      <tr style="border-bottom:1px solid rgba(48,54,61,.4)">
        <td style="padding:4px 6px;font-size:9px;color:var(--muted)">KMK: HIKE BBM</td>
        <td style="padding:4px 6px;text-align:center;background:\${cellHikeAccept ? 'rgba(230,162,60,.12)' : 'transparent'};border-radius:2px">
          <div style="font-size:9px;font-weight:\${cellHikeAccept ? '700' : '400'}" class="\${cellHikeAccept ? 'orange' : ''}">+\${hikeAcceptEV} EV</div>
          <div style="font-size:8px;color:var(--muted)">P=\${(1-pResist).toFixed(0)*100??(Math.round((1-pResist)*100))}%</div>
        </td>
        <td style="padding:4px 6px;text-align:center;background:\${cellHikeResist ? 'rgba(220,50,50,.12)' : 'transparent'};border-radius:2px">
          <div style="font-size:9px;font-weight:\${cellHikeResist ? '700' : '400'}" class="\${cellHikeResist ? 'red' : ''}">\${hikeResistEV} EV</div>
          <div style="font-size:8px;color:var(--muted)">P=\${Math.round(pResist*100)}%</div>
        </td>
      </tr>
      <tr>
        <td style="padding:4px 6px;font-size:9px;color:var(--muted)">KMK: HOLD SUBSIDI</td>
        <td colspan="2" style="padding:4px 6px;text-align:center;background:\${cellHoldAny ? 'rgba(220,50,50,.12)' : 'transparent'};border-radius:2px">
          <div style="font-size:9px;font-weight:\${cellHoldAny ? '700' : '400'}" class="\${cellHoldAny ? 'red' : ''}">\${holdEV} EV (dominates across columns)</div>
          <div style="font-size:8px;color:var(--muted)">fiscal drain −30 + political buffer +10 · Barro-Gordon trap</div>
        </td>
      </tr>
    </table>
    <div style="font-size:9px;color:var(--muted);margin-bottom:10px">
      KMK dominant strategy: <b class="\${kmkDomCls}">\${kmkDom}</b> (EV hike \${hikeEV.toFixed(1)} vs hold \${holdEV}) ·
      P(RESIST | hike) = \${Math.round(pResist*100)}% from M12 \${m12Score}/100 ·
      \${hikeEV <= holdEV ? 'TRAPPED — no dominant strategy; time inconsistency [Barro-Gordon 1983]' : 'hike dominates short-term'}
    </div>

    <div class="section-title">Bayesian M6 Posterior — Narrative Divergence Signal</div>
    <div style="display:grid;grid-template-columns:1fr auto 1fr auto 1fr;gap:4px;align-items:center;margin-bottom:6px">
      <div style="border:1px solid var(--border);border-radius:4px;padding:6px 8px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">Prior P(crisis)</div>
        <div style="font-size:14px;font-weight:700;margin-top:2px">\${crisisPrior}%</div>
        <div style="font-size:8px;color:var(--muted)">thesis engine</div>
      </div>
      <div style="font-size:11px;color:var(--muted);text-align:center">×</div>
      <div style="border:1px solid var(--border);border-radius:4px;padding:6px 8px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">M6 LR+</div>
        <div style="font-size:14px;font-weight:700;margin-top:2px">\${m6LR.toFixed(1)}×</div>
        <div style="font-size:8px;color:var(--muted)">M6 \${m6Score}/100 · \${m6LRlabel}</div>
      </div>
      <div style="font-size:11px;color:var(--muted);text-align:center">=</div>
      <div style="border:1px solid var(--\${m6BayCls});border-radius:4px;padding:6px 8px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">Posterior P(crisis)</div>
        <div class="\${m6BayCls}" style="font-size:14px;font-weight:700;margin-top:2px">\${crisisPost}%</div>
        <div style="font-size:8px;color:var(--muted)">updated estimate</div>
      </div>
    </div>
    <div style="font-size:9px;color:var(--muted);margin-bottom:10px">LR calibrated from 6-crisis backtest: M6>60→4.0× · M6 40–60→1.8× · M6&lt;40→0.5×. Sensitivity 83%, specificity 72% at M6>40 threshold.</div>

    <div class="section-title" style="margin-top:12px">Signaling Game — SBN Issuance [Spence 1973 / Cho-Kreps D1]</div>
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px">
      <div style="flex:1;background:rgba(48,54,61,.4);border-radius:3px;height:8px;overflow:hidden">
        <div style="width:\${sigScore}%;height:100%;background:\${sigCls === 'red' ? '#dc3232' : sigCls === 'orange' ? '#e6a23c' : '#3ab97a'}"></div>
      </div>
      <div class="\${sigCls}" style="font-size:12px;font-weight:700;white-space:nowrap">\${sigEq}</div>
      <div style="font-size:11px;color:var(--muted)">\${sigScore}/100</div>
    </div>
    <div style="font-size:9px;color:var(--muted);margin-bottom:6px">\${sigDesc}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;margin-bottom:4px">
      <div style="border:1px solid var(--border);border-radius:3px;padding:5px 6px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">CDS 5Y signal</div>
        <div style="font-size:11px;font-weight:700" class="\${cdsSigCls}">\${cds > 0 ? cds.toFixed(0) + 'bps' : '—'}</div>
        <div style="font-size:8px;color:var(--muted)">\${cdsSigLbl}</div>
      </div>
      <div style="border:1px solid var(--border);border-radius:3px;padding:5px 6px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">SBN–UST spread</div>
        <div style="font-size:11px;font-weight:700" class="\${sbnSpreadCls}">\${sbnSpreadBps !== null ? sbnSpreadBps + 'bps' : '—'}</div>
        <div style="font-size:8px;color:var(--muted)">\${sbnSpreadLbl}</div>
      </div>
      <div style="border:1px solid var(--border);border-radius:3px;padding:5px 6px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">Foreign own.</div>
        <div style="font-size:11px;font-weight:700" class="\${sbnOwnCls}">\${sbnOwnPct !== null ? sbnOwnPct.toFixed(1) + '%' : '—'}</div>
        <div style="font-size:8px;color:var(--muted)">\${sbnOwnLbl}</div>
      </div>
    </div>
    <div style="font-size:9px;color:var(--muted);margin-bottom:10px">D1 equilibrium: \${sigEq}. Pooling collapses when CDS&gt;150bps or spread&gt;450bps — adverse selection: all issuers pay crisis premium regardless of quality. KS#4 spread threshold 366bps.</div>

    <div class="section-title">Repo Equilibrium — SBN Rollover Coordination [Bryant 1980 / D-D 1983]</div>
    <div style="background:\${repoBg};border:1px solid var(--border);border-radius:4px;padding:8px;margin-bottom:6px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
        <div class="\${repoCls}" style="font-size:13px;font-weight:700">\${repoRegime}</div>
        <div style="font-size:9px;color:var(--muted)">k*=\${kStarPct}% · roll \${expectedRoll}%</div>
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <div style="font-size:8px;color:var(--muted);white-space:nowrap">Roll rate</div>
        <div style="flex:1;position:relative;height:12px">
          <div style="width:100%;height:12px;background:rgba(48,54,61,.4);border-radius:2px;overflow:hidden">
            <div style="width:\${expectedRoll}%;height:100%;background:\${repoBarBg}"></div>
          </div>
          <div style="position:absolute;top:0;left:\${kStarPct}%;width:1px;height:12px;background:rgba(180,180,180,.8)"></div>
        </div>
        <div style="font-size:9px;color:var(--muted);white-space:nowrap">\${expectedRoll}%</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:3px;margin-bottom:4px">
      <div style="padding:4px 5px;border:1px solid var(--border);border-radius:3px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">CDS&gt;100</div>
        <div style="font-size:10px;font-weight:700" class="\${cdsPressActive ? 'orange' : 'green'}">\${cdsPressLbl}</div>
      </div>
      <div style="padding:4px 5px;border:1px solid var(--border);border-radius:3px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">ETF mech.</div>
        <div style="font-size:10px;font-weight:700" class="\${etfPressActive ? 'red' : 'green'}">\${etfPressLbl}</div>
      </div>
      <div style="padding:4px 5px;border:1px solid var(--border);border-radius:3px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">M5 outflow</div>
        <div style="font-size:10px;font-weight:700" class="\${m5PressActive ? 'orange' : 'green'}">\${m5PressLbl}</div>
      </div>
      <div style="padding:4px 5px;border:1px solid var(--border);border-radius:3px;text-align:center">
        <div style="font-size:8px;color:var(--muted)">Own&lt;15%</div>
        <div style="font-size:10px;font-weight:700" class="\${ownPressActive ? 'orange' : 'green'}">\${ownPressLbl}</div>
      </div>
    </div>
    <div style="font-size:9px;color:var(--muted);margin-bottom:10px">Exit pressure \${exitPressPct}% → expected roll \${expectedRoll}% vs k*=\${kStarPct}%. \${repoDesc} Self-fulfilling crisis if exit fraction &gt;\${exitK30Pct}%.</div>

    <div class="section-title" style="margin-top:14px">BAGIAN 5 — Funding Spiral · Debt Trap · Escape Clause · Trilemma</div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px">

      \${(() => {
        // Brunnermeier-Pedersen (2009) — Funding-Market Liquidity Spiral
        const bkFlags = (ms['banking']?.flags ?? []);
        const bpFull  = bkFlags.find(f => f.startsWith('BRUNNERMEIER-PEDERSEN'));
        const bpWatch = bkFlags.find(f => f.startsWith('B-P spiral'));
        const bpCls   = bpFull ? 'red' : bpWatch ? 'orange' : 'green';
        const bpLbl   = bpFull ? 'SPIRAL ACTIVE' : bpWatch ? 'WATCH (2/3)' : 'INACTIVE';
        const at1Val  = ind['himbara_at1_secondary_pct']?.value ?? null;
        const at1Cls  = at1Val !== null && at1Val < 85 ? 'red' : at1Val !== null && at1Val < 90 ? 'orange' : 'green';
        const peD     = peDisc !== null ? parseFloat(peDisc) : null;
        const peCls   = peD !== null && peD > 35 ? 'red' : peD !== null && peD > 20 ? 'orange' : 'green';
        const aseanPeDisc = ind['asean_pe_discount_pct']?.value ?? null;
        const aseanPeCls  = aseanPeDisc !== null && aseanPeDisc > 35 ? 'red' : aseanPeDisc !== null && aseanPeDisc > 20 ? 'orange' : 'green';
        const bdr = bpFull ? 'var(--red)' : bpWatch ? 'var(--orange)' : 'var(--border)';
        return \`<div style="border:1px solid \${bdr};border-radius:4px;padding:8px">
          <div style="font-size:8px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">B-P Spiral [M8]</div>
          <div class="\${bpCls}" style="font-size:11px;font-weight:700;margin:3px 0">\${bpLbl}</div>
          <div style="display:flex;flex-direction:column;gap:2px;margin-top:4px">
            <div style="display:flex;justify-content:space-between;font-size:8px">
              <span style="color:var(--muted)">AT1 secondary</span>
              <span class="\${at1Cls}">\${at1Val !== null ? at1Val.toFixed(1) + '% par' : '—'}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:8px">
              <span style="color:var(--muted)">IHSG P/E disc (M7)</span>
              <span class="\${aseanPeCls}">\${aseanPeDisc !== null ? aseanPeDisc.toFixed(1) + '%' : peD !== null ? peD.toFixed(1) + '% (proxy)' : '—'}</span>
            </div>
          </div>
          <div style="font-size:8px;color:var(--muted);margin-top:3px">AT1&lt;85% + SBN z&gt;2 + disc&gt;35% → forced-sell spiral [B-P 2009]</div>
        </div>\`;
      })()}

      \${(() => {
        // Calvo (1988) — Self-fulfilling sovereign debt trap
        const fkFlags = (ms['fiscal']?.flags ?? []);
        const calvoSev    = fkFlags.find(f => f.startsWith('CALVO DEBT TRAP SEVERE'));
        const calvoActive = fkFlags.find(f => f.startsWith('CALVO DEBT TRAP ACTIVE'));
        const calvoWatch  = fkFlags.find(f => f.toLowerCase().startsWith('calvo debt trap watch'));
        const calvoFlag   = calvoSev ?? calvoActive ?? calvoWatch;
        const calvoCls    = calvoSev ? 'red' : calvoActive ? 'orange' : calvoWatch ? 'yellow' : 'green';
        const calvoLbl    = calvoSev ? 'TRAP SEVERE' : calvoActive ? 'TRAP ACTIVE' : calvoWatch ? 'WATCH' : 'SUSTAINABLE';
        const r   = sbnYield;
        const g   = ind['gdp_growth_pct']?.value ?? null;
        const def = ind['apbn_deficit_pct_gdp']?.value ?? null;
        const INT_PCT_GDP = 2.53;
        const pb  = def !== null ? +(INT_PCT_GDP - def).toFixed(2) : null;
        const trap = r !== null && g !== null && pb !== null ? +(r - g - pb).toFixed(2) : null;
        const trapCls = trap !== null && trap > 4 ? 'red' : trap !== null && trap > 2 ? 'orange' : trap !== null && trap > 0 ? 'yellow' : 'green';
        const bdr = calvoSev ? 'var(--red)' : calvoActive ? 'var(--orange)' : calvoWatch ? 'var(--yellow)' : 'var(--border)';
        return \`<div style="border:1px solid \${bdr};border-radius:4px;padding:8px">
          <div style="font-size:8px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">Calvo Trap [M10]</div>
          <div class="\${calvoCls}" style="font-size:11px;font-weight:700;margin:3px 0">\${calvoLbl}</div>
          <div style="display:flex;flex-direction:column;gap:2px;margin-top:4px">
            <div style="display:flex;justify-content:space-between;font-size:8px">
              <span style="color:var(--muted)">r−g−pb (trap metric)</span>
              <span class="\${trapCls}">\${trap !== null ? (trap > 0 ? '+' : '') + trap + 'pp' : '—'}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:8px">
              <span style="color:var(--muted)">r (SBN 10Y)</span>
              <span>\${r !== null ? r.toFixed(2) + '%' : '—'}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:8px">
              <span style="color:var(--muted)">g (GDP) / deficit</span>
              <span>\${g !== null ? g.toFixed(1) + '%' : '—'} / \${def !== null ? def.toFixed(2) + '%' : '—'}</span>
            </div>
          </div>
          <div style="font-size:8px;color:var(--muted);margin-top:3px">r−g−pb&gt;0 → debt/GDP self-accelerating [Calvo 1988]</div>
        </div>\`;
      })()}

      \${(() => {
        // Obstfeld (1994/1996) — Escape Clause Pressure
        const fxFlags = (ms['fx_defense']?.flags ?? []);
        const obCrit  = fxFlags.find(f => f.startsWith('OBSTFELD ESCAPE CLAUSE CRITICAL'));
        const obElev  = fxFlags.find(f => f.startsWith('OBSTFELD ESCAPE CLAUSE ELEVATED'));
        const obWatch = fxFlags.find(f => f.toLowerCase().startsWith('obstfeld escape clause watch'));
        const obCls   = obCrit ? 'red' : obElev ? 'orange' : obWatch ? 'yellow' : 'green';
        const obLbl   = obCrit ? 'CRITICAL' : obElev ? 'ELEVATED' : obWatch ? 'WATCH' : 'STABLE';
        const idrDev  = usdidr > 0 ? +(((usdidr - 16500) / 16500) * 100).toFixed(1) : 0;
        const idrDevCls = idrDev > 15 ? 'red' : idrDev > 10 ? 'orange' : idrDev > 6 ? 'yellow' : 'green';
        const def   = ind['apbn_deficit_pct_gdp']?.value ?? null;
        const defCls = def !== null && def > 4.5 ? 'red' : def !== null && def > 4.0 ? 'orange' : 'green';
        const srbiTrn = ind['srbi_outstanding_trn_idr']?.value ?? null;
        const biR     = ind['bi_rate_pct']?.value ?? 6.00;
        const srbiCostPct = srbiTrn !== null ? +(srbiTrn * (biR / 100) / 689 * 100).toFixed(1) : null;
        const srbiCostCls = srbiCostPct !== null && srbiCostPct > 15 ? 'red' : srbiCostPct !== null && srbiCostPct > 10 ? 'orange' : 'green';
        const bdr = obCrit ? 'var(--red)' : obElev ? 'var(--orange)' : obWatch ? 'var(--yellow)' : 'var(--border)';
        return \`<div style="border:1px solid \${bdr};border-radius:4px;padding:8px">
          <div style="font-size:8px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">Obstfeld Escape [M3]</div>
          <div class="\${obCls}" style="font-size:11px;font-weight:700;margin:3px 0">\${obLbl}</div>
          <div style="display:flex;flex-direction:column;gap:2px;margin-top:4px">
            <div style="display:flex;justify-content:space-between;font-size:8px">
              <span style="color:var(--muted)">IDR dev vs APBN</span>
              <span class="\${idrDevCls}">\${usdidr > 0 ? '+' + idrDev + '%' : '—'}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:8px">
              <span style="color:var(--muted)">APBN deficit</span>
              <span class="\${defCls}">\${def !== null ? def.toFixed(2) + '% GDP' : '—'}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:8px">
              <span style="color:var(--muted)">SRBI cost/APBN</span>
              <span class="\${srbiCostCls}">\${srbiCostPct !== null ? srbiCostPct.toFixed(1) + '%' : '—'}</span>
            </div>
          </div>
          <div style="font-size:8px;color:var(--muted);margin-top:3px">L=(y*−y)²+λ(e−ē)²: defense cost vs credibility [Obstfeld 1994]</div>
        </div>\`;
      })()}

      \${(() => {
        // Mundell-Fleming (1963) — Impossible Trinity
        const m3s  = ms['fx_defense']?.score    ?? 0;
        const m10s = ms['fiscal']?.score         ?? 0;
        const m5s  = ms['foreign_flow']?.score   ?? 0;
        const t1   = m3s  > 45;
        const t2   = m10s > 65;
        const t3   = m5s  > 60;
        const itActive = t1 && t2 && t3;
        const metCount = [t1, t2, t3].filter(Boolean).length;
        const itCls = itActive ? 'red' : metCount >= 2 ? 'orange' : 'green';
        const itLbl = itActive ? 'TRILEMMA ACTIVE' : metCount >= 2 ? 'WATCH (2/3)' : 'CLEAR';
        const bdr   = itActive ? 'var(--red)' : metCount >= 2 ? 'var(--orange)' : 'var(--border)';
        return \`<div style="border:1px solid \${bdr};border-radius:4px;padding:8px">
          <div style="font-size:8px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em">Impossible Trinity</div>
          <div class="\${itCls}" style="font-size:11px;font-weight:700;margin:3px 0">\${itLbl}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px;margin-top:4px">
            <div style="text-align:center;border:1px solid var(--\${t1 ? 'red' : 'border'});border-radius:3px;padding:3px">
              <div style="font-size:7px;color:var(--muted)">FX def M3</div>
              <div style="font-size:9px;font-weight:700" class="\${t1 ? 'red' : 'green'}">\${m3s}</div>
            </div>
            <div style="text-align:center;border:1px solid var(--\${t2 ? 'orange' : 'border'});border-radius:3px;padding:3px">
              <div style="font-size:7px;color:var(--muted)">Fiscal M10</div>
              <div style="font-size:9px;font-weight:700" class="\${t2 ? 'orange' : 'green'}">\${m10s}</div>
            </div>
            <div style="text-align:center;border:1px solid var(--\${t3 ? 'orange' : 'border'});border-radius:3px;padding:3px">
              <div style="font-size:7px;color:var(--muted)">Flow M5</div>
              <div style="font-size:9px;font-weight:700" class="\${t3 ? 'orange' : 'green'}">\${m5s}</div>
            </div>
          </div>
          <div style="font-size:8px;color:var(--muted);margin-top:3px">M3&gt;45+M10&gt;65+M5&gt;60 → one leg must give [Mundell 1963]</div>
        </div>\`;
      })()}

    </div>

    <div class="hist-note">GT Coverage ~100% · Bryant · Kreps · Morris-Shin · Barro-Gordon · PolEcon · Bayesian M6 · Spence/Cho-Kreps · Diamond-Dybvig · B-P Spiral · Calvo Trap · Obstfeld Escape · Impossible Trinity. Refresh every 120s.</div>
  \`;
}

function renderChain(t) {
  if (!t || !t.transmissionChain) return '—';
  const fired = t.transmissionChain.filter(n => n.cls === 'red' || n.cls === 'orange').length;
  const steps = t.transmissionChain.map((n, i) => {
    const isLast = i === t.transmissionChain.length - 1;
    const meta = CHAIN_META[n.module] ?? {};
    const liveRead = (t.chainReadings && t.chainReadings[n.module]) ? t.chainReadings[n.module] : null;
    const readingText = liveRead ? liveRead : (meta.readings ?? '—');
    const readingLabel = liveRead ? 'Live headline' : 'Current readings';
    const connCls = isLast ? '' : (t.transmissionChain[i + 1]?.cls ?? 'green');
    const tip = \`
      <div class="chain-tip">
        <div class="chain-tip-row"><div class="chain-tip-label">Tracks</div><div class="chain-tip-val">\${esc(meta.tracks ?? '—')}</div></div>
        <div class="chain-tip-row"><div class="chain-tip-label">\${readingLabel}</div><div class="chain-tip-val">\${esc(readingText)}</div></div>
        <div class="chain-tip-row"><div class="chain-tip-label">Fires when</div><div class="chain-tip-val">\${esc(meta.fires ?? '—')}</div></div>
        <div class="chain-tip-row"><div class="chain-tip-label">Lag</div><div class="chain-tip-val">\${esc(meta.lag ?? '—')}</div></div>
      </div>\`;
    return \`
      <div class="chain-step">
        <div class="chain-spine">
          <div class="chain-num \${n.cls}">\${i + 1}</div>
          \${!isLast ? \`<div class="chain-connector \${connCls}"></div>\` : ''}
        </div>
        <div class="chain-body">
          <div class="chain-wrap">
            <div class="chain-row">
              <span class="chain-label \${n.cls}">\${esc(n.label)}</span>
              <span class="chain-score-badge \${n.cls}" style="background:rgba(0,0,0,.2)">\${n.score}/100</span>
              <span class="chain-status \${n.cls}">\${STATUS_LABEL[n.cls] ?? ''}</span>
            </div>
            \${tip}
          </div>
        </div>
      </div>\`;
  }).join('');
  return \`
    <div style="margin-bottom:4px;font-size:9px;color:var(--muted)">Hover tiap node untuk detail modul ↓</div>
    \${steps}
    <div style="margin-top:6px;font-size:10px;color:var(--muted)">
      \${fired}/\${t.transmissionChain.length} node aktif. Full crisis = 5+ nodes activated.
    </div>
  \`;
}

function renderTimeline(t, dbRecord) {
  if (!t) return '—';
  const now = new Date().toISOString().slice(0,10);
  // Anchor to DB triggeredAt/thesisDate — prevents date drift as days pass
  const base = new Date(dbRecord?.triggeredAt ?? dbRecord?.thesisDate ?? t.thesisDate ?? Date.now()).getTime();
  const t3  = new Date(base + 90*864e5).toISOString().slice(0,10);
  const t6  = new Date(base + 180*864e5).toISOString().slice(0,10);
  const t12 = new Date(base + 365*864e5).toISOString().slice(0,10);
  const daysSince = Math.round((Date.now() - base) / 864e5);
  // Use locked-in DB targets when available (live-computed targets drift with market prices)
  const targetCds  = dbRecord?.predictedCdsBps  ?? t.predictedCdsBps;
  const targetIdr  = dbRecord?.predictedUsdidr  ?? t.predictedUsdidr;
  const targetSbn  = dbRecord?.predictedSbn10y  ?? t.predictedSbn10y;
  const targetEv   = dbRecord?.evEstimate       ?? t.evEstimate;
  const cds130  = targetCds ? Math.round(targetCds * 0.68) : 130;
  const idrEarly = targetIdr ? Math.round(targetIdr * 0.90).toLocaleString('id') : '18,500';
  const idrFull  = targetIdr ? Math.round(targetIdr).toLocaleString('id') : '—';
  return \`<div class="timeline">
    <div class="tl-row">
      <div class="tl-dot now"></div>
      <div class="tl-content">
        <div class="tl-label">T+0 — \${dbRecord?.thesisDate ?? now} · day \${daysSince}</div>
        <div class="tl-text">Political risk \${t.transmissionChain?.[0]?.score ?? '—'}/100 \${(() => { const s = t.transmissionChain?.[0]?.score ?? 0; return s > 60 ? 'RED' : s > 40 ? 'ORANGE' : s > 25 ? 'YELLOW' : 'GREEN'; })()}. Crisis prob \${t.crisisProbability}%. Thesis \${t.triggerFired ? 'TRIGGERED' : 'ARMED'}.</div>
      </div>
    </div>
    <div class="tl-row">
      <div class="tl-dot future"></div>
      <div class="tl-content">
        <div class="tl-label">T+3 — Early Warning (\${t3})</div>
        <div class="tl-text">Watch: SBN foreign ownership &lt;11%, CDS &gt;\${cds130}bps, IDR &gt;\${idrEarly}, M10 Fiscal &gt;70/100. Any 2 of 4 = stress confirmation.</div>
      </div>
    </div>
    <div class="tl-row">
      <div class="tl-dot future"></div>
      <div class="tl-content">
        <div class="tl-label">T+6 — Stress Confirmation (\${t6})</div>
        <div class="tl-text">If fiscal deficit hits 3% GDP limit, BI forced hike cycle, EIDO −15% from entry. Transmission chain: M12→M10→M2 activated.</div>
      </div>
    </div>
    <div class="tl-row">
      <div class="tl-dot future"></div>
      <div class="tl-content">
        <div class="tl-label">T+12 — Payoff Zone (\${t12})</div>
        <div class="tl-text">Terminal: CDS \${fmt(targetCds,0)}bps, IDR \${idrFull}, SBN 10Y \${fmt(targetSbn,2)}%. Full PnL ~+\${fmt(targetEv,1)}% blended portfolio.</div>
      </div>
    </div>
  </div>\`;
}

function renderKill(t, armed, snap) {
  if (!t || !t.killConditions) return '—';
  const ind = snap?.indicators ?? {};
  // Live checks — #1 from transmission chain, #3/#4 from snapshot indicators
  const polScore  = t.transmissionChain?.[0]?.score ?? 999;
  // SBN_FOREIGN_OWNERSHIP_PCT env always wins (mirrors M5 engine + check-thesis pattern)
  const sbnOwnEnv = snap?.envFlags?.sbnForeignOwnershipPct ?? null;
  const sbnOwn    = sbnOwnEnv ?? ind['sbn_foreign_ownership_pct']?.value ?? null;
  const cds       = ind['indonesia_cds_5y_bps']?.value ?? null;
  const sbnYield  = ind['sbn_10y_yield_pct']?.value ?? null;
  const ustYield  = ind['ust_10y_yield_pct']?.value ?? null;
  const sbnUstSpreadBps = sbnYield != null && ustYield != null ? Math.round((sbnYield - ustYield) * 100) : null;
  const idrVol    = snap?.derived?.sbnUstSpread != null ? null : null; // vol not in snap; KS#4 uses CDS+spread only for early indicator
  // #4 uses current point only (sustained check done in check-thesis.ts; here = early indicator)
  const killFired = [
    polScore < 55,
    false,                              // #2: manual confirm always required
    sbnOwn != null && sbnOwn > 15,
    cds != null && cds < 75 && sbnUstSpreadBps != null && sbnUstSpreadBps < 366,
  ];
  const manualOnly = [false, true, false, false];
  return t.killConditions.map((k, i) => {
    const fired = killFired[i];
    const manual = manualOnly[i];
    const icon = manual ? '🔍' : fired ? '✅' : '❌';
    const color = fired ? 'var(--green)' : manual ? 'var(--yellow)' : 'var(--muted)';
    const badge = fired ? \` — <b style="color:var(--red)">KILL SWITCH FIRED</b>\`
      : manual ? \` — <span style="color:var(--yellow)">manual confirm required</span>\` : '';
    return \`<div class="kill-row">
      <span class="kill-icon">\${icon}</span>
      <span style="color:\${color}">\${esc(k)}\${badge}</span>
    </div>\`;
  }).join('') + (armed ? \`<div style="margin-top:8px;font-size:10px;color:var(--muted)">auto-kill: #1/#3/#4 via check-thesis.ts Monday 07:30 WIB. #2 = manual only.</div>\` : '');
}

function renderHaye(snap) {
  const ind = snap?.indicators ?? {};
  const brent  = ind['brent_price_usd']?.value ?? null;
  const dubai  = ind['dubai_crude_spot_usd']?.value ?? null;
  const spread = ind['brent_dubai_spread_usd']?.value ?? null;
  const msCv   = ind['narrative_ms_cv_pct']?.value ?? null;

  const L1 = 70, L2 = 83;  // L1=APBN UU legal, L2=Lapsem Jun 2026 operational
  const L3 = brent;
  // L4: Dubai+$20 structural floor. If Dubai data date > 5 days old, fallback to brent proxy (brent-1.50+20).
  const dubaiDateStr = ind['dubai_crude_spot_usd']?.date ?? null;
  const dubaiAgeDays = dubaiDateStr ? (Date.now() - new Date(dubaiDateStr + 'T00:00:00Z').getTime()) / 86_400_000 : 999;
  const dubaiIsStale = dubaiAgeDays > 5;
  const L4Raw = dubaiIsStale && brent != null ? +(brent - 1.50 + 20).toFixed(1)
              : dubai != null ? +(dubai + 20).toFixed(1)
              : brent != null ? +(brent - 1.50 + 20).toFixed(1)
              : null;
  const L4 = L4Raw;
  const L4Stale = dubaiIsStale && dubai != null;
  const maxP = Math.max(L1, L2, L3 ?? L1, L4 ?? L1, 100);
  const pct = p => p != null ? Math.min(100, Math.round(p / maxP * 100)) : 0;
  const bg  = c => c==='red'?'var(--red)':c==='orange'?'var(--orange)':c==='yellow'?'var(--yellow)':'rgba(255,255,255,.18)';

  const bCls = brent == null ? '' : brent > 100 ? 'red' : brent > 90 ? 'orange' : brent > 80 ? 'yellow' : 'green';
  const dCls = L4   == null ? '' : L4 > 120 ? 'red' : L4 > 110 ? 'orange' : L4 > 90 ? 'yellow' : 'green';
  const bGap = brent != null ? '+'+((brent-L1)/L1*100).toFixed(1)+'% vs APBN' : '';
  const dGap = L4   != null ? '+'+((L4  -L1)/L1*100).toFixed(1)+'% vs APBN' : '';
  const absSpread = spread != null ? Math.abs(spread) : null;
  const spCls   = absSpread == null ? '' : absSpread > 10 ? 'red' : absSpread > 7 ? 'orange' : absSpread > 3 ? 'yellow' : 'green';
  const spLabel = absSpread == null ? '—' : (absSpread > 10 ? 'EXTREME' : absSpread > 7 ? 'HIGH' : absSpread > 3 ? 'ELEVATED' : 'NORMAL') + (spread < 0 ? ' (Dubai>Brent — Hormuz premium)' : '');
  // Compute CV% from 4-level belief stack directly (no DB dependency)
  const cvLevels = [L1, L2, ...(L3 != null ? [L3] : []), ...(L4 != null ? [L4] : [])];
  const cvMean = cvLevels.reduce((a, b) => a + b, 0) / cvLevels.length;
  const cvStd  = Math.sqrt(cvLevels.reduce((a, b) => a + (b - cvMean) ** 2, 0) / cvLevels.length);
  const cvComputed = cvLevels.length >= 3 ? +(cvStd / cvMean * 100).toFixed(1) : null;
  const cvFinal = cvComputed ?? msCv;  // prefer live-computed; fall back to DB if levels missing
  const cvCls   = cvFinal == null ? '' : cvFinal > 25 ? 'red' : cvFinal > 15 ? 'orange' : cvFinal > 8 ? 'yellow' : 'green';
  const cvLabel = cvFinal == null ? '—' : cvFinal > 25 ? 'HIGH DISPERSION — threshold region' : cvFinal > 15 ? 'ELEVATED — coordination risk' : cvFinal > 8 ? 'MODERATE' : 'LOW';

  function brow(label, price, note, c) {
    return \`<div style="margin-bottom:5px">
      <div style="display:flex;justify-content:space-between;font-size:10px;margin-bottom:2px">
        <span style="color:var(--muted)">\${esc(label)}</span>
        <span class="\${c}" style="font-weight:600">\${price!=null?'$'+price.toFixed(1)+'/bbl':'—'}\${note?' <span style="color:var(--muted);font-weight:400">'+esc(note)+'</span>':''}</span>
      </div>
      <div style="height:8px;background:rgba(255,255,255,.06);border-radius:2px;overflow:hidden">
        <div style="height:100%;width:\${pct(price)}%;background:\${bg(c)};border-radius:2px"></div>
      </div>
    </div>\`;
  }

  return \`
    <div style="font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:6px">4-Level Belief Stack</div>
    \${brow('L1 — APBN Official', L1, null, 'green')}
    \${brow('L2 — Lapsem ICP Anchor (Jun 2026 revised)', L2, null, 'yellow')}
    \${brow('L3 — ICP Actual (Brent proxy)', L3, bGap, bCls)}
    \${brow('L4 — Structural Floor' + (L4Stale ? ' ⚠ [STALE est, Brent proxy]' : '') + ' (Dubai+$20)', L4, dGap, dCls)}
    <div style="margin-top:10px;font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:4px">Brent-Dubai Spread (Hormuz Proxy)</div>
    \${kv('B-D Spread', spread!=null?'$'+fmt(spread,1)+'/bbl':'—', spCls)}
    \${kv('Signal', spLabel, spCls)}
    <div style="font-size:9px;color:var(--muted);margin-bottom:8px">&lt;$3 normal · $3-7 elevated · $7-10 HIGH · &gt;$10 EXTREME</div>
    <div style="font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:4px">ICP Aktual (Kepmen ESDM)</div>
    \${kv('ICP Sep 2026 (Kepmen ESDM)', '$112.81/bbl', 'red')}
    \${kv('ICP Oct 2026 (No.416.K/MG.03/MEM.M/2026)', '$117.24/bbl ← PEAK', 'red')}
    \${kv('ICP Nov 2026 (proyeksi ESDM Nov 11)', '$103.94–108.94/bbl', 'orange')}
    <div style="font-size:9px;color:var(--muted);margin-bottom:8px">ICP = formula Dated Brent ± alpha. Oct peak Dated Brent $124.77/bbl. Nov melandai: pemulihan produksi Gulf Mexico + diplomasi global. Deviasi vs Lapsem $83: Oct +41.3%, Sep +35.9%.</div>
    <div style="font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:4px">BPS Impor Migas — Jan–Sep 2026</div>
    \${kv('Total Jan–Sep 2026', '$32.57B (+37.35% YoY)', 'red')}
    \${kv('Sep 2026', '$3.27B (+23.94% YoY)', 'orange')}
    \${kv('Aug 2026', '$3.53B (+30.73% YoY)', 'orange')}
    \${kv('Q3 2026 (Jul–Sep)', '$10.57B', 'orange')}
    \${kv('H1 2026 (Jan–Jun) incl crude 73.4%', '$22.0B — crude $16.16B / produk $5.85B', 'red')}
    \${kv('Migas Deficit Jan–Sep', '$23.60B (BoP drain)', 'red')}
    \${kv('Full-Year Annualized (Jan–Sep×12/9)', '~$43.4B (+32% vs 2025 $32.77B)', 'red')}
    <div style="font-size:9px;color:var(--muted);margin-bottom:8px">⚠ Komposisi H1: crude 28→73% (terbalik dari 2025) — Indonesia beli crude mentah langsung (G2G Russia, Saudi). Q3 melandai seiring Brent relief. Migas BPS tidak termasuk batubara. Sumber: BPS Nov 2 2026.</div>
    <div style="font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:4px">Subsidi BBM+LPG Realisasi 2026</div>
    \${kv('APBN Pagu Lapsem (subsidi+kompensasi energi)', 'Rp500T (direvisi dari Rp338T UU)', 'yellow')}
    \${kv('Realisasi YTD Oktober 2026 (APBN KiTa Nov)', 'Rp415.8T (83.2% pagu)', 'orange')}
    <div style="font-size:9px;color:var(--muted);margin-bottom:8px">ICP Oct $117.24 (peak) → run rate melandai di Nov. YTD Oct 83.2% pagu — masih dalam batas tapi ICP Oct spike potensi dorong realisasi Nov melewati 95%+ pagu. Fiskal pilihan: hike BBM atau blow deficit. Sumber: APBN KiTa Nov 13-14 2026.</div>
    <div style="font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:4px">BBM Cost Recovery per Produk (Live)</div>
    \${(() => {
      // Live-computed cost recovery gaps using env BBM prices + Brent/USDIDR live
      // Pertalite: MOPS Petrol proxy = Brent × 0.92 × (USDIDR/159) + margin
      // Solar B50: 50% MOPS Gasoil + 50% FAME (CPO-based); FAME ≈ CPO × 1.2 / 800 × USDIDR
      const brentVal = brent ?? 98.5;
      const usdIdr = ind['usdidr_spot']?.value ?? 17_500;  // Lapsem fallback
      const cpoUsdMt = ind['cpo_price_myr']?.value ?? 1117; // USD/MT from monthly refresh

      // MOPS Gasoil proxy (Rp/L): Brent USD × 0.95 × USDIDR / 159 + distribusi Rp1200
      const mopsGasoilRpL = Math.round(brentVal * 0.95 * usdIdr / 159 + 1200);
      // FAME cost (Rp/L): CPO USD/MT × 1.25 (yield factor) × USDIDR / 875 + premium
      const fameRpL = Math.round(cpoUsdMt * 1.25 * usdIdr / 875 + 500);
      // Solar B50 CR = 50% MOPS Gasoil + 50% FAME + margin Rp800
      const solarB50CrRpL = Math.round(mopsGasoilRpL * 0.50 + fameRpL * 0.50 + 800);
      // Pertalite CR: MOPS Petrol (Brent×0.92) × USDIDR/159 + distribusi Rp1100
      const pertaliteCrRpL = Math.round(brentVal * 0.92 * usdIdr / 159 + 1100);

      const PERTALITE_PUMP = 10000, SOLAR_PUMP = 6800;
      const pertGap = pertaliteCrRpL - PERTALITE_PUMP;
      const solarGap = solarB50CrRpL - SOLAR_PUMP;
      const pertGapCls = pertGap > 6000 ? 'red' : pertGap > 4000 ? 'orange' : pertGap > 2000 ? 'yellow' : 'green';
      const solarGapCls = solarGap > 10000 ? 'red' : solarGap > 7000 ? 'orange' : solarGap > 4000 ? 'yellow' : 'green';

      const row = (label, pump, cr, gap, cls, note) =>
        \`<div style="border-bottom:1px solid var(--border);padding:4px 0;font-size:10px">
          <div style="display:flex;justify-content:space-between">
            <span style="color:var(--muted)">\${label}</span>
            <span class="\${cls}" style="font-weight:600">gap Rp\${gap.toLocaleString('id')}/L</span>
          </div>
          <div style="font-size:9px;color:var(--muted)">pump Rp\${pump.toLocaleString('id')} · CR est. Rp\${cr.toLocaleString('id')} · \${note}</div>
        </div>\`;

      return row('Pertalite (RON 90, bersubsidi)', PERTALITE_PUMP, pertaliteCrRpL, pertGap, pertGapCls, 'MOPS Petrol proxy')
           + row('Solar B50 (diesel bersubsidi)', SOLAR_PUMP, solarB50CrRpL, solarGap, solarGapCls, '50% MOPS Gasoil + 50% FAME (CPO $'+cpoUsdMt+'/MT) — gap 2× Pertalite')
           + \`<div style="font-size:9px;color:var(--muted);margin-top:4px;padding:3px 4px;background:rgba(248,81,73,.07);border-radius:2px;border-left:2px solid var(--red)">
              ⚠ B50 mandate Jul 2026: FAME dari CPO lebih mahal dari MOPS Gasoil → Solar CR otomatis naik ikut CPO. BPDPKS subsidi FAME pakai levy ekspor CPO (double hit BoP: divert ekspor + subsidi APBN). Pump Solar tidak naik tapi gap makin lebar.
            </div>\`;
    })()}
    <div style="font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:4px">Morris-Shin CV% (M6)</div>
    \${kv('CV% Dispersion', cvFinal!=null?fmt(cvFinal,1)+'%':'—', cvCls)}
    \${kv('Regime', cvLabel, cvCls)}
    <div style="font-size:9px;color:var(--muted)">High CV = low signal precision → coordination attack self-fulfilling. Sudden disclosure collapses CV → discontinuous CDS jump.</div>
  \`;
}

function renderMkt(t, snap) {
  if (!t || !t.marketExpression) return '—';
  const table = \`<table class="mkt-table">
    <thead><tr><th>Instrument</th><th>Direction</th><th>Carry/Mo</th><th>Liq</th></tr></thead>
    <tbody>\${t.marketExpression.map(m => \`<tr>
      <td style="font-weight:600">\${esc(m.instrument)}</td>
      <td style="color:var(--yellow)">\${esc(m.direction)}</td>
      <td style="color:var(--muted)">\${esc(m.carry)}</td>
      <td style="color:var(--muted)">\${esc(m.liq)}</td>
    </tr>
    <tr><td colspan="4" style="font-size:9px;color:var(--muted);padding-top:0;padding-bottom:6px">\${esc(m.rationale)}</td></tr>
    \`).join('')}</tbody>
  </table>\`;

  // P/E ASEAN — EM Peer Comparison + Capital Flight Signal
  const ind = snap?.indicators ?? {};
  const peId   = ind['ihsg_pe_ratio']?.value ?? null;
  const peEwm  = ind['asean_pe_ewm']?.value  ?? null;
  const peEws  = ind['asean_pe_ews']?.value  ?? null;
  const peThd  = ind['asean_pe_thd']?.value  ?? null;
  const peEphe = ind['asean_pe_ephe']?.value ?? null;

  // EM peers only (ex-SG): EWM, THD, EPHE
  const emVals = [peEwm, peThd, peEphe].filter(v => v !== null);
  const peEmMed = emVals.length > 0 ? [...emVals].sort((a,b)=>a-b)[Math.floor(emVals.length/2)] : null;
  const discVsTh = peId !== null && peThd !== null ? ((peThd - peId) / peThd * 100) : null;
  const posVsEm  = peId !== null && peEmMed !== null ? ((peId - peEmMed) / peEmMed * 100) : null;
  const sgGap    = peEws !== null && peEmMed !== null && peEmMed > 0 ? peEws / peEmMed : null;

  const discThCls = discVsTh === null ? '' : discVsTh > 35 ? 'red' : discVsTh > 20 ? 'orange' : discVsTh > 10 ? 'yellow' : 'green';
  const sgGapCls  = sgGap === null ? '' : sgGap > 2.2 ? 'red' : sgGap > 1.8 ? 'orange' : 'yellow';

  const emRows = [
    { label: '🇮🇩 IHSG (EIDO)', pe: peId,   subject: true  },
    { label: 'MY  EWM',         pe: peEwm,  subject: false },
    { label: 'TH  THD',         pe: peThd,  subject: false },
    { label: 'PH  EPHE',        pe: peEphe, subject: false },
  ];
  const maxEmPe = Math.max(...emRows.map(r => r.pe ?? 0), peEws ?? 0, 1);

  const renderBar = (pe, subject, isSg = false) => {
    const barW = pe !== null ? Math.round((pe / maxEmPe) * 100) : 0;
    const color = subject ? 'var(--red)' : isSg ? 'var(--yellow)' : 'rgba(63,185,80,.6)';
    const peStr = pe !== null ? pe.toFixed(1) + 'x' : '—';
    return \`<div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;font-size:10px">
      <div style="flex:1;background:rgba(48,54,61,.6);border-radius:2px;height:7px;overflow:hidden">
        <div style="width:\${barW}%;height:100%;background:\${color};border-radius:2px"></div>
      </div>
      <span style="width:32px;text-align:right;color:\${subject ? 'var(--red)' : isSg ? 'var(--yellow)' : 'var(--muted)'}">\${peStr}</span>
    </div>\`;
  };

  const hasData = emRows.some(r => r.pe !== null);
  const peSection = !hasData ? '' : \`
    <div style="margin-top:10px;border-top:1px solid var(--border);padding-top:8px">
      <div style="font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:6px">P/E ASEAN — EM Peers + Capital Flight Signal</div>

      \${emRows.map(r => \`
        <div style="display:flex;align-items:center;gap:0;margin-bottom:3px">
          <span style="width:82px;font-size:10px;color:\${r.subject ? 'var(--fg)' : 'var(--muted)'};\${r.subject ? 'font-weight:600' : ''}">\${r.label}</span>
          <div style="flex:1">\${renderBar(r.pe, r.subject)}</div>
        </div>
      \`).join('')}
      <div style="margin-top:5px;padding:4px 6px;background:rgba(48,54,61,.4);border-radius:3px;display:flex;gap:12px;font-size:10px">
        <span style="color:var(--muted)">vs Thailand</span>
        <span class="\${discThCls}" style="font-weight:700">\${discVsTh !== null ? discVsTh.toFixed(1)+'% discount' : '—'}</span>
        <span style="color:var(--muted);margin-left:4px">vs EM med</span>
        <span style="color:\${posVsEm !== null && posVsEm > 0 ? 'var(--green)' : 'var(--orange)'};font-weight:600">\${posVsEm !== null ? (posVsEm >= 0 ? '+' : '')+posVsEm.toFixed(1)+'%' : '—'}</span>
      </div>

      <div style="margin-top:8px;font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--yellow)">Capital Flight — SG Safe Haven</div>
      <div style="display:flex;align-items:center;gap:0;margin-top:4px">
        <span style="width:82px;font-size:10px;color:var(--yellow)">SG  EWS</span>
        <div style="flex:1">\${renderBar(peEws, false, true)}</div>
      </div>
      <div style="margin-top:4px;padding:4px 6px;background:rgba(210,153,34,.08);border:1px solid rgba(210,153,34,.2);border-radius:3px;display:flex;gap:12px;font-size:10px">
        <span style="color:var(--muted)">SG/EM Gap</span>
        <span class="\${sgGapCls}" style="font-weight:700">\${sgGap !== null ? sgGap.toFixed(2)+'×' : '—'}</span>
        <span style="color:var(--muted);font-size:9px">\${sgGap !== null && sgGap > 2.0 ? '⚠ capital rotating to SGX safety' : 'watch'}</span>
      </div>
      <div style="font-size:9px;color:var(--muted);margin-top:4px">
        SG = MSCI DM, excluded from valuation peers [Damodaran CRP 0%]. SG/EM gap ↑ = capital flight active [Calvo 1998]. vs Thailand = most actionable benchmark. M3 DCI += equity stress [Morris-Shin].
      </div>
    </div>
  \`;

  return table + peSection;
}

function renderEv(t) {
  if (!t) return '—';
  const p = t.crisisProbability; const ps = 20; const pb = Math.max(0, 100 - p - ps);
  const evColor = t.evEstimate > 0 ? 'var(--green)' : 'var(--red)';
  const be = (1.44 / (25 - 1.44) * 100).toFixed(1);
  return \`
    <div class="ev-grid">
      <div class="ev-cell">
        <div class="ev-cell-label">P(Crisis)</div>
        <div class="ev-cell-val \${p > 40 ? 'orange' : 'yellow'}">\${p}%</div>
      </div>
      <div class="ev-cell">
        <div class="ev-cell-label">P(Stress)</div>
        <div class="ev-cell-val yellow">\${ps}%</div>
      </div>
      <div class="ev-cell">
        <div class="ev-cell-label">P(Base)</div>
        <div class="ev-cell-val green">\${pb}%</div>
      </div>
      <div class="ev-cell">
        <div class="ev-cell-label">Carry/yr</div>
        <div class="ev-cell-val red">−1.44%</div>
      </div>
    </div>
    <div class="ev-total">
      <div class="ev-total-label">Expected Value</div>
      <div class="ev-total-val" style="color:\${evColor}">\${t.evEstimate > 0 ? '+' : ''}\${fmt(t.evEstimate,1)}%</div>
    </div>
    <div style="margin-top:8px;font-size:10px;color:var(--muted)">
      EV = \${pb}% × (−1.44%) + \${ps}% × (+8%) + \${p}% × (+25%)<br>
      Break-even P(crisis): \${be}% | \${p > +be ? '<span class=\\"green\\">ACTIONABLE</span>' : '<span class=\\"yellow\\">MARGINAL</span>'}
    </div>
  \`;
}

function renderAnalog(t) {
  if (!t || !t.analog) return '—';
  return \`<div class="analog-box">
    <div class="analog-name">\${esc(t.analog.name)}</div>
    <div class="analog-sim">\${esc(t.analog.similarity)}</div>
  </div>
  <div style="margin-top:8px;font-size:10px;color:var(--muted)">
    Similarity based on: political stress level, fiscal score, IDR deviation from APBN assumption.<br>
    Not a guarantee — analog informs transmission sequence, not magnitude.
  </div>\`;
}

function fmtAgo(iso) {
  if (!iso) return 'never';
  const d = new Date(iso);
  const secs = Math.floor((Date.now() - d.getTime()) / 1000);
  if (secs < 60) return secs + 's ago';
  if (secs < 3600) return Math.floor(secs/60) + 'm ago';
  if (secs < 86400) return Math.floor(secs/3600) + 'h ago';
  return Math.floor(secs/86400) + 'd ago';
}

function updateNewsTs(iso) {
  const el = document.getElementById('news-ts');
  if (!el) return;
  if (!iso) { el.textContent = 'News: never scanned — click Refresh News'; el.style.color = 'var(--red)'; return; }
  const d = new Date(iso);
  el.textContent = 'News: ' + fmtAgo(iso) + ' (' + d.toLocaleString('id-ID', { hour12: false }) + ')';
  const secs = (Date.now() - d.getTime()) / 1000;
  el.style.color = secs > 86400 ? 'var(--orange)' : secs > 21600 ? 'var(--yellow)' : 'var(--muted)';
}

async function refreshNews() {
  const btn = document.getElementById('news-refresh-btn');
  if (btn) { btn.disabled = true; btn.textContent = '↻ Scanning…'; }
  try {
    const res = await fetch('/api/refresh-news', { method: 'POST' });
    const j = await res.json();
    if (j.status === 'done') {
      updateNewsTs(j.updatedAt);
      await loadData();
    } else if (j.status === 'busy') {
      // wait + retry once
      await new Promise(r => setTimeout(r, 3000));
      await loadData();
    } else {
      alert('News refresh failed: ' + (j.error || j.status));
    }
  } catch (e) {
    alert('News refresh error: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↻ Refresh News'; }
  }
}

function renderNews(t) {
  const s = t?.newsSnapshot;
  if (!s || !s.updatedAt) return '<div style="color:var(--muted);font-size:11px">No news scanned yet. Click <b>↻ Refresh News</b> in header.</div>';
  const cats = [
    { key: 'political', label: 'Political', cls: 'red' },
    { key: 'fiscal',    label: 'Fiscal',    cls: 'orange' },
    { key: 'market',    label: 'Market',    cls: 'yellow' },
    { key: 'fx',        label: 'FX',        cls: 'orange' },
    { key: 'banking',   label: 'Banking',   cls: 'yellow' },
  ];
  const blocks = cats.map(c => {
    const items = (s[c.key] || []).slice(0, 3);
    if (!items.length) return \`<div class="research-item"><div class="research-cat \${c.cls}">\${c.label}</div><div style="color:var(--muted);font-size:10px">— no items —</div></div>\`;
    const rows = items.map(h => \`
      <div style="margin:4px 0">
        <a href="\${esc(h.url)}" target="_blank" class="research-link" style="font-size:10px;line-height:1.4;display:block">\${esc(h.headline)}</a>
        <div class="research-meta">\${esc(h.source)} · \${esc(h.date)}</div>
      </div>\`).join('');
    return \`<div class="research-item"><div class="research-cat \${c.cls}">\${c.label}</div>\${rows}</div>\`;
  }).join('');
  return \`<div style="font-size:10px;color:var(--muted);margin-bottom:6px">Scan: \${new Date(s.updatedAt).toLocaleString('id-ID',{hour12:false})} · injected into thesis narrative + transmission chain</div>\${blocks}\`;
}

function renderCtr(t) {
  if (!t || !t.contrarian) return '—';
  const qs = [
    { label:'Consensus believes', cls:'q1', a: t.contrarian.consensus },
    { label:'Why consensus is WRONG', cls:'q2', a: t.contrarian.whyWrong },
    { label:'Why market hasn\\'t priced this yet', cls:'q3', a: t.contrarian.whyNotPriced },
  ];
  return \`
    <blockquote class="burry-quote">
      "My edge was not that I was smarter — it was that I read the prospectus when no one else did."
      <cite>— Michael Burry, Scion Capital (2005)</cite>
    </blockquote>
    \${qs.map(q => \`<div class="ctr-block">
      <div class="ctr-q \${q.cls}">\${esc(q.label)}</div>
      <div class="ctr-a \${q.cls}">\${esc(q.a)}</div>
    </div>\`).join('')}
  \`;
}

function renderResearch() {
  const refs = [
    {
      cat: 'Primary Methodology',
      items: [
        { title: 'Michael Burry — Scion Capital Shareholder Letters', meta: '2001–2008. Source: "The Big Short" (Lewis, 2010). Methodology: read prospectus, compute structural default prob, find mis-priced CDS.', link: null },
        { title: 'Michael Lewis — The Big Short', meta: 'W.W. Norton, 2010. ISBN 978-0393072235. Narrative account of the 2005 Scion CDS trade.', link: null },
      ],
    },
    {
      cat: 'Exchange Rate & Currency Crisis',
      items: [
        { title: 'Dornbusch (1976) — Expectations and Exchange Rate Dynamics', meta: 'J. Political Economy 84(6), 1161–1176. Overshooting model — IDR post-shock reversion basis.', link: 'https://doi.org/10.1086/260580' },
        { title: 'Morris & Shin (1998) — Unique Equilibrium in Self-Fulfilling Currency Attacks', meta: 'AER 88(3), 587–597. 2nd-gen confidence gate model used in M3 FX Defense.', link: null },
        { title: 'Kaminsky, Lizondo & Reinhart (1998) — Leading Indicators of Currency Crises', meta: 'IMF Staff Papers 45(1), 1–48. KLR 21-indicator EWS — basis of klr-ews skill.', link: null },
      ],
    },
    {
      cat: 'Sovereign & Financial Crises',
      items: [
        { title: 'Reinhart & Rogoff (2009) — This Time Is Different', meta: 'Princeton UP. 8 centuries of financial folly. R-G debt dynamics (Ch.13-16), PPP (Ch.4-5), UIP carry (Ch.3) — core of R&R framework page.', link: null },
        { title: 'Kindleberger & Aliber (2011) — Manias, Panics, and Crashes', meta: 'Palgrave Macmillan, 6th ed. Minsky 5-stage cycle: displacement→boom→euphoria→distress→revulsion.', link: null },
        { title: 'Corsetti, Pesenti & Roubini (1999) — Paper Tigers? Asian Crisis Model', meta: 'European Economic Review 43(7), 1211–1236. Fundamental + self-fulfilling hybrid — basis of 1997 analog.', link: null },
      ],
    },
    {
      cat: 'Indonesia-Specific',
      items: [
        { title: 'Radelet & Sachs (1998) — The East Asian Financial Crisis', meta: 'NBER WP 6680. Sudden stop mechanism, capital flow reversal — informs M5 Foreign Flow thresholds.', link: null },
      ],
    },
  ];
  return refs.map(section => \`
    <div style="margin-bottom:10px">
      <div style="font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:4px;padding-bottom:3px;border-bottom:1px solid var(--border)">\${esc(section.cat)}</div>
      \${section.items.map(r => \`
        <div class="research-item">
          <div class="research-title">\${r.link ? \`<a href="\${r.link}" target="_blank" rel="noopener" class="research-link">\${esc(r.title)} ↗</a>\` : esc(r.title)}</div>
          <div class="research-meta">\${esc(r.meta)}</div>
        </div>
      \`).join('')}
    </div>
  \`).join('');
}

function renderArchive(theses) {
  if (!theses || !theses.length) {
    return '<span style="color:var(--muted);font-size:11px">No archived theses yet. Arm a thesis to begin tracking.</span>';
  }
  return \`<table class="arch-table">
    <thead><tr><th>Date</th><th>Divergence</th><th>P%</th><th>EV</th><th>Status</th></tr></thead>
    <tbody>\${theses.map(t => {
      const sc = t.status === 'armed' ? 'yellow' : t.status === 'triggered' || t.status === 'confirmed' ? 'orange' : t.status === 'killed' ? '' : 'muted';
      return \`<tr>
        <td>\${t.thesisDate}</td>
        <td style="font-size:9px;max-width:80px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">\${esc(t.primaryDivergence.replace(/_/g,' '))}</td>
        <td>\${t.crisisProbability ?? '—'}%</td>
        <td class="\${t.evEstimate > 0 ? 'green' : 'red'}">\${t.evEstimate != null ? (t.evEstimate > 0 ? '+' : '') + t.evEstimate.toFixed(1)+'%' : '—'}</td>
        <td><span class="tag \${sc}">\${t.status}</span></td>
      </tr>\`;
    }).join('')}</tbody>
  </table>\`;
}

function renderConvActions(armed) {
  const today = new Date().toISOString().slice(0,10);
  const hasArmed = armed && (armed.status === 'armed' || armed.status === 'triggered');
  return (!hasArmed
    ? \`<button class="action-btn arm" onclick="armThesis()">⚡ ARM (\${today})</button>\`
    : \`<button class="action-btn arm" onclick="armThesis()">🔄 Re-ARM</button>
       <button class="action-btn kill" onclick="killThesis(\${armed.id})">❌ KILL</button>\`
  );
}

function setMsg(txt) { const el = document.getElementById('action-msg-bar'); if (el) el.textContent = txt; }

async function armThesis() {
  setMsg('Arming…');
  try {
    const r = await fetch('/api/thesis/arm', { method:'POST' }).then(x => x.json());
    setMsg(r.ok ? 'Armed ✓ ID: ' + r.id : 'Error: ' + (r.error ?? 'unknown'));
    if (r.ok) await loadData();
  } catch (e) { setMsg('Error: ' + e.message); }
}

async function killThesis(id) {
  if (!confirm('Kill this thesis? Records kill switch fired.')) return;
  setMsg('Killing…');
  try {
    const r = await fetch('/api/thesis/kill/' + id, { method:'POST' }).then(x => x.json());
    setMsg(r.ok ? 'Killed ✓' : 'Error: ' + (r.error ?? 'unknown'));
    if (r.ok) await loadData();
  } catch (e) { setMsg('Error: ' + e.message); }
}

function renderVelocity(vdata) {
  if (!vdata || (!vdata.cds?.length && !vdata.sbn?.length && !vdata.usdidr?.length)) {
    return '<span style="color:var(--muted);font-size:11px">Insufficient data — run morning-check first</span>';
  }

  function slope(pts, days) {
    const cutoff = Date.now() - days * 86400000;
    const f = (pts || []).filter(p => new Date(p.date).getTime() >= cutoff);
    if (f.length < 2) return null;
    const n = f.length;
    const ys = f.map(p => +p.value);
    const xs = f.map((p, i) => {
      const d0 = new Date(f[0].date).getTime();
      return (new Date(p.date).getTime() - d0) / 86400000;
    });
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    const num = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
    const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
    return den === 0 ? null : num / den;
  }

  function etaStr(current, target, slopePerDay) {
    if (slopePerDay === null || slopePerDay === 0) return '—';
    const rem = target - current;
    if ((rem > 0 && slopePerDay <= 0) || (rem < 0 && slopePerDay >= 0)) return 'div';
    const d = rem / slopePerDay;
    if (d < 0) return '—';
    if (d < 7) return '<1wk';
    if (d < 30) return Math.round(d / 7) + 'wk';
    if (d < 365) return Math.round(d / 30) + 'mo';
    return (d / 365).toFixed(1) + 'yr';
  }

  function etaCls(current, target, slopePerDay) {
    if (!slopePerDay) return 'muted';
    const rem = target - current;
    if ((rem > 0 && slopePerDay <= 0) || (rem < 0 && slopePerDay >= 0)) return 'muted';
    const d = rem / slopePerDay;
    return d < 90 ? 'red' : d < 180 ? 'orange' : d < 365 ? 'yellow' : 'muted';
  }

  const t = vdata.targets;
  const rows = [
    {
      label: 'CDS 5Y', pts: vdata.cds, target: t?.cds,
      fmt: v => v != null ? (+v).toFixed(1) : '—', unit: 'bps',
      velFmt: v => v === null ? '—' : (v >= 0 ? '+' : '') + (v * 7).toFixed(2) + '/wk',
      tgtFmt: v => v + 'bps',
    },
    {
      label: 'SBN 10Y', pts: vdata.sbn, target: t?.sbn,
      fmt: v => v != null ? (+v).toFixed(3) : '—', unit: '%',
      velFmt: v => v === null ? '—' : (v >= 0 ? '+' : '') + (v * 7 * 100).toFixed(1) + 'bp/wk',
      tgtFmt: v => v + '%',
    },
    {
      label: 'USDIDR', pts: vdata.usdidr, target: t?.usdidr,
      fmt: v => v != null ? Math.round(+v).toLocaleString('id-ID') : '—', unit: '',
      velFmt: v => v === null ? '—' : (v >= 0 ? '+' : '') + Math.round(v * 7).toLocaleString('id-ID') + '/wk',
      tgtFmt: v => Math.round(v).toLocaleString('id-ID'),
    },
  ];

  const rowsHtml = rows.map(r => {
    const pts = r.pts || [];
    const latest = pts.length ? +pts[pts.length - 1].value : null;
    const s7 = slope(pts, 7);
    const s30 = slope(pts, 30);
    const tgt = r.target;
    const eta7 = tgt != null && latest != null ? etaStr(latest, tgt, s7) : '—';
    const eta30 = tgt != null && latest != null ? etaStr(latest, tgt, s30) : '—';
    const ec7 = tgt != null && latest != null ? etaCls(latest, tgt, s7) : 'muted';
    const ec30 = tgt != null && latest != null ? etaCls(latest, tgt, s30) : 'muted';
    const vc7 = s7 !== null && tgt != null && latest != null && ((tgt > latest && s7 > 0) || (tgt < latest && s7 < 0)) ? 'orange' : 'muted';
    const tgtStr = tgt != null ? r.tgtFmt(tgt) : '—';
    return \`<tr>
      <td style="font-size:10px;padding:3px 4px;white-space:nowrap">\${esc(r.label)}</td>
      <td style="font-size:10px;padding:3px 4px;text-align:right">\${r.fmt(latest)}\${r.unit ? '<span style="font-size:8px;color:var(--muted)"> '+r.unit+'</span>' : ''}</td>
      <td style="font-size:9px;padding:3px 4px;text-align:right;color:var(--muted);\${r.unit ? '' : ''}">\${esc(tgtStr)}</td>
      <td style="font-size:9px;padding:3px 4px;text-align:right;color:var(--\${vc7})">\${r.velFmt(s7)}</td>
      <td style="font-size:9px;padding:3px 4px;text-align:right;color:var(--muted)">\${r.velFmt(s30)}</td>
      <td style="font-size:10px;padding:3px 4px;text-align:right;font-weight:600;color:var(--\${ec7})">\${eta7}</td>
      <td style="font-size:10px;padding:3px 4px;text-align:right;color:var(--\${ec30})">\${eta30}</td>
    </tr>\`;
  }).join('');

  const thesisLabel = t ? \`#\${t.thesisId} · \${t.thesisDate}\` : 'No active thesis';
  return \`
    <div style="font-size:9px;color:var(--muted);margin-bottom:5px">\${esc(thesisLabel)} — linear slope, 35d window</div>
    <table style="width:100%;border-collapse:collapse">
      <thead>
        <tr style="border-bottom:1px solid var(--border)">
          <th style="font-size:8px;color:var(--muted);font-weight:400;padding:2px 4px;text-align:left"></th>
          <th style="font-size:8px;color:var(--muted);font-weight:400;padding:2px 4px;text-align:right">Now</th>
          <th style="font-size:8px;color:var(--muted);font-weight:400;padding:2px 4px;text-align:right">Target</th>
          <th style="font-size:8px;color:var(--muted);font-weight:400;padding:2px 4px;text-align:right">7d</th>
          <th style="font-size:8px;color:var(--muted);font-weight:400;padding:2px 4px;text-align:right">30d</th>
          <th style="font-size:8px;color:var(--muted);font-weight:400;padding:2px 4px;text-align:right">ETA@7d</th>
          <th style="font-size:8px;color:var(--muted);font-weight:400;padding:2px 4px;text-align:right">ETA@30d</th>
        </tr>
      </thead>
      <tbody>\${rowsHtml}</tbody>
    </table>
    <div style="margin-top:4px;font-size:8px;color:var(--muted)">ETA: 🔴 &lt;90d · 🟠 &lt;180d · 🟡 &lt;1yr · ⚪ longer. "div" = diverging from target.</div>
  \`;
}

function renderIdxFlowBs(flow) {
  if (!flow || !flow.history || !flow.history.length) return '<div style="color:var(--muted);font-size:11px">Data tidak tersedia — jalankan idx-closing-check.ts</div>';
  const latest = flow.history[0];
  const closes = flow.closes || [];
  const ihsgClose = closes[0] ?? null;
  const ihsgPrev = closes[1] ?? null;
  const ihsgPct = ihsgClose && ihsgPrev && ihsgPrev.value ? ((ihsgClose.value - ihsgPrev.value) / ihsgPrev.value * 100) : null;
  const flowCls = latest.value >= 0 ? 'green' : 'red';
  const flowSign = latest.value >= 0 ? '+' : '';
  const ihsgCls = ihsgPct === null ? 'muted' : ihsgPct >= 0 ? 'green' : 'red';
  const prevMedia2 = flow.prevMedia; const prevVal2 = prevMedia2?.value ?? null;
  const prevCls2 = prevVal2 === null ? 'muted' : prevVal2 >= 0 ? 'green' : 'red';
  return \`<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
    <div style="background:var(--bg);border-radius:4px;padding:6px">
      <div style="font-size:8px;color:var(--muted)">IDX Net (\${latest.date})</div>
      <div class="\${flowCls}" style="font-size:16px;font-weight:700">\${flowSign}\${latest.value.toFixed(1)} T</div>
      <div style="font-size:8px;color:var(--muted)">\${latest.source.replace('idx_direct_curl_cffi_','')}</div>
    </div>
    <div style="background:var(--bg);border-radius:4px;padding:6px">
      <div style="font-size:8px;color:var(--muted)">IHSG Close</div>
      <div class="\${ihsgCls}" style="font-size:16px;font-weight:700">\${ihsgClose ? ihsgClose.value.toLocaleString('id-ID') : '—'}</div>
      <div style="font-size:8px;color:var(--muted)">\${ihsgPct !== null ? (ihsgPct >= 0 ? '+' : '')+ihsgPct.toFixed(2)+'%' : ''}</div>
    </div>
  </div>
  <div style="margin-top:6px;font-size:9px;color:var(--muted)">Media prev: <span class="\${prevCls2}">\${prevVal2 !== null ? (prevVal2 >= 0 ? '+' : '')+prevVal2.toFixed(1)+' T' : '—'}</span> (\${prevMedia2?.date ?? '—'}) · Regular board ~40-60% headline</div>\`;
}

async function loadInstPositioning() {
  const el = document.getElementById('panel-inst-pos');
  if (!el) return;
  try {
    const [summ, kvd] = await Promise.all([
      fetch('/api/ownership/institutions').then(r => r.json()),
      fetch('/api/ownership/known-vs-dark').then(r => r.json()),
    ]);
    const latest = kvd[kvd.length - 1];
    const prev = kvd[kvd.length - 2];
    const darkChange = prev != null ? (latest.dark_ratio - prev.dark_ratio).toFixed(1) : null;
    const darkCls = latest.dark_ratio > 95 ? 'red' : latest.dark_ratio > 90 ? 'orange' : 'green';

    const trendIcon = d => d == null ? '' : d > 0.05 ? '▲' : d < -0.05 ? '▼' : '→';
    const trendCls = d => d == null ? 'muted' : d > 0.05 ? 'green' : d < -0.05 ? 'red' : 'muted';

    const swf = summ.filter(r => r.tier === 'SWF');
    const am = summ.filter(r => r.tier === 'AM' && r.total_pct >= 1.0).slice(0, 5);

    const rowHtml = rows => rows.map(r => \`<div style="display:flex;justify-content:space-between;padding:2px 0">
      <span style="font-size:11px">\${esc(r.label)}</span>
      <span style="font-size:11px"><b>\${r.total_pct.toFixed(1)}%</b> (×\${r.emiten_count})
        <span class="\${trendCls(r.delta_pct)}" style="margin-left:3px">\${trendIcon(r.delta_pct)}\${r.delta_pct != null ? (r.delta_pct > 0 ? '+' : '') + r.delta_pct.toFixed(2) + '%' : ''}</span>
      </span>
    </div>\`).join('');

    el.innerHTML = \`
      <div style="margin-bottom:8px">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">SWF</div>
        \${swf.length ? rowHtml(swf) : '<span style="color:var(--muted);font-size:11px">None at &gt;1%</span>'}
      </div>
      <div style="margin-bottom:8px">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Active Managers</div>
        \${am.length ? rowHtml(am) : '<span style="color:var(--muted);font-size:11px">None at &gt;1%</span>'}
      </div>
      <div style="border-top:1px solid var(--border);padding-top:7px">
        <div style="font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em">Dark Foreign</div>
        <div style="display:flex;align-items:baseline;gap:8px;margin-top:3px">
          <span class="\${darkCls}" style="font-size:18px;font-weight:700">\${latest.dark_ratio.toFixed(1)}%</span>
          <span style="font-size:10px;color:var(--muted)">anonymous \${darkChange != null ? '(MoM '+(+darkChange > 0 ? '+' : '')+darkChange+'pp)' : ''}</span>
        </div>
        <div style="font-size:10px;color:var(--muted);margin-top:3px">of \${latest.total_foreign_pct.toFixed(0)}% total foreign holdings untraceable · <a href="/ownership?tab=institutions#kvd" style="color:var(--accent);text-decoration:none">drill-down →</a></div>
      </div>\`;
  } catch {
    if (el) el.innerHTML = \`<span style="color:var(--muted);font-size:11px">KSEI data unavailable</span>\`;
  }
}

async function loadData() {
  try {
    const [thesis, archive, snap, flow, velData] = await Promise.all([
      fetch('/api/thesis/compute').then(x => x.json()),
      fetch('/api/thesis/all').then(x => x.json()),
      fetch('/api/snapshot').then(x => x.json()),
      fetch('/api/idx-flow').then(x => x.json()).catch(() => null),
      fetch('/api/velocity').then(x => x.json()).catch(() => null),
    ]);
    currentThesis = thesis;
    activeArmed = archive.find(t => t.status === 'armed' || t.status === 'triggered') ?? null;

    // Conviction bar
    const convEl = document.getElementById('conv-num');
    const convVal = thesis.conviction ?? 0;
    const convCls = convVal >= 70 ? 'var(--red)' : convVal >= 50 ? 'var(--orange)' : convVal >= 35 ? 'var(--yellow)' : 'var(--green)';
    convEl.textContent = convVal;
    convEl.style.color = convCls;

    // Thesis statement
    document.getElementById('thesis-stmt').textContent = thesis.thesisStatement ?? '—';

    // Status badge
    const badge = document.getElementById('thesis-badge');
    const trigFired = thesis.triggerFired;
    const hasArmed = activeArmed && (activeArmed.status === 'armed' || activeArmed.status === 'triggered');
    if (hasArmed && trigFired) {
      badge.className = 'thesis-status triggered'; badge.textContent = '🔴 TRIGGERED';
    } else if (hasArmed) {
      badge.className = 'thesis-status armed'; badge.textContent = '🟡 ARMED';
    } else {
      badge.className = 'thesis-status none'; badge.textContent = 'Not Armed';
    }

    // Panels
    document.getElementById('panel-divs').innerHTML = renderDivs(thesis);
    document.getElementById('panel-trigger').innerHTML = renderTrigger(thesis);
    document.getElementById('panel-chain').innerHTML = renderChain(thesis);
    document.getElementById('panel-gt').innerHTML = renderGameTheory(thesis, snap, activeArmed);
    document.getElementById('panel-timeline').innerHTML = renderTimeline(thesis, activeArmed);
    document.getElementById('panel-kill').innerHTML = renderKill(thesis, activeArmed, snap);
    document.getElementById('panel-velocity').innerHTML = renderVelocity(velData);
    document.getElementById('panel-idx-flow').innerHTML = renderIdxFlowBs(flow);
    document.getElementById('panel-haye').innerHTML = renderHaye(snap);
    document.getElementById('panel-mkt').innerHTML = renderMkt(thesis, snap);
    document.getElementById('panel-ev').innerHTML = renderEv(thesis);
    document.getElementById('panel-analog').innerHTML = renderAnalog(thesis);
    document.getElementById('panel-ctr').innerHTML = renderCtr(thesis);
    loadInstPositioning();
    document.getElementById('panel-archive').innerHTML = renderArchive(archive);
    document.getElementById('panel-research').innerHTML = renderResearch();
    document.getElementById('panel-news').innerHTML = renderNews(thesis);
    document.getElementById('conv-actions').innerHTML = renderConvActions(activeArmed);

    document.getElementById('ts').textContent = 'Updated ' + new Date().toLocaleTimeString('id-ID');
    updateNewsTs(thesis?.newsSnapshot?.updatedAt);
  } catch (e) {
    document.getElementById('action-msg-bar').textContent = 'Load error: ' + e.message;
  }
}

loadData();
setInterval(loadData, 120_000);
</script>
</body>
</html>`;

// ── DALANG Dashboard HTML ─────────────────────────────────────────────────────

const PV_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Signal Desk — P-Actor Intelligence Monitor</title>
<style>
  :root { --bg:#0d1117; --surface:#161b22; --border:#30363d; --text:#e6edf3; --muted:#8b949e;
    --accent:#58a6ff; --red:#f85149; --orange:#d29922; --yellow:#e3b341; --green:#3fb950; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--text); font-family: ui-monospace,monospace; font-size: 12px; }
  header { display: flex; align-items: center; gap: 10px; padding: 10px 16px;
    background: var(--surface); border-bottom: 1px solid var(--border); flex-wrap: wrap; }
  header h1 { font-size: 14px; font-weight: 600; flex: 1; }
  .nav { color: var(--muted); text-decoration: none; font-size: 11px; padding: 3px 8px;
    border: 1px solid var(--border); border-radius: 4px; }
  .nav:hover, .nav.active { color: var(--accent); border-color: var(--accent); }
  /* Tab nav */
  .tab-nav { display: flex; gap: 2px; padding: 10px 16px 0; overflow-x: auto;
    background: var(--surface); border-bottom: 1px solid var(--border); }
  .tab-btn { background: none; border: none; border-bottom: 2px solid transparent;
    color: var(--muted); font-family: inherit; font-size: 11px; padding: 6px 14px;
    cursor: pointer; white-space: nowrap; }
  .tab-btn:hover { color: var(--text); }
  .tab-btn.active { color: var(--accent); border-bottom-color: var(--accent); }
  .tab-panel { display: none; padding: 16px; flex-direction: column; gap: 16px; }
  .tab-panel.active { display: flex; }
  /* Cards */
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 12px; }
  .card-title { font-size: 10px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted);
    margin-bottom: 10px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
  /* Convergence banner */
  .cv-banner { padding: 10px 14px; border-radius: 6px; font-size: 13px; font-weight: 600;
    display: flex; align-items: center; gap: 12px; }
  .cv-low      { background: #1a2d1a; border: 1px solid var(--green);  color: var(--green); }
  .cv-moderate { background: #2d2a0a; border: 1px solid var(--yellow); color: var(--yellow); }
  .cv-elevated { background: #2d1e0a; border: 1px solid var(--orange); color: var(--orange); }
  .cv-critical { background: #2d0f0f; border: 1px solid var(--red);    color: var(--red); }
  /* Tables */
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; color: var(--muted); font-size: 10px; text-transform: uppercase;
    letter-spacing: .05em; padding: 4px 8px; border-bottom: 1px solid var(--border); }
  td { padding: 5px 8px; border-bottom: 1px solid #21262d; vertical-align: top; }
  tr:last-child td { border-bottom: none; }
  .tag { display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 600; }
  .tag-red  { background: #2d0f0f; color: var(--red); }
  .tag-org  { background: #2d1e0a; color: var(--orange); }
  .tag-yel  { background: #2d2a0a; color: var(--yellow); }
  .tag-grn  { background: #1a2d1a; color: var(--green); }
  .tag-blue { background: #0d2037; color: var(--accent); }
  .tag-high { background: #2d0f0f; color: var(--red); }
  .tag-med  { background: #2d2a0a; color: var(--yellow); }
  .p-badge { display: inline-block; padding: 1px 5px; border-radius: 3px; font-size: 10px;
    background: #1f2937; color: var(--accent); border: 1px solid #2d3f55; cursor: pointer; }
  .p-badge:hover { background: #2d3f55; }
  .score-adj { color: var(--orange); font-weight: 600; }
  .score-adj.zero { color: var(--muted); }
  .flag-line { padding: 5px 0; border-bottom: 1px solid #21262d; font-size: 11px; color: var(--text); }
  .flag-src { color: var(--accent); font-weight: 600; margin-right: 6px; }
  #status { color: var(--muted); font-size: 11px; }
  /* Accordion */
  .det-row td { padding: 0; border-bottom: none; }
  .det-panel { display: none; background: rgba(88,166,255,.04); border-top: 1px solid var(--border);
    padding: 10px 16px; font-size: 11px; }
  .det-panel.open { display: block; }
  .det-panel table { font-size: 11px; }
  .det-panel th { font-size: 10px; }
  .det-row-sep { border-bottom: 1px solid var(--border) !important; }
  .det-metric { display: inline-block; margin-right: 14px; white-space: nowrap; }
  .det-metric .lbl { color: var(--muted); margin-right: 4px; }
  .det-link { color: var(--accent); text-decoration: none; font-size: 10px;
    border: 1px solid #2d3f55; border-radius: 3px; padding: 1px 7px; margin-right: 6px; }
  .det-link:hover { background: #1f2937; }
  .pill-met  { background: #1a2d1a; color: var(--green); border-radius: 3px; padding: 1px 6px; font-size:10px; }
  .pill-part { background: #2d2a0a; color: var(--yellow); border-radius: 3px; padding: 1px 6px; font-size:10px; }
  .pill-pend { background: #21262d; color: var(--muted); border-radius: 3px; padding: 1px 6px; font-size:10px; }
  /* Countdown chips (Feature D) */
  .cd-grid { display: flex; flex-wrap: wrap; gap: 10px; }
  .cd-chip { border-radius: 6px; padding: 10px 14px; min-width: 160px; border: 1px solid var(--border); }
  .cd-urgent { border-color: var(--red);    background: #2d0f0f; animation: cd-pulse 1.4s ease-in-out infinite; }
  .cd-soon   { border-color: var(--orange); background: #2d1e0a; }
  .cd-watch  { border-color: var(--yellow); background: #2d2a0a; }
  .cd-ok     { border-color: var(--border); background: var(--surface); }
  @keyframes cd-pulse { 0%,100% { opacity:1; } 50% { opacity:.6; } }
  .cd-days  { font-size: 22px; font-weight: 700; line-height: 1; }
  .cd-label { font-size: 11px; color: var(--muted); margin-top: 4px; }
  /* Sparklines (Feature B) */
  .spark-row { display: grid; grid-template-columns: 90px 1fr 54px 32px; align-items: center;
    gap: 8px; padding: 5px 0; border-bottom: 1px solid #21262d; }
  .spark-row:last-child { border-bottom: none; }
  .spark-lbl { font-size: 10px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .spark-val { font-size: 11px; font-weight: 600; text-align: right; }
  .spark-trend { font-size: 10px; text-align: right; }
  /* Credibility bars (Feature C) */
  .cred-row { display: flex; align-items: center; gap: 10px; padding: 7px 0; border-bottom: 1px solid #21262d; }
  .cred-row:last-child { border-bottom: none; }
  .cred-name { width: 160px; font-size: 11px; }
  .cred-bar-wrap { flex: 1; background: #21262d; border-radius: 3px; height: 8px; overflow: hidden; }
  .cred-bar { height: 100%; border-radius: 3px; }
  .cred-pct { width: 38px; text-align: right; font-weight: 600; font-size: 11px; }
  .cred-n   { width: 48px; text-align: right; color: var(--muted); font-size: 10px; }
  /* Heatmap (Feature E) */
  .hm-wrap { overflow-x: auto; }
  .hm-table { border-collapse: separate; border-spacing: 3px; }
  .hm-table th { font-size: 9px; padding: 2px 4px; }
  .hm-cell { width: 36px; height: 24px; border-radius: 3px; text-align: center;
    font-size: 10px; vertical-align: middle; cursor: default; }
  .hm-0 { background: #21262d; color: var(--muted); }
  .hm-1 { background: #1a3020; color: var(--green); }
  .hm-2 { background: #2d2a0a; color: var(--yellow); }
  .hm-3 { background: #2d1e0a; color: var(--orange); }
  .hm-4 { background: #2d0f0f; color: var(--red); }
  /* War room (Feature A) */
  .war-controls { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .war-select { background: var(--surface); color: var(--text); border: 1px solid var(--border);
    border-radius: 4px; padding: 4px 8px; font-family: inherit; font-size: 11px; }
  .wr-armed     { color: var(--accent); }
  .wr-triggered { color: var(--orange); }
  .wr-closed    { color: var(--muted); }
  .wr-killed    { color: var(--red); text-decoration: line-through; }
</style>
</head>
<body>
<header>
  <h1>📡 Signal Desk — P-Actor Intelligence Monitor</h1>
  <span id="status">Loading...</span>
  <a href="/" class="nav">Dashboard</a>
  <a href="/rr" class="nav">R&amp;R / G-G</a>
  <a href="/bs" class="nav">Big Short</a>
  <a href="/pv" class="nav active">Signal Desk</a>
  <a href="/ownership" class="nav">Shareholder Intel</a>
</header>

<div class="tab-nav">
  <button class="tab-btn active" id="tbtn-overview"  onclick="switchTab('overview',this)">Overview</button>
  <button class="tab-btn"        id="tbtn-countdown" onclick="switchTab('countdown',this)">Countdown</button>
  <button class="tab-btn"        id="tbtn-heatmap"   onclick="switchTab('heatmap',this)">Heatmap</button>
  <button class="tab-btn"        id="tbtn-history"   onclick="switchTab('history',this)">Score History</button>
  <button class="tab-btn"        id="tbtn-cred"      onclick="switchTab('cred',this)">Credibility</button>
  <button class="tab-btn"        id="tbtn-war"       onclick="switchTab('war',this)">War Room</button>
  <button class="tab-btn"        id="tbtn-market"    onclick="switchTab('market',this)">Ownership</button>
</div>

<!-- Tab: Overview -->
<div class="tab-panel active" id="tab-overview">
  <div id="ov-content" style="color:var(--muted);padding:40px;text-align:center">Loading...</div>
</div>

<!-- Tab: Countdown (D) -->
<div class="tab-panel" id="tab-countdown">
  <div class="card">
    <div class="card-title">Focal Point Countdown — Morris-Shin Calendar Chips (90d)</div>
    <div id="cd-chips" style="color:var(--muted)">Waiting for data...</div>
  </div>
</div>

<!-- Tab: Heatmap (E) -->
<div class="tab-panel" id="tab-heatmap">
  <div class="card">
    <div class="card-title">Cross-P Convergence Heatmap — P-modules × active months</div>
    <div id="hm-container" style="color:var(--muted)">Waiting for data...</div>
  </div>
</div>

<!-- Tab: Score History (B) -->
<div class="tab-panel" id="tab-history">
  <div class="card">
    <div class="card-title">Module Score History — last 84 days (sparklines)</div>
    <div id="hist-container" style="color:var(--muted)">Loading...</div>
  </div>
</div>

<!-- Tab: Credibility (C) -->
<div class="tab-panel" id="tab-cred">
  <div class="card">
    <div class="card-title">Policy Credibility — Bayesian Prior (730-day lookback)</div>
    <div id="cred-container" style="color:var(--muted)">Loading...</div>
  </div>
  <div class="card">
    <div class="card-title">Interpretation</div>
    <div style="font-size:11px;line-height:1.7;color:var(--muted)">
      Prior computed from <code>announcement_outcomes</code> DB (27 records 2020–2026) via Laplace smoothing (k=1).
      Threshold: &gt;60% = high · 40–60% = moderate · &lt;40% = low.
      BI Rate: prior from 4 guided-then-acted (730d lookback, all confirmed).
      Kemenkeu fiscal: lower prior — recurring gap between deficit projection vs realization.
      ESDM BBM: high prior — Kepmen ESDM implementation consistent once price is set.
    </div>
  </div>
</div>

<!-- Tab: War Room (A) -->
<div class="tab-panel" id="tab-war">
  <div class="card">
    <div class="card-title">Scenario War Room — Historical Analog Library</div>
    <div class="war-controls" style="margin-bottom:12px">
      <span style="color:var(--muted);font-size:11px">Filter P-actor:</span>
      <select id="war-p" class="war-select" onchange="filterWar()">
        <option value="">All</option>
        <option value="P1">P1 — Govt Structure (M12)</option>
        <option value="P2">P2 — Rating Agencies (M2)</option>
        <option value="P3">P3 — OPEC+ Commodity (M4)</option>
        <option value="P4">P4 — IMF Article IV (M2+M10)</option>
        <option value="P5">P5 — Index Events (M5)</option>
        <option value="P6">P6 — Major Events (M12)</option>
        <option value="P7">P7 — BUMN/Danantara (M5+M6)</option>
      </select>
      <span style="color:var(--muted);font-size:11px">Status:</span>
      <select id="war-s" class="war-select" onchange="filterWar()">
        <option value="">All</option>
        <option value="armed">Armed</option>
        <option value="triggered">Triggered</option>
        <option value="closed">Closed</option>
        <option value="killed">Killed</option>
      </select>
      <span id="war-count" style="color:var(--muted);font-size:10px"></span>
    </div>
    <div id="war-container" style="color:var(--muted)">Loading...</div>
  </div>
</div>

<!-- Tab: Ownership (F) -->
<div class="tab-panel" id="tab-market">
  <div id="mkt-coord" class="card">
    <div class="card-title">Coordination Score — P5/P7 Signal Bridge</div>
    <div id="mkt-coord-body" style="color:var(--muted)">Loading...</div>
  </div>
  <div class="card">
    <div class="card-title">State–Foreign Divergence — Benabou-Tirole / Acemoglu-Robinson</div>
    <div id="mkt-divg-body" style="color:var(--muted)">Loading...</div>
  </div>
</div>

<script>
var _ctx = null;
var _allTheses = [];

// ── Tab switch ────────────────────────────────────────────────────────────────
function switchTab(name, btn) {
  document.querySelectorAll('.tab-panel').forEach(function(p) { p.classList.remove('active'); });
  document.querySelectorAll('.tab-btn').forEach(function(b) { b.classList.remove('active'); });
  document.getElementById('tab-' + name).classList.add('active');
  if (btn) btn.classList.add('active');
  if (name === 'countdown' && _ctx) renderCountdown(_ctx);
  if (name === 'heatmap'   && _ctx) renderHeatmap(_ctx);
  if (name === 'history')  loadHistory();
  if (name === 'cred')     loadCred();
  if (name === 'war')      loadWar();
  if (name === 'market')   loadMarket();
}

// ── Helpers ───────────────────────────────────────────────────────────────────
var CVG_CLASS = { low:'cv-low', moderate:'cv-moderate', elevated:'cv-elevated', critical:'cv-critical' };
var SIG_CLASS = { high:'tag-high', medium:'tag-med' };

function adjColor(adj) { return adj > 0 ? 'score-adj' : 'score-adj zero'; }
function toggleDet(pm) { var el = document.getElementById('det-' + pm); if (el) el.classList.toggle('open'); }
function condPill(v) {
  if (v === 'met')     return '<span class="pill-met">met</span>';
  if (v === 'partial') return '<span class="pill-part">partial</span>';
  return '<span class="pill-pend">pending</span>';
}

function scoreColor(s) {
  if (s >= 75) return 'var(--red)';
  if (s >= 55) return 'var(--orange)';
  if (s >= 35) return 'var(--yellow)';
  return 'var(--green)';
}

// ── renderDet (P1–P7 accordion detail — Feature: Overview) ───────────────────
function renderDet(a) {
  var d = a.detail;
  if (!d) return '<span style="color:var(--muted)">No detail available.</span>';
  var pm = a.pModule;

  if (pm === 'P1') {
    var vpDays = d.daysSinceVPVacant != null ? d.daysSinceVPVacant + ' hari kosong' : '—';
    var sbk = d.scoreBreakdown || {};
    return '<div style="margin-bottom:8px">' +
      '<span class="det-metric"><span class="lbl">Presiden:</span>' + d.presidentStatus + '</span>' +
      '<span class="det-metric"><span class="lbl">VP:</span>' + d.vpStatus + ' · ' + vpDays + '</span>' +
      '<span class="det-metric"><span class="lbl">Succession:</span>' + d.successionPath + '</span>' +
      (d.caretakerMode ? '<span style="color:var(--red);font-weight:600">⚑ TRIPARTITE CARETAKER AKTIF</span>' : '') +
      (d.mprElectionDeadline ? '<span class="det-metric"><span class="lbl">MPR deadline:</span>' + d.mprElectionDeadline + ' (hari ke-' + (d.daysInMprWindow||0) + '/30)</span>' : '') +
      '</div>' +
      '<div style="margin-bottom:8px">' +
      '<span class="det-metric"><span class="lbl">Menkeu:</span>' + d.menkeu + '</span>' +
      '<span class="det-metric"><span class="lbl">Menko Ekono:</span>' + (d.menkoperekonomian||'—') + '</span>' +
      '<span class="det-metric"><span class="lbl">Menko Polhukam:</span>' + (d.menkopolhukam||'—') + '</span>' +
      '<span class="det-metric"><span class="lbl">BPI Danantara:</span>' + d.bpiDanantaraChief + '</span>' +
      '</div>' +
      '<div style="margin-bottom:4px;color:var(--muted);font-size:10px">Score: Pres +' + (sbk.presidentVacant||0) + ' · VP +' + (sbk.vpVacant||0) + ' · Tripartite +' + (sbk.tripartiteCaretaker||0) + ' · MPR window +' + (sbk.mprWindowDays||0) + '</div>' +
      '<div><a href="/ownership?tab=concentration" class="det-link">→ Concentration (BUMN)</a><a href="/ownership?tab=network" class="det-link">→ Network Graph</a></div>';
  }

  if (pm === 'P2') {
    var ags = d.agencies || [];
    var outlookColor = function(o) { return (o === 'negative' || o === 'watch_negative') ? 'var(--red)' : o === 'stable' ? 'var(--muted)' : 'var(--yellow)'; };
    var rows2 = ags.map(function(ag) {
      return '<tr><td>' + ag.name + '</td><td style="font-weight:600">' + ag.rating + '</td><td style="color:' + outlookColor(ag.outlook) + '">' + ag.outlook + '</td><td style="color:var(--muted)">' + (ag.nextReview||'—') + '</td></tr>';
    }).join('');
    return '<table style="margin-bottom:10px"><tr><th>Agency</th><th>Rating</th><th>Outlook</th><th>Next Review</th></tr>' + rows2 + '</table>' +
      '<div style="margin-bottom:6px"><span class="det-metric"><span class="lbl">CDS:</span>' + (d.cdsLevel != null ? d.cdsLevel.toFixed(1) + 'bps' : '—') + '</span>' +
      '<span class="det-metric"><span class="lbl">Lag:</span>' + (d.lagNotch > 0 ? '+' + d.lagNotch + 'n (CDS leads)' : d.lagNotch < 0 ? d.lagNotch + 'n (agencies lead)' : 'neutral') + '</span></div>' +
      (d.dimRiskEstimate ? '<div style="color:var(--orange)">⚑ DIM risk: ' + d.dimRiskEstimate + '</div>' : '') +
      '<div style="margin-top:6px"><a href="/ownership?tab=network" class="det-link">→ Network</a><a href="/pv" class="det-link">→ Credibility tab</a></div>';
  }

  if (pm === 'P3') {
    var buf = d.brentVsBreakeven != null ? (d.brentVsBreakeven >= 0 ? '+' : '') + d.brentVsBreakeven.toFixed(1) : '—';
    var bufColor = d.brentVsBreakeven != null ? (d.brentVsBreakeven >= 15 ? 'var(--green)' : d.brentVsBreakeven >= 5 ? 'var(--yellow)' : 'var(--red)') : 'var(--muted)';
    return '<div style="margin-bottom:8px">' +
      '<span class="det-metric"><span class="lbl">Brent:</span>' + (d.brentPrice != null ? '$' + d.brentPrice.toFixed(1) : '—') + '</span>' +
      '<span class="det-metric"><span class="lbl">Saudi BE:</span>$' + d.saudiBreakeven + '</span>' +
      '<span class="det-metric"><span class="lbl">Buffer:</span><b style="color:' + bufColor + '">' + buf + '/bbl</b></span>' +
      '<span class="det-metric"><span class="lbl">Russia:</span>' + (d.russiaCheatSignal ? '<span style="color:var(--red)">cheating</span>' : 'ok') + '</span>' +
      '<span class="det-metric"><span class="lbl">Game:</span>' + d.gameState + '</span>' +
      '</div>' +
      '<div><span class="det-metric"><span class="lbl">Last:</span>' + (d.lastDecision||'—') + ' (' + (d.lastDecisionDate||'—') + ')</span>' +
      '<span class="det-metric"><span class="lbl">Next:</span>' + (d.nextMeetingDate||'—') + '</span>' +
      '<span class="det-metric"><span class="lbl">Cuts:</span>' + (d.activeCutsMbpd != null ? d.activeCutsMbpd + 'Mbpd' : '—') + '</span></div>';
  }

  if (pm === 'P4') {
    var fclHtml = d.fclRequested ? '<span style="color:var(--red)">REQUESTED (distress)</span>'
      : d.fclEligible ? '<span style="color:var(--green)">eligible / not requested</span>'
      : '<span style="color:var(--muted)">ineligible</span>';
    var gap4 = d.gdpForecast != null ? (d.gdpApbnTarget - d.gdpForecast).toFixed(1) : null;
    var faColor = d.fiscalAssessment === 'critical' ? 'var(--red)' : d.fiscalAssessment === 'concerned' ? 'var(--orange)' : d.fiscalAssessment === 'favorable' ? 'var(--green)' : 'var(--muted)';
    return '<div style="margin-bottom:8px">' +
      '<span class="det-metric"><span class="lbl">Fiscal:</span><b style="color:' + faColor + '">' + (d.fiscalAssessment||'').toUpperCase() + '</b></span>' +
      '<span class="det-metric"><span class="lbl">IMF GDP:</span>' + (d.gdpForecast != null ? d.gdpForecast + '%' : '—') + (gap4 != null ? ' <span style="color:var(--muted)">(gap ' + (gap4 >= 0 ? '-' : '+') + Math.abs(gap4) + 'pp vs APBN)</span>' : '') + '</span>' +
      '<span class="det-metric"><span class="lbl">FCL:</span>' + fclHtml + '</span>' +
      '</div>' +
      '<div><span class="det-metric"><span class="lbl">Next consult:</span>' + (d.nextConsultDate||'—') + (d.daysToNextConsult != null ? ' <span style="color:var(--muted)">(T-' + d.daysToNextConsult + 'd)</span>' : '') + '</span></div>';
  }

  if (pm === 'P5') {
    var evRows5 = (d.upcomingEvents || []).map(function(e) {
      return '<tr><td>' + e.name + '</td><td>' + e.effectiveDate + '</td><td>T-' + e.daysAway + 'd</td><td>' + (e.estimatedOutflowUsdBn != null ? '$' + e.estimatedOutflowUsdBn.toFixed(2) + 'B' : '—') + '</td></tr>';
    }).join('');
    var rc = d.msciReformConditions || {};
    var metCount5 = Object.values(rc).filter(function(v) { return v === 'met'; }).length;
    var wtList5 = (d.watchTickers || []).join(', ') || '—';
    return '<table style="margin-bottom:10px"><tr><th>Index</th><th>Effective</th><th>T-Days</th><th>Est. Outflow</th></tr>' + evRows5 + '</table>' +
      '<div style="margin-bottom:8px"><span class="det-metric"><span class="lbl">Watch:</span><b>' + wtList5 + '</b></span><span class="det-metric"><span class="lbl">Status:</span>' + d.msciClassificationStatus + '</span></div>' +
      '<div style="margin-bottom:8px"><span class="lbl" style="margin-right:6px">MSCI reform (' + metCount5 + '/5 met):</span>' +
      'OJK Board ' + condPill(rc.ojkBoard) + ' &nbsp; Investor Comms ' + condPill(rc.investorComms) + ' &nbsp; HSC Rules ' + condPill(rc.hscRules) + ' &nbsp; LQ45 ' + condPill(rc.lq45) + ' &nbsp; Criminal ' + condPill(rc.criminal) + '</div>' +
      '<div><a href="/ownership?tab=anomalies" class="det-link">→ Anomalies</a><a href="/ownership?tab=wash" class="det-link">→ Wash</a></div>';
  }

  if (pm === 'P6') {
    var evRows6 = (d.events || []).map(function(e) {
      return '<tr><td>' + e.name + '</td><td>' + e.date + '</td><td>T-' + e.daysAway + 'd</td><td><span class="tag ' + (e.significance === 'high' ? 'tag-high' : 'tag-med') + '">' + e.significance.toUpperCase() + '</span></td></tr>';
    }).join('');
    return '<table><tr><th>Event</th><th>Date</th><th>T-Days</th><th>Sig</th></tr>' + (evRows6 || '<tr><td colspan="4" style="color:var(--muted)">No events ≤90d</td></tr>') + '</table>';
  }

  if (pm === 'P7') {
    var ipo7 = d.ipoPipeline || [];
    var ipoRows7 = ipo7.map(function(p) {
      return '<tr><td style="font-weight:600">' + p.ticker + '</td><td>' + p.date + '</td><td>T-' + p.daysToIpo + 'd</td><td>' + (p.sizeUsdBn != null ? '$' + p.sizeUsdBn.toFixed(1) + 'B' : '—') + '</td></tr>';
    }).join('');
    var hscColor7 = d.hscReformStatus === 'met' ? 'var(--green)' : d.hscReformStatus === 'partial' ? 'var(--yellow)' : 'var(--muted)';
    var dtColor7 = d.danantaraStatus === 'deployed' ? 'var(--red)' : d.danantaraStatus === 'deploying' ? 'var(--orange)' : 'var(--muted)';
    return '<div style="margin-bottom:8px">' +
      '<span class="det-metric"><span class="lbl">HSC reform:</span><span style="color:' + hscColor7 + '">' + d.hscReformStatus + '</span></span>' +
      '<span class="det-metric"><span class="lbl">Danantara offshore:</span><span style="color:' + dtColor7 + '">' + (d.offshoreAum != null ? '$' + d.offshoreAum.toFixed(1) + 'B' : '$0B') + ' (' + d.danantaraStatus + ')</span></span>' +
      (d.announcedDate ? '<span class="det-metric"><span class="lbl">Announced:</span>' + d.announcedDate + '</span>' : '') +
      '</div>' +
      (ipo7.length > 0 ? '<table style="margin-bottom:10px"><tr><th>Ticker</th><th>Target</th><th>T-Days</th><th>Size</th></tr>' + ipoRows7 + '</table>' : '<div style="color:var(--muted);margin-bottom:10px">No active IPO pipeline (≤180d).</div>') +
      '<div><a href="/ownership?tab=network" class="det-link">→ Network</a><a href="/ownership?tab=concentration" class="det-link">→ Concentration (BUMN)</a></div>';
  }

  return '<span style="color:var(--muted)">No detail for ' + pm + '</span>';
}

// ── Overview tab render ───────────────────────────────────────────────────────
function renderOverview(ctx) {
  var cvClass = CVG_CLASS[ctx.convergenceRisk] || 'cv-moderate';

  var actorRows = ctx.actors.map(function(a) {
    return '<tr onclick="toggleDet(&#39;' + a.pModule + '&#39;)" style="cursor:pointer">' +
      '<td><span class="p-badge" title="Klik expand">' + a.pModule + '</span></td>' +
      '<td>' + a.actor + '</td>' +
      '<td style="color:var(--muted)">' + a.feedsModule + '</td>' +
      '<td class="' + adjColor(a.scoreAdj) + '">' + (a.scoreAdj > 0 ? '+' + a.scoreAdj : '0') + '</td>' +
      '<td>' + a.cap + '</td>' +
      '<td style="font-size:11px;color:var(--muted)">' + a.status + '</td>' +
      '</tr>' +
      '<tr class="det-row"><td colspan="6" class="det-row-sep"><div class="det-panel" id="det-' + a.pModule + '">' + renderDet(a) + '</div></td></tr>';
  }).join('');

  var focalRows = (ctx.focalPointTimeline || []).map(function(fp) {
    var pCode = (fp.actor.match(/P\\d/) || ['—'])[0];
    return '<tr><td>' + fp.date + '</td><td>' + fp.event + '</td>' +
      '<td><span class="p-badge">' + pCode + '</span></td>' +
      '<td style="color:var(--muted)">' + fp.module + '</td>' +
      '<td>T-' + fp.daysAway + 'd</td>' +
      '<td><span class="tag ' + (SIG_CLASS[fp.significance]||'tag-med') + '">' + fp.significance.toUpperCase() + '</span></td></tr>';
  }).join('');

  var substantiveFlags = (ctx.allFlags || []).filter(function(f) {
    return !f.includes('INDEX EVENTS:') && !f.includes('GLOBAL EVENTS CALENDAR:');
  });
  var flagHtml = substantiveFlags.map(function(f) {
    var m = f.match(/^\\[([^\\]]+)\\]/);
    var src = m ? m[1] : '';
    var body = src ? f.slice(src.length + 2).trim() : f;
    return '<div class="flag-line"><span class="flag-src">[' + src + ']</span>' + body + '</div>';
  }).join('');

  var html = '<div class="cv-banner ' + cvClass + '">' +
    '<span>⚑ CONVERGENCE: ' + ctx.convergenceRisk.toUpperCase() + '</span>' +
    '<span style="font-size:11px;font-weight:400">' + ctx.activeModules + '/7 P-modules active · +' + ctx.totalStrategicAdj + 'pts · ' + ctx.date + '</span>' +
    '</div>' +
    '<div class="card"><div class="card-title">Strategic Narrative</div><div style="font-size:12px;line-height:1.6">' + ctx.personaVINarrative + '</div></div>' +
    '<div class="card"><div class="card-title">Strategic Actor Score Table (P1–P7) <span style="font-size:9px;color:var(--muted);font-weight:400;text-transform:none;letter-spacing:0">— click row to expand ↓</span></div>' +
    '<table><thead><tr><th>Module</th><th>Actor</th><th>Feeds</th><th>Score Adj</th><th>Cap</th><th>Status</th></tr></thead><tbody>' + actorRows + '</tbody></table></div>';

  if ((ctx.focalPointTimeline || []).length > 0) {
    html += '<div class="card"><div class="card-title">Focal Point Timeline — next 90d (Morris-Shin)</div>' +
      '<table><thead><tr><th>Date</th><th>Event</th><th>P</th><th>Module</th><th>T-Days</th><th>Sig</th></tr></thead><tbody>' + focalRows + '</tbody></table></div>';
  }
  if (substantiveFlags.length > 0) {
    html += '<div class="card"><div class="card-title">Strategic Flags (all P-modules)</div>' + flagHtml + '</div>';
  }

  document.getElementById('ov-content').outerHTML = '<div id="ov-content" style="display:flex;flex-direction:column;gap:16px">' + html + '</div>';
}

// ── Feature D: Countdown chips ────────────────────────────────────────────────
function renderCountdown(ctx) {
  var fps = ctx.focalPointTimeline || [];
  if (!fps.length) {
    document.getElementById('cd-chips').innerHTML = '<span style="color:var(--muted)">No focal points ≤90d.</span>';
    return;
  }
  var html = '<div class="cd-grid">';
  fps.forEach(function(fp) {
    var cls = fp.daysAway <= 7 ? 'cd-urgent' : fp.daysAway <= 14 ? 'cd-soon' : fp.daysAway <= 30 ? 'cd-watch' : 'cd-ok';
    var dc = fp.daysAway <= 7 ? 'var(--red)' : fp.daysAway <= 14 ? 'var(--orange)' : fp.daysAway <= 30 ? 'var(--yellow)' : 'var(--text)';
    var pCode = (fp.actor.match(/P\\d/) || ['—'])[0];
    var sigTag = fp.significance === 'high' ? '<span class="tag tag-red">HIGH</span>' : '<span class="tag tag-org">MED</span>';
    html += '<div class="cd-chip ' + cls + '">' +
      '<div class="cd-days" style="color:' + dc + '">T-' + fp.daysAway + 'd</div>' +
      '<div class="cd-label">' + fp.event + '</div>' +
      '<div style="display:flex;align-items:center;gap:6px;margin-top:6px">' +
      '<span class="p-badge">' + pCode + '</span>' +
      '<span style="color:var(--muted);font-size:10px">' + fp.module + '</span>' +
      sigTag + '</div>' +
      '<div style="font-size:10px;color:var(--muted);margin-top:4px">' + fp.date + '</div>' +
      '</div>';
  });
  html += '</div>';
  document.getElementById('cd-chips').innerHTML = html;
}

// ── Feature E: Cross-P Heatmap ────────────────────────────────────────────────
function renderHeatmap(ctx) {
  var fps = ctx.focalPointTimeline || [];
  var today = new Date();

  // Build set of months covering next 6 months
  var monthSet = {};
  for (var mi = 0; mi < 6; mi++) {
    var d = new Date(today.getFullYear(), today.getMonth() + mi, 1);
    var mk = d.toISOString().slice(0, 7);
    monthSet[mk] = true;
  }

  // For each focal point, bucket by P-module + month
  var pList = ['P1','P2','P3','P4','P5','P6','P7'];
  var pNames = { P1:'Govt Structure', P2:'Rating Agency', P3:'OPEC+', P4:'IMF Art.IV', P5:'Index Events', P6:'Major Events', P7:'BUMN/Danantara' };
  // matrix[p][month] = count
  var matrix = {};
  pList.forEach(function(p) { matrix[p] = {}; });

  fps.forEach(function(fp) {
    var m = fp.date.slice(0, 7);
    var pCode = (fp.actor.match(/P\\d/) || [null])[0];
    if (pCode && matrix[pCode]) {
      matrix[pCode][m] = (matrix[pCode][m] || 0) + 1;
      monthSet[m] = true;
    }
  });

  var months = Object.keys(monthSet).sort();

  var html = '<div class="hm-wrap"><table class="hm-table"><thead><tr><th style="min-width:100px">P-Actor</th>';
  months.forEach(function(m) { html += '<th>' + m.slice(5) + '/' + m.slice(2, 4) + '</th>'; });
  html += '</tr></thead><tbody>';

  pList.forEach(function(p) {
    html += '<tr><td style="font-size:10px;color:var(--muted);padding:2px 4px;white-space:nowrap"><span class="p-badge" style="margin-right:4px">' + p + '</span>' + pNames[p] + '</td>';
    months.forEach(function(m) {
      var cnt = matrix[p][m] || 0;
      var cls = cnt === 0 ? 'hm-0' : cnt === 1 ? 'hm-1' : cnt === 2 ? 'hm-2' : cnt === 3 ? 'hm-3' : 'hm-4';
      html += '<td class="hm-cell ' + cls + '" title="' + p + ' · ' + m + ' · ' + cnt + ' event">' + (cnt || '') + '</td>';
    });
    html += '</tr>';
  });

  html += '</tbody></table></div>';
  html += '<div style="margin-top:12px;font-size:10px;color:var(--muted)">Legend: &nbsp;';
  ['0=empty','1=1 event','2=2','3=3','4+=high'].forEach(function(s, i) {
    var cls = ['hm-0','hm-1','hm-2','hm-3','hm-4'][i];
    html += '<span class="hm-cell ' + cls + '" style="display:inline-flex;width:auto;padding:1px 6px;border-radius:3px;margin-right:6px">' + s + '</span>';
  });
  html += '</div>';

  document.getElementById('hm-container').innerHTML = html;
}

// ── Feature B: Riwayat Skor (sparklines) ─────────────────────────────────────
var _histLoaded = false;
function loadHistory() {
  if (_histLoaded) return;
  document.getElementById('hist-container').innerHTML = '<span style="color:var(--muted)">Loading...</span>';
  fetch('/api/pv/module-scores').then(function(r) { return r.json(); }).then(function(data) {
    _histLoaded = true;
    renderHistory(data);
  }).catch(function(e) {
    document.getElementById('hist-container').innerHTML = '<span style="color:var(--red)">Error: ' + e.message + '</span>';
  });
}

function sparkline(pts, w, h, color) {
  if (!pts || pts.length < 2) return '<svg width="' + w + '" height="' + h + '"><text x="2" y="' + Math.round(h/2+4) + '" font-size="8" fill="#8b949e">-</text></svg>';
  var vals = pts.map(function(p) { return p.score; });
  var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), range = mx - mn || 1;
  var points = vals.map(function(v, i) {
    var x = Math.round(i / (vals.length - 1) * w);
    var y = Math.round((1 - (v - mn) / range) * (h - 2) + 1);
    return x + ',' + y;
  }).join(' ');
  return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" style="display:block"><polyline points="' + points + '" fill="none" stroke="' + color + '" stroke-width="1.5" stroke-linejoin="round"/></svg>';
}

function renderHistory(data) {
  var latest = data.latest || {};
  var histories = data.histories || {};
  var moduleNames = {
    bop:'BoP (M1)', sovereign_risk:'Sovereign Risk (M2)', fx_defense:'FX Defense (M3)',
    commodity_cushion:'Commodity (M4)', commodity:'Commodity (M4)',
    foreign_flow:'Foreign Flow (M5)', narrative_divergence:'Narrative Div (M6)',
    asean_rv:'ASEAN RV (M7)', banking:'Banking (M8)', market_stress:'Market Stress (M9)',
    fiscal:'Fiscal (M10)', domestic_pressure:'Domestic Pressure (M11)',
    political_risk:'Political Risk (M12)', uln:'ULN (M13)',
    silent_crisis_detector:'SCD (Composite)'
  };
  var pMap = {
    political_risk:'P1/P6', sovereign_risk:'P2/P4',
    commodity_cushion:'P3', commodity:'P3',
    foreign_flow:'P5/P7', narrative_divergence:'P7', fiscal:'P4'
  };

  var modules = Object.keys(latest);
  if (!modules.length) {
    document.getElementById('hist-container').innerHTML = '<span style="color:var(--muted)">No score data in DB — run morning-check first.</span>';
    return;
  }

  var html = '<div>';
  modules.forEach(function(mod) {
    var info = latest[mod];
    var hist = histories[mod] || [];
    var sc = info.score || 0;
    var color = scoreColor(sc);
    var pLink = pMap[mod] ? '<span class="tag tag-blue" style="font-size:9px">' + pMap[mod] + '</span>' : '';
    // compute trend: compare last vs first in history
    var trend = '';
    if (hist.length >= 7) {
      var recent = hist.slice(-3).reduce(function(a,b) { return a + b.score; }, 0) / 3;
      var older  = hist.slice(-14, -11).reduce(function(a,b) { return a + b.score; }, 0) / 3 || recent;
      var delta = recent - older;
      trend = delta > 3 ? '<span style="color:var(--red)">↑</span>' : delta < -3 ? '<span style="color:var(--green)">↓</span>' : '<span style="color:var(--muted)">→</span>';
    }
    html += '<div class="spark-row">' +
      '<div class="spark-lbl" title="' + mod + '">' + (moduleNames[mod] || mod) + '</div>' +
      '<div>' + sparkline(hist, 200, 24, color) + '</div>' +
      '<div class="spark-val" style="color:' + color + '">' + sc + ' ' + pLink + '</div>' +
      '<div class="spark-trend">' + trend + '</div>' +
      '</div>';
  });
  html += '</div><div style="margin-top:10px;font-size:10px;color:var(--muted)">Trend: ↑ rising · ↓ falling · → stable (avg last 3d vs avg day 11-14). Blue tag = related P-module.</div>';

  document.getElementById('hist-container').innerHTML = html;
}

// ── Feature C: Kredibilitas Kebijakan ─────────────────────────────────────────
var _credLoaded = false;
function loadCred() {
  if (_credLoaded) return;
  document.getElementById('cred-container').innerHTML = '<span style="color:var(--muted)">Loading...</span>';
  fetch('/api/pv/credibility').then(function(r) { return r.json(); }).then(function(data) {
    _credLoaded = true;
    renderCred(data);
  }).catch(function(e) {
    document.getElementById('cred-container').innerHTML = '<span style="color:var(--red)">Error: ' + e.message + '</span>';
  });
}

function renderCred(items) {
  if (!items || !items.length) {
    document.getElementById('cred-container').innerHTML = '<span style="color:var(--muted)">No announcement_outcomes data in DB.</span>';
    return;
  }
  var labels = {
    bi_rate:'BI Moneter — Rate Guidance', kemenkeu_fiscal:'Kemenkeu — Deficit Ceiling',
    esdm_bbm:'ESDM BBM — Hike Announcement', kemenkeu_mbg:'Kemenkeu MBG — Policy Commit'
  };
  var pLinks = {
    bi_rate:'P2', kemenkeu_fiscal:'P4', esdm_bbm:'P3/P11', kemenkeu_mbg:'P4'
  };
  var html = '';
  items.forEach(function(item) {
    var priorObj = item.prior;
    var priorVal = priorObj ? (typeof priorObj === 'object' ? priorObj.priorProbability : priorObj) : null;
    var sampleN = (priorObj && priorObj.sampleSize) || item.n;
    var pct = priorVal != null ? Math.round(priorVal * 100) : null;
    var color = pct == null ? 'var(--muted)' : pct >= 60 ? 'var(--green)' : pct >= 40 ? 'var(--yellow)' : 'var(--red)';
    var label = labels[item.key] || (item.institution + ' · ' + item.type);
    var pLink = pLinks[item.key] ? '<span class="tag tag-blue" style="margin-left:6px;font-size:9px">' + pLinks[item.key] + '</span>' : '';
    var barPct = pct != null ? pct : 0;
    html += '<div class="cred-row">' +
      '<div class="cred-name">' + label + pLink + '</div>' +
      '<div class="cred-bar-wrap"><div class="cred-bar" style="width:' + barPct + '%;background:' + color + '"></div></div>' +
      '<div class="cred-pct" style="color:' + color + '">' + (pct != null ? pct + '%' : '—') + '</div>' +
      '<div class="cred-n">n=' + sampleN + '</div>' +
      '</div>';
  });
  document.getElementById('cred-container').innerHTML = html;
}

// ── Feature A: War Room (Analog Library) ──────────────────────────────────────
var _warLoaded = false;
function loadWar() {
  if (_warLoaded) return;
  document.getElementById('war-container').innerHTML = '<span style="color:var(--muted)">Loading...</span>';
  fetch('/api/pv/theses').then(function(r) { return r.json(); }).then(function(data) {
    _warLoaded = true;
    _allTheses = Array.isArray(data) ? data : [];
    filterWar();
  }).catch(function(e) {
    document.getElementById('war-container').innerHTML = '<span style="color:var(--red)">Error: ' + e.message + '</span>';
  });
}

var pKeywords = {
  P1: ['political','prabowo','presiden','kabinet','reshuffle','gibran','tripartite'],
  P2: ['rating','fitch','moody','s&p','downgrade','sovereign','cds'],
  P3: ['opec','brent','oil','minyak','icp','crude','esdm','bbm'],
  P4: ['imf','article iv','fcl','gdp growth'],
  P5: ['msci','index','ftse','lq45','rebalancing','outflow'],
  P6: ['g20','g7','davos','jackson hole','asean summit'],
  P7: ['danantara','bumn','privatisasi','ipo','hsc','offshore']
};

function filterWar() {
  if (!_allTheses.length) return;
  var pFilter = document.getElementById('war-p').value;
  var sFilter = document.getElementById('war-s').value;
  var filtered = _allTheses.filter(function(t) {
    if (sFilter && t.status !== sFilter) return false;
    if (!pFilter) return true;
    var kws = pKeywords[pFilter] || [];
    var text = ((t.primaryDivergence||'') + ' ' + (t.thesisStatement||'') + ' ' + (t.notes||'')).toLowerCase();
    return kws.some(function(k) { return text.indexOf(k) >= 0; });
  });
  document.getElementById('war-count').textContent = filtered.length + ' analogs';
  renderWar(filtered);
}

function renderWar(theses) {
  if (!theses.length) {
    document.getElementById('war-container').innerHTML = '<span style="color:var(--muted)">No theses match filter.</span>';
    return;
  }
  var html = '<table><thead><tr>' +
    '<th>#</th><th>Divergence / Thesis</th><th>Status</th><th>Tanggal</th>' +
    '<th>Pred CDS</th><th>Actual CDS</th><th>Pred IDR</th><th>Actual IDR</th><th>EV Est</th>' +
    '</tr></thead><tbody>';
  theses.forEach(function(t) {
    var sc = t.status || 'armed';
    var scClass = sc === 'triggered' ? 'wr-triggered' : sc === 'killed' ? 'wr-killed' : sc === 'closed' ? 'wr-closed' : 'wr-armed';
    var title = (t.primaryDivergence || t.thesisStatement || 'Thesis #' + t.id).slice(0, 65);
    var dateStr = (t.thesisDate || t.createdAt || '').slice(0, 10);
    var predCds = t.predictedCdsBps != null ? t.predictedCdsBps.toFixed(0) + 'bps' : '—';
    var actCds = t.actualCdsBps != null ? t.actualCdsBps.toFixed(0) + 'bps' : '—';
    var predIdr = t.predictedUsdidr != null ? t.predictedUsdidr.toFixed(0) : '—';
    var actIdr = t.actualUsdidr != null ? t.actualUsdidr.toFixed(0) : '—';
    var ev = t.evEstimate != null ? (t.evEstimate >= 0 ? '+' : '') + t.evEstimate.toFixed(1) + '%' : '—';
    var evColor = t.evEstimate != null ? (t.evEstimate >= 5 ? 'var(--green)' : t.evEstimate >= 0 ? 'var(--yellow)' : 'var(--red)') : 'var(--muted)';
    var ksTag = t.killedAt ? ' <span class="tag tag-red" style="font-size:9px">KS</span>' : '';
    html += '<tr>' +
      '<td style="color:var(--muted)">' + t.id + '</td>' +
      '<td style="font-size:11px">' + title + ksTag + '</td>' +
      '<td><span class="' + scClass + '" style="font-weight:600">' + sc.toUpperCase() + '</span></td>' +
      '<td style="color:var(--muted)">' + dateStr + '</td>' +
      '<td style="color:var(--muted)">' + predCds + '</td>' +
      '<td>' + actCds + '</td>' +
      '<td style="color:var(--muted)">' + predIdr + '</td>' +
      '<td>' + actIdr + '</td>' +
      '<td style="color:' + evColor + ';font-weight:600">' + ev + '</td>' +
      '</tr>';
  });
  html += '</tbody></table>';

  var triggered = theses.filter(function(t) { return t.status === 'triggered' || t.status === 'closed'; });
  html += '<div style="margin-top:10px;font-size:10px;color:var(--muted)">' +
    theses.length + ' analogs · ' + triggered.length + ' triggered/closed · KS = kill switch fired</div>';

  document.getElementById('war-container').innerHTML = html;
}

// ── Feature F: Kepemilikan Bridge ─────────────────────────────────────────────
var _mktLoaded = false;
function loadMarket() {
  if (_mktLoaded) return;
  _mktLoaded = true;
  document.getElementById('mkt-coord-body').innerHTML = '<span style="color:var(--muted)">Loading...</span>';
  document.getElementById('mkt-divg-body').innerHTML  = '<span style="color:var(--muted)">Loading...</span>';
  Promise.all([
    fetch('/api/ownership/coordination-score').then(function(r) { return r.json(); }),
    fetch('/api/ownership/state-foreign-divergence').then(function(r) { return r.json(); })
  ]).then(function(res) {
    renderCoord(res[0]);
    renderDivg(res[1]);
  }).catch(function(e) {
    var msg = '<span style="color:var(--red)">Error: ' + e.message + '</span>';
    document.getElementById('mkt-coord-body').innerHTML = msg;
    document.getElementById('mkt-divg-body').innerHTML  = msg;
  });
}

function renderCoord(coord) {
  if (!coord || coord.error) {
    document.getElementById('mkt-coord-body').innerHTML = '<span style="color:var(--muted)">No coordination data.</span>';
    return;
  }
  var sc = coord.score || 0;
  var maxSc = coord.maxScore || 100;
  var factors = coord.factors || {};
  var cascades = factors.cascadeEvents || [];
  var watchFlags = factors.watchTickerFlags || [];
  var flags = coord.flags || [];
  var pct = maxSc > 0 ? Math.round(sc / maxSc * 100) : 0;
  var level = pct >= 70 ? 'HIGH' : pct >= 50 ? 'ELEVATED' : pct >= 30 ? 'MODERATE' : 'LOW';
  var color = pct >= 70 ? 'var(--red)' : pct >= 50 ? 'var(--orange)' : pct >= 30 ? 'var(--yellow)' : 'var(--green)';
  var pLink = '<span class="tag tag-blue" style="margin-left:6px">P5 / P7</span>';
  var html = '<div style="display:flex;align-items:center;gap:14px;margin-bottom:12px">' +
    '<div style="font-size:28px;font-weight:700;color:' + color + '">' + sc + '<span style="font-size:14px;color:var(--muted)">/' + maxSc + '</span></div>' +
    '<div><div style="font-size:11px">' + level + ' coordination' + pLink + '</div>' +
    '<div style="color:var(--muted);font-size:10px">' + flags.length + ' flags · ' + cascades.length + ' cascades · ' + watchFlags.length + ' watch-ticker</div></div>' +
    '</div>';
  if (watchFlags.length) {
    html += '<div style="margin-bottom:8px;font-size:11px"><span class="lbl" style="color:var(--muted)">Watch tickers flagged: </span>' +
      watchFlags.map(function(t) { return '<span class="tag tag-org" style="margin-right:4px">' + (typeof t === 'string' ? t : t.share_code || JSON.stringify(t)) + '</span>'; }).join('') + '</div>';
  }
  if (cascades.length) {
    html += '<div style="margin-top:6px;font-size:11px;color:var(--muted)">Cascade exits: ' +
      cascades.slice(0, 8).map(function(c) { return c.share_code + ' (' + (c.foreignExitCount || 0) + ')'; }).join(', ') +
      (cascades.length > 8 ? ' +' + (cascades.length - 8) + ' more' : '') + '</div>';
  }
  if (flags.length) {
    html += '<div style="margin-top:6px;font-size:10px;color:var(--muted)">' + flags.slice(0, 3).join(' · ') + (flags.length > 3 ? ' …' : '') + '</div>';
  }
  document.getElementById('mkt-coord-body').innerHTML = html;
}

function renderDivg(rows) {
  if (!rows || !rows.length) {
    document.getElementById('mkt-divg-body').innerHTML = '<span style="color:var(--muted)">No divergence signals today.</span>';
    return;
  }
  var html = '<table><thead><tr><th>Emiten</th><th>State +</th><th>Foreign −</th><th>Score</th><th>P-Signal</th></tr></thead><tbody>';
  rows.slice(0, 15).forEach(function(r) {
    var sc2 = r.score || 0;
    var c = sc2 >= 60 ? 'var(--red)' : sc2 >= 40 ? 'var(--orange)' : 'var(--yellow)';
    var pSig = sc2 >= 60 ? 'P7 DIM' : sc2 >= 40 ? 'P7 watch' : 'P5';
    html += '<tr>' +
      '<td style="font-weight:600">' + r.share_code + '</td>' +
      '<td style="color:var(--green)">' + (r.state_count||0) + '</td>' +
      '<td style="color:var(--red)">' + (r.foreign_count||0) + '</td>' +
      '<td style="color:' + c + ';font-weight:600">' + sc2 + '</td>' +
      '<td><span class="tag tag-blue">' + pSig + '</span></td></tr>';
  });
  html += '</tbody></table>';
  if (rows.length > 15) html += '<div style="color:var(--muted);font-size:10px;margin-top:6px">+' + (rows.length-15) + ' lainnya (buka /ownership → Anomalies)</div>';
  document.getElementById('mkt-divg-body').innerHTML = html;
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────
async function init() {
  try {
    _ctx = await fetch('/api/strategic-context').then(function(r) { return r.json(); });
    if (_ctx.error) throw new Error(_ctx.error);
    document.getElementById('status').textContent = 'Updated ' + _ctx.date;
    renderOverview(_ctx);
  } catch (e) {
    document.getElementById('ov-content').innerHTML = '<div style="color:var(--red);padding:20px">Error: ' + e.message + '</div>';
    document.getElementById('status').textContent = 'Error';
  }
}
init();
</script>
</body>
</html>
`;

// ── Ownership Dashboard HTML ──────────────────────────────────────────────────

const OWNERSHIP_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>IDX Shareholder Intelligence — Dexter</title>
<script src="https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js"></script>
<style>
  :root {
    --bg: #0d1117; --surface: #161b22; --border: #30363d;
    --text: #e6edf3; --muted: #7d8590; --accent: #58a6ff;
    --green: #3fb950; --yellow: #d29922; --red: #f85149; --orange: #db6d28;
    --asing: #58a6ff; --lokal: #3fb950;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--text); font-family: 'Segoe UI', system-ui, sans-serif; font-size: 13px; }
  nav { background: var(--surface); border-bottom: 1px solid var(--border); padding: 10px 20px; display: flex; gap: 16px; align-items: center; }
  nav a { color: var(--muted); text-decoration: none; font-size: 12px; }
  nav a:hover, nav a.active { color: var(--accent); }
  nav .title { color: var(--text); font-weight: 600; font-size: 14px; margin-right: 8px; }
  .container { max-width: 1400px; margin: 0 auto; padding: 20px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .grid-2 > * { min-width: 0; }
  .grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; }
  .grid-3 > * { min-width: 0; }
  .card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 16px; overflow-wrap: break-word; word-break: break-word; min-width: 0; }
  .card h3 { font-size: 10px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; font-weight: 600; padding-bottom: 8px; border-bottom: 1px solid rgba(48,54,61,.5); margin-bottom: 12px; }
  .stat-row { display: flex; gap: 24px; margin-bottom: 16px; }
  .stat { text-align: center; }
  .stat .val { font-size: 24px; font-weight: 700; color: var(--accent); }
  .stat .lbl { font-size: 10px; color: var(--muted); margin-top: 2px; }
  .search-bar { display: flex; gap: 8px; margin-bottom: 16px; }
  .search-bar input, .search-bar select { background: var(--bg); border: 1px solid var(--border); color: var(--text); padding: 6px 10px; border-radius: 6px; font-size: 12px; flex: 1; }
  .search-bar button { background: var(--accent); color: #000; border: none; padding: 6px 14px; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600; }
  .search-bar button:hover { opacity: .85; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; word-break: normal; }
  th { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); color: var(--muted); font-size: 10px; text-transform: uppercase; letter-spacing: .05em; font-weight: 500; white-space: nowrap; }
  td { padding: 5px 8px; border-bottom: 1px solid #21262d; white-space: nowrap; }
  tr:last-child td { border-bottom: none; }
  tr:hover td { background: #1c2128; }
  .badge { display: inline-block; padding: 2px 7px; border-radius: 4px; font-size: 10px; font-weight: 600; white-space: nowrap; }
  .badge-A { background: rgba(88,166,255,.15); color: var(--asing); }
  .badge-L { background: rgba(63,185,80,.15); color: var(--lokal); }
  .badge-NEW { background: rgba(63,185,80,.15); color: var(--green); }
  .badge-EXIT { background: rgba(248,81,73,.15); color: var(--red); }
  .badge-INCREASE { background: rgba(88,166,255,.12); color: var(--accent); }
  .badge-DECREASE { background: rgba(219,109,40,.12); color: var(--orange); }
  .pct-bar { height: 4px; background: var(--border); border-radius: 2px; display: inline-block; width: 44px; vertical-align: middle; margin-left: 4px; }
  .pct-bar-fill { height: 100%; border-radius: 2px; }
  #graph-container { width: 100%; height: calc(100vh - 280px); min-height: 520px; border-radius: 8px; background: var(--bg); position: relative; overflow: hidden; }
  #graph-canvas { width: 100%; height: 100%; }
  .tabs { display: flex; gap: 2px; margin-bottom: 16px; border-bottom: 1px solid var(--border); }
  .tab { padding: 8px 16px; cursor: pointer; color: var(--muted); font-size: 12px; border-bottom: 2px solid transparent; }
  .tab.active { color: var(--accent); border-bottom-color: var(--accent); }
  .section { display: none; }
  .section.active { display: block; }
  .empty { color: var(--muted); text-align: center; padding: 24px; font-size: 12px; }
  .delta-pos { color: var(--green); }
  .delta-neg { color: var(--red); }
  .chip { display: inline-block; background: rgba(88,166,255,.1); color: var(--accent); border-radius: 4px; padding: 1px 6px; font-size: 10px; margin: 1px; }
  .chip-sel { background: rgba(88,166,255,.4); font-weight: 600; cursor: pointer; }
  .chip-btn { cursor: pointer; user-select: none; }
  @keyframes blink-ring { 0%,100% { opacity: 0.9; } 50% { opacity: 0.1; } }
  .graph-controls { position: absolute; top: 12px; right: 12px; display: flex; flex-direction: column; gap: 6px; z-index: 10; }
  .graph-controls button { background: var(--surface); border: 1px solid var(--border); color: var(--text); padding: 4px 10px; border-radius: 4px; cursor: pointer; font-size: 11px; }
  .graph-controls button:hover { background: var(--border); }
  .legend { display: flex; gap: 12px; margin-top: 8px; flex-wrap: wrap; }
  .legend-item { display: flex; align-items: center; gap: 5px; font-size: 10px; color: var(--muted); }
  .legend-dot { width: 10px; height: 10px; border-radius: 50%; }
  .badge-HIGH_CHURN { background: rgba(248,81,73,.15); color: var(--red); }
  .badge-FAST_FLIP { background: rgba(219,109,40,.15); color: var(--orange); }
  .badge-COORD_ENTRY { background: rgba(210,153,34,.15); color: var(--yellow); }
  .score-bar { display: inline-block; width: 60px; height: 6px; background: var(--border); border-radius: 3px; vertical-align: middle; margin-right: 6px; }
  .score-bar-fill { height: 100%; border-radius: 3px; }
  .sub-section { margin-top: 24px; }
  .sub-section h4 { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; margin-bottom: 10px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
</style>
</head>
<body>
<nav>
  <span class="title">⬡ Dexter</span>
  <a href="/">Dashboard</a>
  <a href="/rr">R&R</a>
  <a href="/bs">Big Short</a>
  <a href="/pv">Signal Desk</a>
  <a href="/ownership" class="active">Shareholder Intel</a>
</nav>

<div class="container">
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
    <div>
      <h1 style="font-size:18px;font-weight:700">IDX Shareholder Intelligence</h1>
      <div style="color:var(--muted);font-size:11px;margin-top:2px">KSEI >1% holders · all IDX emiten · foreign/local split · cross-ownership network</div>
    </div>
    <div style="display:flex;align-items:center;gap:12px">
      <div id="db-stats" style="text-align:right;font-size:11px;color:var(--muted)">loading…</div>
      <button onclick="toggleLegend()" title="Penjelasan semua kode tipe investor, event, flag, dan warna graph" style="background:rgba(88,166,255,.18);color:var(--accent);border:1px solid rgba(88,166,255,.4);border-radius:6px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer">ⓘ Kode &amp; Legenda</button>
    </div>
  </div>

  <!-- Legend panel -->
  <div id="legend-panel" style="display:none;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:16px;margin-bottom:12px;font-size:11px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <b style="font-size:13px">Legenda &amp; Kode</b>
      <button onclick="toggleLegend()" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:14px">✕</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px">

      <div>
        <div style="font-weight:600;color:var(--accent);margin-bottom:6px">Tipe Investor (KSEI)</div>
        <table style="width:100%;border-collapse:collapse">
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">CP</td><td style="padding:1px 0">Perusahaan (Company/Corporation)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">ID</td><td style="padding:1px 0">Individu (Individual Person)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">IB</td><td style="padding:1px 0">Bank Investasi (Investment Bank)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">IS</td><td style="padding:1px 0">Asuransi (Insurance Company)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">FD</td><td style="padding:1px 0">Dana / Reksa Dana (Fund)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">SE</td><td style="padding:1px 0">Sekuritas (Securities Firm)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">PR</td><td style="padding:1px 0">Dana Pensiun (Pension Fund)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">FI</td><td style="padding:1px 0">Lembaga Keuangan / Bank</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">VE</td><td style="padding:1px 0">Modal Ventura (Venture Capital / PE)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">PA</td><td style="padding:1px 0">Manajer Pasif / Indeks (Passive/Index)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">IN</td><td style="padding:1px 0">Internasional / Institusi Global</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">GV</td><td style="padding:1px 0">Pemerintah (Government Entity)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">SO</td><td style="padding:1px 0">BUMN / Persero (State-Owned)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">FN</td><td style="padding:1px 0">Yayasan (Foundation)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">BR</td><td style="padding:1px 0">Broker / Kustodian</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">CO</td><td style="padding:1px 0">Koperasi / Yayasan Lain</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">PE</td><td style="padding:1px 0">Entitas Privat (Private Entity)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">ST</td><td style="padding:1px 0">Kepercayaan Negara (State Trust)</td></tr>
          <tr><td style="color:var(--muted);padding:1px 6px 1px 0;font-weight:600">OT</td><td style="padding:1px 0">Lainnya (Other)</td></tr>
        </table>
      </div>

      <div>
        <div style="font-weight:600;color:var(--accent);margin-bottom:6px">L/A — Local vs Asing</div>
        <div style="margin-bottom:4px"><span style="background:rgba(63,185,80,.15);color:#3fb950;padding:1px 7px;border-radius:4px;font-weight:600">L</span> &nbsp;Lokal — investor WNI / perusahaan Indonesia</div>
        <div style="margin-bottom:12px"><span style="background:rgba(88,166,255,.15);color:#58a6ff;padding:1px 7px;border-radius:4px;font-weight:600">A</span> &nbsp;Asing — investor asing / kustodian global</div>

        <div style="font-weight:600;color:var(--accent);margin-bottom:6px">Event (Anomalies / Delta)</div>
        <div style="margin-bottom:3px"><span style="background:rgba(63,185,80,.15);color:var(--green);padding:1px 7px;border-radius:4px;font-size:10px;font-weight:600">NEW</span> &nbsp;Investor baru melewati threshold 1%</div>
        <div style="margin-bottom:3px"><span style="background:rgba(248,81,73,.15);color:var(--red);padding:1px 7px;border-radius:4px;font-size:10px;font-weight:600">EXIT</span> &nbsp;Investor turun di bawah threshold 1%</div>
        <div style="margin-bottom:3px"><span style="background:rgba(88,166,255,.12);color:var(--accent);padding:1px 7px;border-radius:4px;font-size:10px;font-weight:600">INCREASE</span> &nbsp;Kepemilikan naik ≥ min delta %</div>
        <div style="margin-bottom:12px"><span style="background:rgba(219,109,40,.12);color:var(--orange);padding:1px 7px;border-radius:4px;font-size:10px;font-weight:600">DECREASE</span> &nbsp;Kepemilikan turun ≥ min delta %</div>

        <div style="font-weight:600;color:var(--accent);margin-bottom:6px">Concentration Flags</div>
        <div style="margin-bottom:3px"><span style="background:#f8514922;color:#f85149;padding:1px 7px;border-radius:4px;font-size:10px;font-weight:600">Single Owner</span> &nbsp;Top-1 pemegang ≥75% saham</div>
        <div style="margin-bottom:3px"><span style="background:#a371f722;color:#a371f7;padding:1px 7px;border-radius:4px;font-size:10px;font-weight:600">BUMN/Negara</span> &nbsp;Didominasi entitas BUMN/pemerintah</div>
        <div style="margin-bottom:3px"><span style="background:#58a6ff22;color:#58a6ff;padding:1px 7px;border-radius:4px;font-size:10px;font-weight:600">Foreign Bloc</span> &nbsp;Kepemilikan asing &gt;30% total</div>
        <div style="margin-bottom:3px"><span style="background:#3fb95022;color:#3fb950;padding:1px 7px;border-radius:4px;font-size:10px;font-weight:600">Tersebar</span> &nbsp;Kepemilikan terdistribusi merata (HHI rendah)</div>
        <div style="margin-bottom:12px"></div>

        <div style="font-weight:600;color:var(--accent);margin-bottom:6px">Wash Screener Flags</div>
        <div style="margin-bottom:3px"><span class="badge badge-HIGH_CHURN">HIGH_CHURN</span> &nbsp;Turnover kepemilikan sangat tinggi (masuk-keluar cepat)</div>
        <div style="margin-bottom:3px"><span class="badge badge-FAST_FLIP">FAST_FLIP</span> &nbsp;Entry–exit dalam satu periode pelaporan</div>
        <div><span class="badge badge-COORD_ENTRY">COORD_ENTRY</span> &nbsp;Beberapa investor masuk bersamaan (koordinasi?)</div>
      </div>

      <div>
        <div style="font-weight:600;color:var(--accent);margin-bottom:6px">Network Graph — Warna Node</div>
        <div class="legend" style="flex-direction:column;gap:6px;margin-top:0">
          <div class="legend-item"><div class="legend-dot" style="background:#58a6ff"></div>Asing custodian / bank / broker (SE, BR, IB)</div>
          <div class="legend-item"><div class="legend-dot" style="background:#39c5cf"></div>Asing fund / institusi (FD, IS, PA, FI)</div>
          <div class="legend-item"><div class="legend-dot" style="background:#bc8cff"></div>Asing individu (ID)</div>
          <div class="legend-item"><div class="legend-dot" style="background:#e3721c"></div>Asing pemerintah (GV)</div>
          <div class="legend-item"><div class="legend-dot" style="background:#a371f7"></div>BUMN / Negara (ASABRI, Danantara, Taspen, dll)</div>
          <div class="legend-item"><div class="legend-dot" style="background:#3fb950"></div>Lokal lainnya (CP, FD, IS, dll)</div>
          <div class="legend-item"><div class="legend-dot" style="background:#d29922"></div>Lokal individu (ID)</div>
          <div class="legend-item"><div class="legend-dot" style="background:#8b949e"></div>Node emiten (kode saham IDX)</div>
        </div>
        <div style="margin-top:12px;font-weight:600;color:var(--accent);margin-bottom:6px">Network Graph — Ukuran Node</div>
        <div style="color:var(--muted);line-height:1.6">
          Investor: ukuran ∝ jumlah emiten dipegang (semakin besar = lebih banyak saham)<br>
          Emiten: ukuran tetap kecil<br>
          Klik investor → portofolio lengkap (By Investor tab)<br>
          Klik emiten → detail pemegang saham (By Emiten tab)
        </div>
        <div style="margin-top:12px;font-weight:600;color:var(--accent);margin-bottom:6px">HHI — Herfindahl-Hirschman Index</div>
        <div style="color:var(--muted);line-height:1.6">
          Ukuran konsentrasi kepemilikan (0–1).<br>
          &gt;0.50 = sangat terkonsentrasi (merah)<br>
          0.25–0.50 = terkonsentrasi (oranye)<br>
          &lt;0.25 = tersebar (abu-abu)
        </div>
      </div>

    </div>
  </div>

  <div class="tabs">
    <div class="tab active" onclick="switchTab('emiten')">By Emiten</div>
    <div class="tab" onclick="switchTab('investor')">By Investor</div>
    <div class="tab" onclick="switchTab('foreign')">Foreign Heat</div>
    <div class="tab" onclick="switchTab('anomalies')">Anomalies</div>
    <div class="tab" onclick="switchTab('network')">Network Graph</div>
    <div class="tab" onclick="switchTab('concentration')">Concentration</div>
    <div class="tab" onclick="switchTab('wash')">Wash Screener</div>
    <div class="tab" onclick="switchTab('institutions')">Institutions</div>
  </div>

  <!-- EMITEN TAB -->
  <div class="section active" id="tab-emiten">
    <div class="search-bar">
      <input id="emiten-code" placeholder="Kode emiten (e.g. BBCA, TLKM, GOTO)" maxlength="6" style="text-transform:uppercase;max-width:200px">
      <input id="emiten-date" type="month" style="max-width:160px">
      <button onclick="loadEmiten()">Cari</button>
    </div>
    <div style="font-size:10px;color:var(--muted);margin:6px 0 2px;line-height:1.8">
      <b style="color:var(--text)">Tipe:</b>
      CP=Perusahaan &nbsp;·&nbsp; ID=Individu &nbsp;·&nbsp; IB=Bank Investasi &nbsp;·&nbsp; IS=Asuransi &nbsp;·&nbsp; FD=Dana/RD &nbsp;·&nbsp; SE=Sekuritas &nbsp;·&nbsp; PR=Dana Pensiun &nbsp;·&nbsp; FI=Bank/LK &nbsp;·&nbsp; VE=Ventura &nbsp;·&nbsp; PA=Pasif/Idx &nbsp;·&nbsp; GV=Pemerintah &nbsp;·&nbsp; SO=BUMN &nbsp;·&nbsp; OT=Lainnya
    </div>
    <div id="emiten-result"></div>
    <div id="emiten-history" style="display:none;margin-top:12px">
      <div class="card">
        <h3>Foreign vs Local Ownership Trend (9 bulan)</h3>
        <canvas id="history-chart" height="80"></canvas>
      </div>
    </div>
  </div>

  <!-- INVESTOR TAB -->
  <div class="section" id="tab-investor">
    <div class="search-bar">
      <input id="investor-name" placeholder="Nama investor (e.g. Vanguard, Temasek, BNI Life)">
      <input id="investor-date" type="month" style="max-width:160px">
      <button onclick="loadInvestor()">Cari</button>
    </div>
    <div id="investor-result"></div>
  </div>

  <!-- FOREIGN HEAT TAB -->
  <div class="section" id="tab-foreign">

    <!-- Daily Net Foreign Flow Panel -->
    <div class="card" style="margin-bottom:12px" id="daily-flow-card">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:8px">
        <h3 style="margin:0">IDX Daily Net Foreign Flow (Regular Board)</h3>
        <span id="daily-flow-badge" style="font-size:11px;padding:2px 8px;border-radius:4px;font-weight:600"></span>
      </div>
      <div id="daily-flow-loading" class="empty" style="padding:6px;font-size:11px">Loading…</div>
      <canvas id="daily-flow-chart" height="55" style="display:none;margin-bottom:12px"></canvas>
      <div id="daily-flow-stocks" style="display:none">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          <div>
            <div style="font-size:11px;color:var(--green);font-weight:600;margin-bottom:6px">▲ TOP INFLOW</div>
            <div id="daily-inflow-table"></div>
          </div>
          <div>
            <div style="font-size:11px;color:var(--red);font-weight:600;margin-bottom:6px">▼ TOP OUTFLOW</div>
            <div id="daily-outflow-table"></div>
          </div>
        </div>
        <div id="daily-flow-date-note" style="font-size:10px;color:var(--muted);margin-top:8px"></div>
      </div>
    </div>

    <div class="card" style="margin-bottom:12px">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <h3 style="margin:0">Foreign vs Local Ownership Trend (9 bulan)</h3>
        <div id="trend-sector-chips">
          <span class="chip chip-btn chip-sel" onclick="switchTrendSector('all')">All</span>
          <span class="chip chip-btn" onclick="switchTrendSector('finance')">Finance</span>
          <span class="chip chip-btn" onclick="switchTrendSector('energy')">Energy</span>
          <span class="chip chip-btn" onclick="switchTrendSector('consumer')">Consumer</span>
          <span class="chip chip-btn" onclick="switchTrendSector('telco')">Telco</span>
          <span class="chip chip-btn" onclick="switchTrendSector('materials')">Materials</span>
          <span class="chip chip-btn" onclick="switchTrendSector('property')">Property</span>
          <span class="chip chip-btn" onclick="switchTrendSector('other')">Other</span>
        </div>
      </div>
      <div id="foreign-trend-loading" class="empty" style="padding:8px;font-size:11px">Loading trend…</div>
      <canvas id="foreign-trend-chart" height="80" style="display:none"></canvas>
    </div>
    <div class="search-bar">
      <input id="foreign-date" type="month" style="max-width:160px">
      <button onclick="loadForeign()">Load</button>
    </div>
    <div id="foreign-movers-result" style="margin-bottom:12px"></div>
    <div id="foreign-result"></div>
  </div>

  <!-- ANOMALIES TAB -->
  <div class="section" id="tab-anomalies">
    <div class="search-bar">
      <input id="anom-date" type="month" style="max-width:160px">
      <input id="anom-min-delta" type="number" placeholder="Min delta %" value="2" step="0.5" style="max-width:120px">
      <button onclick="loadAnomalies()">Load</button>
    </div>
    <div id="anom-result"></div>
  </div>

  <!-- NETWORK GRAPH TAB -->
  <div class="section" id="tab-network">
    <div class="card" style="margin-bottom:12px">
      <div class="search-bar" style="margin-bottom:0">
        <input id="net-date" type="month" style="max-width:160px">
        <input id="net-min-emiten" type="number" placeholder="Min emiten per investor" value="3" min="2" max="20" style="max-width:160px">
        <button onclick="loadNetwork()">Build Graph</button>
      </div>
      <div class="legend" style="margin-top:12px">
        <div class="legend-item"><div class="legend-dot" style="background:#58a6ff"></div>Asing custodian/bank</div>
        <div class="legend-item"><div class="legend-dot" style="background:#39c5cf"></div>Asing fund/inst</div>
        <div class="legend-item"><div class="legend-dot" style="background:#bc8cff"></div>Asing individu</div>
        <div class="legend-item"><div class="legend-dot" style="background:#e3721c"></div>Asing pemerintah</div>
        <div class="legend-item"><div class="legend-dot" style="background:#a371f7"></div>BUMN/Negara</div>
        <div class="legend-item"><div class="legend-dot" style="background:#3fb950"></div>Lokal lainnya</div>
        <div class="legend-item"><div class="legend-dot" style="background:#d29922"></div>Lokal individu</div>
        <div class="legend-item"><div class="legend-dot" style="background:#8b949e"></div>Emiten</div>
        <div class="legend-item" style="gap:6px"><div style="width:14px;height:14px;border-radius:50%;border:2px dashed #f85149;background:transparent;flex-shrink:0"></div><span style="color:#f85149">Ring merah putus = P5 index removal watch</span></div>
        <div class="legend-item" style="gap:6px"><div style="width:14px;height:14px;border-radius:50%;border:2.5px solid #d29922;background:transparent;flex-shrink:0;animation:blink-ring 1.4s ease-in-out infinite"></div><span style="color:#d29922">Ring kuning = manipulation flag (price impact &gt;50% + anomali)</span></div>
        <div style="color:var(--muted);font-size:10px;margin-left:auto">Node size ∝ kepemilikan. Klik node untuk detail.</div>
      </div>
    </div>
    <div style="position:relative">
      <div id="graph-container">
        <div id="graph-canvas"></div>
        <div class="graph-controls">
          <button onclick="graphZoomIn()">＋</button>
          <button onclick="graphZoomOut()">－</button>
          <button onclick="graphReset()">⌂</button>
        </div>
      </div>
      <div id="graph-tooltip" style="display:none;position:absolute;background:var(--surface);border:1px solid var(--border);border-radius:6px;padding:10px;font-size:12px;pointer-events:none;z-index:20;max-width:260px"></div>
    </div>
    <div id="net-stats" style="margin-top:8px;font-size:11px;color:var(--muted)"></div>
    <div id="net-banner" style="margin-top:8px"></div>
  </div>

  <!-- CONCENTRATION TAB -->
  <div class="section" id="tab-concentration">
    <div class="search-bar">
      <input id="conc-date" type="month" style="max-width:160px">
      <select id="conc-filter" style="max-width:200px">
        <option value="">Semua</option>
        <option value="SINGLE_OWNER">Single Owner (top1 ≥75%)</option>
        <option value="BUMN_DOMINATED">BUMN / Negara</option>
        <option value="FOREIGN_BLOC">Foreign Bloc (asing ≥50%)</option>
        <option value="DISPERSED">Tersebar (HHI &lt;0.1)</option>
      </select>
      <button onclick="loadConcentration()">Load</button>
      <button onclick="loadStateHoldings()" style="background:var(--surface);color:var(--muted);border:1px solid var(--border)">State Holdings</button>
    </div>
    <div id="conc-result"></div>
    <div id="state-result"></div>
  </div>

  <!-- WASH SCREENER TAB -->
  <div class="section" id="tab-wash">
    <div class="search-bar">
      <input id="wash-min-score" type="number" value="15" min="0" max="100" style="max-width:120px" placeholder="Min Score (0-100)">
      <button onclick="loadWashScreener()">Refresh</button>
      <button onclick="loadFlippers()" style="background:var(--surface);color:var(--muted);border:1px solid var(--border)">Velocity Flippers</button>
      <button onclick="loadEntityGroups()" style="background:var(--surface);color:var(--muted);border:1px solid var(--border)">Entity Groups</button>
    </div>

    <div class="sub-section">
      <h4>Wash Anomaly Score — per Emiten</h4>
      <div style="font-size:10px;color:var(--muted);margin-bottom:10px">
        Score = churn 40% + velocity flip 40% + coordinated entry 20%. Excludes Feb 2026 init month + custodian types (SE/BR/IB).
      </div>
      <div id="wash-result"><div class="empty">Click Refresh to load</div></div>
    </div>

    <div class="sub-section">
      <h4>Velocity Flippers — NEW → EXIT within 1 monthly cycle</h4>
      <div style="font-size:10px;color:var(--muted);margin-bottom:10px">
        Investors who appeared as new shareholders in month T and exited by month T+1. Excludes custodians/brokers.
      </div>
      <div id="flip-result"><div class="empty">Click Velocity Flippers to load</div></div>
    </div>

    <div class="sub-section">
      <h4>Entity Groups — Fuzzy Dedup (same group, multiple legal names)</h4>
      <div style="font-size:10px;color:var(--muted);margin-bottom:10px">
        Investor names normalized by stripping legal suffixes (PT, TBK, Ltd, etc.). Groups with ≥2 members shown.
      </div>
      <div id="groups-result"><div class="empty">Click Entity Groups to load</div></div>
    </div>
  </div>

  <!-- INSTITUTIONS TAB -->
  <div class="section" id="tab-institutions">
    <div class="search-bar">
      <button onclick="loadInstitutions()">Refresh</button>
      <button onclick="loadKnownVsDark()" style="background:var(--surface);color:var(--muted);border:1px solid var(--border)">Refresh Timeline</button>
    </div>

    <div class="sub-section">
      <h4>Known Institutional Foreign Holders — Latest Month</h4>
      <div style="font-size:10px;color:var(--muted);margin-bottom:10px">
        SWF = sovereign wealth fund · AM = asset manager · CUSTODIAN = nominee (clients unknown).
        1089 unique foreign investors — only ~47 identifiable. Click row → 9-month trend.
      </div>
      <div id="inst-result"><div class="empty">Loading…</div></div>
    </div>

    <div class="sub-section">
      <h4 id="inst-chart-title">9-Month Trend</h4>
      <div id="inst-chart-wrap" style="display:none;position:relative;height:200px;margin-bottom:16px">
        <canvas id="inst-chart"></canvas>
      </div>
      <div id="inst-holdings"><div class="empty">Click an institution row above</div></div>
    </div>

    <div class="sub-section">
      <h4>Known vs Dark Foreign — 9-Month Timeline</h4>
      <div style="font-size:10px;color:var(--muted);margin-bottom:10px">
        "Dark" = foreign investors not matching any tracked institution (SPVs, nominees, offshore vehicles).
        Rising dark ratio = less traceable hot money entering IDX.
      </div>
      <div id="kvd-result"><div class="empty">Loading…</div></div>
      <div id="kvd-chart-wrap" style="display:none;position:relative;height:200px;margin-top:12px">
        <canvas id="kvd-chart"></canvas>
      </div>
    </div>
  </div>
</div>

<script>
// ── Legend ─────────────────────────────────────────────────────────────────────
const INV_TYPE = {
  CP:'Perusahaan (Company)', ID:'Individu (Individual)', IB:'Bank Investasi (Investment Bank)',
  IS:'Asuransi (Insurance)', FD:'Dana / Reksa Dana (Fund)', SE:'Sekuritas (Securities Firm)',
  PR:'Dana Pensiun (Pension Fund)', FI:'Lembaga Keuangan / Bank', VE:'Modal Ventura (Venture/PE)',
  PA:'Manajer Pasif / Indeks', IN:'Institusi Internasional', GV:'Pemerintah (Government)',
  SO:'BUMN / Persero (State-Owned)', FN:'Yayasan (Foundation)', BR:'Broker / Kustodian',
  CO:'Koperasi / Yayasan Lain', PE:'Entitas Privat (Private Entity)', ST:'Kepercayaan Negara',
  OT:'Lainnya (Other)', AS:'Asosiasi (Association)', DI:'Direksi / Insider',
};
const INV_TYPE_SHORT = {
  CP:'Perush.', ID:'Individu', IB:'Inv.Bank', IS:'Asuransi', FD:'Dana/RD',
  SE:'Sekuritas', PR:'Pensiun', FI:'Bank/LK', VE:'Ventura', PA:'Pasif/Idx',
  IN:'Internasional', GV:'Pemerintah', SO:'BUMN', FN:'Yayasan', BR:'Broker',
  CO:'Koperasi', PE:'Privat', ST:'StateTrust', OT:'Lainnya', AS:'Asosiasi', DI:'Direksi',
};
// Shows "CP · Perush." inline — always readable, no hover needed
const typeChip = code => \`<span class="chip" title="\${INV_TYPE[code] ?? code}" style="white-space:nowrap">\${esc(code)}<span style="color:var(--muted);font-weight:400;margin-left:3px">\${INV_TYPE_SHORT[code] ? '· '+INV_TYPE_SHORT[code] : ''}</span></span>\`;
const localForeignBadge2 = lf => \`<span class="badge badge-\${lf}" title="\${lf==='A'?'Asing (Foreign investor / global custodian)':'Lokal (Investor WNI / perusahaan Indonesia)'}">\${lf==='A'?'Asing':'Lokal'}</span>\`;
function toggleLegend() {
  const p = document.getElementById('legend-panel');
  p.style.display = p.style.display === 'none' ? 'block' : 'none';
}

let sigmaInstance = null;
let graphData = null;
let washLoaded = false;
let instLoaded = false;
let anomLoaded = false;
let networkLoaded = false;
let instChart = null;
let kvdChart = null;

// ── Persona VI strategic context (fetched once, shared by all tabs) ────────────
let _sCtx = null;
async function ensureSCtx() {
  if (_sCtx) return _sCtx;
  try { _sCtx = await fetch('/api/strategic-context').then(r => r.json()); } catch {}
  return _sCtx;
}
function getActor(pm) { return (_sCtx && _sCtx.actors) ? _sCtx.actors.find(function(a) { return a.pModule === pm; }) : null; }

function renderStrategicBanner(items) {
  if (!items || !items.length) return '';
  return '<div style="background:rgba(88,166,255,.06);border:1px solid rgba(88,166,255,.2);border-radius:6px;padding:7px 12px;margin-bottom:12px;font-size:11px;line-height:1.6">' +
    items.map(function(it) {
      return '<span style="color:var(--accent);font-weight:600">' + it.tag + '</span> ' + it.msg;
    }).join('<br>') +
  '</div>';
}

// ── Tab switching ──────────────────────────────────────────────────────────────
function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t,i) => t.classList.toggle('active', ['emiten','investor','foreign','anomalies','network','concentration','wash','institutions'][i] === name));
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');
  ensureSCtx();  // warm cache; tabs read _sCtx when they render
  if (name === 'wash' && !washLoaded) { washLoaded = true; loadWashScreener(); }
  if (name === 'institutions' && !instLoaded) { instLoaded = true; loadInstitutions(); loadKnownVsDark(); }
  if (name === 'anomalies' && !anomLoaded) { anomLoaded = true; autoLoadAnomalies(); }
  if (name === 'network' && !networkLoaded) { networkLoaded = true; loadNetwork(); }
  if (name === 'foreign') { loadDailyFlow(); loadForeignMarketTrend(); loadForeign(); }
}

// ── Utils ──────────────────────────────────────────────────────────────────────
const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const fmtPct = v => (v != null ? (v > 0 ? '+' : '') + v.toFixed(2) + '%' : '—');
const badge = (cls, label) => \`<span class="badge badge-\${cls}">\${esc(label)}</span>\`;
const localForeignBadge = lf => badge(lf, lf === 'A' ? 'Asing' : 'Lokal');

function gotoInvestor(name) {
  document.getElementById('investor-name').value = name;
  switchTab('investor');
  loadInvestor();
}

function gotoEmiten(code) {
  document.getElementById('emiten-code').value = code;
  switchTab('emiten');
  loadEmiten();
}

function priceChip(pct, event) {
  if (pct == null) return '<span style="color:var(--muted)">…</span>';
  var sign = pct >= 0 ? '+' : '';
  var label = sign + pct.toFixed(1) + '%';
  if (pct > 100) return '<b style="color:#f85149">⚠ ' + label + '</b>';
  if (pct > 50 && (event === 'NEW' || event === 'INCREASE')) return '<span style="color:#e3b341">⚠ ' + label + '</span>';
  if (pct > 30) return '<span style="color:#e3b341">' + label + '</span>';
  if (pct >= 5) return '<span style="color:#3fb950">' + label + '</span>';
  if (pct <= -5) return '<span style="color:#f85149">' + label + '</span>';
  return '<span style="color:var(--muted)">' + label + '</span>';
}

// ── Anomaly sort + filter state ────────────────────────────────────────────────
var _anomRows = null;
var _anomPriceMap = null;
var _anomLabel = '';
var _anomMinDelta = '2';
var _anomSortCol = null;  // 'pct_curr' | 'delta_pct' | 'price_30d'
var _anomSortDir = -1;    // -1 = desc (biggest first)
var _anomFlagsOnly = false;
var _anomVelMap = null;   // { [share_code]: { trend, latestCount, prevCount } }

function sortArrow(col) {
  if (_anomSortCol !== col) return '<span style="color:var(--muted);font-size:9px"> ⇅</span>';
  return (_anomSortDir === 1 ? ' ↑' : ' ↓');
}

function sortAnom(col) {
  if (_anomSortCol === col) { _anomSortDir *= -1; }
  else { _anomSortCol = col; _anomSortDir = -1; }
  document.getElementById('anom-result').innerHTML = renderAnomalyTable(_anomRows, _anomPriceMap, _anomLabel, _anomMinDelta, _anomVelMap);
}

function toggleAnomalyFlags() {
  _anomFlagsOnly = !_anomFlagsOnly;
  document.getElementById('anom-result').innerHTML = renderAnomalyTable(_anomRows, _anomPriceMap, _anomLabel, _anomMinDelta, _anomVelMap);
}

function renderAnomalyTable(rows, priceMap, label, minDelta, velMap) {
  if (!rows) return '<div class="empty">No data</div>';

  // Count flags on full set
  var flags = rows.filter(function(r) {
    return priceMap && priceMap[r.share_code] != null && priceMap[r.share_code] > 50
        && (r.event === 'NEW' || r.event === 'INCREASE');
  }).length;

  // Filter
  var display = _anomFlagsOnly
    ? rows.filter(function(r) { return priceMap && priceMap[r.share_code] != null && priceMap[r.share_code] > 50 && (r.event === 'NEW' || r.event === 'INCREASE'); })
    : rows.slice();

  // Sort
  if (_anomSortCol) {
    display.sort(function(a, b) {
      var av, bv;
      if (_anomSortCol === 'price_30d') {
        av = (priceMap && priceMap[a.share_code] != null) ? priceMap[a.share_code] : -Infinity;
        bv = (priceMap && priceMap[b.share_code] != null) ? priceMap[b.share_code] : -Infinity;
      } else {
        av = a[_anomSortCol] != null ? a[_anomSortCol] : -Infinity;
        bv = b[_anomSortCol] != null ? b[_anomSortCol] : -Infinity;
      }
      return (av - bv) * _anomSortDir;
    });
  }

  var flagBadge = flags > 0
    ? ' <span onclick="toggleAnomalyFlags()" style="cursor:pointer;text-decoration:underline;font-weight:700;color:' + (_anomFlagsOnly ? '#3fb950' : '#f85149') + '">'
      + (_anomFlagsOnly ? '✓ ' + display.length + '/' + rows.length + ' flagged (click to reset)' : '⚠ ' + flags + ' manipulation flag' + (flags > 1 ? 's' : '') + ' (click to filter)')
      + '</span>'
    : '';

  var thStyle = 'style="text-align:right;cursor:pointer;user-select:none"';
  var hasVel = velMap && Object.keys(velMap).length > 0;
  return '<div class="card">'
    + '<div style="margin-bottom:8px;font-size:11px;color:var(--muted)">'
    + rows.length + ' anomali · NEW/EXIT = >1% threshold cross · INCREASE/DECREASE ≥ ' + minDelta + '% · <b>' + esc(label) + '</b>' + flagBadge
    + '</div>'
    + '<table>'
    + '<tr>'
    + '<th>Event</th><th>Emiten</th><th>Investor</th>'
    + '<th ' + thStyle + ' data-col="pct_curr" onclick="sortAnom(this.dataset.col)">Curr %' + sortArrow('pct_curr') + '</th>'
    + '<th ' + thStyle + ' data-col="delta_pct" onclick="sortAnom(this.dataset.col)">Delta' + sortArrow('delta_pct') + '</th>'
    + '<th ' + thStyle + ' data-col="price_30d" onclick="sortAnom(this.dataset.col)">Price 30d' + sortArrow('price_30d') + '</th>'
    + (hasVel ? '<th style="text-align:center">Trend</th>' : '')
    + '</tr>'
    + (display.length ? display.map(function(r) {
        var p5a = getActor('P5');
        var wt = (p5a && p5a.detail && p5a.detail.watchTickers) ? p5a.detail.watchTickers : [];
        var isWatch = wt.indexOf(r.share_code) !== -1;
        var STATE_KW = ['ASABRI','DJS KETENAGAKERJAAN','TASPEN','DANANTARA','INDONESIA INVESTMENT AUTHORITY','LPI','INA '];
        var nm = (r.investor_name || '').toUpperCase();
        var isState = STATE_KW.some(function(k) { return nm.indexOf(k) !== -1; });
        var p7a = getActor('P7');
        var danDeploying = p7a && p7a.detail && (p7a.detail.danantaraStatus === 'deploying' || p7a.detail.danantaraStatus === 'deployed');
        var vel = hasVel && velMap[r.share_code];
        var trendCell = '';
        if (hasVel) {
          if (vel) {
            var trendColor = vel.trend === 'escalating' ? '#f85149' : vel.trend === 'resolving' ? '#3fb950' : '#d29922';
            var trendIcon = vel.trend === 'escalating' ? '↑' : vel.trend === 'resolving' ? '↓' : '→';
            trendCell = '<td style="text-align:center"><span style="color:' + trendColor + ';font-size:11px;font-weight:700" title="' + vel.latestCount + ' flags (prev ' + vel.prevCount + ')">' + trendIcon + ' ' + vel.trend.slice(0,3).toUpperCase() + '</span></td>';
          } else {
            trendCell = '<td style="text-align:center;color:var(--muted)">—</td>';
          }
        }
        return '<tr>'
          + '<td>' + badge(r.event, r.event) + '</td>'
          + '<td style="font-weight:600;cursor:pointer;color:var(--accent)" data-code="' + esc(r.share_code) + '" onclick="gotoEmiten(this.dataset.code)">'
          + esc(r.share_code)
          + (isWatch ? ' <span style="background:rgba(219,109,40,.2);color:#db6d28;border-radius:3px;padding:0 4px;font-size:9px;font-weight:700">P5</span>' : '')
          + '</td>'
          + '<td style="font-size:11px;cursor:pointer;color:var(--accent)" data-inv="' + esc(r.investor_name) + '" onclick="gotoInvestor(this.dataset.inv)">'
          + esc(r.investor_name)
          + (isState && danDeploying ? ' <span style="background:rgba(163,113,247,.2);color:#a371f7;border-radius:3px;padding:0 4px;font-size:9px;font-weight:700">P7</span>' : '')
          + '</td>'
          + '<td style="text-align:right">' + (r.pct_curr != null ? r.pct_curr.toFixed(2) + '%' : '—') + '</td>'
          + '<td style="text-align:right" class="' + (r.delta_pct > 0 ? 'delta-pos' : r.delta_pct < 0 ? 'delta-neg' : '') + '">' + (r.delta_pct != null ? fmtPct(r.delta_pct) : '—') + '</td>'
          + '<td style="text-align:right">' + (priceMap ? priceChip(priceMap[r.share_code] != null ? priceMap[r.share_code] : null, r.event) : '<span style="color:var(--muted)">…</span>') + '</td>'
          + trendCell
          + '</tr>';
      }).join('')
      : '<tr><td colspan="' + (hasVel ? '7' : '6') + '" style="text-align:center;padding:12px;color:var(--muted)">No flagged rows</td></tr>')
    + '</table>'
    + '</div>';
}

function pctBar(pct, color) {
  return \`<div class="pct-bar"><div class="pct-bar-fill" style="width:\${Math.min(pct,100)}%;background:\${color}"></div></div>\`;
}

// ── Stats ──────────────────────────────────────────────────────────────────────
async function loadStats() {
  try {
    const s = await fetch('/api/ownership/stats').then(r => r.json());
    document.getElementById('db-stats').innerHTML =
      s.total_rows > 0
        ? \`<div>\${s.total_rows.toLocaleString()} rows · \${s.emiten_count} emiten · \${s.investor_count} investors</div>
           <div>Months: \${s.months.map(m => \`<span class="chip">\${m.slice(0,7)}</span>\`).join('')}</div>
           <div style="margin-top:2px">Latest: <b>\${s.latest_date}</b></div>\`
        : '<span style="color:var(--red)">No data — run: bun scripts/sync-ksei-ownership.ts --backfill</span>';
  } catch { document.getElementById('db-stats').textContent = 'Error loading stats'; }
}

// ── Emiten view ────────────────────────────────────────────────────────────────
async function loadEmiten() {
  const code = document.getElementById('emiten-code').value.trim().toUpperCase();
  const date = document.getElementById('emiten-date').value;
  if (!code) { alert('Masukkan kode emiten'); return; }
  const el = document.getElementById('emiten-result');
  el.innerHTML = '<div class="empty">Loading…</div>';

  const qs = new URLSearchParams({ code });
  if (date) qs.set('date', date + '-28');

  try {
    const { holders, deltas, date: d } = await fetch('/api/ownership/emiten?' + qs).then(r => r.json());
    if (!holders?.length) { el.innerHTML = '<div class="empty">Tidak ada data. Coba jalankan sync dulu.</div>'; return; }

    const foreignPct = holders.filter(h => h.local_foreign === 'A').reduce((s, h) => s + h.pct, 0);
    const localPct = holders.filter(h => h.local_foreign === 'L').reduce((s, h) => s + h.pct, 0);
    const deltaMap = Object.fromEntries(deltas.map(d => [d.investor_name, d]));

    const msciDropped = {
      BRPT: 'Standard Index — full exit',
      BRMS: 'Standard → Small Cap downgrade',
      AVIA: 'Small Cap deleted',
      CTRA: 'Small Cap deleted',
      MTEL: 'Small Cap deleted',
      EMTK: 'Small Cap deleted',
      RAJA: 'Small Cap deleted',
      WIFI: 'Small Cap deleted',
    };
    const msciDropLabel = msciDropped[code];

    el.innerHTML = \`
      <div class="card" style="margin-bottom:12px">
        \${msciDropLabel ? \`<div style="background:rgba(220,50,50,.12);border:1px solid var(--red);border-radius:4px;padding:5px 10px;font-size:11px;margin-bottom:10px;display:flex;align-items:center;gap:8px"><span style="color:var(--red);font-weight:700">⚠ MSCI REMOVED Nov 30 2026</span><span style="color:var(--muted)">\${msciDropLabel} · effective Dec 1 2026 · forced-sell window active</span></div>\` : ''}
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <div>
            <span style="font-size:20px;font-weight:700">\${esc(code)}</span>
            <span style="color:var(--muted);margin-left:8px;font-size:12px">\${esc(holders[0]?.issuer_name)} · \${esc(d)}</span>
          </div>
          <div style="display:flex;gap:16px;text-align:right">
            <div><div style="font-size:18px;font-weight:700;color:var(--asing)">\${foreignPct.toFixed(1)}%</div><div style="font-size:10px;color:var(--muted)">Asing</div></div>
            <div><div style="font-size:18px;font-weight:700;color:var(--lokal)">\${localPct.toFixed(1)}%</div><div style="font-size:10px;color:var(--muted)">Lokal</div></div>
            <div><div style="font-size:18px;font-weight:700">\${holders.length}</div><div style="font-size:10px;color:var(--muted)">Holders >1%</div></div>
          </div>
        </div>
        <div style="display:flex;height:8px;border-radius:4px;overflow:hidden">
          <div style="width:\${foreignPct}%;background:var(--asing)"></div>
          <div style="width:\${localPct}%;background:var(--lokal)"></div>
          <div style="flex:1;background:var(--border)"></div>
        </div>
        <div style="font-size:10px;color:var(--muted);margin-top:4px">
          \${foreignPct.toFixed(1)}% asing · \${localPct.toFixed(1)}% lokal (disclosed >1%) · sisa: float/unknown
        </div>
      </div>
      <div class="card">
        <table>
          <tr><th>Investor</th><th>Type</th><th>L/A</th><th>Nationality</th><th style="text-align:right">%</th><th style="text-align:right">Delta</th><th>Event</th></tr>
          \${holders.map(h => {
            const dl = deltaMap[h.investor_name];
            const delta = dl?.delta_pct;
            const ev = dl?.event ?? '';
            return \`<tr>
              <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span style="font-weight:500;cursor:pointer;color:var(--accent)" data-inv="\${esc(h.investor_name)}" title="\${esc(h.investor_name)}" onclick="gotoInvestor(this.dataset.inv)">\${esc(h.investor_name)}</span></td>
              <td>\${typeChip(h.investor_type)}</td>
              <td>\${localForeignBadge2(h.local_foreign)}</td>
              <td style="color:var(--muted)">\${esc(h.nationality)}</td>
              <td style="text-align:right;font-weight:600">\${h.pct.toFixed(2)}%\${pctBar(h.pct, h.local_foreign === 'A' ? 'var(--asing)' : 'var(--lokal)' )}</td>
              <td style="text-align:right" class="\${delta > 0 ? 'delta-pos' : delta < 0 ? 'delta-neg' : ''}">\${delta != null ? fmtPct(delta) : '—'}</td>
              <td>\${ev ? badge(ev, ev) : ''}</td>
            </tr>\`;
          }).join('')}
        </table>
      </div>\`;
    loadEmitenHistory(code);

    if (msciDropLabel) {
      const newsEl = document.createElement('div');
      newsEl.id = 'msci-watch-news';
      newsEl.innerHTML = '<div style="color:var(--muted);font-size:11px;padding:6px 0">↻ Memuat berita MSCI terkait ' + esc(code) + '…</div>';
      el.appendChild(newsEl);
      fetch('/api/ownership/msci-watch?code=' + encodeURIComponent(code))
        .then(r => r.json())
        .then(({ headlines, updatedAt, note }) => {
          if (!headlines?.length) {
            newsEl.innerHTML = '<div style="color:var(--muted);font-size:10px;padding:4px 0">' + (note ?? 'Tidak ada berita terbaru ditemukan.') + '</div>';
            return;
          }
          const ago = updatedAt ? Math.round((Date.now() - new Date(updatedAt).getTime()) / 60000) + 'min lalu' : '';
          newsEl.innerHTML = '<div class="card" style="margin-top:8px;padding:10px 12px">'
            + '<div style="font-size:10px;color:var(--muted);margin-bottom:6px;display:flex;justify-content:space-between"><span style="font-weight:600;color:var(--orange)">📡 MSCI Watch — ' + esc(code) + '</span><span>' + ago + '</span></div>'
            + headlines.slice(0, 4).map(h =>
                '<div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid var(--border)">'
                + '<a href="' + h.url + '" target="_blank" style="color:var(--fg);font-size:11px;font-weight:500;text-decoration:none">' + esc(h.headline) + '</a>'
                + '<div style="font-size:9px;color:var(--muted);margin-top:2px">' + esc(h.source) + ' · ' + esc(h.date) + '</div>'
                + '</div>'
              ).join('')
            + '</div>';
        })
        .catch(() => { newsEl.innerHTML = ''; });
    }
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

// ── Investor view ──────────────────────────────────────────────────────────────
async function loadInvestor() {
  const name = document.getElementById('investor-name').value.trim();
  const date = document.getElementById('investor-date').value;
  if (!name) { alert('Masukkan nama investor'); return; }
  const el = document.getElementById('investor-result');
  el.innerHTML = '<div class="empty">Loading…</div>';

  const qs = new URLSearchParams({ name });
  if (date) qs.set('date', date + '-28');

  try {
    const rows = await fetch('/api/ownership/investor?' + qs).then(r => r.json());
    if (!rows?.length) { el.innerHTML = '<div class="empty">Tidak ditemukan.</div>'; return; }

    el.innerHTML = \`<div class="card">
      <div style="margin-bottom:10px">
        <span style="font-weight:600">\${esc(rows[0]?.investor_name)}</span>
        <span class="badge badge-\${rows[0]?.local_foreign}" style="margin-left:8px">\${rows[0]?.local_foreign === 'A' ? 'Asing' : 'Lokal'}</span>
        <span style="color:var(--muted);margin-left:8px;font-size:11px">\${esc(rows[0]?.nationality)} · \${rows.length} emiten</span>
      </div>
      <table>
        <tr><th>Emiten</th><th>Perusahaan</th><th style="text-align:right">%</th></tr>
        \${rows.map(r => \`<tr>
          <td style="font-weight:600;cursor:pointer;color:var(--accent)" onclick="document.getElementById('emiten-code').value='\${r.share_code}';switchTab('emiten');loadEmiten()">\${esc(r.share_code)}</td>
          <td style="color:var(--muted);max-width:200px;overflow:hidden;text-overflow:ellipsis">\${esc(r.issuer_name)}</td>
          <td style="text-align:right">\${r.pct.toFixed(2)}%\${pctBar(r.pct, r.local_foreign === 'A' ? 'var(--asing)' : 'var(--lokal)')}</td>
        </tr>\`).join('')}
      </table>
    </div>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

// ── Foreign heat ───────────────────────────────────────────────────────────────
async function loadForeign() {
  const date = document.getElementById('foreign-date').value;
  const qs = new URLSearchParams();
  if (date) qs.set('date', date + '-28');
  const el = document.getElementById('foreign-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  loadForeignMovers(date);

  try {
    let rows = await fetch('/api/ownership/foreign?' + qs).then(r => r.json());
    const tickers = SECTOR_TICKERS[foreignTrendSector];
    if (foreignTrendSector === 'other') {
      const allDefined = Object.values(SECTOR_TICKERS).flat();
      rows = rows.filter(r => !allDefined.includes(r.share_code));
    } else if (tickers) {
      rows = rows.filter(r => tickers.includes(r.share_code));
    }

    if (!rows?.length) { el.innerHTML = '<div class="empty">Tidak ada data.</div>'; return; }

    el.innerHTML = \`<div class="card">
      <div style="margin-bottom:8px;font-size:11px;color:var(--muted)">\${rows.length} emiten · sorted by foreign %</div>
      <table>
        <tr><th>Emiten</th><th>Perusahaan</th><th style="text-align:right">Asing %</th><th style="text-align:right">Lokal %</th><th>Top Asing</th></tr>
        \${rows.slice(0, 100).map(r => \`<tr>
          <td style="font-weight:600;cursor:pointer;color:var(--accent)" onclick="document.getElementById('emiten-code').value='\${r.share_code}';switchTab('emiten');loadEmiten()">\${esc(r.share_code)}</td>
          <td style="color:var(--muted);font-size:11px">\${esc(r.issuer_name)}</td>
          <td style="text-align:right">
            <span style="color:var(--asing);font-weight:600">\${r.foreign_pct.toFixed(1)}%</span>
            \${pctBar(r.foreign_pct, 'var(--asing)')}
          </td>
          <td style="text-align:right">
            <span style="color:var(--lokal)">\${r.local_pct.toFixed(1)}%</span>
          </td>
          <td style="font-size:11px;cursor:pointer;color:var(--accent)" data-inv="\${esc(r.top_foreign_investor)}" onclick="gotoInvestor(this.dataset.inv)">\${esc(r.top_foreign_investor)}</td>
        </tr>\`).join('')}
      </table>
    </div>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

// ── Emiten history chart ───────────────────────────────────────────────────────
let historyChart = null;
async function loadEmitenHistory(code) {
  const wrap = document.getElementById('emiten-history');
  try {
    const rows = await fetch('/api/ownership/emiten-history?code=' + encodeURIComponent(code)).then(r => r.json());
    if (!rows?.length) { wrap.style.display = 'none'; return; }
    wrap.style.display = 'block';
    const labels = rows.map(r => r.date.slice(0, 7));
    const fData = rows.map(r => r.foreign_pct);
    const lData = rows.map(r => r.local_pct);
    if (historyChart) { historyChart.destroy(); historyChart = null; }
    const ctx = document.getElementById('history-chart').getContext('2d');
    historyChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          { label: 'Asing %', data: fData, borderColor: '#58a6ff', backgroundColor: 'rgba(88,166,255,0.08)', tension: 0.3, pointRadius: 4, pointHoverRadius: 6 },
          { label: 'Lokal %', data: lData, borderColor: '#3fb950', backgroundColor: 'rgba(63,185,80,0.08)', tension: 0.3, pointRadius: 4, pointHoverRadius: 6 },
        ],
      },
      options: {
        responsive: true,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: '#7d8590', font: { size: 11 } } },
          tooltip: { backgroundColor: '#161b22', borderColor: '#30363d', borderWidth: 1, titleColor: '#e6edf3', bodyColor: '#7d8590' },
        },
        scales: {
          x: { ticks: { color: '#7d8590', font: { size: 10 } }, grid: { color: '#21262d' } },
          y: { ticks: { color: '#7d8590', font: { size: 10 }, callback: v => v + '%' }, grid: { color: '#21262d' }, min: 0 },
        },
      },
    });
  } catch { wrap.style.display = 'none'; }
}

// ── Daily net foreign flow panel ───────────────────────────────────────────────
var dailyFlowChart = null;
var dailyFlowLoaded = false;

async function loadDailyFlow() {
  if (dailyFlowLoaded) return;
  dailyFlowLoaded = true;
  var loading = document.getElementById('daily-flow-loading');
  var canvas = document.getElementById('daily-flow-chart');
  var stocksDiv = document.getElementById('daily-flow-stocks');
  var badge = document.getElementById('daily-flow-badge');
  var dateNote = document.getElementById('daily-flow-date-note');
  try {
    var data = await fetch('/api/ownership/daily-flow').then(function(r) { return r.json(); });
    var agg = data.aggregate || [];
    var perStock = data.perStock;

    // ── Aggregate bar chart ──────────────────────────────────────────────────
    if (agg.length > 0) {
      loading.style.display = 'none';
      canvas.style.display = 'block';
      var labels = agg.map(function(r) { return r.date.slice(5); }); // MM-DD
      var values = agg.map(function(r) { return r.value; });
      var bgColors = values.map(function(v) {
        if (v >= 500) return 'rgba(63,185,80,0.9)';
        if (v >= 0)   return 'rgba(63,185,80,0.5)';
        if (v >= -500) return 'rgba(248,81,73,0.5)';
        return 'rgba(248,81,73,0.9)';
      });
      var latest = agg[agg.length - 1];
      var latestSign = latest.value >= 0 ? '+' : '';
      badge.textContent = latestSign + latest.value.toFixed(0) + ' IDR Bn (' + latest.date + ')';
      badge.style.background = latest.value >= 0 ? 'rgba(63,185,80,0.2)' : 'rgba(248,81,73,0.2)';
      badge.style.color = latest.value >= 0 ? 'var(--green)' : 'var(--red)';
      if (dailyFlowChart) { dailyFlowChart.destroy(); dailyFlowChart = null; }
      var ctx = canvas.getContext('2d');
      dailyFlowChart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [{
            label: 'Net Foreign IDR Bn',
            data: values,
            backgroundColor: bgColors,
            borderRadius: 2,
          }],
        },
        options: {
          responsive: true,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#161b22', borderColor: '#30363d', borderWidth: 1,
              titleColor: '#e6edf3', bodyColor: '#7d8590',
              callbacks: {
                label: function(c) {
                  var v = c.parsed.y;
                  return (v >= 0 ? '+' : '') + v.toFixed(0) + ' IDR Bn' + (Math.abs(v) >= 500 ? ' ⚡' : '');
                }
              }
            },
            annotation: {
              annotations: {
                zeroLine: { type: 'line', yMin: 0, yMax: 0, borderColor: '#30363d', borderWidth: 1 },
                posThresh: { type: 'line', yMin: 500, yMax: 500, borderColor: 'rgba(63,185,80,0.4)', borderWidth: 1, borderDash: [4,4] },
                negThresh: { type: 'line', yMin: -500, yMax: -500, borderColor: 'rgba(248,81,73,0.4)', borderWidth: 1, borderDash: [4,4] },
              }
            }
          },
          scales: {
            x: { ticks: { color: '#7d8590', font: { size: 9 }, maxRotation: 45 }, grid: { color: '#21262d' } },
            y: { ticks: { color: '#7d8590', font: { size: 10 }, callback: function(v) { return v + 'B'; } }, grid: { color: '#21262d' } },
          },
        },
      });
    } else {
      loading.textContent = 'No aggregate flow data yet — runs after 16:05 WIB via idx-closing-check.ts';
    }

    // ── Per-stock table ──────────────────────────────────────────────────────
    if (perStock && (perStock.topInflows && perStock.topInflows.length > 0 || perStock.topOutflows && perStock.topOutflows.length > 0)) {
      stocksDiv.style.display = 'block';
      function flowRow(r) {
        var net = r.foreign_net_idr_mn;
        var col = net >= 0 ? 'var(--green)' : 'var(--red)';
        var sign = net >= 0 ? '+' : '';
        return '<tr>' +
          '<td style="font-weight:600;cursor:pointer;color:var(--accent)" onclick="document.getElementById(\'emiten-code\').value=\'' + r.share_code + '\';switchTab(\'emiten\');loadEmiten()">' + esc(r.share_code) + '</td>' +
          '<td style="text-align:right;color:var(--green)">' + r.foreign_buy_idr_mn.toFixed(0) + '</td>' +
          '<td style="text-align:right;color:var(--red)">' + r.foreign_sell_idr_mn.toFixed(0) + '</td>' +
          '<td style="text-align:right;color:' + col + ';font-weight:600">' + sign + net.toFixed(0) + '</td>' +
          '</tr>';
      }
      var hdr = '<table><tr><th>Ticker</th><th style="text-align:right">Buy</th><th style="text-align:right">Sell</th><th style="text-align:right">Net (IDR Mn)</th></tr>';
      document.getElementById('daily-inflow-table').innerHTML = hdr + (perStock.topInflows || []).map(flowRow).join('') + '</table>';
      document.getElementById('daily-outflow-table').innerHTML = hdr + (perStock.topOutflows || []).map(flowRow).join('') + '</table>';
      dateNote.textContent = 'Data: ' + (perStock.date || '—') + ' · Source: ' + ((perStock.topInflows[0] || perStock.topOutflows[0] || {}).source || 'idx_direct') + ' · Regular board only (~40-60% of headline)';
    } else if (agg.length > 0) {
      stocksDiv.style.display = 'block';
      document.getElementById('daily-inflow-table').innerHTML = '<div class="empty" style="padding:6px;font-size:11px">Per-stock data kosong — jalankan bun scripts/idx-closing-check.ts untuk populate</div>';
      document.getElementById('daily-outflow-table').innerHTML = '';
    }
  } catch(e) { loading.textContent = 'Error: ' + e.message; }
}

// ── Foreign market trend (aggregate 9-month) ───────────────────────────────────
var foreignTrendChart = null;
var foreignTrendData = null;
var foreignTrendSector = 'all';
var SECTOR_TICKERS = {
  finance:   ['BBCA','BBRI','BMRI','BBNI','BJTM','BJBR','BNGA','NISP','MEGA','BRIS','BTPS','ARTO','BBKP','PNBN','BDMN','AGRO','BCIC','BSIM','BNLI'],
  energy:    ['ADRO','PTBA','MEDC','PGAS','ELSA','AKRA','DSSA','ITMG','HRUM','ENRG','RUIS','BUMI','BYAN','MBSS'],
  consumer:  ['INDF','ICBP','MYOR','UNVR','SIDO','CPIN','JPFA','FOOD','MLBI','DLTA','ROTI','AMRT','WMUU','WIIM','SRBI'],
  telco:     ['TLKM','ISAT','EXCL','TBIG','TOWR','MTEL','GOTO','BUKA'],
  materials: ['ANTM','TINS','NIKL','MDKA','BRMS','INCO','PSAB','IFSH','ZINC'],
  property:  ['BSDE','SMRA','CTRA','PWON','LPKR','JRPT','ASRI','DMAS','BEST'],
};

function switchTrendSector(sector) {
  foreignTrendSector = sector;
  document.querySelectorAll('#trend-sector-chips .chip-btn').forEach(function(el) {
    var matches = el.textContent.trim().toLowerCase() === sector || (sector === 'all' && el.textContent.trim() === 'All');
    el.classList.toggle('chip-sel', matches);
  });
  if (foreignTrendData) renderForeignTrendChart();
  if (document.getElementById('foreign-result').innerHTML.trim()) loadForeign();
}

function renderForeignTrendChart() {
  document.querySelectorAll('#trend-sector-chips .chip-btn').forEach(function(el) {
    el.classList.toggle('chip-sel', el.textContent.trim().toLowerCase() === foreignTrendSector);
  });
  var rows = (foreignTrendData && foreignTrendData[foreignTrendSector]) || [];
  var loading = document.getElementById('foreign-trend-loading');
  var canvas = document.getElementById('foreign-trend-chart');
  if (!rows.length) {
    loading.textContent = 'No data for sector.';
    loading.style.display = 'block';
    canvas.style.display = 'none';
    return;
  }
  loading.style.display = 'none';
  canvas.style.display = 'block';
  var labels = rows.map(function(r) { return r.date.slice(0, 7); });
  var fData = rows.map(function(r) { return r.avg_foreign_pct; });
  var lData = rows.map(function(r) { return r.avg_local_pct; });
  if (foreignTrendChart) { foreignTrendChart.destroy(); foreignTrendChart = null; }
  var ctx = canvas.getContext('2d');
  foreignTrendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        { label: 'Rata-rata Asing %', data: fData, borderColor: '#58a6ff', backgroundColor: 'rgba(88,166,255,0.08)', tension: 0.3, pointRadius: 4, pointHoverRadius: 6 },
        { label: 'Rata-rata Lokal %', data: lData, borderColor: '#3fb950', backgroundColor: 'rgba(63,185,80,0.08)', tension: 0.3, pointRadius: 4, pointHoverRadius: 6 },
      ],
    },
    options: {
      responsive: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: '#7d8590', font: { size: 11 } } },
        tooltip: {
          backgroundColor: '#161b22', borderColor: '#30363d', borderWidth: 1,
          titleColor: '#e6edf3', bodyColor: '#7d8590',
          callbacks: { label: function(c) { return c.dataset.label + ': ' + c.parsed.y.toFixed(2) + '%'; } },
        },
      },
      scales: {
        x: { ticks: { color: '#7d8590', font: { size: 10 } }, grid: { color: '#21262d' } },
        y: { ticks: { color: '#7d8590', font: { size: 10 }, callback: function(v) { return v + '%'; } }, grid: { color: '#21262d' }, min: 0, max: 100 },
      },
    },
  });
}

async function loadForeignMarketTrend() {
  if (foreignTrendData) { renderForeignTrendChart(); return; }
  var loading = document.getElementById('foreign-trend-loading');
  try {
    foreignTrendData = await fetch('/api/ownership/foreign-trend').then(function(r) { return r.json(); });
    if (!foreignTrendData || !foreignTrendData.all) { loading.textContent = 'No trend data.'; return; }
    renderForeignTrendChart();
  } catch (e) { loading.textContent = 'Error: ' + e.message; }
}

// ── Foreign movers ─────────────────────────────────────────────────────────────
async function loadForeignMovers(date) {
  const el = document.getElementById('foreign-movers-result');
  el.innerHTML = '<div class="empty" style="padding:8px">Loading movers…</div>';
  try {
    const qs = new URLSearchParams({ min_delta: '1' });
    if (date) qs.set('date', date + '-28');
    const rows = await fetch('/api/ownership/foreign-movers?' + qs).then(r => r.json());
    if (!rows?.length) { el.innerHTML = ''; return; }
    const inflows = rows.filter(r => r.delta > 0).slice(0, 8);
    const outflows = rows.filter(r => r.delta < 0).slice(0, 8);
    el.innerHTML = \`<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
      <div class="card">
        <h3 style="color:var(--asing)">▲ Foreign Inflow (MoM)</h3>
        <table>
          <tr><th>Emiten</th><th style="text-align:right">Sebelum</th><th style="text-align:right">Sekarang</th><th style="text-align:right">Delta</th></tr>
          \${inflows.map(r => \`<tr>
            <td style="font-weight:600;cursor:pointer;color:var(--accent)" onclick="document.getElementById('emiten-code').value='\${r.share_code}';switchTab('emiten');loadEmiten()">\${esc(r.share_code)}</td>
            <td style="text-align:right;color:var(--muted)">\${r.prev_fpct.toFixed(1)}%</td>
            <td style="text-align:right">\${r.curr_fpct.toFixed(1)}%</td>
            <td style="text-align:right;font-weight:600" class="delta-pos">+\${r.delta.toFixed(2)}%</td>
          </tr>\`).join('')}
        </table>
      </div>
      <div class="card">
        <h3 style="color:var(--red)">▼ Foreign Outflow (MoM)</h3>
        <table>
          <tr><th>Emiten</th><th style="text-align:right">Sebelum</th><th style="text-align:right">Sekarang</th><th style="text-align:right">Delta</th></tr>
          \${outflows.map(r => \`<tr>
            <td style="font-weight:600;cursor:pointer;color:var(--accent)" onclick="document.getElementById('emiten-code').value='\${r.share_code}';switchTab('emiten');loadEmiten()">\${esc(r.share_code)}</td>
            <td style="text-align:right;color:var(--muted)">\${r.prev_fpct.toFixed(1)}%</td>
            <td style="text-align:right">\${r.curr_fpct.toFixed(1)}%</td>
            <td style="text-align:right;font-weight:600" class="delta-neg">\${r.delta.toFixed(2)}%</td>
          </tr>\`).join('')}
        </table>
      </div>
    </div>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

// ── Anomalies ──────────────────────────────────────────────────────────────────
async function autoLoadAnomalies() {
  const minDelta = document.getElementById('anom-min-delta').value || '2';
  const el = document.getElementById('anom-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  _anomSortCol = null; _anomSortDir = -1; _anomFlagsOnly = false;
  try {
    const rows = await fetch('/api/ownership/anomalies?min_delta=' + minDelta).then(r => r.json());
    if (!rows?.length) { el.innerHTML = '<div class="empty">Tidak ada anomali.</div>'; return; }
    const firstDate = rows[0]?.date ?? '';
    if (firstDate) document.getElementById('anom-date').value = firstDate.slice(0,7);
    _anomRows = rows; _anomLabel = firstDate; _anomMinDelta = minDelta;
    el.innerHTML = renderAnomalyTable(rows, null, firstDate, minDelta, null);
    const codes = [...new Set(rows.map(r => r.share_code))].join(',');
    const [pm, velArr] = await Promise.all([
      fetch('/api/ownership/price-impact?codes=' + encodeURIComponent(codes) + '&date=' + encodeURIComponent(firstDate)).then(r => r.json()),
      fetch('/api/ownership/flag-velocity?codes=' + encodeURIComponent(codes)).then(r => r.json()).catch(() => []),
    ]);
    _anomPriceMap = pm;
    _anomVelMap = Object.fromEntries((velArr || []).map(v => [v.share_code, v]));
    el.innerHTML = renderAnomalyTable(rows, pm, firstDate, minDelta, _anomVelMap);
  } catch (e) { el.innerHTML = '<div class="empty">Error: ' + e.message + '</div>'; }
}

async function loadAnomalies() {
  const date = document.getElementById('anom-date').value;
  const minDelta = document.getElementById('anom-min-delta').value || '2';
  const qs = new URLSearchParams({ min_delta: minDelta });
  if (date) qs.set('date', date + '-28');
  const el = document.getElementById('anom-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  _anomSortCol = null; _anomSortDir = -1; _anomFlagsOnly = false;
  try {
    await ensureSCtx();
    const rows = await fetch('/api/ownership/anomalies?' + qs).then(r => r.json());
    if (!rows?.length) { el.innerHTML = '<div class="empty">Tidak ada anomali.</div>'; return; }
    const snapshotDate = rows[0]?.date ?? (date ? date + '-28' : '');
    _anomRows = rows; _anomLabel = snapshotDate; _anomMinDelta = minDelta;

    // Build strategic banner for anomalies tab
    const bannerItems = [];
    const p5 = getActor('P5');
    const p7 = getActor('P7');
    if (p5 && p5.detail) {
      const ev0 = (p5.detail.upcomingEvents || [])[0];
      const wt = p5.detail.watchTickers || [];
      if (ev0 && ev0.daysAway <= 21) bannerItems.push({ tag: '[P5]', msg: ev0.name + ' T-' + ev0.daysAway + 'd — anomali pada ticker watch list = expected mechanical outflow.' });
      if (wt.length) bannerItems.push({ tag: '[P5]', msg: 'Watch tickers: <b>' + wt.join(', ') + '</b> (index removal — perubahan delta expected, bukan stress).' });
    }
    if (p7 && p7.detail && (p7.detail.danantaraStatus === 'deploying' || p7.detail.danantaraStatus === 'deployed')) {
      bannerItems.push({ tag: '[P7]', msg: 'Danantara ' + p7.detail.danantaraStatus + ' ($' + (p7.detail.offshoreAum != null ? p7.detail.offshoreAum.toFixed(1) : '?') + 'B) — BUMN bloc anomali beli besar bisa state-directed, bukan stress signal.' });
    }
    const banner = renderStrategicBanner(bannerItems);

    el.innerHTML = banner + renderAnomalyTable(rows, null, snapshotDate, minDelta, null);
    const codes = [...new Set(rows.map(r => r.share_code))].join(',');
    const [pm, velArr, flagDiff, coordData] = await Promise.all([
      fetch('/api/ownership/price-impact?codes=' + encodeURIComponent(codes) + '&date=' + encodeURIComponent(snapshotDate)).then(r => r.json()),
      fetch('/api/ownership/flag-velocity?codes=' + encodeURIComponent(codes)).then(r => r.json()).catch(() => []),
      fetch('/api/ownership/flag-diff?min_delta=' + minDelta).then(r => r.json()).catch(() => null),
      fetch('/api/ownership/coordination-score').then(r => r.json()).catch(() => null),
    ]);
    _anomPriceMap = pm;
    _anomVelMap = Object.fromEntries((velArr || []).map(v => [v.share_code, v]));

    // Build flag-diff chip
    var diffChip = '';
    if (flagDiff && flagDiff.date) {
      var deltaCount = flagDiff.newFlags.length - flagDiff.resolvedFlags.length;
      var diffColor = deltaCount > 0 ? '#f85149' : deltaCount < 0 ? '#3fb950' : '#d29922';
      var diffSign = deltaCount > 0 ? '+' : '';
      diffChip = '<div style="background:rgba(13,17,23,.6);border:1px solid var(--border);border-radius:6px;padding:6px 10px;margin-bottom:8px;font-size:11px;display:flex;gap:12px;align-items:center">'
        + '<span style="color:var(--muted)">Flag diff ' + esc(flagDiff.prevDate) + ' → ' + esc(flagDiff.date) + '</span>'
        + '<span style="color:#f85149;font-weight:700">+' + flagDiff.newFlags.length + ' new</span>'
        + '<span style="color:#3fb950;font-weight:700">-' + flagDiff.resolvedFlags.length + ' resolved</span>'
        + '<span style="color:' + diffColor + ';font-weight:700">net ' + diffSign + deltaCount + '</span>'
        + '<span style="color:var(--muted)">' + flagDiff.persistentCount + ' persistent</span>'
        + '</div>';
    }

    // Build coordination scorecard
    var coordChip = '';
    if (coordData && coordData.score != null) {
      var scoreColor = coordData.score >= 50 ? '#f85149' : coordData.score >= 25 ? '#d29922' : '#3fb950';
      var watchHits = coordData.factors.watchTickerFlags.length;
      var cascadeHits = coordData.factors.cascadeEvents.length;
      var washHits = coordData.factors.washStateOverlap.length;
      coordChip = '<div style="background:rgba(13,17,23,.6);border:1px solid ' + scoreColor + ';border-radius:6px;padding:6px 10px;margin-bottom:8px;font-size:11px">'
        + '<div style="display:flex;gap:10px;align-items:center;margin-bottom:4px">'
        + '<span style="font-weight:700;color:' + scoreColor + '">GT Coordination Score: ' + coordData.score + '/80</span>'
        + '<span style="color:var(--muted)">· ' + esc(coordData.date) + '</span>'
        + '</div>'
        + '<div style="display:flex;gap:12px;font-size:10px">'
        + '<span title="Morris-Shin: watch-ticker anomali = investor re-coordination focal point">⚑ Morris-Shin: ' + watchHits + ' watch hits (+' + Math.min(watchHits * 10, 30) + ')</span>'
        + '<span title="Bikhchandani cascade: 3+ foreign EXIT same emiten = rational herding">⇢ Cascade: ' + cascadeHits + ' events (+' + Math.min(cascadeHits * 15, 30) + ')</span>'
        + '<span title="Benabou-Tirole: wash + state-entity BUY = state-directed price support">⬡ Wash+State: ' + washHits + ' overlap (+' + Math.min(washHits * 10, 20) + ')</span>'
        + '</div>'
        + (coordData.flags.length ? '<div style="margin-top:3px;color:' + scoreColor + ';font-size:10px">' + coordData.flags.map(function(f) { return esc(f); }).join(' · ') + '</div>' : '')
        + '</div>';
    }

    // Render main table first
    el.innerHTML = banner + diffChip + coordChip + renderAnomalyTable(rows, pm, snapshotDate, minDelta, _anomVelMap);

    // Fetch and append 3 extended signal panels in parallel
    var dateQs = snapshotDate ? '?date=' + encodeURIComponent(snapshotDate) : '';
    var [coordExits, blockTrades, stfDiv] = await Promise.all([
      fetch('/api/ownership/coordinated-exits' + dateQs + (dateQs ? '&' : '?') + 'min_exits=3').then(function(r) { return r.json(); }).catch(function() { return []; }),
      fetch('/api/ownership/block-trades' + dateQs + (dateQs ? '&' : '?') + 'min_delta=5').then(function(r) { return r.json(); }).catch(function() { return []; }),
      fetch('/api/ownership/state-foreign-divergence' + dateQs).then(function(r) { return r.json(); }).catch(function() { return []; }),
    ]);

    var signalHtml = '';

    // Panel 1: Coordinated EXIT (Bikhchandani cascade)
    if (coordExits && coordExits.length) {
      signalHtml += '<div class="card" style="margin-top:12px">'
        + '<div style="font-size:12px;font-weight:700;margin-bottom:8px;color:#58a6ff">⇢ Coordinated EXIT — Information Cascade (Bikhchandani 1992)</div>'
        + '<div style="font-size:11px;color:var(--muted);margin-bottom:6px">3+ foreign investor EXIT emiten yang sama dalam 1 snapshot = rational herding on common signal</div>'
        + '<table><tr><th>Emiten</th><th>Investor</th><th style="text-align:right"># Exit</th><th>Sellers</th></tr>'
        + coordExits.map(function(e) {
            return '<tr>'
              + '<td style="font-weight:600;cursor:pointer;color:var(--accent)" data-code="' + esc(e.share_code) + '" onclick="gotoEmiten(this.dataset.code)">' + esc(e.share_code) + '</td>'
              + '<td style="font-size:11px;color:var(--muted)">' + esc(e.issuer_name) + '</td>'
              + '<td style="text-align:right"><span style="background:rgba(248,81,73,.15);color:#f85149;border-radius:3px;padding:1px 6px;font-weight:700">' + e.foreign_exit_count + '</span></td>'
              + '<td style="font-size:10px;color:var(--muted)">' + e.investors.slice(0,4).map(function(i) { return esc(i.nationality || i.investor_name.split(' ')[0]); }).join(', ') + (e.investors.length > 4 ? ' +' + (e.investors.length - 4) : '') + '</td>'
              + '</tr>';
          }).join('')
        + '</table></div>';
    }

    // Panel 2: Block Trades (single investor ≥5% move)
    if (blockTrades && blockTrades.length) {
      signalHtml += '<div class="card" style="margin-top:12px">'
        + '<div style="font-size:12px;font-weight:700;margin-bottom:8px;color:#d29922">⬛ Block Trades ≥5% single-investor move</div>'
        + '<div style="font-size:11px;color:var(--muted);margin-bottom:6px">Perubahan besar satu investor dalam satu snapshot — biasanya OTC block trade atau akumulasi/distribusi terstruktur</div>'
        + '<table><tr><th>Event</th><th>Emiten</th><th>Investor</th><th style="text-align:right">Delta</th><th style="text-align:right">Curr%</th></tr>'
        + blockTrades.slice(0, 20).map(function(r) {
            var STATE_KW = ['ASABRI','DJS KETENAGAKERJAAN','TASPEN','DANANTARA','INDONESIA INVESTMENT AUTHORITY','LPI','INA '];
            var nm = (r.investor_name || '').toUpperCase();
            var isState = STATE_KW.some(function(k) { return nm.indexOf(k) !== -1; });
            var lf = r.local_foreign === 'A' ? '<span style="color:#58a6ff;font-size:9px">ASING</span> ' : '<span style="color:#3fb950;font-size:9px">LOKAL</span> ';
            return '<tr>'
              + '<td>' + badge(r.event, r.event) + '</td>'
              + '<td style="font-weight:600;cursor:pointer;color:var(--accent)" data-code="' + esc(r.share_code) + '" onclick="gotoEmiten(this.dataset.code)">' + esc(r.share_code) + '</td>'
              + '<td style="font-size:11px">' + lf
              + '<span style="cursor:pointer;color:var(--accent)" data-inv="' + esc(r.investor_name) + '" onclick="gotoInvestor(this.dataset.inv)">'
              + esc(r.investor_name) + (isState ? ' <span style="background:rgba(163,113,247,.2);color:#a371f7;border-radius:3px;padding:0 3px;font-size:9px">STATE</span>' : '') + '</span></td>'
              + '<td style="text-align:right;font-weight:700;color:' + (r.event === 'EXIT' || r.event === 'DECREASE' ? '#f85149' : '#3fb950') + '">' + (r.event === 'EXIT' || r.event === 'DECREASE' ? '-' : '+') + r.delta_pct.toFixed(2) + '%</td>'
              + '<td style="text-align:right">' + (r.pct_curr != null ? r.pct_curr.toFixed(2) + '%' : '—') + '</td>'
              + '</tr>';
          }).join('')
        + '</table></div>';
    }

    // Panel 3: State vs Foreign Divergence (Acemoglu-Robinson principal-agent)
    if (stfDiv && stfDiv.length) {
      signalHtml += '<div class="card" style="margin-top:12px">'
        + '<div style="font-size:12px;font-weight:700;margin-bottom:8px;color:#a371f7">⬡ State Accumulation vs Foreign EXIT — Divergence Signal</div>'
        + '<div style="font-size:11px;color:var(--muted);margin-bottom:6px">State entity BUY sementara foreign EXIT emiten yang sama — Acemoglu-Robinson: potential state-directed support atau nationalization pattern</div>'
        + '<table><tr><th>Emiten</th><th>State Buyer</th><th>Foreign Sellers</th><th style="text-align:right">Score</th></tr>'
        + stfDiv.slice(0, 15).map(function(d) {
            return '<tr>'
              + '<td style="font-weight:600;cursor:pointer;color:var(--accent)" data-code="' + esc(d.share_code) + '" onclick="gotoEmiten(this.dataset.code)">' + esc(d.share_code) + '<br><span style="font-size:10px;color:var(--muted)">' + esc(d.issuer_name) + '</span></td>'
              + '<td style="font-size:11px;color:#a371f7">' + d.state_buyers.slice(0,2).map(function(b) { return esc(b.investor_name.split(' ').slice(0,3).join(' ')) + ' <span class="delta-pos">+' + (b.delta_pct > 0 ? b.delta_pct.toFixed(1) : '?') + '%</span>'; }).join('<br>') + '</td>'
              + '<td style="font-size:11px;color:#f85149">' + d.foreign_sellers.slice(0,3).map(function(f) { return esc(f.nationality || f.investor_name.split(' ')[0]) + ' <span class="delta-neg">' + (f.delta_pct < 0 ? f.delta_pct.toFixed(1) : '−') + '%</span>'; }).join('<br>') + '</td>'
              + '<td style="text-align:right"><span style="background:rgba(163,113,247,.15);color:#a371f7;border-radius:3px;padding:1px 6px;font-weight:700">' + d.divergence_score + '</span></td>'
              + '</tr>';
          }).join('')
        + '</table></div>';
    }

    if (signalHtml) {
      el.innerHTML += '<div style="margin-top:4px;font-size:11px;font-weight:700;color:var(--muted);letter-spacing:.05em">EXTENDED SIGNAL PANELS</div>' + signalHtml;
    }
  } catch (e) { el.innerHTML = '<div class="empty">Error: ' + e.message + '</div>'; }
}

// ── Network graph (Sigma.js v3 + Graphology) ───────────────────────────────────
let d3Simulation = null;
let d3Zoom = null;
let d3Svg = null;

async function loadNetwork() {
  const date = document.getElementById('net-date').value;
  const minEmiten = parseInt(document.getElementById('net-min-emiten').value || '3', 10);
  const qs = new URLSearchParams({ min_emiten: minEmiten });
  if (date) qs.set('date', date + '-28');

  const container = document.getElementById('graph-canvas');
  container.innerHTML = '<div style="color:var(--muted);text-align:center;padding:40px 0">Building graph…</div>';
  document.getElementById('net-stats').textContent = '';

  await ensureSCtx();
  // Strategic banner for network tab
  const netBannerItems = [];
  const p5n = getActor('P5');
  const p2n = getActor('P2');
  const p7n = getActor('P7');
  if (p5n && p5n.detail) {
    const ev0 = (p5n.detail.upcomingEvents || [])[0];
    const wt = p5n.detail.watchTickers || [];
    if (ev0 && ev0.daysAway <= 21) netBannerItems.push({ tag: '[P5]', msg: ev0.name + ' T-' + ev0.daysAway + 'd — ring merah putus-putus = emiten dalam watch list (expected outflow).' });
    else if (wt.length) netBannerItems.push({ tag: '[P5]', msg: 'Watch tickers: <b>' + wt.join(', ') + '</b> — ring merah = index removal.' });
  }
  if (p2n && p2n.detail && p2n.detail.lagCategory === 'leading') {
    netBannerItems.push({ tag: '[P2]', msg: 'CDS leading agencies ' + p2n.detail.lagNotch + ' notch — foreign custodian (biru) exit risk elevated. DIM: ' + (p2n.detail.dimRiskEstimate || 'n/a') });
  }
  if (p7n && p7n.detail && (p7n.detail.danantaraStatus === 'deploying' || p7n.detail.danantaraStatus === 'deployed')) {
    netBannerItems.push({ tag: '[P7]', msg: 'Danantara ' + p7n.detail.danantaraStatus + ' — node ungu = state entities; deployment aktif = beli koordinasi expected.' });
  }
  const netBannerHtml = renderStrategicBanner(netBannerItems);
  if (netBannerItems.length > 0) {
    const bannerEl = document.getElementById('net-banner');
    if (bannerEl) bannerEl.innerHTML = netBannerHtml;
  }

  try {
    const investors = await fetch('/api/ownership/network?' + qs).then(r => r.json());
    if (!investors?.length) {
      container.innerHTML = '<div class="empty">No data. Run sync first.</div>';
      return;
    }
    if (!date) {
      try {
        const sample = await fetch('/api/ownership/anomalies?min_delta=0.01').then(r => r.json());
        const ld = sample[0]?.date;
        if (ld) document.getElementById('net-date').value = ld.slice(0,7);
      } catch {}
    }

    if (d3Simulation) { d3Simulation.stop(); d3Simulation = null; }
    container.innerHTML = '';

    const W = container.clientWidth || 900;
    const H = container.clientHeight || 520;

    const STATE_KW = ['ASABRI','DJS KETENAGAKERJAAN','TASPEN','DANANTARA','INDONESIA INVESTMENT AUTHORITY','LPI','INA '];
    function nodeColor(n) {
      const nm = (n.investor_name || '').toUpperCase();
      const t = (n.local_foreign || '') + '|' + (n.investor_type || '');
      if (STATE_KW.some(k => nm.includes(k))) return '#a371f7';
      if (t === 'A|GV') return '#e3721c';
      if (['A|SE','A|BR','A|IB'].includes(t)) return '#58a6ff';
      if (['A|FD','A|IS','A|PA','A|FI'].includes(t)) return '#39c5cf';
      if (t === 'A|ID') return '#bc8cff';
      if (t.startsWith('A|')) return '#58a6ff';
      if (t === 'L|ID') return '#d29922';
      return '#3fb950';
    }

    // Build nodes + links
    const emitenSet = new Set();
    investors.forEach(inv => inv.codes.split(',').filter(Boolean).forEach(c => emitenSet.add(c)));

    const p5nActor = getActor('P5');
    const watchSet = new Set((p5nActor && p5nActor.detail && p5nActor.detail.watchTickers) ? p5nActor.detail.watchTickers : []);

    // Build flaggedSet — use cached anomaly data or fetch if network tab loaded before anomalies tab
    const flaggedSet = new Set();
    if (!_anomRows) {
      try {
        const ar = await fetch('/api/ownership/anomalies?min_delta=2').then(r => r.json());
        if (ar?.length) {
          _anomRows = ar; _anomLabel = ar[0]?.date ?? ''; _anomMinDelta = '2';
          const ac = [...new Set(ar.map(function(r) { return r.share_code; }))].join(',');
          _anomPriceMap = await fetch('/api/ownership/price-impact?codes=' + encodeURIComponent(ac) + '&date=' + encodeURIComponent(_anomLabel)).then(r => r.json()).catch(function() { return null; });
        }
      } catch {}
    }
    if (_anomRows && _anomPriceMap) {
      _anomRows.forEach(function(r) {
        if (_anomPriceMap[r.share_code] != null && _anomPriceMap[r.share_code] > 50
            && (r.event === 'NEW' || r.event === 'INCREASE')) {
          flaggedSet.add(r.share_code);
        }
      });
    }

    const gnodes = [
      ...investors.map(inv => ({ id: 'inv_' + inv.investor_name, type: 'investor', data: inv,
        r: Math.max(5, Math.min(20, inv.emiten_count * 1.8)), color: nodeColor(inv) })),
      ...[...emitenSet].map(c => ({ id: 'em_' + c, type: 'emiten', label: c, r: flaggedSet.has(c) ? 8 : 5, color: flaggedSet.has(c) ? '#d29922' : '#8b949e', isWatch: watchSet.has(c), isFlagged: flaggedSet.has(c) })),
    ];
    const idxMap = Object.fromEntries(gnodes.map((n,i) => [n.id, i]));
    const links = [];
    investors.forEach(inv => {
      inv.codes.split(',').filter(Boolean).forEach(c => {
        links.push({ source: idxMap['inv_' + inv.investor_name], target: idxMap['em_' + c], flagged: flaggedSet.has(c) });
      });
    });

    const svg = d3.select(container).append('svg')
      .attr('width', W).attr('height', H)
      .style('background', 'var(--bg)');
    d3Svg = svg;

    const g = svg.append('g');

    d3Zoom = d3.zoom().scaleExtent([0.05, 8]).on('zoom', e => g.attr('transform', e.transform));
    svg.call(d3Zoom);

    // Normal links (non-flagged)
    const link = g.append('g').selectAll('line').data(links.filter(l => !l.flagged)).join('line')
      .attr('stroke', '#30363d').attr('stroke-width', 0.6).attr('stroke-opacity', 0.5);

    // Flagged links — amber, thicker, blinking
    const linkFlagged = g.append('g').selectAll('line').data(links.filter(l => l.flagged)).join('line')
      .attr('stroke', '#d29922').attr('stroke-width', 1.8).attr('stroke-opacity', 0.85)
      .each(function() {
        const anim = document.createElementNS('http://www.w3.org/2000/svg', 'animate');
        anim.setAttribute('attributeName', 'stroke-opacity');
        anim.setAttribute('values', '0.85;0.1;0.85');
        anim.setAttribute('dur', '1.4s');
        anim.setAttribute('repeatCount', 'indefinite');
        this.appendChild(anim);
      });

    const node = g.append('g').selectAll('g').data(gnodes).join('g')
      .style('cursor', 'pointer')
      .call(d3.drag()
        .on('start', (e, d) => {
          e.sourceEvent.stopPropagation();
          if (!e.active) d3Simulation.alphaTarget(0.3).restart();
          d.fx = d.x; d.fy = d.y;
        })
        .on('drag',  (e, d) => { d.fx = e.x; d.fy = e.y; })
        .on('end',   (e, d) => { if (!e.active) d3Simulation.alphaTarget(0); d.fx = null; d.fy = null; }));

    node.append('circle')
      .attr('r', d => d.r)
      .attr('fill', d => d.color)
      .attr('fill-opacity', 0.85)
      .attr('stroke', d => d.color)
      .attr('stroke-width', 1.5)
      .attr('stroke-opacity', 0.4);

    // P5 watch ticker ring — dashed red ring around emiten nodes in removal watch list
    node.filter(d => d.type === 'emiten' && d.isWatch).append('circle')
      .attr('r', d => d.r + 4)
      .attr('fill', 'none')
      .attr('stroke', '#f85149')
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '3,2')
      .attr('stroke-opacity', 0.8);

    // Manipulation flag ring — blinking yellow ring on anomaly-flagged emiten (price impact >50 + NEW/INCREASE)
    node.filter(d => d.type === 'emiten' && d.isFlagged).append('circle')
      .attr('r', d => d.r + (d.isWatch ? 8 : 4))
      .attr('fill', 'none')
      .attr('stroke', '#d29922')
      .attr('stroke-width', 2.5)
      .attr('stroke-opacity', 0.9)
      .each(function() {
        const anim = document.createElementNS('http://www.w3.org/2000/svg', 'animate');
        anim.setAttribute('attributeName', 'stroke-opacity');
        anim.setAttribute('values', '0.9;0.1;0.9');
        anim.setAttribute('dur', '1.4s');
        anim.setAttribute('repeatCount', 'indefinite');
        this.appendChild(anim);
      });

    // Labels only for investors with many holdings
    node.filter(d => d.type === 'investor' && d.data.emiten_count >= 8).append('text')
      .text(d => d.data.investor_name.split(' ').slice(0,3).join(' '))
      .attr('text-anchor', 'middle').attr('dy', d => d.r + 10)
      .attr('font-size', 8).attr('fill', '#8b949e').attr('pointer-events', 'none');

    node.filter(d => d.type === 'emiten').append('text')
      .text(d => d.label)
      .attr('text-anchor', 'middle').attr('dy', d => d.r + 9)
      .attr('font-size', 7).attr('fill', '#484f58').attr('pointer-events', 'none');

    // Tooltip
    const tip = document.getElementById('graph-tooltip');
    const p7nAct = getActor('P7');
    node.on('mouseover', (e, d) => {
      if (d.type === 'investor') {
        const inv = d.data;
        const nm = (inv.investor_name || '').toUpperCase();
        const isStateTip = STATE_KW.some(k => nm.includes(k));
        const p7tip = isStateTip && p7nAct && p7nAct.detail
          ? '<br><span style="color:#a371f7;font-size:10px">⬡ State entity' +
            (p7nAct.detail.danantaraStatus !== 'unknown' ? ' · Danantara ' + p7nAct.detail.danantaraStatus +
              (p7nAct.detail.offshoreAum != null ? ' $' + p7nAct.detail.offshoreAum.toFixed(1) + 'B offshore' : '') : '') +
            '</span>'
          : '';
        tip.innerHTML = \`<b>\${esc(inv.investor_name)}</b><br>
          \${inv.local_foreign === 'A' ? '🌐 Asing' : '🏠 Lokal'} · \${esc(inv.nationality || '')}<br>
          Pegang <b>\${inv.emiten_count}</b> emiten · avg \${inv.avg_pct.toFixed(2)}%<br>
          <span style="font-size:10px;color:var(--muted)">\${inv.codes.split(',').slice(0,8).join(', ')}\${inv.codes.split(',').length > 8 ? '…' : ''}</span>\${p7tip}<br>
          <span style="font-size:10px;color:var(--accent)">↗ Klik → portofolio investor</span>\`;
      } else {
        const isWatchTip = d.isWatch;
        const p5tip = isWatchTip ? '<br><span style="color:#f85149;font-size:10px">⚑ P5 watch ticker — index removal expected</span>' : '';
        const isFlaggedTip = d.isFlagged;
        const velInfo = _anomVelMap && _anomVelMap[d.label];
        const flagtip = isFlaggedTip
          ? '<br><span style="color:#d29922;font-size:10px">⚠ Manipulation flag: price impact >50% · NEW/INCREASE' + (velInfo ? ' · trend: ' + velInfo.trend : '') + '</span>'
          : '';
        tip.innerHTML = \`<b>\${esc(d.label)}</b>\${p5tip}\${flagtip}<br><span style="color:var(--muted);font-size:11px">↗ Klik → tab Emiten</span>\`;
      }
      tip.style.display = 'block';
      tip.style.left = (e.offsetX + 12) + 'px';
      tip.style.top  = (e.offsetY - 8) + 'px';
    }).on('mousemove', e => {
      tip.style.left = (e.offsetX + 12) + 'px';
      tip.style.top  = (e.offsetY - 8) + 'px';
    }).on('mouseout', () => { tip.style.display = 'none'; });

    node.on('click', (e, d) => {
      if (d.type === 'emiten') {
        document.getElementById('emiten-code').value = d.label;
        switchTab('emiten'); loadEmiten();
      } else if (d.type === 'investor') {
        gotoInvestor(d.data.investor_name);
      }
    });

    d3Simulation = d3.forceSimulation(gnodes)
      .force('link',   d3.forceLink(links).distance(d => d.source.type === 'investor' ? 60 : 40).strength(0.4))
      .force('charge', d3.forceManyBody().strength(d => d.type === 'investor' ? -120 : -30))
      .force('center', d3.forceCenter(W / 2, H / 2))
      .force('collide', d3.forceCollide().radius(d => d.r + 3))
      .on('tick', () => {
        link.attr('x1', d => d.source.x).attr('y1', d => d.source.y)
            .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
        linkFlagged.attr('x1', d => d.source.x).attr('y1', d => d.source.y)
                   .attr('x2', d => d.target.x).attr('y2', d => d.target.y);
        node.attr('transform', d => \`translate(\${d.x},\${d.y})\`);
      });

    const flaggedEdgeCount = links.filter(l => l.flagged).length;
    document.getElementById('net-stats').textContent =
      \`\${investors.length} investors · \${emitenSet.size} emiten · \${links.length} edges\${flaggedEdgeCount ? ' · ⚠ ' + flaggedEdgeCount + ' flagged edges' : ''} · min \${minEmiten} emiten/investor · drag nodes to explore\`;

  } catch (e) {
    container.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`;
  }
}

// Graph camera controls — programmatic zoom via stored d3Zoom behavior
function graphZoomIn()  { if (d3Svg && d3Zoom) d3Svg.transition().duration(300).call(d3Zoom.scaleBy, 1.5); }
function graphZoomOut() { if (d3Svg && d3Zoom) d3Svg.transition().duration(300).call(d3Zoom.scaleBy, 0.67); }
function graphReset()   { if (d3Svg && d3Zoom) d3Svg.transition().duration(500).call(d3Zoom.transform, d3.zoomIdentity); }

// ── Concentration ──────────────────────────────────────────────────────────────
const FLAG_META = {
  SINGLE_OWNER:   { label: 'Single Owner', color: '#f85149' },
  BUMN_DOMINATED: { label: 'BUMN/Negara',  color: '#a371f7' },
  FOREIGN_BLOC:   { label: 'Foreign Bloc', color: '#58a6ff' },
  DISPERSED:      { label: 'Tersebar',     color: '#3fb950' },
};

async function loadConcentration() {
  const date = document.getElementById('conc-date').value;
  const filter = document.getElementById('conc-filter').value;
  const qs = new URLSearchParams();
  if (date) qs.set('date', date + '-28');
  const el = document.getElementById('conc-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  document.getElementById('state-result').innerHTML = '';

  try {
    await ensureSCtx();
    // Build strategic banner for concentration tab
    const concBannerItems = [];
    const p7c = getActor('P7');
    const p5c = getActor('P5');
    if (p7c && p7c.detail) {
      if (p7c.detail.hscReformStatus === 'pending') {
        concBannerItems.push({ tag: '[P7]', msg: 'HSC reform: <b>pending</b> — BUMN_DOMINATED flagging bisa berubah setelah OJK enforcement update.' });
      }
      if (p7c.detail.ipoPipeline && p7c.detail.ipoPipeline.length > 0) {
        const tickers = p7c.detail.ipoPipeline.map(function(p) { return p.ticker + ' T-' + p.daysToIpo + 'd'; }).join(', ');
        concBannerItems.push({ tag: '[P7]', msg: 'BUMN IPO pipeline: <b>' + tickers + '</b> — concentration hari ini akan berubah drastis post-dilution.' });
      }
    }
    if (p5c && p5c.detail) {
      const ev0 = (p5c.detail.upcomingEvents || [])[0];
      if (ev0 && ev0.daysAway <= 21) {
        concBannerItems.push({ tag: '[P5]', msg: ev0.name + ' T-' + ev0.daysAway + 'd — FOREIGN_BLOC figures akan bergeser secara mekanikal setelah rebalancing efektif.' });
      }
    }
    const concBanner = renderStrategicBanner(concBannerItems);

    let rows = await fetch('/api/ownership/concentration?' + qs).then(r => r.json());
    if (filter) rows = rows.filter(r => r.flags.includes(filter));
    if (!rows?.length) { el.innerHTML = '<div class="empty">Tidak ada data.</div>'; return; }

    const flagBadge = flags => (flags || '').split(',').filter(Boolean).map(f => {
      const m = FLAG_META[f] || { label: f, color: '#7d8590' };
      return \`<span class="badge" style="background:\${m.color}22;color:\${m.color};margin-right:3px">\${m.label}</span>\`;
    }).join('');

    // IPO pipeline tickers for badge
    const p7cRes = getActor('P7');
    const ipoTickers = new Set((p7cRes && p7cRes.detail && p7cRes.detail.ipoPipeline || []).map(function(p) { return p.ticker; }));

    el.innerHTML = concBanner + \`<div class="card">
      <div style="margin-bottom:8px;font-size:11px;color:var(--muted)">\${rows.length} emiten · sorted by HHI (Herfindahl-Hirschman Index)</div>
      <table>
        <tr>
          <th>Emiten</th><th>Perusahaan</th>
          <th style="text-align:right">HHI</th>
          <th style="text-align:right">Top 1 %</th>
          <th style="text-align:right">Top 3 %</th>
          <th style="text-align:right">Holders</th>
          <th>Top Holder</th>
          <th>Flags</th>
        </tr>
        \${rows.slice(0,150).map(r => \`<tr>
          <td style="font-weight:600;cursor:pointer;color:var(--accent)" onclick="document.getElementById('emiten-code').value='\${r.share_code}';switchTab('emiten');loadEmiten()">
            \${esc(r.share_code)}
            \${ipoTickers.has(r.share_code) ? '<span style="background:rgba(219,109,40,.2);color:#db6d28;border-radius:3px;padding:0 4px;font-size:9px;font-weight:700" title="BUMN IPO pipeline — dilution expected">P7 IPO</span>' : ''}
          </td>
          <td style="color:var(--muted);font-size:11px">\${esc(r.issuer_name)}</td>
          <td style="text-align:right;font-weight:600;color:\${r.hhi > 0.5 ? 'var(--red)' : r.hhi > 0.25 ? 'var(--orange)' : 'var(--muted)'}">\${r.hhi.toFixed(3)}</td>
          <td style="text-align:right">\${r.top1_pct.toFixed(1)}%</td>
          <td style="text-align:right">\${r.top3_pct.toFixed(1)}%</td>
          <td style="text-align:right;color:var(--muted)">\${r.n_holders}</td>
          <td style="font-size:11px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="\${esc(r.top1_name)}">\${esc(r.top1_name)}</td>
          <td>\${flagBadge(r.flags)}</td>
        </tr>\`).join('')}
      </table>
    </div>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

async function loadStateHoldings() {
  const date = document.getElementById('conc-date').value;
  const qs = new URLSearchParams();
  if (date) qs.set('date', date + '-28');
  const el = document.getElementById('state-result');
  el.innerHTML = '<div class="empty">Loading state holdings…</div>';
  document.getElementById('conc-result').innerHTML = '';

  try {
    const entities = await fetch('/api/ownership/state-holdings?' + qs).then(r => r.json());
    if (!entities?.length) { el.innerHTML = '<div class="empty">Tidak ada data.</div>'; return; }

    el.innerHTML = \`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:12px">
      \${entities.map(e => \`
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
            <span style="font-weight:600;font-size:13px">\${esc(e.investor_name)}</span>
            <span class="badge" style="background:#a371f722;color:#a371f7">\${e.emiten_count} emiten</span>
          </div>
          <table>
            <tr><th>Emiten</th><th>Perusahaan</th><th style="text-align:right">%</th></tr>
            \${e.holdings.map(h => \`<tr>
              <td style="font-weight:600;cursor:pointer;color:var(--accent)" onclick="document.getElementById('emiten-code').value='\${h.share_code}';switchTab('emiten');loadEmiten()">\${esc(h.share_code)}</td>
              <td style="color:var(--muted);font-size:11px">\${esc(h.issuer_name)}</td>
              <td style="text-align:right">\${h.pct.toFixed(2)}%</td>
            </tr>\`).join('')}
          </table>
        </div>
      \`).join('')}
    </div>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

// ── Wash Screener ─────────────────────────────────────────────────────────────
const washScoreColor = s => s >= 70 ? 'var(--red)' : s >= 45 ? 'var(--orange)' : s >= 25 ? 'var(--yellow)' : 'var(--muted)';

async function loadWashScreener() {
  const el = document.getElementById('wash-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  const minScore = parseInt(document.getElementById('wash-min-score').value || '15', 10);
  try {
    await ensureSCtx();
    const p5w = getActor('P5');
    const p7w = getActor('P7');
    const washBannerItems = [];
    if (p5w && p5w.detail) {
      const ev0 = (p5w.detail.upcomingEvents || [])[0];
      if (ev0 && ev0.daysAway <= 21) washBannerItems.push({ tag: '[P5]', msg: ev0.name + ' T-' + ev0.daysAway + 'd — velocity flippers dalam ±7d dari ' + ev0.effectiveDate + ' = expected index-driven, bukan wash.' });
    }
    if (p7w && p7w.detail && (p7w.detail.danantaraStatus === 'deploying' || p7w.detail.danantaraStatus === 'deployed')) {
      washBannerItems.push({ tag: '[P7]', msg: 'Danantara ' + p7w.detail.danantaraStatus + ' — COORD_ENTRY dari state entities (DANANTARA/TASPEN/ASABRI) = state-directed coordination, bukan manipulasi pasar.' });
    }
    const washBanner = renderStrategicBanner(washBannerItems);

    const rows = await fetch(\`/api/ownership/wash-screener?min_score=\${minScore}\`).then(r => r.json());
    if (!rows.length) { el.innerHTML = washBanner + '<div class="empty">No emiten above threshold</div>'; return; }

    const STATE_KW_W = ['ASABRI','DJS KETENAGAKERJAAN','TASPEN','DANANTARA','INDONESIA INVESTMENT AUTHORITY','LPI','INA '];

    el.innerHTML = washBanner + \`<table>
      <thead><tr>
        <th>Code</th><th>Issuer</th><th>Score</th><th>Avg Churn%</th>
        <th>Flippers</th><th>Coord Months</th><th>Flags</th>
      </tr></thead>
      <tbody>
      \${rows.map(function(r) {
        var flags = (r.flags||'').split(',').filter(Boolean);
        var flagHtml = flags.map(function(f) {
          return '<span class="badge badge-' + f + '">' + f.replace(/_/g,' ') + '</span>';
        }).join(' ');
        return '<tr>'
          + '<td style="font-weight:600;cursor:pointer;color:var(--accent)" data-code="' + esc(r.share_code) + '" onclick="gotoEmiten(this.dataset.code)">' + esc(r.share_code) + '</td>'
          + '<td>' + esc(r.issuer_name) + '</td>'
          + '<td><div style="display:flex;align-items:center"><div class="score-bar"><div class="score-bar-fill" style="width:' + r.wash_score + '%;background:' + washScoreColor(r.wash_score) + '"></div></div><b style="color:' + washScoreColor(r.wash_score) + '">' + r.wash_score + '</b></div></td>'
          + '<td>' + r.churn_rate.toFixed(1) + '%</td>'
          + '<td>' + (r.flip_count || '—') + '</td>'
          + '<td>' + (r.coord_count || '—') + '</td>'
          + '<td>' + flagHtml + '</td>'
          + '</tr>';
      }).join('')}
      </tbody>
    </table>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

async function loadFlippers() {
  const el = document.getElementById('flip-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  try {
    await ensureSCtx();
    const p5f = getActor('P5');
    // Build set of {YYYY-MM} months near rebalancing dates (±1 month)
    const rebalMonths = new Set();
    if (p5f && p5f.detail && p5f.detail.upcomingEvents) {
      p5f.detail.upcomingEvents.forEach(function(ev) {
        if (ev.effectiveDate) {
          rebalMonths.add(ev.effectiveDate.slice(0, 7));
          // prev month
          const d = new Date(ev.effectiveDate);
          d.setMonth(d.getMonth() - 1);
          rebalMonths.add(d.toISOString().slice(0, 7));
        }
      });
    }

    const rows = await fetch('/api/ownership/flippers').then(r => r.json());
    if (!rows.length) { el.innerHTML = '<div class="empty">No velocity flippers found</div>'; return; }
    el.innerHTML = \`<table>
      <thead><tr>
        <th>Code</th><th>Issuer</th><th>Investor</th><th>Type</th>
        <th>Entry</th><th>Exit</th><th>Pct%</th><th>Context</th>
      </tr></thead>
      <tbody>
      \${rows.map(function(r) {
        var entryM = r.entry_date.slice(0,7);
        var exitM  = r.exit_date.slice(0,7);
        var isRebal = rebalMonths.has(entryM) || rebalMonths.has(exitM);
        var ctxBadge = isRebal
          ? '<span style="background:rgba(219,109,40,.2);color:#db6d28;border-radius:3px;padding:0 4px;font-size:9px;font-weight:700" title="Near index rebalancing — may be passive fund adjustment">P5 rebal</span>'
          : '';
        return '<tr>'
          + '<td style="font-weight:600;cursor:pointer;color:var(--accent)" data-code="' + esc(r.share_code) + '" onclick="gotoEmiten(this.dataset.code)">' + esc(r.share_code) + '</td>'
          + '<td style="color:var(--muted)">' + esc(r.issuer_name) + '</td>'
          + '<td style="cursor:pointer;color:var(--accent)" data-inv="' + esc(r.investor_name) + '" onclick="gotoInvestor(this.dataset.inv)">' + esc(r.investor_name) + '</td>'
          + '<td>' + typeChip(r.investor_type) + '</td>'
          + '<td style="font-size:11px">' + entryM + '</td>'
          + '<td style="font-size:11px;color:var(--red)">' + exitM + '</td>'
          + '<td style="font-weight:600">' + r.pct_peak.toFixed(2) + '%</td>'
          + '<td>' + ctxBadge + '</td>'
          + '</tr>';
      }).join('')}
      </tbody>
    </table>
    <div style="margin-top:8px;font-size:11px;color:var(--muted)">\${rows.length} flip events across \${new Set(rows.map(r=>r.share_code)).size} emiten · <span style="color:#db6d28">P5 rebal</span> = entry/exit month aligns with index rebalancing calendar</div>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

async function loadEntityGroups() {
  const el = document.getElementById('groups-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  try {
    const rows = await fetch('/api/ownership/entity-groups').then(r => r.json());
    if (!rows.length) { el.innerHTML = '<div class="empty">No groups found</div>'; return; }
    el.innerHTML = \`<table>
      <thead><tr>
        <th>Normalized Key</th><th>Member Names</th><th>Emiten</th><th>Total Pct%</th>
      </tr></thead>
      <tbody>
      \${rows.map(r => \`<tr>
        <td style="font-weight:600;color:var(--yellow);max-width:200px;word-break:break-word">\${esc(r.group_key)}</td>
        <td style="font-size:11px;color:var(--muted)">
          \${r.names.map(n => \`<div style="cursor:pointer;color:var(--accent)" data-inv="\${esc(n)}" onclick="gotoInvestor(this.dataset.inv)">\${esc(n)}</div>\`).join('')}
        </td>
        <td>\${r.emiten_count}</td>
        <td>\${r.total_pct.toFixed(2)}%</td>
      </tr>\`).join('')}
      </tbody>
    </table>
    <div style="margin-top:8px;font-size:11px;color:var(--muted)">\${rows.length} groups · \${rows.reduce((s,r)=>s+r.names.length,0)} total members</div>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

// ── Institutions ──────────────────────────────────────────────────────────────
const tierColor = t => t === 'SWF' ? 'var(--yellow)' : t === 'AM' ? 'var(--accent)' : 'var(--muted)';
const tierBg = t => t === 'SWF' ? 'rgba(210,153,34,.15)' : t === 'AM' ? 'rgba(88,166,255,.12)' : 'rgba(125,133,144,.12)';

async function loadInstitutions() {
  const el = document.getElementById('inst-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  try {
    const rows = await fetch('/api/ownership/institutions').then(r => r.json());
    if (!rows.length) { el.innerHTML = '<div class="empty">No institutional holders found</div>'; return; }
    const trendArrow = d => d == null ? '' : d > 0.05 ? \`<span style="color:var(--green)">▲ +\${d.toFixed(2)}%</span>\` : d < -0.05 ? \`<span style="color:var(--red)">▼ \${d.toFixed(2)}%</span>\` : \`<span style="color:var(--muted)">— \${d.toFixed(2)}%</span>\`;
    el.innerHTML = \`<table>
      <thead><tr>
        <th>Institution</th><th>Tier</th><th>Total %</th><th>MoM</th><th>Emiten</th><th>Names (sample)</th>
      </tr></thead>
      <tbody>
      \${rows.map(r => \`<tr style="cursor:pointer" onclick="loadInstDetail('\${r.key}','\${esc(r.label)}')">
        <td style="font-weight:600">\${esc(r.label)}</td>
        <td><span class="badge" style="background:\${tierBg(r.tier)};color:\${tierColor(r.tier)}">\${esc(r.tier)}</span></td>
        <td>\${r.total_pct.toFixed(2)}%</td>
        <td>\${trendArrow(r.delta_pct)}</td>
        <td>\${r.emiten_count}</td>
        <td style="font-size:10px;color:var(--muted);max-width:260px" data-allnames="\${esc(r.names.join('|'))}">\${r.names.slice(0,2).map(n=>esc(n)).join('<br>')}\${r.names.length>2?\` <span style="color:var(--accent);cursor:pointer;text-decoration:underline" onclick="event.stopPropagation();const td=this.closest('td');td.innerHTML=td.dataset.allnames.split('|').map(n=>n).join('<br>')">+\${r.names.length-2} more</span>\`:''}</td>
      </tr>\`).join('')}
      </tbody>
    </table>
    <div style="margin-top:8px;font-size:11px;color:var(--muted)">\${rows.length} institutions tracked · \${rows.reduce((s,r)=>s+r.emiten_count,0)} emiten-holdings</div>\`;
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

async function loadInstDetail(key, label) {
  document.getElementById('inst-chart-title').textContent = label + ' — 9-Month Trend';
  document.getElementById('inst-chart-wrap').style.display = 'block';
  document.getElementById('inst-holdings').innerHTML = '<div class="empty">Loading…</div>';

  const [timeline, holdings] = await Promise.all([
    fetch(\`/api/ownership/institution-timeline?key=\${key}\`).then(r => r.json()),
    fetch(\`/api/ownership/institution-holdings?key=\${key}\`).then(r => r.json()),
  ]);

  // Chart
  const ctx = document.getElementById('inst-chart').getContext('2d');
  if (instChart) instChart.destroy();
  instChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: timeline.map(r => r.date.slice(0,7)),
      datasets: [{
        label: 'Total % held',
        data: timeline.map(r => r.total_pct),
        borderColor: '#58a6ff', backgroundColor: 'rgba(88,166,255,.08)',
        tension: 0.3, fill: true, pointRadius: 4,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: '#7d8590', font: { size: 10 } }, grid: { color: '#21262d' } },
        y: { ticks: { color: '#7d8590', font: { size: 10 }, callback: v => v+'%' }, grid: { color: '#21262d' } },
      },
    },
  });

  // Holdings table
  const hel = document.getElementById('inst-holdings');
  if (!holdings.length) { hel.innerHTML = '<div class="empty">No current holdings</div>'; return; }
  hel.innerHTML = \`<table>
    <thead><tr><th>Code</th><th>Issuer</th><th>Investor Name</th><th>Pct%</th></tr></thead>
    <tbody>
    \${holdings.map(h => \`<tr>
      <td style="font-weight:600;cursor:pointer;color:var(--accent)" onclick="document.getElementById('emiten-code').value='\${esc(h.share_code)}';switchTab('emiten');loadEmiten()">\${esc(h.share_code)}</td>
      <td style="color:var(--muted)">\${esc(h.issuer_name)}</td>
      <td style="font-size:11px;cursor:pointer;color:var(--accent)" data-inv="\${esc(h.investor_name)}" onclick="gotoInvestor(this.dataset.inv)">\${esc(h.investor_name)}</td>
      <td>\${h.pct.toFixed(2)}%</td>
    </tr>\`).join('')}
    </tbody>
  </table>\`;
}

async function loadKnownVsDark() {
  const el = document.getElementById('kvd-result');
  el.innerHTML = '<div class="empty">Loading…</div>';
  try {
    const rows = await fetch('/api/ownership/known-vs-dark').then(r => r.json());
    if (!rows.length) { el.innerHTML = '<div class="empty">No data</div>'; return; }

    const latest = rows[rows.length - 1];
    const prev = rows[rows.length - 2];
    const ratioChange = prev ? (latest.dark_ratio - prev.dark_ratio).toFixed(1) : '—';
    const ratioColor = latest.dark_ratio > 90 ? 'var(--red)' : latest.dark_ratio > 80 ? 'var(--orange)' : 'var(--green)';

    el.innerHTML = \`<table>
      <thead><tr><th>Month</th><th>Total Foreign%</th><th>Known%</th><th>Dark%</th><th>Dark Ratio</th></tr></thead>
      <tbody>
      \${rows.map(r => \`<tr>
        <td>\${r.date.slice(0,7)}</td>
        <td>\${r.total_foreign_pct.toFixed(1)}%</td>
        <td style="color:var(--green)">\${r.known_pct.toFixed(2)}%</td>
        <td style="color:var(--red)">\${r.dark_pct.toFixed(2)}%</td>
        <td><span style="color:\${r.dark_ratio>90?'var(--red)':r.dark_ratio>80?'var(--orange)':'var(--muted)'};font-weight:600">\${r.dark_ratio.toFixed(1)}%</span></td>
      </tr>\`).join('')}
      </tbody>
    </table>
    <div style="margin-top:8px;font-size:11px;color:var(--muted)">Latest dark ratio: <b style="color:\${ratioColor}">\${latest.dark_ratio.toFixed(1)}%</b> (MoM: \${ratioChange}pp)</div>\`;

    // Chart
    document.getElementById('kvd-chart-wrap').style.display = 'block';
    const ctx2 = document.getElementById('kvd-chart').getContext('2d');
    if (kvdChart) kvdChart.destroy();
    kvdChart = new Chart(ctx2, {
      type: 'bar',
      data: {
        labels: rows.map(r => r.date.slice(0,7)),
        datasets: [
          { label: 'Known %', data: rows.map(r => r.known_pct), backgroundColor: 'rgba(63,185,80,.5)', stack: 'foreign' },
          { label: 'Dark %', data: rows.map(r => r.dark_pct), backgroundColor: 'rgba(248,81,73,.4)', stack: 'foreign' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#7d8590', font: { size: 10 } } } },
        scales: {
          x: { stacked: true, ticks: { color: '#7d8590', font: { size: 10 } }, grid: { color: '#21262d' } },
          y: { stacked: true, ticks: { color: '#7d8590', font: { size: 10 }, callback: v => v+'%' }, grid: { color: '#21262d' } },
        },
      },
    });
  } catch (e) { el.innerHTML = \`<div class="empty">Error: \${e.message}</div>\`; }
}

// ── Init ───────────────────────────────────────────────────────────────────────
loadStats();
// Deep-link: /ownership?tab=institutions#kvd
(function() {
  const t = new URLSearchParams(location.search).get('tab');
  if (t) switchTab(t);
  if (location.hash) {
    setTimeout(function() {
      const el = document.getElementById(location.hash.slice(1));
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 400);
  }
})();
</script>
</body>
</html>`;

// ── Server ────────────────────────────────────────────────────────────────────

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === '/') {
      return new Response(HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    if (url.pathname === '/rr') {
      return new Response(RR_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }

    if (url.pathname === '/bs') {
      return new Response(BS_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    }

    if (url.pathname === '/api/thesis/compute') {
      try {
        const snap = buildSnapshot();
        return Response.json(computeThesis(snap));
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/thesis/all') {
      try {
        const theses = await getAllTheses(30);
        return Response.json(theses);
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/thesis/arm' && req.method === 'POST') {
      try {
        const snap = buildSnapshot();
        const t = computeThesis(snap);
        const today = new Date().toISOString().slice(0, 10);
        const id = await saveThesis({
          thesisDate: today,
          primaryDivergence: t.primaryDivergence,
          thesisStatement: t.thesisStatement,
          triggerIndicator: t.triggerIndicator,
          triggerThreshold: t.triggerThreshold,
          triggerDirection: t.triggerDirection,
          predictedCdsBps: t.predictedCdsBps,
          predictedUsdidr: t.predictedUsdidr,
          predictedSbn10y: t.predictedSbn10y,
          crisisProbability: t.crisisProbability,
          evEstimate: t.evEstimate,
          killConditions: t.killConditions,
          status: t.triggerFired ? 'triggered' : 'armed',
          createdAt: new Date().toISOString(),
        });
        return Response.json({ ok: true, id });
      } catch (e) {
        return Response.json({ ok: false, error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname.startsWith('/api/thesis/kill/') && req.method === 'POST') {
      try {
        const id = parseInt(url.pathname.slice('/api/thesis/kill/'.length));
        await updateThesisStatus(id, 'killed');
        return Response.json({ ok: true });
      } catch (e) {
        return Response.json({ ok: false, error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/snapshot') {
      try {
        return Response.json(buildSnapshot());
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/idx-flow') {
      try {
        const db = openDb();
        try {
          const history = db.query<{ date: string; value: number; source: string }>(
            `SELECT date, value, source FROM macro_series WHERE indicator = 'idx_foreign_net_buy_idr_bn' ORDER BY date DESC LIMIT 10`
          ).all();
          const closes = db.query<{ date: string; value: number }>(
            `SELECT date, value FROM macro_series WHERE indicator = 'ihsg_close_daily' ORDER BY date DESC LIMIT 2`
          ).all();
          // prevMedia: latest media-scraped value + date (for context, not necessarily YTD)
          const prevRow = db.query<{ value: number; date: string }>(
            `SELECT value, date FROM macro_series WHERE indicator = 'idx_foreign_net_buy_idr_bn' AND source NOT LIKE '%curl_cffi%' ORDER BY date DESC LIMIT 1`
          ).get();
          return Response.json({ history, closes, prevMedia: prevRow ? { value: +prevRow.value.toFixed(1), date: prevRow.date } : null });
        } finally { db.close(); }
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/trade-trend') {
      try {
        const db = openDb();
        try {
          // Last 8 trade_balance_bn datapoints (each is a monthly figure)
          const balance = db.query<{ date: string; value: number; source: string }>(
            `SELECT date, value, source FROM macro_series WHERE indicator = 'trade_balance_bn' ORDER BY date DESC LIMIT 8`
          ).all();
          const exports_ = db.query<{ date: string; value: number }>(
            `SELECT date, value FROM macro_series WHERE indicator = 'exports_bn' ORDER BY date DESC LIMIT 8`
          ).all();
          const imports_ = db.query<{ date: string; value: number }>(
            `SELECT date, value FROM macro_series WHERE indicator = 'imports_bn' ORDER BY date DESC LIMIT 8`
          ).all();
          return Response.json({ balance, exports: exports_, imports: imports_ });
        } finally { db.close(); }
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/monetary-aggregates') {
      try {
        const db = openDb();
        try {
          const q24 = (ind: string) => db.query<{ date: string; value: number }, string>(
            `SELECT date, value FROM macro_series WHERE indicator = ? ORDER BY date DESC LIMIT 24`
          ).all(ind);
          const q1 = (ind: string) => db.query<{ date: string; value: number }, string>(
            `SELECT date, value FROM macro_series WHERE indicator = ? ORDER BY date DESC LIMIT 1`
          ).get(ind);
          return Response.json({
            m2:          q24('m2_money_supply_idr_bn'),
            dpk:         q24('bank_dpk_idr_bn'),
            deposito:    q24('bank_deposito_idr_bn').slice(0, 12),
            tabungan:    q24('bank_tabungan_idr_bn').slice(0, 12),
            giro:        q24('bank_giro_idr_bn').slice(0, 12),
            m1m2:        q1('m1_m2_ratio_pct'),
            savingsRatio: q1('bank_savings_deposito_ratio_pct'),
          });
        } finally { db.close(); }
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/charts') {
      try {
        return Response.json(buildCharts());
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/velocity') {
      const db = openDb();
      try {
        const cutoff = new Date(Date.now() - 35 * 86400000).toISOString().slice(0, 10);
        const qSeries = db.query<{ date: string; value: number }>(
          `SELECT date, AVG(value) as value FROM macro_series WHERE indicator = ? AND date >= ? GROUP BY date ORDER BY date ASC`
        );
        const thesis = db.query<{
          id: number; predicted_cds_bps: number; predicted_usdidr: number;
          predicted_sbn10y: number; thesis_date: string;
        }>(
          `SELECT id, predicted_cds_bps, predicted_usdidr, predicted_sbn10y, thesis_date FROM macro_theses WHERE status IN ('armed','triggered') ORDER BY id DESC LIMIT 1`
        ).get();
        return Response.json({
          cds: qSeries.all('indonesia_cds_5y_bps', cutoff),
          sbn: qSeries.all('sbn_10y_yield_pct', cutoff),
          usdidr: qSeries.all('usdidr_spot', cutoff),
          targets: thesis ? {
            thesisId: thesis.id,
            thesisDate: thesis.thesis_date,
            cds: thesis.predicted_cds_bps,
            sbn: thesis.predicted_sbn10y,
            usdidr: thesis.predicted_usdidr,
          } : null,
        });
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      } finally { db.close(); }
    }

    if (url.pathname.startsWith('/api/series/')) {
      const indicator = url.pathname.slice('/api/series/'.length);
      const days = parseInt(url.searchParams.get('days') ?? '90');
      try {
        const db = openDb();
        const data = getSeries(db, indicator, days);
        db.close();
        return Response.json(data);
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/run-scd' && req.method === 'POST') {
      if (scdState.status === 'running') {
        return Response.json({ status: 'running', message: 'SCD already running — check /api/scd-result' });
      }
      triggerScd();
      return Response.json({ status: 'running', message: 'SCD scan started (all 13 modules — takes 60-120s)' });
    }

    if (url.pathname === '/api/refresh-news' && req.method === 'POST') {
      if (newsRefreshing) return Response.json({ status: 'busy', message: 'refresh in progress' });
      if (!process.env.EXASEARCH_API_KEY) return Response.json({ status: 'error', error: 'EXASEARCH_API_KEY not set' }, { status: 500 });
      newsRefreshing = true;
      try {
        const cache = await refreshNews();
        return Response.json({
          status: 'done',
          updatedAt: cache.updatedAt,
          counts: Object.fromEntries(Object.entries(cache.headlines).map(([k, v]) => [k, v.length])),
        });
      } catch (e) {
        return Response.json({ status: 'error', error: String(e) }, { status: 500 });
      } finally {
        newsRefreshing = false;
      }
    }

    if (url.pathname === '/api/news') {
      const cache = loadNewsCache();
      return Response.json(cache ?? { updatedAt: null, headlines: {} });
    }

    if (url.pathname === '/api/scd-result') {
      return Response.json(scdState);
    }

    if (url.pathname === '/api/ownership/msci-watch') {
      const code = (url.searchParams.get('code') ?? '').toUpperCase();
      if (!code) return Response.json({ error: 'code required' }, { status: 400 });
      if (!process.env.EXASEARCH_API_KEY) return Response.json({ headlines: [], note: 'EXASEARCH_API_KEY not set' });
      try {
        const headlines = await getMsciRebalNews(code);
        return Response.json({ headlines, updatedAt: msciRebalCache?.updatedAt ?? null });
      } catch (e) {
        return Response.json({ headlines: [], error: String(e) });
      }
    }

    // ── DALANG routes ─────────────────────────────────────────────────────────

    if (url.pathname === '/pv') {
      return new Response(PV_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    }

    if (url.pathname === '/api/strategic-context') {
      try {
        const ctx = await computeStrategicContext();
        return Response.json(ctx);
      } catch (e) {
        return Response.json({ error: String(e) }, { status: 500 });
      }
    }

    if (url.pathname === '/api/pv/module-scores') {
      try {
        const latest = await getLatestModuleScores();
        const moduleList = Object.keys(latest);
        const histories: Record<string, { date: string; score: number }[]> = {};
        await Promise.all(moduleList.map(async m => {
          histories[m] = await getModuleScoreHistory(m, 84);
        }));
        return Response.json({ latest, histories });
      } catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/pv/credibility') {
      try {
        const checks = [
          { key: 'bi_rate',          institution: 'bi_monetary',      type: 'rate_guidance' },
          { key: 'kemenkeu_fiscal',  institution: 'kemenkeu_fiscal',  type: 'deficit_ceiling' },
          { key: 'esdm_bbm',         institution: 'esdm_bbm',         type: 'bbm_hike' },
          { key: 'kemenkeu_mbg',     institution: 'kemenkeu_mbg',     type: 'policy_commitment' },
        ];
        const results = await Promise.all(checks.map(async c => {
          const [prior, records] = await Promise.all([
            computeCredibilityPrior(c.institution, c.type, 730),
            getAnnouncementOutcomes(c.institution, c.type, 730),
          ]);
          return { ...c, prior, n: records.length };
        }));
        return Response.json(results);
      } catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/pv/theses') {
      try {
        const theses = await getAllTheses(30);
        return Response.json(theses);
      } catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    // ── Ownership routes ──────────────────────────────────────────────────────

    if (url.pathname === '/ownership') {
      return new Response(OWNERSHIP_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    }

    if (url.pathname === '/api/ownership/stats') {
      try { return Response.json(await getOwnershipStats()); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/emiten') {
      const code = url.searchParams.get('code') ?? '';
      const date = url.searchParams.get('date') ?? undefined;
      if (!code) return Response.json({ error: 'code required' }, { status: 400 });
      try {
        const [holders, deltas] = await Promise.all([
          getHoldersForEmiten(code, date),
          getDeltaForEmiten(code, date),
        ]);
        return Response.json({ code, date: holders[0]?.date ?? '', holders, deltas });
      } catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/investor') {
      const name = url.searchParams.get('name') ?? '';
      const date = url.searchParams.get('date') ?? undefined;
      if (!name) return Response.json({ error: 'name required' }, { status: 400 });
      try { return Response.json(await getEmitenForInvestor(name, date)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/foreign') {
      const date = url.searchParams.get('date') ?? undefined;
      try { return Response.json(await getForeignOwnershipSummary(date)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/foreign-trend') {
      try { return Response.json(await getForeignMarketTrend()); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/anomalies') {
      const date = url.searchParams.get('date') ?? undefined;
      const minDelta = parseFloat(url.searchParams.get('min_delta') ?? '2.0');
      try { return Response.json(await getAnomalies(date, minDelta)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/network') {
      const date = url.searchParams.get('date') ?? undefined;
      const minEmiten = parseInt(url.searchParams.get('min_emiten') ?? '2', 10);
      try { return Response.json(await getCrossHolderNetwork(date, minEmiten)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/emiten-history') {
      const code = url.searchParams.get('code') ?? '';
      if (!code) return Response.json({ error: 'code required' }, { status: 400 });
      try { return Response.json(await getEmitenHistory(code)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/foreign-movers') {
      const minDelta = parseFloat(url.searchParams.get('min_delta') ?? '1.0');
      const date = url.searchParams.get('date') ?? undefined;
      try { return Response.json(await getForeignMovers(minDelta, date)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/concentration') {
      const date = url.searchParams.get('date') ?? undefined;
      const limit = parseInt(url.searchParams.get('limit') ?? '200', 10);
      try { return Response.json(await getConcentrationRanking(date, limit)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/state-holdings') {
      const date = url.searchParams.get('date') ?? undefined;
      try { return Response.json(await getStateHoldings(date)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/wash-screener') {
      const date = url.searchParams.get('date') ?? undefined;
      const minScore = parseInt(url.searchParams.get('min_score') ?? '15', 10);
      try { return Response.json(await getWashScreener(date, minScore)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/flippers') {
      try { return Response.json(await getVelocityFlippers()); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/entity-groups') {
      const date = url.searchParams.get('date') ?? undefined;
      try { return Response.json(await getEntityGroups(date)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/institutions') {
      const date = url.searchParams.get('date') ?? undefined;
      const now = Date.now();
      if (!date && _institutionsCache && now < _institutionsCache.expireAt) {
        return Response.json(_institutionsCache.data);
      }
      try {
        const data = await getInstitutionalSummary(date);
        if (!date) _institutionsCache = { data, expireAt: now + INSTITUTIONS_TTL_MS };
        return Response.json(data);
      }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/institution-timeline') {
      const key = url.searchParams.get('key') ?? '';
      if (!key) return Response.json({ error: 'key required' }, { status: 400 });
      try { return Response.json(await getInstitutionalTimeline(key)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/institution-holdings') {
      const key = url.searchParams.get('key') ?? '';
      const date = url.searchParams.get('date') ?? undefined;
      if (!key) return Response.json({ error: 'key required' }, { status: 400 });
      try { return Response.json(await getInstitutionalHoldings(key, date)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/known-vs-dark') {
      try { return Response.json(await getKnownVsDarkForeign()); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/institutional-flow-signal') {
      try { return Response.json(await getInstitutionalFlowSignal()); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/price-impact') {
      const codesRaw = url.searchParams.get('codes') ?? '';
      const date = url.searchParams.get('date') ?? new Date().toISOString().slice(0, 10);
      const codes = codesRaw.split(',').map(s => s.trim()).filter(Boolean);
      if (!codes.length) return Response.json({});
      try { return Response.json(await fetchPriceImpact(codes, date)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/flag-velocity') {
      const codesRaw = url.searchParams.get('codes') ?? '';
      const codes = codesRaw ? codesRaw.split(',').map(s => s.trim()).filter(Boolean) : undefined;
      try { return Response.json(await getFlagVelocity(codes)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/flag-diff') {
      const minDelta = parseFloat(url.searchParams.get('min_delta') ?? '2.0');
      try { return Response.json(await getOwnershipFlagDiff(minDelta)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/coordination-score') {
      const now = Date.now();
      if (_coordScoreCache && now < _coordScoreCache.expireAt) {
        return Response.json(_coordScoreCache.data);
      }
      const lq45 = (process.env.LQ45_REMOVAL_TICKERS ?? '').split(',').map(s => s.trim()).filter(Boolean);
      const ftse = (process.env.FTSE_REMOVAL_TICKERS ?? '').split(',').map(s => s.trim()).filter(Boolean);
      const msci = (process.env.MSCI_REMOVAL_TICKERS ?? '').split(',').map(s => s.trim()).filter(Boolean);
      const watchTickers = [...new Set([...lq45, ...ftse, ...msci])];
      try {
        const data = await getCoordinationScore(watchTickers);
        _coordScoreCache = { data, expireAt: now + COORD_SCORE_TTL_MS };
        return Response.json(data);
      }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/coordinated-exits') {
      const date = url.searchParams.get('date') ?? undefined;
      const minExits = parseInt(url.searchParams.get('min_exits') ?? '3', 10);
      try { return Response.json(await getCoordinatedExits(date, minExits)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/block-trades') {
      const date = url.searchParams.get('date') ?? undefined;
      const minDelta = parseFloat(url.searchParams.get('min_delta') ?? '5.0');
      try { return Response.json(await getBlockTrades(date, minDelta)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/state-foreign-divergence') {
      const date = url.searchParams.get('date') ?? undefined;
      try { return Response.json(await getStateForeignDivergence(date)); }
      catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    if (url.pathname === '/api/ownership/daily-flow') {
      try {
        const date = url.searchParams.get('date') ?? undefined;
        // Per-stock breakdown from idx_foreign_flow_daily
        const perStock = await getDailyForeignFlowSummary(date);
        // Aggregate history from macro_series (last 60 trading days)
        const { Database: Db60 } = await import('bun:sqlite').catch(() => ({ Database: null }));
        let aggRows: { date: string; value: number }[] = [];
        try {
          const aggDb = Db60 ? new Db60(DB_PATH) : null;
          if (aggDb) {
            aggRows = aggDb.query<{ date: string; value: number }, []>(
              `SELECT date, value FROM macro_series WHERE indicator='idx_foreign_net_buy_idr_bn' ORDER BY date DESC LIMIT 60`
            ).all().reverse();
            aggDb.close();
          }
        } catch { /* DB unavailable */ }
        return Response.json({ perStock, aggregate: aggRows });
      } catch (e) { return Response.json({ error: String(e) }, { status: 500 }); }
    }

    return new Response('Not found', { status: 404 });
  },
});

console.log(`Dexter Dashboard → http://localhost:${PORT}`);
