/**
 * Fiscal Stress Engine — Module 10
 *
 * Tracks APBN (Indonesia State Budget) realization vs annual targets.
 * Detects revenue shortfall, spending overrun, and deficit trajectory divergence
 * from UU No. 17 Tahun 2025 / Perpres No. 118 Tahun 2025 (APBN 2026) targets.
 *
 * APBN 2026 targets (hardcoded — verify if revised mid-year):
 *   Pendapatan Negara (Revenue): IDR 3,153.58 trillion
 *   Belanja Negara (Spending):   IDR 3,842.73 trillion (original); post-efisiensi ~3,534T
 *   Defisit APBN:                IDR 689.15 trillion (2.68% of GDP)
 *   Nominal GDP assumption:      IDR 25,714.2 trillion
 *
 * Data source: Trading Economics (monthly IDR trillion).
 * Each month's figure is stored in DB; fiscal engine sums current-year entries
 * to compute YTD actuals vs pro-rata target.
 */
import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { formatToolResult } from '../types.js';
import { upsertPoints, getLatestPoint, getLastN } from './time-series-db.js';
import { alertFromScore, alertLabel } from './scoring.js';
import { getFreshPoint, stalenessFlag } from './freshness.js';
import { fetchFiscalRealization } from './sources/kemenkeu.js';
import { fetchSubsidiRealisasi } from './sources/subsidi.js';
import { fetchMbgRealisasi, MBG_APBN_2026_TARGET_TRN } from './sources/mbg.js';
import { fetchBiodieselStatus } from './sources/biodiesel.js';
import { fetchTkdRealisasi, fetchBpdEquityProxy } from './sources/djpk.js';
import { fetchFiscalRhetoricExa, fetchFiscalRhetoricTavily } from './sources/fiscal-rhetoric.js';
import type { FiscalRhetoricResult } from './sources/fiscal-rhetoric.js';
import { fetchPertaminaFinancing, scorePertaminaFinancing } from './sources/pertamina-financing.js';
import { computeImfArticleIvStructure, type ImfArticleIvStructure } from './imf-article-iv-monitor.js';
import type { AlertLevel } from './types.js';

export const FISCAL_DESCRIPTION = `
MACRO INTELLIGENCE — Fiscal Stress Engine (Module 10)

Tracks Indonesia APBN (State Budget) realization vs 2026 targets.
Detects revenue shortfall, spending overrun, deficit trajectory risk, and TKD/BPD cross-flag.

APBN 2026 targets: Revenue IDR 3,154T | Spending IDR 3,843T | Deficit IDR 689T (2.68% GDP)
Post-efisiensi Prabowo: spending revised ~3,534T. Source: UU No.17/2025 / Perpres No.118/2025

Detects:
- Revenue shortfall: actual pace below pro-rata target
- Spending overrun: actual pace above approved budget
- Deficit widening: trajectory exceeds 3% GDP constitutional limit
- Fiscal drag: below-target revenue constrains economic stimulus capacity
- Subsidi energi overshoot: BBM+LPG run rate >110% of APBN target (Rp87T) — oil shock pass-through
- Subsidi pupuk overshoot: fertilizer run rate >120% of APBN target (Rp46.8T)
- TKD shortfall: Transfer ke Daerah realisasi vs seasonal expected pace — BPD cross-flag
  BPD (Bank Pembangunan Daerah) derive 40-80% of DPK from Pemda deposits.
  TKD shortfall → Pemda deposit recall from BPD → BPD LDR rises → credit crunch in daerah → NPL lag.
  BPD equity proxy (BJBR + BJTM) forward-leads TKD data by days-weeks.

## When to Use

- "Check APBN realisasi"
- "Is Indonesia fiscal deficit on track?"
- "Revenue absorption rate?"
- "Government spending pace vs target"
- Monthly budget monitoring
- "Subsidi BBM berapa realisasinya?"
- "Is the subsidy budget blowing out?"
- "TKD realisasi?"
- "BPD liquidity risk?"
`.trim();

// APBN 2026 annual targets (IDR trillion) — UU No. 17 Tahun 2025 / Perpres No. 118 Tahun 2025
// Post-efisiensi spending: ~3,534T (Prabowo Feb 2026 cut Rp308T). Use original for target comparisons.
const APBN_2026 = {
  revenueTrn: 3153.58,
  spendingTrn: 3842.73,
  deficitTrn: 689.15,
  deficitPctGdp: 2.68,
  gdpTrn: 25714.2,
  spendingPostEfisiensiTrn: 3534.73, // informational — post Prabowo ~Rp308T cut
  // Pembayaran bunga utang (interest payments) — from APBN 2026 document
  // S&P threshold: interest/revenue > 15% sustained = negative rating action risk
  // S&P Feb 2026: Indonesia "very likely exceeded" 15% threshold in 2025
  interestPaymentsTrn: 552.7,
  spInterestThresholdPct: 15.0,
  // SBN annual rollover estimate for BI rate uplift calc (~Rp1,200T/yr)
  sbnAnnualRolloverTrn: 1200,
  biRateBaselinePct: 4.75, // BI Rate at start of 2026 hike cycle
  // Subsidi realisasi targets (UU No.17/2025)
  subsidiBbmLpgTrn: 87.0,              // Subsidi BBM + LPG energi (subsidi line only)
  subsidiPupukTrn: 46.8,               // Subsidi pupuk annual target
  // Combined subsidi+kompensasi all categories — Lapsem Jun 2026 revised pagu (official APBN KiTa)
  // Oct YTD 2026: Rp415.8T = 83.2% of Rp500T | 2025 Oct YTD: Rp315T → YoY +32%
  // Note: original UU No.17/2025 pagu = Rp338T; Lapsem revised to Rp500T (not an APBN-P)
  subsidiKompenasasiCombinedTrn: 500.0,
};

// TKD disbursement expected pace (% of annual pagu) by month — historical 2020-2025 avg
// Jan slow (budget just passed) → Dec ~full disbursement. Source: DJPK SIKD annual pattern.
const TKD_EXPECTED_PACE: Record<number, number> = {
  1: 9, 2: 16.5, 3: 24, 4: 32.5, 5: 40, 6: 48,
  7: 56.5, 8: 63.5, 9: 72, 10: 80, 11: 86.5, 12: 97.5,
};
const TKD_SHORTFALL_SIGNIFICANT = 0.85; // actual < expected × 0.85 = significant BPD pressure
const TKD_SHORTFALL_SEVERE = 0.75;      // actual < expected × 0.75 = severe → deposit recall likely

// ─── Calvo (1988) Self-Fulfilling Sovereign Debt Trap ──────────────────────────────
// Multiple equilibria: "good" equilibrium (low r → manageable debt) vs
// "bad" equilibrium (high r → spiral → debt unsustainable → validates high r).
// Trap fires when r > g + pb, i.e., nominal borrowing cost exceeds real growth + primary surplus.
// Indonesia calibration Nov 2026: r=7.10% (SBN 10Y) − g=4.75% (real) = 2.35pp excess,
// vs primary balance -1.70% (deficit) → trap_metric = 4.05pp, expanding ~1.62% GDP/yr.
// Note: uses nominal r vs real g (common EM policy practice per IMF DSA framework).
// Source: Calvo (1988), AER 78(4):647.

const GOVT_DEBT_GDP_PCT = 40;  // Indonesia govt debt ~39-40% GDP (2026 est., Kemenkeu)

interface CalvoDebtTrap {
  active: boolean;
  trapMetric: number | null;    // r − g − pb; positive = debt trajectory unsustainable
  regime: 'sustainable' | 'watch' | 'active' | 'severe';
  components: {
    sbn10yYield: number | null;        // r: nominal SBN 10Y (% p.a.)
    gdpGrowth: number | null;          // g: real GDP growth (%)
    primaryBalance: number | null;     // pb: primary surplus % GDP (negative = deficit)
    interestPctGdp: number | null;     // interest payments / GDP (%)
    overallDeficit: number | null;     // projected total deficit % GDP
  };
  mechanicalExpansionPctGdp: number | null;  // trap_metric × debt/GDP ÷ 100 ≈ annual d/GDP expansion
  scoreBump: number;
  flags: string[];
}

function computeCalvoDebtTrap(
  sbn10yYield: number | null,
  gdpGrowth: number | null,
  primaryBalance: number | null,   // positive = surplus, negative = deficit
  interestPctGdp: number | null,
  overallDeficitPct: number | null,
): CalvoDebtTrap {
  let trapMetric: number | null = null;
  if (sbn10yYield !== null && gdpGrowth !== null && primaryBalance !== null) {
    trapMetric = parseFloat(((sbn10yYield - gdpGrowth) - primaryBalance).toFixed(2));
  }

  const active = trapMetric !== null && trapMetric > 0;
  const regime: CalvoDebtTrap['regime'] =
    trapMetric === null ? 'watch' :
    trapMetric > 4.0   ? 'severe' :
    trapMetric > 2.0   ? 'active' :
    trapMetric > 0     ? 'watch' : 'sustainable';

  let scoreBump = 0;
  if (trapMetric !== null) {
    if (trapMetric > 4.0) scoreBump = 15;
    else if (trapMetric > 2.0) scoreBump = 10;
    else if (trapMetric > 0) scoreBump = 5;
  }

  const mechanicalExpansionPctGdp = trapMetric !== null && trapMetric > 0
    ? parseFloat((trapMetric * GOVT_DEBT_GDP_PCT / 100).toFixed(2))
    : null;

  const flags: string[] = [];
  if (regime === 'severe') {
    const rg = sbn10yYield !== null && gdpGrowth !== null
      ? `r=${sbn10yYield.toFixed(2)}%−g=${gdpGrowth.toFixed(2)}%=${(sbn10yYield - gdpGrowth).toFixed(2)}pp`
      : 'r−g=?';
    flags.push(
      `CALVO DEBT TRAP SEVERE (trap_metric ${trapMetric?.toFixed(2)}pp): ` +
      `${rg} vs primary balance ${primaryBalance?.toFixed(2)}% GDP → ` +
      `debt expanding ~${mechanicalExpansionPctGdp?.toFixed(2)}% GDP/yr mechanically. ` +
      `Self-fulfilling: higher expected deficit → higher risk premium → harder to service → deficit grows. ` +
      `(+${scoreBump} score) [Calvo 1988, AER 78(4):647]`,
    );
  } else if (regime === 'active') {
    flags.push(
      `CALVO DEBT TRAP ACTIVE (trap_metric ${trapMetric?.toFixed(2)}pp): ` +
      `borrowing cost ${sbn10yYield?.toFixed(2)}% > growth ${gdpGrowth?.toFixed(2)}% + primary balance ${primaryBalance?.toFixed(2)}%. ` +
      `Debt ratio expanding ~${mechanicalExpansionPctGdp?.toFixed(2)}% GDP/yr. ` +
      `(+${scoreBump} score) [Calvo 1988, AER 78(4):647]`,
    );
  } else if (regime === 'watch' && trapMetric !== null && trapMetric > 0) {
    flags.push(
      `Calvo debt trap WATCH (trap_metric ${trapMetric.toFixed(2)}pp): r−g marginally above primary balance. ` +
      `Monitor deficit trajectory. (+${scoreBump} score) [Calvo 1988]`,
    );
  }

  return {
    active,
    trapMetric,
    regime,
    components: { sbn10yYield, gdpGrowth, primaryBalance, interestPctGdp, overallDeficit: overallDeficitPct },
    mechanicalExpansionPctGdp,
    scoreBump,
    flags,
  };
}

// ─── Barro-Gordon Time Inconsistency (P1 Game Theory — Barro & Gordon 1983) ─────
// New minister must build credibility from scratch. Classic commitment vs discretion.
// Proxied via 4 observable signals available in existing M10 data:
//   1. Subsidi run-rate: >200% = heavy populist pressure → discretion risk HIGH
//   2. Projected deficit: >3.5% GDP = constitutional breach risk → commitment under strain
//   3. S&P interest/revenue: >20% = market credibility cost already materializing
//   4. Revenue absorption: <80% = fiscal space tight → forced discretion likely
// credibilityIndex: 0 (full commitment) → 100 (fully discretionary/populist)

interface BarroGordon {
  credibilityIndex: number;      // 0–100; higher = more time-inconsistency risk
  regime: 'committed' | 'watch' | 'strained' | 'discretionary';
  signals: {
    subsidyPressure: number;     // 0–100
    deficitBreachRisk: number;   // 0–100
    marketCredibilityCost: number; // 0–100
    fiscalSpaceTight: number;    // 0–100
  };
  rhetoricalNetSignal: number;   // Gap A: [-3,+3] from Exa scan; 0 = no data / neutral
  scoreBump: number;             // contribution to M10 stress score
  flags: string[];
}

function computeBarroGordon(
  subsidiBbmRunRatePct: number | null,
  projectedDeficitPctGdp: number | null,
  spInterestRevenuePct: number | null,
  revenueAbsorptionPct: number | null,
  rhetoricalNetSignal: number,  // Gap A: [-3,+3] from Exa rhetoric scan; pos=commitment, neg=discretion
): BarroGordon {
  // Signal 1: subsidy run-rate → populist pressure on new minister
  const subsidyPressure = subsidiBbmRunRatePct === null ? 40
    : subsidiBbmRunRatePct >= 250 ? 90
    : subsidiBbmRunRatePct >= 200 ? 70
    : subsidiBbmRunRatePct >= 150 ? 45
    : subsidiBbmRunRatePct >= 120 ? 20 : 0;

  // Signal 2: deficit breach risk → commitment under strain
  const deficitBreachRisk = projectedDeficitPctGdp === null ? 30
    : projectedDeficitPctGdp >= 4.5 ? 90
    : projectedDeficitPctGdp >= 4.0 ? 70
    : projectedDeficitPctGdp >= 3.5 ? 50
    : projectedDeficitPctGdp >= 3.0 ? 25 : 0;

  // Signal 3: S&P market credibility cost already materializing
  const marketCredibilityCost = spInterestRevenuePct === null ? 30
    : spInterestRevenuePct >= 25 ? 90
    : spInterestRevenuePct >= 20 ? 65
    : spInterestRevenuePct >= 17 ? 40
    : spInterestRevenuePct >= 15 ? 20 : 0;

  // Signal 4: fiscal space tight → minister forced into discretion
  const fiscalSpaceTight = revenueAbsorptionPct === null ? 30
    : revenueAbsorptionPct < 70 ? 80
    : revenueAbsorptionPct < 80 ? 55
    : revenueAbsorptionPct < 90 ? 30 : 0;

  const baseCI = Math.round(
    subsidyPressure     * 0.35 +
    deficitBreachRisk   * 0.25 +
    marketCredibilityCost * 0.25 +
    fiscalSpaceTight    * 0.15,
  );

  // Gap A — rhetorical adjustment: each net signal unit = ±2 CI pts (max ±6).
  // Negative netSignal (discretion) = CI UP (more stress). Positive (commitment) = CI DOWN.
  const rhetoricAdjustment = rhetoricalNetSignal * -2;  // [-3,+3] → [-6,+6] inverted
  const credibilityIndex = Math.max(0, Math.min(100, baseCI - rhetoricAdjustment));

  const regime: BarroGordon['regime'] =
    credibilityIndex >= 70 ? 'discretionary' :
    credibilityIndex >= 50 ? 'strained' :
    credibilityIndex >= 30 ? 'watch' : 'committed';

  // Score bump to M10: time inconsistency is an amplifier of existing stress
  const scoreBump = Math.round(credibilityIndex * 0.12); // max +12 at CI=100

  const flags: string[] = [];
  if (regime === 'discretionary') {
    flags.push(`BARRO-GORDON DISCRETIONARY: credibility index ${credibilityIndex}/100 — fiscal commitments under severe populist pressure. New minister faces time inconsistency trap: announce austerity, then reverse under political cost. [Barro-Gordon 1983]`);
  } else if (regime === 'strained') {
    flags.push(`Barro-Gordon STRAINED: credibility index ${credibilityIndex}/100 — subsidy + deficit pressures eroding new minister's commitment signal. Market updating beliefs on fiscal orthodoxy. [Barro-Gordon 1983]`);
  } else if (regime === 'watch') {
    flags.push(`Barro-Gordon WATCH: credibility index ${credibilityIndex}/100 — early commitment-discretion tension. Monitor subsidy/deficit trajectory.`);
  }
  if (subsidyPressure >= 70) {
    flags.push(`Subsidy pressure HIGH (signal ${subsidyPressure}/100): BBM+LPG run-rate ${subsidiBbmRunRatePct?.toFixed(0) ?? 'n/a'}% of APBN — new Menkeu Suahasil must choose: hike BBM (political cost) or absorb fiscal (credibility cost).`);
  }
  // Gap A: rhetoric flag when signal non-zero
  if (rhetoricalNetSignal < -1) {
    flags.push(`RHETORIC SIGNAL DISCRETION (netSignal ${rhetoricalNetSignal}): recent Menkeu statements lean toward fiscal flexibility — CI adjusted +${Math.abs(rhetoricAdjustment)}pts. [Gap A rhetoric scan]`);
  } else if (rhetoricalNetSignal > 1) {
    flags.push(`Rhetoric signal COMMITMENT (netSignal +${rhetoricalNetSignal}): recent Menkeu statements affirm fiscal discipline — CI adjusted −${Math.abs(rhetoricAdjustment)}pts. [Gap A rhetoric scan]`);
  }

  return { credibilityIndex, regime, signals: { subsidyPressure, deficitBreachRisk, marketCredibilityCost, fiscalSpaceTight }, rhetoricalNetSignal, scoreBump, flags };
}

interface FiscalOutput {
  alert: AlertLevel;
  stressScore: number;
  latestRevenueTrn: number | null;
  latestSpendingTrn: number | null;
  latestBudgetBalanceTrn: number | null;
  revenueDataDate: string | null;
  spendingDataDate: string | null;
  // YTD from DB accumulation (current year months)
  ytdRevenueTrn: number | null;
  ytdSpendingTrn: number | null;
  ytdDeficitTrn: number | null;
  // Pro-rata analysis
  monthsElapsed: number;
  proRataRevenueTrn: number;
  proRataSpendingTrn: number;
  revenueAbsorptionPct: number | null;  // actual YTD / pro-rata target × 100
  spendingAbsorptionPct: number | null;
  projectedAnnualRevenueTrn: number | null;
  projectedDeficitPctGdp: number | null;
  deficitPacePct: number | null;  // (ytd_deficit / 689.15T) / (months_elapsed/12) × 100; >100 = above annual pace
  // SRBI sterilization cost (Trilemma quasi-fiscal)
  srbiOutstandingTrn: number | null;
  biRatePct: number | null;
  srbiAnnualCostTrn: number | null;
  srbiCostAsPctDeficit: number | null;
  // S&P interest/revenue ratio
  adjustedInterestTrn: number;
  biRateInterestUpliftTrn: number;
  spInterestRevenuePct: number | null;
  spThresholdBreached: boolean;
  // Subsidi realisasi
  subsidiBbmLpgYtdTrn: number | null;
  subsidiPupukYtdTrn: number | null;
  subsidiKompensasiCombinedYtdTrn: number | null;
  subsidiBbmLpgRunRatePct: number | null;         // annualized YTD / APBN subsidi-line target (Rp87T)
  subsidiPupukRunRatePct: number | null;
  subsidiKompensasiCombinedRunRatePct: number | null; // annualized YTD / APBN KiTa combined (Rp500T Lapsem)
  subsidiDataDate: string | null;
  // MBG (Makan Bergizi Gratis) — 8.7% of APBN spending
  mbgRealisasiYtdTrn: number | null;
  mbgBurnRatePct: number | null;          // annualized YTD / Rp335T target × 100
  mbgDataDate: string | null;
  // Biodiesel BPDPKS insentif
  biodieselSubsidyYtdTrn: number | null;
  b50StatusNumeric: number | null;        // 40 (B40), 45, 50
  // Barro-Gordon time inconsistency (P1 game theory)
  barroGordon: BarroGordon;
  // Calvo (1988) self-fulfilling debt trap (P1 game theory)
  calvoDebtTrap: CalvoDebtTrap;
  // Fiscal multiplier regime (Gap B — Chatib Basri 2026)
  multiplierRegime: 'low_multiplier' | 'high_multiplier' | 'neutral' | 'unknown';
  rateGap: number;           // biRatePct - neutral 4.5%
  growthGap: number | null;  // potential 5.4% - actual GDP growth
  // TKD (Transfer ke Daerah) — BPD cross-flag
  tkdRealisasiPct: number | null;
  tkdPaguTrn: number | null;
  tkdRealisasiTrn: number | null;
  dauRealisasiPct: number | null;
  danaDesaRealisasiPct: number | null;
  tkdExpectedPct: number;              // seasonal pace target for current month
  tkdShortfallSignificant: boolean;
  tkdShortfallSevere: boolean;
  bpdEquityStress: boolean;
  bpdBjbrReturnPct: number | null;
  bpdBjtmReturnPct: number | null;
  // IMF Article IV strategic feed (P4)
  imfArticleIv: ImfArticleIvStructure;
  // Alerts
  revenueShortfall: boolean;
  spendingOverrun: boolean;
  deficitRisk: boolean;
  flags: string[];
  narrative: string;
}

/** Score revenue absorption: below pace = fiscal stress. */
function scoreRevenueAbsorption(pct: number): number {
  // pct = actual YTD / pro-rata target × 100
  // 100% = exactly on pace; <80% = significant shortfall
  if (pct >= 100) return 0;
  if (pct >= 90) return Math.round((100 - pct) / 10 * 20);
  if (pct >= 75) return Math.round(20 + (90 - pct) / 15 * 30);
  if (pct >= 60) return Math.round(50 + (75 - pct) / 15 * 30);
  return Math.min(100, Math.round(80 + (60 - pct) / 20 * 20));
}

/** Score spending absorption: above-target spending = stress (overrun). */
function scoreSpendingAbsorption(pct: number): number {
  if (pct <= 100) return 0;
  if (pct <= 110) return Math.round((pct - 100) / 10 * 20);
  if (pct <= 120) return Math.round(20 + (pct - 110) / 10 * 30);
  return Math.min(100, Math.round(50 + (pct - 120) / 20 * 50));
}

/** Compute months elapsed in current year as of latest data date. */
function monthsElapsedInYear(dateStr: string | null): number {
  if (!dateStr) {
    return new Date().getMonth() + 1; // current month
  }
  return parseInt(dateStr.slice(5, 7)); // YYYY-MM-DD → month
}

async function sumCurrentYearPoints(indicator: string): Promise<{ total: number; count: number }> {
  const currentYear = new Date().getFullYear().toString();
  // getLastN returns most recent N; we want all from current year
  // Use a large N (24 months) to ensure we get enough history
  const points = await getLastN(indicator, 24);
  const yearPoints = points.filter(p => p.date.startsWith(currentYear));
  const total = yearPoints.reduce((s, p) => s + p.value, 0);
  return { total, count: yearPoints.length };
}

// TE Indonesia government-revenues returns ANNUAL totals (not monthly).
// Annual revenue ~IDR 2,700-3,000T. Monthly revenue ~IDR 200-300T.
// Threshold to detect: >1000T = annual figure.
const ANNUAL_DATA_THRESHOLD_TRN = 1000;

export async function runFiscalEngine(): Promise<FiscalOutput> {
  // 1. Fetch live data (subsidi + MBG + biodiesel + TKD in parallel with fiscal realization)
  const [{ revenue, spending, budgetBalance }, subsidyData, mbgData, biodieselData, tkdData, bpdEquityData] = await Promise.all([
    fetchFiscalRealization(),
    fetchSubsidiRealisasi(),
    fetchMbgRealisasi(),
    fetchBiodieselStatus(),
    fetchTkdRealisasi(),
    fetchBpdEquityProxy(),
  ]);

  const pointsToSave = [revenue, spending, budgetBalance].filter(Boolean);
  if (pointsToSave.length > 0) await upsertPoints(pointsToSave as NonNullable<typeof revenue>[]);

  // 2. Read latest from DB
  // Env overrides for APBN KiTa monthly pressconf figures (wins unconditionally when set)
  const envDeficitYtd = process.env.APBN_DEFICIT_YTD_IDR_T ? parseFloat(process.env.APBN_DEFICIT_YTD_IDR_T) : NaN;
  const envSpendingYtd = process.env.APBN_SPENDING_YTD_IDR_T ? parseFloat(process.env.APBN_SPENDING_YTD_IDR_T) : NaN;
  const envNow = new Date().toISOString();
  const envToday = envNow.slice(0, 10);
  if (!isNaN(envDeficitYtd) && envDeficitYtd > 0) {
    await upsertPoints([{ indicator: 'apbn_deficit_ytd_idr_t', category: 'sovereign', date: envToday, value: envDeficitYtd, unit: 'idr_triliun', source: 'env_manual', fetchedAt: envNow }]);
  }
  if (!isNaN(envSpendingYtd) && envSpendingYtd > 0) {
    await upsertPoints([{ indicator: 'apbn_spending_ytd_idr_t', category: 'sovereign', date: envToday, value: envSpendingYtd, unit: 'idr_triliun', source: 'env_manual', fetchedAt: envNow }]);
  }

  const [dbRevenue, dbSpending, dbBudgetBalance, dbSrbi, dbBiRate, dbGdpGrowth, dbSbn10y, dbDeficitYtd, dbSpendingYtd] = await Promise.all([
    getLatestPoint('apbn_revenue_monthly_trn'),
    getLatestPoint('apbn_spending_monthly_trn'),
    getLatestPoint('apbn_budget_balance_monthly_trn'),
    getLatestPoint('srbi_outstanding_trn_idr'),
    getLatestPoint('bi_rate_pct'),
    getLatestPoint('gdp_growth_pct'),   // Gap B: multiplier regime flag
    getLatestPoint('sbn_10y_yield_pct'), // Calvo: nominal borrowing cost r
    getLatestPoint('apbn_deficit_ytd_idr_t'),
    getLatestPoint('apbn_spending_ytd_idr_t'),
  ]);

  const latestRevenueTrn = dbRevenue?.value ?? null;
  const latestSpendingTrn = dbSpending?.value ?? null;
  const latestBudgetBalanceTrn = dbBudgetBalance?.value ?? null;
  const revenueDataDate = dbRevenue?.date ?? null;
  const spendingDataDate = dbSpending?.date ?? null;

  // 3. Detect annual vs monthly data (TE Indonesia revenues = annual total, not monthly)
  const isAnnualRevenue = latestRevenueTrn !== null && latestRevenueTrn > ANNUAL_DATA_THRESHOLD_TRN;
  const isAnnualSpending = latestSpendingTrn !== null && latestSpendingTrn > ANNUAL_DATA_THRESHOLD_TRN;

  const monthsElapsed = monthsElapsedInYear(revenueDataDate);
  const monthFraction = monthsElapsed / 12;
  const proRataRevenueTrn = parseFloat((APBN_2026.revenueTrn * monthFraction).toFixed(1));
  const proRataSpendingTrn = parseFloat((APBN_2026.spendingTrn * monthFraction).toFixed(1));

  let ytdRevenueTrn: number | null = null;
  let ytdSpendingTrn: number | null = null;
  let revenueAbsorptionPct: number | null = null;
  let spendingAbsorptionPct: number | null = null;
  let projectedAnnualRevenueTrn: number | null = null;

  if (isAnnualRevenue && latestRevenueTrn !== null) {
    // Annual figure (prior-year actual from TE) — compare directly to current-year APBN target
    // This shows: "if revenue stays at prior-year level, gap vs APBN target = X%"
    ytdRevenueTrn = latestRevenueTrn;
    projectedAnnualRevenueTrn = latestRevenueTrn;
    revenueAbsorptionPct = parseFloat((latestRevenueTrn / APBN_2026.revenueTrn * 100).toFixed(1));
  } else if (!isAnnualRevenue) {
    // Monthly data — accumulate YTD
    const revYtd = await sumCurrentYearPoints('apbn_revenue_monthly_trn');
    ytdRevenueTrn = revYtd.count > 0 ? parseFloat(revYtd.total.toFixed(1)) : null;
    if (ytdRevenueTrn !== null) {
      projectedAnnualRevenueTrn = monthsElapsed > 0
        ? parseFloat(((ytdRevenueTrn / monthsElapsed) * 12).toFixed(1))
        : null;
      revenueAbsorptionPct = proRataRevenueTrn > 0
        ? parseFloat((ytdRevenueTrn / proRataRevenueTrn * 100).toFixed(1))
        : null;
    }
  }

  if (isAnnualSpending && latestSpendingTrn !== null) {
    ytdSpendingTrn = latestSpendingTrn;
    spendingAbsorptionPct = parseFloat((latestSpendingTrn / APBN_2026.spendingTrn * 100).toFixed(1));
  } else if (!isAnnualSpending) {
    const spdYtd = await sumCurrentYearPoints('apbn_spending_monthly_trn');
    ytdSpendingTrn = spdYtd.count > 0 ? parseFloat(spdYtd.total.toFixed(1)) : null;
    if (ytdSpendingTrn !== null && proRataSpendingTrn > 0) {
      spendingAbsorptionPct = parseFloat((ytdSpendingTrn / proRataSpendingTrn * 100).toFixed(1));
    }
  }

  // YTD deficit from APBN KiTa pressconf (env override or DB); spendingYtd from same source
  const ytdDeficitTrn: number | null = dbDeficitYtd?.value ?? null;
  if (dbSpendingYtd?.value != null && ytdSpendingTrn === null) {
    ytdSpendingTrn = dbSpendingYtd.value;
    if (proRataSpendingTrn > 0) {
      spendingAbsorptionPct = parseFloat((ytdSpendingTrn / proRataSpendingTrn * 100).toFixed(1));
    }
  }

  const deficitPacePct: number | null = ytdDeficitTrn !== null && monthsElapsed > 0
    ? parseFloat(((ytdDeficitTrn / APBN_2026.deficitTrn) / (monthsElapsed / 12) * 100).toFixed(1))
    : null;

  const projectedDeficitPctGdp = projectedAnnualRevenueTrn !== null
    ? parseFloat(((APBN_2026.spendingTrn - projectedAnnualRevenueTrn) / APBN_2026.gdpTrn * 100).toFixed(2))
    : null;

  // 4b. SRBI sterilization cost — Trilemma quasi-fiscal drag (R&R framework)
  // Trilemma: capital account open + monetary autonomy → cannot fix IDR without sterilizing FX intervention
  // BI issues SRBI to absorb excess Rupiah from USD purchases → pays BI Rate on outstanding → reduces BI profit remittance to Treasury
  const srbiOutstandingTrn = dbSrbi?.value ?? null;
  const biRatePct = dbBiRate?.value ?? 6.00; // RDG Nov 17-18 2026 hike +25bps → 6.00%
  const gdpGrowthPct = dbGdpGrowth?.value ?? null;
  const sbn10yYield = dbSbn10y?.value ?? null;
  const srbiAnnualCostTrn = srbiOutstandingTrn !== null
    ? parseFloat((srbiOutstandingTrn * (biRatePct / 100)).toFixed(1))
    : null;
  const srbiCostAsPctDeficit = srbiAnnualCostTrn !== null
    ? parseFloat((srbiAnnualCostTrn / APBN_2026.deficitTrn * 100).toFixed(1))
    : null;

  // 4c. S&P interest/revenue ratio — threshold 15% for negative rating action
  // BI hike uplift: each 25bps on ~Rp1,200T annual SBN rollover = +Rp3T/yr additional interest
  const biRateInterestUpliftTrn = biRatePct > APBN_2026.biRateBaselinePct
    ? parseFloat(((biRatePct - APBN_2026.biRateBaselinePct) / 100 * APBN_2026.sbnAnnualRolloverTrn).toFixed(1))
    : 0;
  const adjustedInterestTrn = APBN_2026.interestPaymentsTrn + biRateInterestUpliftTrn;
  const revenueForSpCalc = projectedAnnualRevenueTrn ?? (latestRevenueTrn ?? null);
  const spInterestRevenuePct = revenueForSpCalc !== null && revenueForSpCalc > 0
    ? parseFloat((adjustedInterestTrn / revenueForSpCalc * 100).toFixed(1))
    : null;
  const spThresholdBreached = spInterestRevenuePct !== null && spInterestRevenuePct > APBN_2026.spInterestThresholdPct;

  // 4d. Subsidi realisasi run-rate
  // Run rate = (YTD value / months_elapsed * 12) / APBN_target × 100
  // >100% = on pace; >110% = YELLOW; >130% = ORANGE (overshoot)
  const subsidiBbmLpgYtdTrn = subsidyData?.subsidiBbmLpgYtdTrn ?? (await getLatestPoint('subsidi_energi_ytd_idr_t'))?.value ?? null;
  const subsidiPupukYtdTrn = subsidyData?.subsidiPupukYtdTrn ?? (await getLatestPoint('subsidi_pupuk_ytd_idr_t'))?.value ?? null;
  const subsidiKompensasiCombinedYtdTrn = subsidyData?.subsidiKompensasiCombinedYtdTrn
    ?? (await getLatestPoint('subsidi_kompensasi_combined_ytd_idr_t'))?.value ?? null;
  const subsidiDataDate = subsidyData?.date ?? null;

  const subsidiBbmLpgRunRatePct = subsidiBbmLpgYtdTrn !== null && monthsElapsed > 0
    ? parseFloat(((subsidiBbmLpgYtdTrn / monthsElapsed * 12) / APBN_2026.subsidiBbmLpgTrn * 100).toFixed(1))
    : null;
  const subsidiPupukRunRatePct = subsidiPupukYtdTrn !== null && monthsElapsed > 0
    ? parseFloat(((subsidiPupukYtdTrn / monthsElapsed * 12) / APBN_2026.subsidiPupukTrn * 100).toFixed(1))
    : null;
  // Combined view — Lapsem Jun 2026 pagu (Rp500T, revised from UU Rp338T). Oct 2026: 83.2%.
  const subsidiKompensasiCombinedRunRatePct = subsidiKompensasiCombinedYtdTrn !== null && monthsElapsed > 0
    ? parseFloat(((subsidiKompensasiCombinedYtdTrn / monthsElapsed * 12) / APBN_2026.subsidiKompenasasiCombinedTrn * 100).toFixed(1))
    : null;

  // 4d.b — MBG run-rate (largest discretionary spend Rp 335T)
  const mbgRealisasiYtdTrn = mbgData?.realisasiYtdTrn ?? (await getLatestPoint('mbg_realisasi_ytd_idr_t'))?.value ?? null;
  const mbgDataDate = mbgData?.date ?? null;
  const mbgBurnRatePct = mbgRealisasiYtdTrn !== null && monthsElapsed > 0
    ? parseFloat(((mbgRealisasiYtdTrn / monthsElapsed * 12) / MBG_APBN_2026_TARGET_TRN * 100).toFixed(1))
    : null;

  // 4d.c — Biodiesel BPDPKS subsidy + B50 status (M4 ↔ M10 cross-feed)
  const biodieselSubsidyYtdTrn = biodieselData?.subsidyYtdIdrT ?? (await getLatestPoint('biodiesel_subsidy_ytd_idr_t'))?.value ?? null;
  const b50StatusNumeric = biodieselData?.b50StatusNumeric ?? (await getLatestPoint('b50_status_numeric'))?.value ?? null;

  // 4d.d — TKD/BPD cross-flag (DJPK SIKD)
  const tkdRealisasiPct = tkdData?.tkddRealisasiPct ?? (await getLatestPoint('tkd_realisasi_pct'))?.value ?? null;
  const tkdPaguTrn = tkdData?.tkddPaguTrn ?? (await getLatestPoint('tkdd_pagu_idr_t'))?.value ?? null;
  const tkdRealisasiTrn = tkdData?.tkddRealisasiTrn ?? (await getLatestPoint('tkd_realisasi_idr_t'))?.value ?? null;
  const dauRealisasiPct = tkdData?.dauRealisasiPct ?? (await getLatestPoint('dau_realisasi_pct'))?.value ?? null;
  const danaDesaRealisasiPct = tkdData?.danaDesaRealisasiPct ?? (await getLatestPoint('dana_desa_realisasi_pct'))?.value ?? null;
  const currentMonth = new Date().getMonth() + 1;
  const tkdExpectedPct = TKD_EXPECTED_PACE[currentMonth] ?? 50;
  const tkdShortfallSignificant = tkdRealisasiPct !== null && tkdRealisasiPct < tkdExpectedPct * TKD_SHORTFALL_SIGNIFICANT;
  const tkdShortfallSevere = tkdRealisasiPct !== null && tkdRealisasiPct < tkdExpectedPct * TKD_SHORTFALL_SEVERE;
  const bpdEquityStress = bpdEquityData.bothDown5;
  const bpdBjbrReturnPct = bpdEquityData.bjbrReturnPct;
  const bpdBjtmReturnPct = bpdEquityData.bjtmReturnPct;

  // 5. Stress score
  const components: Array<[number, number]> = [];
  if (revenueAbsorptionPct !== null) components.push([scoreRevenueAbsorption(revenueAbsorptionPct), 0.50]);
  if (spendingAbsorptionPct !== null) components.push([scoreSpendingAbsorption(spendingAbsorptionPct), 0.30]);
  if (projectedDeficitPctGdp !== null && projectedDeficitPctGdp > 3.0) {
    const deficitStress = Math.min(100, Math.round((projectedDeficitPctGdp - 3.0) / 1.0 * 60 + 40));
    components.push([deficitStress, 0.20]);
  }

  let stressScore = 15;
  if (components.length > 0) {
    const totalWeight = components.reduce((s, [, w]) => s + w, 0);
    stressScore = Math.round(components.reduce((s, [score, w]) => s + score * w, 0) / totalWeight);
  }

  // Subsidi run-rate stress contribution (weight 0.15 of total)
  if (subsidiBbmLpgRunRatePct !== null && subsidiBbmLpgRunRatePct > 100) {
    const subsidyStress = subsidiBbmLpgRunRatePct >= 130 ? 65 : subsidiBbmLpgRunRatePct >= 110 ? 40 : 15;
    components.push([subsidyStress, 0.15]);
  }
  // MBG burn rate stress (Rp 335T = 4× subsidy magnitude, weight 0.10)
  if (mbgBurnRatePct !== null && mbgBurnRatePct > 100) {
    const mbgStress = mbgBurnRatePct >= 130 ? 70 : mbgBurnRatePct >= 115 ? 45 : 20;
    components.push([mbgStress, 0.10]);
  }

  // Constitutional breach floors: 3% GDP ceiling = YELLOW min; >4% = ORANGE min
  if (projectedDeficitPctGdp !== null && projectedDeficitPctGdp > 4.0) {
    stressScore = Math.max(stressScore, 55);
  } else if (projectedDeficitPctGdp !== null && projectedDeficitPctGdp > 3.0) {
    stressScore = Math.max(stressScore, 35);
  }
  // S&P interest/revenue floor: >15% = YELLOW min; >20% = ORANGE min
  if (spInterestRevenuePct !== null && spInterestRevenuePct > 20) {
    stressScore = Math.max(stressScore, 50);
  } else if (spThresholdBreached) {
    stressScore = Math.max(stressScore, 35);
  }

  // ── Fiscal Multiplier Regime (Gap B — Chatib Basri 2026, Oct 2026) ──────────
  // Chatib Basri: multiplier >1 only in slack + low-rate environments.
  // Indonesia 2026: BI Rate elevated + growth near-potential = fiscal expansion inflationary, not growth-enhancing.
  // Neutral rate ~4.5% (bank consensus Indonesia). Potential growth = APBN 2026 target 5.4%.
  const NEUTRAL_RATE_PCT = 4.5;
  const POTENTIAL_GROWTH_PCT = 5.4;
  const rateGap = biRatePct - NEUTRAL_RATE_PCT;                           // >0 = restrictive
  const growthGap = gdpGrowthPct !== null ? POTENTIAL_GROWTH_PCT - gdpGrowthPct : null; // >0 = slack
  type MultiplierRegime = 'low_multiplier' | 'high_multiplier' | 'neutral' | 'unknown';
  const multiplierRegime: MultiplierRegime =
    rateGap > 0.5 && (growthGap === null || growthGap < 0.3) ? 'low_multiplier'   // elevated rate + near-potential
    : rateGap < 0 && growthGap !== null && growthGap > 1.0  ? 'high_multiplier'   // accommodative + slack
    : gdpGrowthPct !== null                                  ? 'neutral'
    : 'unknown';

  // ── Gap A: Fiscal Rhetoric Scan (Exa → Tavily fallback) ──────────────────────
  // Fetch in parallel with nothing — non-blocking, best-effort. Returns null if no API key or no signal.
  let rhetoricResult: FiscalRhetoricResult | null = null;
  try {
    rhetoricResult = await fetchFiscalRhetoricExa() ?? await fetchFiscalRhetoricTavily();
  } catch { /* rhetoric scan is enhancement only — never fail M10 */ }
  const rhetoricalNetSignal = rhetoricResult?.netSignal ?? 0;

  // ── Barro-Gordon (P1 Game Theory) ────────────────────────────────────────────
  const barroGordon = computeBarroGordon(
    subsidiBbmLpgRunRatePct,
    projectedDeficitPctGdp,
    spInterestRevenuePct,
    revenueAbsorptionPct,
    rhetoricalNetSignal,
  );
  stressScore = Math.min(100, stressScore + barroGordon.scoreBump);

  // ── Calvo (1988) Debt Trap ────────────────────────────────────────────────────
  // primary_balance = interest_pct_GDP − overall_deficit_pct (positive = surplus)
  const interestPctGdp = parseFloat((adjustedInterestTrn / APBN_2026.gdpTrn * 100).toFixed(2));
  const primaryBalance = projectedDeficitPctGdp !== null
    ? parseFloat((interestPctGdp - projectedDeficitPctGdp).toFixed(2))
    : null;
  const calvoDebtTrap = computeCalvoDebtTrap(
    sbn10yYield,
    gdpGrowthPct,
    primaryBalance,
    interestPctGdp,
    projectedDeficitPctGdp,
  );
  stressScore = Math.min(100, stressScore + calvoDebtTrap.scoreBump);

  // ── Minsky FIH Phase 1 — BPDPKS + fiscal sovereign sectors ───────────────
  const { computeMinskyStressIndex } = await import('./sources/minsky-stress-index.js');
  const msi = await computeMinskyStressIndex().catch(() => null);
  if (msi !== null && msi.m10Bump > 0) {
    stressScore = Math.min(100, stressScore + msi.m10Bump);
  }

  // ── Pertamina Quasi-Fiscal (Gap #5 — Calvo 1988) ─────────────────────────
  // When APBN subsidi transfer is delayed, Pertamina bridges via CP/bond issuance.
  // Off-balance-sheet fiscal obligation — real deficit > headline APBN figures.
  const pertaminaFinancing = await fetchPertaminaFinancing().catch(() => null);
  const pertaminaScore = scorePertaminaFinancing(pertaminaFinancing);
  if (pertaminaScore.score > 0) {
    stressScore = Math.min(100, stressScore + pertaminaScore.score);
  }

  // IMF Article IV Monitor (P4) — strategic feed for M10 fiscal score + Persona VI
  const imfArticleIv = computeImfArticleIvStructure();
  stressScore = Math.min(100, stressScore + imfArticleIv.scoreAdjM10);

  const alert = alertFromScore(stressScore) as AlertLevel;

  // Persist projected deficit % GDP so dashboard can chart trajectory over time
  if (projectedDeficitPctGdp !== null) {
    await upsertPoints([{
      indicator: 'apbn_deficit_pct_gdp', category: 'sovereign',
      date: new Date().toISOString().slice(0, 10),
      value: parseFloat(projectedDeficitPctGdp.toFixed(2)),
      unit: '% GDP', source: 'derived_fiscal_engine', fetchedAt: new Date().toISOString(),
    }]);
  }

  // 6. Boolean flags
  const revenueShortfall = revenueAbsorptionPct !== null && revenueAbsorptionPct < 85;
  const spendingOverrun = spendingAbsorptionPct !== null && spendingAbsorptionPct > 110;
  const deficitRisk = projectedDeficitPctGdp !== null && projectedDeficitPctGdp > 3.0;

  const flags: string[] = [];
  for (const f of imfArticleIv.flags) flags.push(f);

  // Freshness gate — APBN monthly data lags ~35d after month-end; subsidi quarterly.
  // Stale inputs mean deficit/subsidi projections are based on outdated realisasi.
  const [freshRevenue, freshSubsidi] = await Promise.all([
    getFreshPoint('apbn_revenue_monthly_trn'),
    getFreshPoint('subsidi_energi_ytd_idr_t'),
  ]);
  for (const fp of [freshRevenue, freshSubsidi]) {
    if ((fp.cls === 'orange' || fp.cls === 'red') && fp.spec && fp.ageDays != null) {
      flags.push(stalenessFlag(fp.spec.name, fp.ageDays, fp.spec, fp.cls));
    }
  }
  const fiscalStaleCount = [freshRevenue, freshSubsidi].filter(fp => fp.cls === 'red' || fp.cls === 'orange').length;
  if (fiscalStaleCount >= 1) {
    flags.unshift(`LOW CONFIDENCE: ${fiscalStaleCount}/2 critical APBN inputs ORANGE/RED-stale — deficit projection and subsidi run-rate may not reflect current fiscal position`);
  }

  if (revenueShortfall) {
    flags.push(`Revenue shortfall: ${revenueAbsorptionPct!.toFixed(0)}% of pro-rata target (expected 100% for month ${monthsElapsed})`);
  }
  if (spendingOverrun) {
    flags.push(`Spending overrun: ${spendingAbsorptionPct!.toFixed(0)}% of pro-rata target — above pace`);
  }
  if (deficitRisk) {
    flags.push(`Deficit trajectory: projected ${projectedDeficitPctGdp!.toFixed(2)}% GDP — approaching 3% constitutional limit`);
  }
  if (deficitPacePct !== null) {
    if (deficitPacePct > 100) {
      flags.push(`DEFICIT PACE ABOVE CEILING: ${deficitPacePct.toFixed(0)}% annualized pace (IDR ${ytdDeficitTrn!.toFixed(1)}T YTD vs ceiling IDR ${APBN_2026.deficitTrn}T) — full-year breach trajectory`);
    } else if (deficitPacePct > 85) {
      flags.push(`Deficit pace elevated: ${deficitPacePct.toFixed(0)}% of annual ceiling IDR ${APBN_2026.deficitTrn}T — late-year risk if spending accelerates`);
    } else {
      flags.push(`Deficit pace: ${deficitPacePct.toFixed(0)}% of annual ceiling IDR ${APBN_2026.deficitTrn}T — within budget trajectory`);
    }
  }
  if (latestRevenueTrn === null && latestSpendingTrn === null) {
    flags.push('No fiscal data available — TE scrape failed. Check tradingeconomics.com/indonesia/government-revenues');
  }

  // Subsidi run-rate flags
  // Two views: (1) subsidi line only vs Rp87T pagu — signals political pressure on hike decision
  //            (2) combined subsidi+kompensasi vs Rp500T (Lapsem Jun 2026 revised) — signals budget ceiling
  if (subsidiBbmLpgRunRatePct !== null) {
    const combinedNote = subsidiKompensasiCombinedRunRatePct !== null
      ? `; combined subsidi+kompensasi (APBN KiTa): ${subsidiKompensasiCombinedRunRatePct.toFixed(0)}% of Rp${APBN_2026.subsidiKompenasasiCombinedTrn}T`
      : '';
    if (subsidiBbmLpgRunRatePct >= 130) {
      flags.push(`SUBSIDI ENERGI OVERSHOOT: run rate ${subsidiBbmLpgRunRatePct.toFixed(0)}% of APBN target (Rp${APBN_2026.subsidiBbmLpgTrn}T)${combinedNote} — high oil+IDR forcing fiscal rescue choice: hike BBM or blow deficit`);
    } else if (subsidiBbmLpgRunRatePct >= 110) {
      flags.push(`Subsidi energi elevated: run rate ${subsidiBbmLpgRunRatePct.toFixed(0)}% of APBN target${combinedNote} — monitor for blowout if Brent stays above APBN $70/bbl assumption`);
    }
  } else if (subsidiKompensasiCombinedRunRatePct !== null && subsidiKompensasiCombinedRunRatePct >= 100) {
    flags.push(`Subsidi+kompensasi (APBN KiTa combined): run rate ${subsidiKompensasiCombinedRunRatePct.toFixed(0)}% of Rp${APBN_2026.subsidiKompenasasiCombinedTrn}T — Nov-Dec overrun risk if pace holds`);
  }
  if (subsidiPupukRunRatePct !== null && subsidiPupukRunRatePct >= 120) {
    flags.push(`Subsidi pupuk overshoot: run rate ${subsidiPupukRunRatePct.toFixed(0)}% of APBN target (Rp${APBN_2026.subsidiPupukTrn}T) — LNG feedstock cost pass-through`);
  }
  // MBG burn-rate flags
  if (mbgBurnRatePct !== null) {
    if (mbgBurnRatePct >= 130) {
      flags.push(`MBG BURN-RATE OVERSHOOT: ${mbgBurnRatePct.toFixed(0)}% of APBN target (Rp${MBG_APBN_2026_TARGET_TRN}T) — discretionary spending blow-out; ~Rp${Math.round((mbgBurnRatePct / 100 - 1) * MBG_APBN_2026_TARGET_TRN)}T over budget`);
    } else if (mbgBurnRatePct >= 115) {
      flags.push(`MBG run rate elevated: ${mbgBurnRatePct.toFixed(0)}% of APBN target (Rp${MBG_APBN_2026_TARGET_TRN}T) — track SPPG operational scale-up`);
    }
  }
  // Biodiesel BPDPKS subsidy + B50 mandate transition (Jul 1 2026)
  const today = new Date();
  const b50Mandate = new Date('2026-07-01');
  const daysToB50 = Math.round((b50Mandate.getTime() - today.getTime()) / 86_400_000);
  if (b50StatusNumeric !== null) {
    if (b50StatusNumeric === 50) {
      flags.push(`B50 mandate ACTIVE — quota 19.6M kL biodiesel (~17.8M MT CPO feedstock); biodiesel subsidi BPDPKS upside; CPO export volume diversion risk to BoP`);
    } else if (b50StatusNumeric === 45) {
      flags.push(`B45 de-facto (B50 mandate not met) — quota ~15.6M kL flat; signals supply constraint vs APBN biodiesel program assumption`);
    }
  }
  if (daysToB50 > 0 && daysToB50 <= 30) {
    flags.push(`B50 mandate ${daysToB50}d ahead (Jul 1 2026) — feedstock gap risk: 2026 quota flat at 15.6M kL vs B50 need ~19M kL; expect de-facto B45 or BPDPKS subsidy surge`);
  }
  if (biodieselSubsidyYtdTrn !== null && biodieselSubsidyYtdTrn > 15) {
    flags.push(`BPDPKS biodiesel insentif YTD Rp${biodieselSubsidyYtdTrn.toFixed(1)}T — CPO levy + APBN drag; rising with B50 transition`);
  }

  // TKD/BPD cross-flag
  if (tkdShortfallSevere) {
    flags.push(
      `TKD SHORTFALL SEVERE: realisasi ${tkdRealisasiPct!.toFixed(1)}% vs seasonal expected ${tkdExpectedPct}% (threshold ${(tkdExpectedPct * TKD_SHORTFALL_SEVERE).toFixed(1)}%). ` +
      `Pemda deposit recall from BPD imminent: BPD LDR rises → credit crunch in daerah → NPL lag 1-2 quarters. ` +
      `DAU ${dauRealisasiPct !== null ? dauRealisasiPct.toFixed(1) + '%' : 'n/a'} / Dana Desa ${danaDesaRealisasiPct !== null ? danaDesaRealisasiPct.toFixed(1) + '%' : 'n/a'}.`,
    );
  } else if (tkdShortfallSignificant) {
    flags.push(
      `TKD shortfall significant: realisasi ${tkdRealisasiPct!.toFixed(1)}% vs seasonal expected ${tkdExpectedPct}% (threshold ${(tkdExpectedPct * TKD_SHORTFALL_SIGNIFICANT).toFixed(1)}%). ` +
      `Pemda deposit pressure on BPD elevated. DAU ${dauRealisasiPct !== null ? dauRealisasiPct.toFixed(1) + '%' : 'n/a'} / Dana Desa ${danaDesaRealisasiPct !== null ? danaDesaRealisasiPct.toFixed(1) + '%' : 'n/a'}.`,
    );
  }
  if (bpdEquityStress) {
    flags.push(
      `BPD EQUITY STRESS: BJBR ${bpdBjbrReturnPct !== null ? bpdBjbrReturnPct.toFixed(2) + '%' : 'n/a'} + BJTM ${bpdBjtmReturnPct !== null ? bpdBjtmReturnPct.toFixed(2) + '%' : 'n/a'} both down >5% same session — equity market pricing in Pemda deposit recall / BPD LDR stress (forward-leads TKD data by days–weeks).`,
    );
  }

  if (srbiCostAsPctDeficit !== null && srbiCostAsPctDeficit > 10) {
    flags.push(`SRBI STERILIZATION BURDEN ELEVATED: IDR ${srbiAnnualCostTrn!.toFixed(0)}T/yr (${srbiCostAsPctDeficit.toFixed(1)}% of APBN deficit) — Trilemma cost: FX defense requires sterilization → reduces BI profit remittance to Treasury`);
  } else if (srbiCostAsPctDeficit !== null && srbiCostAsPctDeficit > 5) {
    flags.push(`SRBI sterilization cost notable: IDR ${srbiAnnualCostTrn!.toFixed(0)}T/yr (${srbiCostAsPctDeficit.toFixed(1)}% of APBN deficit) — quasi-fiscal drag on BI balance sheet`);
  }

  // S&P interest/revenue flags
  if (spInterestRevenuePct !== null) {
    if (spInterestRevenuePct > 20) {
      flags.push(`S&P THRESHOLD CRITICAL: interest/revenue ${spInterestRevenuePct.toFixed(1)}% (APBN ${APBN_2026.interestPaymentsTrn}T + BI hike uplift ${biRateInterestUpliftTrn}T vs revenue ${revenueForSpCalc?.toFixed(0)}T) — ${(spInterestRevenuePct - APBN_2026.spInterestThresholdPct).toFixed(1)}pp above S&P 15% negative-action threshold`);
    } else if (spThresholdBreached) {
      flags.push(`S&P threshold breached: interest/revenue ${spInterestRevenuePct.toFixed(1)}% > 15% — S&P Feb 2026 warning; sustained breach risks negative rating action on BBB`);
    }
    if (biRateInterestUpliftTrn > 0) {
      flags.push(`BI hike cycle adds Rp${biRateInterestUpliftTrn.toFixed(0)}T/yr to debt service (${((biRatePct ?? 5.5) - APBN_2026.biRateBaselinePct).toFixed(2)}pp × Rp${APBN_2026.sbnAnnualRolloverTrn}T rollover) — BI sinyal hike lagi memperburuk rasio`);
    }
  }

  // Multiplier regime flag (Gap B — Chatib Basri)
  if (multiplierRegime === 'low_multiplier') {
    flags.push(`FISCAL MULTIPLIER: LOW — BI Rate ${biRatePct.toFixed(2)}% (gap +${rateGap.toFixed(2)}pp above neutral ${NEUTRAL_RATE_PCT}%), GDP ${gdpGrowthPct?.toFixed(1) ?? '?'}% near-potential ${POTENTIAL_GROWTH_PCT}%. Fiscal expansion in this regime = inflationary, not growth-enhancing. [Chatib Basri 2026]`);
  } else if (multiplierRegime === 'high_multiplier') {
    flags.push(`Fiscal multiplier: HIGH — rate accommodative (${biRatePct.toFixed(2)}%), output gap ${growthGap?.toFixed(1)}pp. Fiscal stimulus effective in current cycle.`);
  }

  // Barro-Gordon flags injected after all structural flags
  flags.push(...barroGordon.flags);

  // Calvo debt trap flags
  flags.push(...calvoDebtTrap.flags);

  // Minsky FIH flags (M10: BPDPKS + fiscal sovereign)
  if (msi !== null && msi.m10Bump > 0) {
    const ponziSectors = msi.assessments.filter(a => (a.sector === 'bpdpks' || a.sector === 'fiscal' || a.sector === 'pertamina') && a.regime !== 'hedge');
    for (const a of ponziSectors) {
      flags.push(`Minsky FIH ${a.regime.toUpperCase()} [${a.sector}]: ${a.keyRisk} (+${a.score} score component)`);
    }
    if (msi.minskyMomentRisk) {
      flags.push(`MINSKY MOMENT PRECONDITION: 2+ sectors in Ponzi regime — debt-cycle deterioration ahead of equilibrium triggers. M10 bump: +${msi.m10Bump}`);
    }
  }

  // Pertamina quasi-fiscal flags
  if (pertaminaScore.flag) {
    flags.push(pertaminaScore.flag);
  }

  // 7. Narrative
  const isAnnualRevenueFlag = latestRevenueTrn !== null && latestRevenueTrn > ANNUAL_DATA_THRESHOLD_TRN;
  const isAnnualSpendingFlag = latestSpendingTrn !== null && latestSpendingTrn > ANNUAL_DATA_THRESHOLD_TRN;

  const revenueStr = ytdRevenueTrn !== null
    ? isAnnualRevenueFlag
      ? `Prior-year annual revenue IDR ${ytdRevenueTrn.toFixed(0)}T (${revenueAbsorptionPct?.toFixed(0) ?? '?'}% of APBN 2026 target)`
      : `YTD revenue IDR ${ytdRevenueTrn.toFixed(0)}T (${revenueAbsorptionPct?.toFixed(0) ?? '?'}% of pro-rata target M${monthsElapsed})`
    : 'Revenue: n/a';
  const spendingStr = ytdSpendingTrn !== null
    ? isAnnualSpendingFlag
      ? `Prior-year annual spending IDR ${ytdSpendingTrn.toFixed(0)}T`
      : `YTD spending IDR ${ytdSpendingTrn.toFixed(0)}T`
    : latestSpendingTrn !== null ? `Latest monthly spending IDR ${latestSpendingTrn.toFixed(0)}T` : 'Spending: n/a';
  const projDefStr = projectedDeficitPctGdp !== null
    ? `Projected full-year deficit: ${projectedDeficitPctGdp.toFixed(2)}% GDP (target: ${APBN_2026.deficitPctGdp}% GDP).`
    : '';

  const narrative = [
    `Fiscal stress: ${stressScore}/100 — ${alertLabel(alert).toUpperCase()}.`,
    `${revenueStr}. ${spendingStr}.`,
    projDefStr,
    flags.length === 0 ? 'No fiscal stress flags.' : '',
  ].filter(Boolean).join(' ');

  return {
    alert, stressScore,
    latestRevenueTrn, latestSpendingTrn, latestBudgetBalanceTrn,
    revenueDataDate, spendingDataDate,
    ytdRevenueTrn, ytdSpendingTrn, ytdDeficitTrn,
    monthsElapsed, proRataRevenueTrn, proRataSpendingTrn,
    revenueAbsorptionPct, spendingAbsorptionPct,
    projectedAnnualRevenueTrn, projectedDeficitPctGdp, deficitPacePct,
    srbiOutstandingTrn, biRatePct, srbiAnnualCostTrn, srbiCostAsPctDeficit,
    adjustedInterestTrn, biRateInterestUpliftTrn, spInterestRevenuePct, spThresholdBreached,
    subsidiBbmLpgYtdTrn, subsidiPupukYtdTrn, subsidiKompensasiCombinedYtdTrn,
    subsidiBbmLpgRunRatePct, subsidiPupukRunRatePct, subsidiKompensasiCombinedRunRatePct, subsidiDataDate,
    mbgRealisasiYtdTrn, mbgBurnRatePct, mbgDataDate,
    biodieselSubsidyYtdTrn, b50StatusNumeric,
    tkdRealisasiPct, tkdPaguTrn, tkdRealisasiTrn, dauRealisasiPct, danaDesaRealisasiPct,
    tkdExpectedPct, tkdShortfallSignificant, tkdShortfallSevere,
    bpdEquityStress, bpdBjbrReturnPct, bpdBjtmReturnPct,
    barroGordon,
    calvoDebtTrap,
    multiplierRegime, rateGap, growthGap,
    imfArticleIv,
    revenueShortfall, spendingOverrun, deficitRisk,
    flags, narrative,
  };
}

function formatFiscalOutput(output: FiscalOutput): string {
  const isAnnualRev = output.latestRevenueTrn !== null && output.latestRevenueTrn > ANNUAL_DATA_THRESHOLD_TRN;
  const isAnnualSpd = output.latestSpendingTrn !== null && output.latestSpendingTrn > ANNUAL_DATA_THRESHOLD_TRN;

  const ytdRevStr = output.ytdRevenueTrn !== null
    ? isAnnualRev
      ? `IDR ${output.ytdRevenueTrn.toFixed(0)}T (prior-yr actual)`
      : `IDR ${output.ytdRevenueTrn.toFixed(0)}T YTD`
    : output.latestRevenueTrn !== null ? `IDR ${output.latestRevenueTrn.toFixed(0)}T/mo` : 'n/a';

  const ytdSpdStr = output.ytdSpendingTrn !== null
    ? isAnnualSpd
      ? `IDR ${output.ytdSpendingTrn.toFixed(0)}T (prior-yr actual)`
      : `IDR ${output.ytdSpendingTrn.toFixed(0)}T YTD`
    : output.latestSpendingTrn !== null ? `IDR ${output.latestSpendingTrn.toFixed(0)}T/mo` : 'n/a';

  const proRataLabel = isAnnualRev ? 'vs Annual Target' : `Pro-Rata (M${output.monthsElapsed})`;

  return [
    `## Fiscal Stress Engine — Module 10`,
    `**Alert:** ${alertLabel(output.alert).toUpperCase()} | **Stress Score:** ${output.stressScore}/100`,
    ``,
    `### APBN 2026 Targets`,
    `| Item | APBN 2026 Target | Actual | ${proRataLabel} | Absorption |`,
    `|------|--------|-----------|------|------------|`,
    `| Revenue | IDR ${APBN_2026.revenueTrn}T | ${ytdRevStr} | IDR ${isAnnualRev ? APBN_2026.revenueTrn.toFixed(0) : output.proRataRevenueTrn.toFixed(0)}T | ${output.revenueAbsorptionPct !== null ? output.revenueAbsorptionPct.toFixed(0) + '%' : 'n/a'} |`,
    `| Spending | IDR ${APBN_2026.spendingTrn}T | ${ytdSpdStr} | IDR ${isAnnualSpd ? APBN_2026.spendingTrn.toFixed(0) : output.proRataSpendingTrn.toFixed(0)}T | ${output.spendingAbsorptionPct !== null ? output.spendingAbsorptionPct.toFixed(0) + '%' : 'n/a'} |`,
    `| Deficit | IDR ${APBN_2026.deficitTrn}T (${APBN_2026.deficitPctGdp}% GDP) | ${output.ytdDeficitTrn !== null ? 'IDR ' + output.ytdDeficitTrn.toFixed(0) + 'T' : 'n/a'} | — | — |`,
    ``,
    output.projectedDeficitPctGdp !== null
      ? `**Projected full-year deficit:** ${output.projectedDeficitPctGdp.toFixed(2)}% GDP (target: ${APBN_2026.deficitPctGdp}% | limit: 3.0%)`
      : '',
    ``,
    `### Risk Flags`,
    `| Signal | Status |`,
    `|--------|--------|`,
    `| Revenue shortfall | ${output.revenueShortfall ? '⚠️ ACTIVE' : 'No'} |`,
    `| Spending overrun | ${output.spendingOverrun ? '⚠️ ACTIVE' : 'No'} |`,
    `| Deficit > 3% GDP | ${output.deficitRisk ? '⚠️ ACTIVE' : 'No'} |`,
    `| S&P interest/revenue >15% | ${output.spThresholdBreached ? `🔴 ${output.spInterestRevenuePct?.toFixed(1)}% — BREACHED` : output.spInterestRevenuePct !== null ? `✅ ${output.spInterestRevenuePct.toFixed(1)}%` : 'n/a'} |`,
    `| Calvo debt trap | ${output.calvoDebtTrap.active ? `⚠️ ${output.calvoDebtTrap.regime.toUpperCase()} trap_metric=${output.calvoDebtTrap.trapMetric?.toFixed(2)}pp r=${output.calvoDebtTrap.components.sbn10yYield?.toFixed(2)}% g=${output.calvoDebtTrap.components.gdpGrowth?.toFixed(2)}% pb=${output.calvoDebtTrap.components.primaryBalance?.toFixed(2)}%` : output.calvoDebtTrap.regime === 'sustainable' ? `✅ SUSTAINABLE (trap_metric=${output.calvoDebtTrap.trapMetric?.toFixed(2)}pp)` : `WATCH trap_metric=${output.calvoDebtTrap.trapMetric?.toFixed(2) ?? 'n/a'}pp`} |`,
    ``,
    output.flags.length > 0 ? `**Flags:**\n${output.flags.map(f => `- ${f}`).join('\n')}` : '**No active fiscal flags.**',
    ``,
    output.narrative,
    ``,
    output.srbiOutstandingTrn !== null
      ? [
          `### SRBI Sterilization Cost (Trilemma)`,
          `| Item | Value |`,
          `|------|-------|`,
          `| SRBI outstanding | IDR ${output.srbiOutstandingTrn.toFixed(0)}T |`,
          `| BI Rate | ${output.biRatePct?.toFixed(2)}% |`,
          `| Est. annual SRBI interest cost | IDR ${output.srbiAnnualCostTrn?.toFixed(0)}T/yr |`,
          `| Cost as % of APBN deficit | ${output.srbiCostAsPctDeficit?.toFixed(1)}% |`,
          `_Capital account open + monetary autonomy → sterilization mandatory. SRBI interest = quasi-fiscal drag on BI profit remittance to Treasury. [R&R Trilemma framework]_`,
          ``,
        ].join('\n')
      : '',
    output.subsidiBbmLpgYtdTrn !== null || output.subsidiKompensasiCombinedYtdTrn !== null ? [
      `### Subsidi Realisasi (Sumber: Kemenkeu APBN KiTa)`,
      `| View | APBN 2026 Pagu | YTD Actual | Ann. Run Rate |`,
      `|------|---------------|-----------|--------------|`,
      output.subsidiKompensasiCombinedYtdTrn !== null
        ? `| **Subsidi+Kompensasi (official APBN KiTa)** | IDR ${APBN_2026.subsidiKompenasasiCombinedTrn}T | IDR ${output.subsidiKompensasiCombinedYtdTrn.toFixed(1)}T | ${output.subsidiKompensasiCombinedRunRatePct !== null ? `${output.subsidiKompensasiCombinedRunRatePct.toFixed(0)}%` : 'n/a'} |`
        : '',
      `| BBM+LPG subsidi line only | IDR ${APBN_2026.subsidiBbmLpgTrn}T | ${output.subsidiBbmLpgYtdTrn !== null ? `IDR ${output.subsidiBbmLpgYtdTrn.toFixed(1)}T` : 'n/a'} | ${output.subsidiBbmLpgRunRatePct !== null ? `${output.subsidiBbmLpgRunRatePct.toFixed(0)}%` : 'n/a'} |`,
      `| Pupuk | IDR ${APBN_2026.subsidiPupukTrn}T | ${output.subsidiPupukYtdTrn !== null ? `IDR ${output.subsidiPupukYtdTrn.toFixed(1)}T` : 'n/a'} | ${output.subsidiPupukRunRatePct !== null ? `${output.subsidiPupukRunRatePct.toFixed(0)}%` : 'n/a'} |`,
      output.subsidiDataDate ? `_Data date: ${output.subsidiDataDate} (source: Kemenkeu APBN KiTa / media press conf)_` : '',
      `_Run rate = annualized YTD / APBN target. >110% = elevated; >130% = overshoot alert._`,
    ].filter(Boolean).join('\n') : '',
    output.tkdRealisasiPct !== null ? [
      `### TKD (Transfer ke Daerah) — BPD Cross-Flag`,
      `| Component | Pagu | Realisasi | Seasonal Check |`,
      `|-----------|------|-----------|----------------|`,
      `| TOTAL TKDD | IDR ${output.tkdPaguTrn !== null ? output.tkdPaguTrn.toFixed(1) + 'T' : 'n/a'} | IDR ${output.tkdRealisasiTrn !== null ? output.tkdRealisasiTrn.toFixed(1) + 'T' : 'n/a'} (${output.tkdRealisasiPct.toFixed(1)}%) | Expected ${output.tkdExpectedPct}% M${new Date().getMonth() + 1} ${output.tkdShortfallSevere ? '🔴 SEVERE' : output.tkdShortfallSignificant ? '⚠️ SHORTFALL' : '✅ on pace'} |`,
      `| DAU | — | — | ${output.dauRealisasiPct !== null ? output.dauRealisasiPct.toFixed(1) + '%' : 'n/a'} |`,
      `| Dana Desa | — | — | ${output.danaDesaRealisasiPct !== null ? output.danaDesaRealisasiPct.toFixed(1) + '%' : 'n/a'} |`,
      `| BPD equity (BJBR/BJTM) | — | ${output.bpdBjbrReturnPct !== null ? output.bpdBjbrReturnPct.toFixed(2) + '%' : 'n/a'} / ${output.bpdBjtmReturnPct !== null ? output.bpdBjtmReturnPct.toFixed(2) + '%' : 'n/a'} | ${output.bpdEquityStress ? '🔴 STRESS (both <−5%)' : '✅ normal'} |`,
      `_TKD shortfall: <${(output.tkdExpectedPct * 0.85).toFixed(1)}% = significant; <${(output.tkdExpectedPct * 0.75).toFixed(1)}% = severe. BPD derive 40–80% DPK from Pemda deposits. Inpres No.1/2025 cut TKD ~Rp50.6T. Source: DJPK SIKD (djpk.kemenkeu.go.id/portal/data/tkdd)._`,
      ``,
    ].join('\n') : '',
    `_Data: Trading Economics monthly IDR trillion (government-revenues, government-spending)._`,
    `_YTD = sum of all current-year monthly entries in macro DB. Pro-rata = target × (months_elapsed/12)._`,
    `_Targets: APBN 2026 (UU No.17/2025 / Perpres No.118/2025). Post-efisiensi spending ~3,534T. YTD April 2026 deficit realization: 0.64% GDP (Rp164.4T)._`,
  ].filter(l => l !== '').join('\n');
}

export const fiscalEngine = new DynamicStructuredTool({
  name: 'fiscal_engine',
  description: FISCAL_DESCRIPTION,
  schema: z.object({
    query: z.string().describe('e.g. "APBN realisasi check" or "Revenue absorption rate?" or "Is deficit on track?"'),
  }),
  func: async (_input) => {
    try {
      const output = await runFiscalEngine();
      return formatToolResult(formatFiscalOutput(output));
    } catch (e) {
      return formatToolResult(`Fiscal Engine error: ${String(e)}`);
    }
  },
});
