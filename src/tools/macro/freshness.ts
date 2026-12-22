/**
 * Per-indicator freshness spec + runtime gating helpers.
 *
 * Engines use `getFreshPoint(indicator)` to treat RED-stale data as missing,
 * preventing false-GREEN scores when source scrapers silently fail (e.g. OJK NPL
 * 907 days stale → engine reads 1.96% → reports score 4 GREEN despite the data
 * being from a different macro era).
 *
 * Spec table is the single source of truth — shared with `scripts/health-check.ts`.
 */
import { getLatestPoint } from './time-series-db.js';
import type { MacroDataPoint } from './types.js';

export type FreshnessClass = 'green' | 'yellow' | 'orange' | 'red' | 'missing';

export interface IndicatorFreshnessSpec {
  name: string;
  module: string;
  freshDays: number;   // ≤ this = GREEN
  yellowDays: number;  // ≤ this = YELLOW
  redDays: number;     // ≤ this = ORANGE; past this = RED (treat-as-missing tier)
}

export const INDICATORS: IndicatorFreshnessSpec[] = [
  // Yahoo / EODHD daily
  { name: 'usdidr_spot',                 module: 'M3',  freshDays: 2,  yellowDays: 4,   redDays: 7 },
  { name: 'brent_price_usd',             module: 'M4',  freshDays: 2,  yellowDays: 4,   redDays: 7 },
  { name: 'ihsg_level',                  module: 'M9',  freshDays: 4,  yellowDays: 7,   redDays: 14 },
  { name: 'vix_level',                   module: 'M0',  freshDays: 2,  yellowDays: 4,   redDays: 7 },
  { name: 'dxy_index',                   module: 'M0',  freshDays: 2,  yellowDays: 4,   redDays: 7 },
  { name: 'eido_price',                  module: 'M5',  freshDays: 4,  yellowDays: 7,   redDays: 14 },
  // Sovereign scrape
  { name: 'indonesia_cds_5y_bps',        module: 'M2',  freshDays: 3,  yellowDays: 7,   redDays: 14 },
  { name: 'sbn_10y_yield_pct',           module: 'M2',  freshDays: 3,  yellowDays: 7,   redDays: 14 },
  { name: 'sbn_foreign_ownership_pct',   module: 'M5',  freshDays: 5,  yellowDays: 10,  redDays: 21 },
  // BI monthly
  { name: 'bi_fx_reserves_bn',           module: 'M1',  freshDays: 35, yellowDays: 50,  redDays: 75 },
  { name: 'bi_rate_pct',                 module: 'M2',  freshDays: 30, yellowDays: 45,  redDays: 60 },
  { name: 'srbi_outstanding_trn_idr',    module: 'M3',  freshDays: 45, yellowDays: 60,  redDays: 90 },
  // SRBI auction bi-weekly since Oct 24 2026 (BI reduced frequency from weekly)
  { name: 'srbi_bid_cover_ratio',        module: 'M3',  freshDays: 14, yellowDays: 21,  redDays: 28 },
  // Kemenkeu monthly
  { name: 'apbn_revenue_monthly_trn',    module: 'M10', freshDays: 35, yellowDays: 50,  redDays: 75 },
  { name: 'subsidi_energi_ytd_idr_t',    module: 'M10', freshDays: 35, yellowDays: 50,  redDays: 75 },
  { name: 'mbg_realisasi_ytd_idr_t',     module: 'M10', freshDays: 50, yellowDays: 70,  redDays: 90 },
  // OJK / fintech
  { name: 'fintech_npl_pct',             module: 'M8',  freshDays: 35, yellowDays: 50,  redDays: 75 },
  { name: 'bank_npl_gross_pct',          module: 'M8',  freshDays: 400,yellowDays: 730, redDays: 1000 },
  { name: 'bank_car_pct',                module: 'M8',  freshDays: 120,yellowDays: 200, redDays: 365 },
  { name: 'bank_ldr_pct',                module: 'M8',  freshDays: 60, yellowDays: 120, redDays: 240 },
  // ULN quarterly + annual WB / IMF series
  { name: 'indonesia_external_debt_bn',  module: 'M13', freshDays: 140,yellowDays: 165, redDays: 200 },
  // SULNI Tier-1 DSR — quarterly ZIP, published ~6-7 wks after quarter end. 90d fresh covers 1 quarter.
  { name: 'uln_dsr_tier1_ann_pct',       module: 'M13', freshDays: 90, yellowDays: 120, redDays: 180 },
  { name: 'uln_dsr_pct',                 module: 'M13', freshDays: 400,yellowDays: 540, redDays: 730 },
  { name: 'uln_shortterm_pct',           module: 'M13', freshDays: 400,yellowDays: 540, redDays: 730 },
  { name: 'indonesia_debt_gdp_pct',      module: 'M2',  freshDays: 400,yellowDays: 540, redDays: 730 },
  { name: 'gdp_growth_pct',              module: 'M0',  freshDays: 400,yellowDays: 540, redDays: 730 },
  // Political quarterly
  { name: 'unemployment_rate_pct',       module: 'M12', freshDays: 100,yellowDays: 130, redDays: 180 },
  { name: 'phk_workers_at_risk_30d',     module: 'M12', freshDays: 5,  yellowDays: 14,  redDays: 30 },
  { name: 'phk_ytd_kemnaker',            module: 'M12', freshDays: 35, yellowDays: 50,  redDays: 75 },
  // Food daily (Playwright)
  { name: 'pihps_beras_medium_idr',      module: 'M11', freshDays: 3,  yellowDays: 7,   redDays: 14 },
  // M4 commodity supplementary
  { name: 'b50_status_numeric',          module: 'M4',  freshDays: 21, yellowDays: 45,  redDays: 90 },
  { name: 'hba_price_usd_ton',           module: 'M4',  freshDays: 21, yellowDays: 45,  redDays: 90 },
  { name: 'pln_coal_secured_pct',        module: 'M4',  freshDays: 35, yellowDays: 60,  redDays: 90 },
  // MSCI status — Standalone consultation active Oct 15 2026; 7d gate matches downgrade_risk TTL
  { name: 'msci_classification_numeric', module: 'M5',  freshDays: 7,  yellowDays: 14,  redDays: 30 },
  // New indicators — EIDO redemption, NDF offshore, AT1 secondary, IDX short selling
  { name: 'eido_shares_outstanding',     module: 'M5',  freshDays: 4,  yellowDays: 7,   redDays: 14 },
  { name: 'usdidr_ndf_1m_rate',          module: 'M3',  freshDays: 3,  yellowDays: 7,   redDays: 14 },
  { name: 'himbara_at1_secondary_pct',   module: 'M8',  freshDays: 7,  yellowDays: 14,  redDays: 30 },
  // IDX short sell: CF-blocked; thin media coverage; FRESHNESS_DAYS=14 in scraper (weekly effective cadence).
  // During BEI suspension (ongoing Oct 2026+): value=0 confirmed weekly. 14d matches scraper gate.
  { name: 'idx_short_sell_volume_idr_bn',module: 'M9',  freshDays: 14, yellowDays: 30,  redDays: 45 },
  // OJK SPI PDN published ~60-75d after month-end — 75d fresh gate matches publication cadence
  { name: 'bank_pdnl_pct',              module: 'M8',  freshDays: 75, yellowDays: 95,  redDays: 130 },
  // DNDF — env_manual annual update from BI LKT
  { name: 'bi_dndf_outstanding_bn',      module: 'M3',  freshDays: 100,yellowDays: 200, redDays: 400 },
  { name: 'uln_hedging_compliance_pct',  module: 'M13', freshDays: 120,yellowDays: 200, redDays: 365 },
  // BoP monthly (BPS siaran pers via Exa/Tavily, or TE scrape fallback; NPI quarterly CAD)
  { name: 'trade_balance_bn',                   module: 'M1',  freshDays: 35, yellowDays: 55,  redDays: 90 },
  { name: 'current_account_pct_gdp_quarterly',  module: 'M1',  freshDays: 100,yellowDays: 130, redDays: 180 },
  { name: 'imports_bn',                         module: 'M1',  freshDays: 50, yellowDays: 70,  redDays: 90 },
  { name: 'exports_bn',                         module: 'M1',  freshDays: 50, yellowDays: 70,  redDays: 90 },
  // Market daily (IHSG P/E from EIDO proxy, A/D from scrape)
  { name: 'ihsg_pe_ratio',                      module: 'M9',  freshDays: 5,  yellowDays: 14,  redDays: 30 },
  { name: 'idx_advance_decline_ratio',          module: 'M9',  freshDays: 7,  yellowDays: 14,  redDays: 21 },
  // ASEAN FX peers (Yahoo daily) — gate keyed on USDIDR as proxy
  { name: 'usdmyr_spot',  module: 'M7', freshDays: 2, yellowDays: 4, redDays: 7 },
  { name: 'usdthb_spot',  module: 'M7', freshDays: 2, yellowDays: 4, redDays: 7 },
  { name: 'usdphp_spot',  module: 'M7', freshDays: 2, yellowDays: 4, redDays: 7 },
  { name: 'ust_10y_yield_pct', module: 'M7', freshDays: 3, yellowDays: 7, redDays: 14 },
  // JPY carry unwind signal (Yahoo daily) — sudden JPY strength = EM capital flight risk (HSBC 1997 analog)
  { name: 'usdjpy_spot',  module: 'M7', freshDays: 2, yellowDays: 4, redDays: 7 },
  // China PMI monthly (Caixin/NBS) — demand signal for Indonesia export basket
  { name: 'china_pmi_manufacturing', module: 'M4', freshDays: 35, yellowDays: 50, redDays: 75 },
  // Veto player friction — Tsebelis M12 institutional capacity (72h cache; rerun with news)
  { name: 'veto_player_friction_index', module: 'M12', freshDays: 3, yellowDays: 7, redDays: 14 },
  // Presidential approval — monthly survey scrape; 30d fresh, backfill via backfill-approval-history.ts
  { name: 'prabowo_approval_pct', module: 'M12', freshDays: 30, yellowDays: 45, redDays: 60 },
  // LPS deposit coverage — quarterly press release; 90d freshness
  { name: 'lps_deposit_coverage_value_pct', module: 'M8', freshDays: 90, yellowDays: 120, redDays: 180 },
  // LPS fund adequacy — annual, LPS Laporan Tahunan ~Apr each year; env LPS_FUND_ADEQUACY_PCT
  { name: 'lps_fund_adequacy_pct', module: 'M8', freshDays: 365, yellowDays: 420, redDays: 500 },
  // Policy response coordination — KS#2 feed; 24h cache per policy-response.ts
  // Mon-Fri morning-check only → weekend gap = 2d natural. freshDays 2d prevents false-stale on Sat/Sun.
  { name: 'policy_response_level', module: 'M3', freshDays: 2, yellowDays: 4, redDays: 7 },
  // IndONIA compounded 30d — BI direct daily (bi.go.id 19:30 WIB); env override BI_INDONIA_COMPOUNDED_30D_PCT
  // 2d fresh (BI publishes daily; allow 1 missed day), 7d yellow (weekend + delay), 14d red
  { name: 'indonia_compounded_30d_pct', module: 'M8', freshDays: 2, yellowDays: 7, redDays: 14 },
  // APBN KiTa monthly pressconf — env override APBN_DEFICIT_YTD_IDR_T / APBN_SPENDING_YTD_IDR_T
  // Published ~10th of following month. 35d fresh = covers monthly cadence.
  { name: 'apbn_deficit_ytd_idr_t',  module: 'M10', freshDays: 35, yellowDays: 55, redDays: 90 },
  { name: 'apbn_spending_ytd_idr_t', module: 'M10', freshDays: 35, yellowDays: 55, redDays: 90 },
  // IKK — BI Survei Konsumen monthly (~10th of following month). 35d fresh = covers cadence.
  // Source: Exa news fallback (BI press release coverage); env override IKK_OVERALL / IKK_LOW_INCOME.
  // LPEM FEB UI uses ikk_low_income as "perceived growth" proxy (Q3 2026: 107.4).
  { name: 'ikk_overall',    module: 'M11', freshDays: 35, yellowDays: 55, redDays: 90 },
  { name: 'ikk_low_income', module: 'M11', freshDays: 35, yellowDays: 55, redDays: 90 },
  // BBRI bellwether — quarterly earnings (NIM/NPL/loan growth/provisions). 95d = quarterly + 45d lag buffer.
  // Source: Exa/Tavily — BBRI IR press release + IDX announcement. Env: BBRI_NIM_PCT / BBRI_NPL_PCT.
  { name: 'bbri_nim_pct',         module: 'M8',  freshDays: 95,  yellowDays: 120, redDays: 160 },
  { name: 'bbri_npl_pct',         module: 'M8',  freshDays: 95,  yellowDays: 120, redDays: 160 },
  { name: 'bbri_loan_growth_pct', module: 'M8',  freshDays: 95,  yellowDays: 120, redDays: 160 },
  { name: 'bbri_provisions_pct',  module: 'M8',  freshDays: 95,  yellowDays: 120, redDays: 160 },
  // BPS Sakernas — bi-annual (Feb/Aug) informal employment %. 180d = 6-month window before stale.
  // Source: BPS WebAPI + Exa media fallback. Env: INFORMAL_EMPLOYMENT_PCT.
  { name: 'informal_employment_pct', module: 'M12', freshDays: 180, yellowDays: 240, redDays: 365 },
  // Pertamina quasi-fiscal — bond/CP issuance flag (monthly gate). 30d = APBN transfer calendar.
  // Source: Exa/Tavily — Pertamina IR + media. Env: PERTAMINA_SUBSIDI_DELAY_FLAG.
  { name: 'pertamina_subsidi_delay_flag', module: 'M10', freshDays: 30, yellowDays: 45, redDays: 60 },
  // pertamina_bond_issuance_idr_t: display-only; scoring uses flag above. Excluded from health-check.
  // BI GWM — env override BI_GWM_PCT always wins; DB updated by bi-gwm.ts at each banking engine run
  // BI announces at RDG (monthly); held unchanged for long periods — 45d fresh covers 1 missed RDG
  { name: 'bi_gwm_pct',                    module: 'M8',  freshDays: 45,  yellowDays: 60,  redDays: 90  },
  // BI SEKI monthly (~45d after month-end): M2 broad money, M1/M2 ratio, savings/deposito ratio
  // 45d publication lag means Sep data arrives ~Nov 15. freshDays 55 matches publication cadence.
  { name: 'm2_money_supply_idr_bn',         module: 'M8',  freshDays: 55,  yellowDays: 75,  redDays: 105 },
  { name: 'm1_m2_ratio_pct',                module: 'M8',  freshDays: 55,  yellowDays: 75,  redDays: 105 },
  // BI SEKI structural lag ~45-55d: Sep data published ~Nov 15, Oct data ~Dec 15. freshDays 60 matches.
  { name: 'bank_savings_deposito_ratio_pct',module: 'M8',  freshDays: 60,  yellowDays: 80,  redDays: 120 },
  // APBN KiTa pressconf + GDP: deficit % GDP annual-ish; 100d covers quarterly APBN + GDP lag
  { name: 'apbn_deficit_pct_gdp',           module: 'M8',  freshDays: 100, yellowDays: 140, redDays: 200 },
  // BIS quarterly IHPR house price index; Q3 (Sep) published Dec → 150d from Sep 30.
  // freshDays 155 = quarterly (90d) + BIS publication lag (~60d); prevents false-stale Q2→Q3 gap.
  { name: 'indonesia_ihpr_yoy_pct',         module: 'M8',  freshDays: 155, yellowDays: 185, redDays: 220 },
  // OJK monthly fintech lending stats (~45d after month-end)
  { name: 'fintech_lending_outstanding_idr_t',  module: 'M8', freshDays: 50, yellowDays: 70, redDays: 120 },
  { name: 'fintech_lending_growth_yoy_pct',     module: 'M8', freshDays: 50, yellowDays: 70, redDays: 120 },
  // BPS monthly CPI (~1st week of following month); regime + banking engines
  { name: 'inflation_cpi_pct',           module: 'M0',  freshDays: 35,  yellowDays: 55,  redDays: 90  },
  // S&P Global Indonesia manufacturing PMI monthly (~1st business day); regime engine
  { name: 'indonesia_pmi_manufacturing', module: 'M0',  freshDays: 35,  yellowDays: 55,  redDays: 75  },
  // World Bank Pink Sheet CPO monthly; data labeled YYYY-MM-01; Oct data (Oct 1) ages to 65d by Dec 1
  // before Nov Pink Sheet publishes. freshDays 65 covers full inter-publish window without false-stale.
  { name: 'cpo_price_myr',               module: 'M4',  freshDays: 65,  yellowDays: 90,  redDays: 120 },
  // ULN/GDP derived ratio — recomputed by ULN engine from BI SULNI quarterly
  { name: 'uln_gdp_ratio_pct',           module: 'M13', freshDays: 100, yellowDays: 140, redDays: 200 },

  // ── NEW INDICATORS (added Dec 2026) ──────────────────────────────────────

  // M4 Nickel LME — Indonesia #1 global producer; $20B+/yr export; daily LME
  { name: 'nickel_lme_price_usd_ton',    module: 'M4',  freshDays: 3,   yellowDays: 7,   redDays: 14 },
  // M2 CDS 1Y — term structure slope (1Y vs 5Y = tail risk signal); WGB daily
  { name: 'cds_1y_bps',                  module: 'M2',  freshDays: 3,   yellowDays: 7,   redDays: 14 },
  // M9 IHSG daily volume — breadth/conviction metric; IDX closing-check writes this
  { name: 'ihsg_volume_daily',           module: 'M9',  freshDays: 5,   yellowDays: 10,  redDays: 21 },
  // M9 IHSG realized vol 30d — computed from ihsg_close_daily; annualized pct
  { name: 'ihsg_realized_vol_30d_pct',   module: 'M9',  freshDays: 5,   yellowDays: 10,  redDays: 21 },
  // M10 SBN YTD issuance vs annual target — fiscal execution risk; DJPPR quarterly
  { name: 'sbn_ytd_issuance_pct',        module: 'M10', freshDays: 35,  yellowDays: 60,  redDays: 90 },
  // M1 FDI net quarterly — capital account structural health; BKPM quarterly
  { name: 'fdi_net_bn_quarterly',        module: 'M1',  freshDays: 100, yellowDays: 130, redDays: 180 },
  // M8 PUAB O/N interbank rate — daily BI; bank liquidity stress gauge
  { name: 'puab_on_rate_pct',            module: 'M8',  freshDays: 3,   yellowDays: 7,   redDays: 14 },
  // M10 BPDPKS fund balance — B50 mandate sustainability; CPO levy vs biodiesel burn
  { name: 'bpdpks_fund_balance_idr_t',   module: 'M10', freshDays: 90,  yellowDays: 120, redDays: 180 },
  // M12 DPR approval — institutional legitimacy; monthly survey (Indikator/LSI)
  { name: 'dpr_approval_pct',            module: 'M12', freshDays: 30,  yellowDays: 45,  redDays: 90 },
  // M12 Regional conflict score — Papua/separatism incidents; Exa weekly count
  { name: 'regional_conflict_score',     module: 'M12', freshDays: 14,  yellowDays: 30,  redDays: 60 },
  // M12 Press freedom rank — RSF annual (Apr/May); annual freshness window
  { name: 'press_freedom_rank',          module: 'M12', freshDays: 365, yellowDays: 420, redDays: 500 },
  // M11 BPS retail sales growth — BI SPE survey monthly; consumer demand leading indicator
  { name: 'bps_retail_sales_growth_pct', module: 'M11', freshDays: 35,  yellowDays: 55,  redDays: 90 },
  // M12 Gini coefficient — BPS annual (March survey); annual freshness window
  { name: 'gini_coefficient',            module: 'M12', freshDays: 365, yellowDays: 420, redDays: 500 },
];

const SPEC_BY_NAME: Map<string, IndicatorFreshnessSpec> = new Map(INDICATORS.map(s => [s.name, s]));

export function getSpec(indicator: string): IndicatorFreshnessSpec | undefined {
  return SPEC_BY_NAME.get(indicator);
}

export function ageDays(dateStr: string): number {
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86_400_000);
}

export function classifyFreshness(
  indicator: string,
  dateStr: string | null | undefined,
): { cls: FreshnessClass; ageDays: number | null; spec: IndicatorFreshnessSpec | null } {
  const spec = SPEC_BY_NAME.get(indicator) ?? null;
  if (!dateStr) return { cls: 'missing', ageDays: null, spec };
  const age = ageDays(dateStr);
  if (!spec) return { cls: age <= 30 ? 'green' : age <= 90 ? 'yellow' : age <= 365 ? 'orange' : 'red', ageDays: age, spec: null };
  if (age <= spec.freshDays) return { cls: 'green', ageDays: age, spec };
  if (age <= spec.yellowDays) return { cls: 'yellow', ageDays: age, spec };
  if (age <= spec.redDays) return { cls: 'orange', ageDays: age, spec };
  return { cls: 'red', ageDays: age, spec };
}

export interface FreshPointResult {
  point: MacroDataPoint | null;
  cls: FreshnessClass;
  ageDays: number | null;
  spec: IndicatorFreshnessSpec | null;
}

/**
 * Get latest point with freshness classification. When `treatStaleAsMissing` is true,
 * RED-tier stale data returns `point: null` so engines treat it as missing rather than
 * scoring against decade-old values. Default false to preserve existing engine behavior.
 */
export async function getFreshPoint(
  indicator: string,
  opts: { treatStaleAsMissing?: boolean } = {},
): Promise<FreshPointResult> {
  const point = await getLatestPoint(indicator);
  const { cls, ageDays: age, spec } = classifyFreshness(indicator, point?.date);
  if (opts.treatStaleAsMissing && cls === 'red') {
    return { point: null, cls, ageDays: age, spec };
  }
  return { point, cls, ageDays: age, spec };
}

/** Build a "DATA STALE" flag string. `cls` distinguishes ORANGE warn vs RED treat-as-missing. */
export function stalenessFlag(
  indicator: string,
  ageDays: number,
  spec: IndicatorFreshnessSpec | null,
  cls: FreshnessClass = 'orange',
): string {
  const target = spec ? `(fresh ≤${spec.freshDays}d, red >${spec.redDays}d)` : '';
  const tag = cls === 'red' ? 'DATA STALE (RED — treated as missing)' : 'DATA STALE';
  return `${tag}: ${indicator} ${ageDays}d old ${target}`;
}
