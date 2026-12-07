import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { formatToolResult } from '../types.js';
import { getLatestPoint, getLastN, upsertPoints } from './time-series-db.js';
import { alertFromScore, alertLabel } from './scoring.js';
import { fetchSbn10yTradingEconomics, fetchBiRateTradingEconomics } from './sources/sovereign-scraper.js';
import { fetchFoodInflationTe } from './sources/pihps.js';
import { computeCostRecovery, DOMESTIC_FUEL_PRICES } from './sources/pertamina.js';
import { fetchDubaiCrude } from './sources/dubai-crude.js';
import { computeCredibilityResult, credibilityBump, type AnnouncementSignal } from './sources/bayesian-credibility.js';
import { computeBumnPrivatizationStructure, type BumnPrivatizationStructure } from './bumn-privatization-monitor.js';
import type { AlertLevel } from './types.js';

export const NARRATIVE_DIVERGENCE_DESCRIPTION = `
MACRO INTELLIGENCE — Narrative Divergence Engine (Module 6)

Compares official guidance vs market pricing to detect credibility gaps.

Compares:
- BI press releases vs USDIDR market level
- BI Rate forward guidance vs SBN yield curve
- APBN assumptions (oil price, growth, USDIDR) vs actuals
- Government growth forecasts vs PMI / leading indicators
- Rating agency outlooks vs CDS trend

Generates:
- Narrative Credibility Score (0-100; lower = less credible)
- Divergence flags with specific mismatches

Detects:
- Optimistic narrative + worsening CDS
- Growth optimism + rising yields
- Official "stable IDR" claim + reserves falling
- APBN deficit targets vs implied fiscal trajectory

## When to Use

- "Is BI credible?"
- "Does official guidance match what markets price?"
- "Show narrative divergence"
- After any major BI or government press release
`.trim();

interface DivergenceCheck {
  dimension: string;
  officialClaim: string;
  marketSignal: string;
  divergenceScore: number; // 0-100: 0=aligned, 100=completely contradictory
  flagged: boolean;
}

// ─── Bayesian Credibility Posterior (P1 Game Theory partial — Sobel 1985 cheap-talk) ──
// Track posterior P(BI credible | observed divergence data) across time.
// Prior: neutral 0.60. Each run updates based on flagged checks.
// Likelihood: P(flagged | credible) = 0.15, P(flagged | not-credible) = 0.75.
// Persistent via narrative_credibility_posterior DB (updates each M6 run).

function bayesianCredibilityUpdate(
  priorProb: number,    // prior P(credible) from last run, default 0.60
  flaggedCount: number, // number of divergence checks flagged this run
  totalChecks: number,
): number {
  if (totalChecks === 0) return priorProb;
  const flagRate = flaggedCount / totalChecks;
  // Likelihood ratio: P(flagRate | credible) / P(flagRate | not-credible)
  // credible → low flagRate expected (~0.1); not-credible → high flagRate (~0.7)
  const likelyCred    = Math.max(0.01, 1 - flagRate * 6);   // P(obs | H=credible)
  const likelyNotCred = Math.max(0.01, 0.1 + flagRate * 0.9); // P(obs | H=not-credible)
  const posterior = (likelyCred * priorProb) / (likelyCred * priorProb + likelyNotCred * (1 - priorProb));
  return Math.max(0.05, Math.min(0.95, parseFloat(posterior.toFixed(4))));
}

interface NarrativeDivergenceOutput {
  narrativeCredibilityScore: number;
  adjustedCredibilityScore: number;  // Phase 1 Bayesian-adjusted (±12pts vs old ±6)
  alertLevel: AlertLevel;
  checks: DivergenceCheck[];
  flags: string[];
  narrative: string;
  date: string;
  // Bayesian posterior credibility — Phase 1 institution-specific
  bayesianPosterior: number;       // composite weighted (BI 60% + Kemenkeu 40%)
  bayesianRegime: 'credible' | 'watch' | 'strained' | 'not_credible';
  biCredibilityPct: number;        // P(BI credible | track record) posterior %
  kemenkeuCredibilityPct: number;  // P(Kemenkeu credible | track record) posterior %
  bayesianAdj: number;             // score adjustment applied (−12 to +12)
  bumnPrivatization: BumnPrivatizationStructure;  // P7 strategic feed
}

// APBN 2026 key assumptions — UU No. 17 Tahun 2025 / Perpres No. 118 Tahun 2025
const APBN_ASSUMPTIONS = {
  usdIdr: 16_500,       // APBN USDIDR assumption IDR/USD
  oilPrice: 70,         // APBN ICP (Indonesian Crude Price) assumption USD/bbl
  gdpGrowth: 5.4,       // APBN GDP growth target %
  inflation: 2.5,       // APBN CPI target %
  biRate: 6.00,         // BI Rate Nov 2026 hike (+25bps → 6.00%, RDG Nov 17-18 2026)
};

// US CPI approximation — used for relative PPP misalignment cross-check only (R&R framework)
// Update if Fed publishes major CPI revision; directional signal does not require precision
const US_CPI_APPROX = 3.0;

export async function runNarrativeDivergenceEngine(): Promise<NarrativeDivergenceOutput> {
  const checks: DivergenceCheck[] = [];

  // P7 BUMN/Danantara/HSC divergence — sync, runs before avg computation
  const bumnPrivatization = computeBumnPrivatizationStructure();
  if (bumnPrivatization.checkForM6) checks.push(bumnPrivatization.checkForM6);

  // Seed fresh data (parallel)
  const [sbnFresh, biRateFresh, foodInflFresh, dubaiResult] = await Promise.allSettled([
    fetchSbn10yTradingEconomics(),
    fetchBiRateTradingEconomics(),
    fetchFoodInflationTe(),
    fetchDubaiCrude(),
  ]);
  const dubaiData = dubaiResult.status === 'fulfilled' ? dubaiResult.value : null;
  const toUpsert = [
    sbnFresh.status === 'fulfilled' ? sbnFresh.value : null,
    biRateFresh.status === 'fulfilled' ? biRateFresh.value : null,
    foodInflFresh.status === 'fulfilled' ? foodInflFresh.value : null,
  ].filter((p): p is NonNullable<typeof p> => p !== null);
  if (toUpsert.length > 0) await upsertPoints(toUpsert);

  // 1. USDIDR: official assumption vs market
  const usdIdrSpot = await getLatestPoint('usdidr_spot');
  if (usdIdrSpot) {
    const marketVsApbn = ((usdIdrSpot.value - APBN_ASSUMPTIONS.usdIdr) / APBN_ASSUMPTIONS.usdIdr) * 100;
    const divergenceScore = Math.round(Math.min(100, Math.max(0, Math.abs(marketVsApbn) * 5)));
    checks.push({
      dimension: 'USDIDR vs APBN Assumption',
      officialClaim: `APBN baseline: IDR ${Math.round(APBN_ASSUMPTIONS.usdIdr).toLocaleString('en')}/USD`,
      marketSignal: `Market: IDR ${Math.round(usdIdrSpot.value).toLocaleString('en')}/USD (${marketVsApbn >= 0 ? '+' : ''}${marketVsApbn.toFixed(1)}% vs APBN)`,
      divergenceScore,
      flagged: Math.abs(marketVsApbn) > 10,
    });
  }

  // 2. Oil price: APBN assumption vs market
  const brentSpot = await getLatestPoint('brent_price_usd');
  if (brentSpot) {
    const marketVsApbn = ((brentSpot.value - APBN_ASSUMPTIONS.oilPrice) / APBN_ASSUMPTIONS.oilPrice) * 100;
    const divergenceScore = Math.round(Math.min(100, Math.max(0, Math.abs(marketVsApbn) * 2)));
    checks.push({
      dimension: 'Oil Price (ICP) vs APBN Assumption',
      officialClaim: `APBN baseline ICP: $${APBN_ASSUMPTIONS.oilPrice}/bbl`,
      marketSignal: `Market: $${brentSpot.value.toFixed(1)}/bbl (${marketVsApbn >= 0 ? '+' : ''}${marketVsApbn.toFixed(1)}% vs APBN)`,
      divergenceScore,
      flagged: Math.abs(marketVsApbn) > 10,  // >10% = subsidy budget risk
    });
  }

  // 3. CDS level vs "stable macro" narrative
  const cds5y = await getLatestPoint('indonesia_cds_5y_bps');
  if (cds5y) {
    // Credibility impaired if CDS > 150bps while official stance is "stable"
    const divergenceScore = cds5y.value > 200 ? 90 : cds5y.value > 150 ? 60 : cds5y.value > 100 ? 30 : 10;
    checks.push({
      dimension: 'CDS Level vs Sovereign Stability Narrative',
      officialClaim: 'Official: fundamentals remain sound, macro stable',
      marketSignal: `CDS 5Y: ${cds5y.value.toFixed(0)}bps — ${cds5y.value > 150 ? 'market pricing non-trivial stress' : 'market broadly aligned'}`,
      divergenceScore,
      flagged: cds5y.value > 150,
    });
  }

  // 4. SBN yield vs BI Rate / monetary stance
  const sbn10y = await getLatestPoint('sbn_10y_yield_pct');
  if (sbn10y) {
    // Term premium: SBN 10Y vs assumed BI rate
    const termPremium = sbn10y.value - APBN_ASSUMPTIONS.biRate;
    const divergenceScore = termPremium > 2.5 ? 80 : termPremium > 1.5 ? 50 : termPremium > 0.5 ? 20 : 10;
    checks.push({
      dimension: 'SBN 10Y Yield vs BI Rate Stance',
      officialClaim: `APBN implied BI rate: ${APBN_ASSUMPTIONS.biRate}%`,
      marketSignal: `SBN 10Y: ${sbn10y.value.toFixed(2)}% (term premium: +${termPremium.toFixed(2)}%)`,
      divergenceScore,
      flagged: termPremium > 2.0,
    });
  }

  // 5. FX reserves vs "orderly market" narrative
  const fxReserves = await getLatestPoint('bi_fx_reserves_bn');
  const srbi = await getLatestPoint('srbi_outstanding_trn_idr');
  if (fxReserves && srbi) {
    // If reserves falling while SRBI rising → BI defending while claiming "orderly market"
    const pseudoStability = fxReserves.value < 130 && srbi.value > 800;
    checks.push({
      dimension: 'FX Reserve Trajectory vs "Orderly Market" Narrative',
      officialClaim: 'BI: exchange rate movements remain orderly, reserves adequate',
      marketSignal: `Reserves: ${fxReserves.value.toFixed(1)} bn USD | SRBI outstanding: ${srbi.value.toFixed(0)} trn IDR${pseudoStability ? ' — sterilization pressure elevated' : ''}`,
      divergenceScore: pseudoStability ? 70 : 20,
      flagged: pseudoStability,
    });
  }

  // 6. Food CPI vs APBN general inflation assumption
  // APBN 2026 targets 2.5% general CPI — food typically 1.5x, implying ~3.75% food CPI
  // Food inflation >6% = subsidi pangan bengkak; <0% = deflation / farmer income stress
  const APBN_IMPLIED_FOOD_CPI = 3.75;
  const foodInflationPoint = await getLatestPoint('food_inflation_yoy_pct');
  if (foodInflationPoint) {
    const foodDev = foodInflationPoint.value - APBN_IMPLIED_FOOD_CPI;
    const divergenceScore = Math.round(Math.min(100, Math.max(0, Math.abs(foodDev) * 10)));
    const flagged = foodInflationPoint.value > 6.0 || foodInflationPoint.value < 0;
    checks.push({
      dimension: 'Food CPI vs APBN Inflation Assumption',
      officialClaim: `APBN general CPI target: ${APBN_ASSUMPTIONS.inflation}% (implied food CPI ~${APBN_IMPLIED_FOOD_CPI}%)`,
      marketSignal: `Food inflation: ${foodInflationPoint.value.toFixed(1)}% YoY (${foodDev >= 0 ? '+' : ''}${foodDev.toFixed(1)}pp vs implied food CPI)${foodInflationPoint.value > 6 ? ' — subsidi pangan overrun risk' : foodInflationPoint.value < 0 ? ' — deflation / farmer income stress' : ''}`,
      divergenceScore,
      flagged,
    });
  }

  // 7. GDP growth actual vs APBN target (5.4%)
  // APBN 2026 revenue model: 5.4% GDP growth → taxes + PNBP budget feasible.
  // Each 0.1pp miss ≈ Rp 2.5-3T revenue shortfall. 0.4pp miss = Rp 10-12T+ APBN gap.
  // Q3 2026 BPS release ~Nov 5: government guided >5.4%, economist consensus 5.15-5.23%.
  const gdpPoint = await getLatestPoint('gdp_growth_pct');
  if (gdpPoint) {
    const gapPp = APBN_ASSUMPTIONS.gdpGrowth - gdpPoint.value;
    const divergenceScore =
      gapPp > 1.0 ? 85 :
      gapPp > 0.5 ? 60 :
      gapPp > 0.2 ? 30 :
      gapPp < -0.1 ? 10 : 15; // above target = small positive score (not flagged)
    const flagged = gapPp > 0.3;
    const revenueRisk = gapPp > 0 ? ` — est. Rp ${(gapPp * 25).toFixed(0)}-${(gapPp * 30).toFixed(0)}T revenue shortfall vs APBN` : '';
    checks.push({
      dimension: 'GDP Growth Actual vs APBN 5.4% Target',
      officialClaim: `APBN 2026 GDP growth assumption: ${APBN_ASSUMPTIONS.gdpGrowth}% (UU No.17/2025). Pemerintah Q3 2026 guidance: >5.4% ("pertumbuhan di atas target").`,
      marketSignal: `BPS actual: ${gdpPoint.value.toFixed(2)}% YoY (${gdpPoint.date.slice(0, 7)}) — ${gapPp >= 0 ? '-' : '+'}${Math.abs(gapPp).toFixed(2)}pp vs target${revenueRisk}${gapPp > 0.3 ? '. APBN revenue model at risk; konsumsi rumah tangga lesu (PHK+inflasi BBM)' : gapPp < -0.1 ? '. Above target — positive' : '. Near-miss — monitor Q3 BPS release'}`,
      divergenceScore,
      flagged,
    });
  }

  // 9. Compound IDR + Oil double-whammy: both diverge simultaneously = APBN under max stress
  // IDR weakness inflates subsidy cost in IDR terms ON TOP of higher USD oil price
  const idrCheck = checks.find((c) => c.dimension.includes('USDIDR'));
  const oilCheck = checks.find((c) => c.dimension.includes('Oil'));
  if (idrCheck && oilCheck && idrCheck.flagged && oilCheck.flagged) {
    const usdIdrVal = usdIdrSpot?.value ?? APBN_ASSUMPTIONS.usdIdr;
    const brentVal = brentSpot?.value ?? APBN_ASSUMPTIONS.oilPrice;
    const idrDeviation = (usdIdrVal - APBN_ASSUMPTIONS.usdIdr) / APBN_ASSUMPTIONS.usdIdr;
    const oilDeviation = (brentVal - APBN_ASSUMPTIONS.oilPrice) / APBN_ASSUMPTIONS.oilPrice;
    const combinedImpact = ((1 + idrDeviation) * (1 + oilDeviation) - 1) * 100;
    checks.push({
      dimension: 'Compound IDR+Oil vs APBN (Double-Whammy)',
      officialClaim: `APBN oil subsidy cost: USDIDR ${APBN_ASSUMPTIONS.usdIdr} × $${APBN_ASSUMPTIONS.oilPrice}/bbl`,
      marketSignal: `Market USDIDR ${Math.round(usdIdrVal).toLocaleString('en')} × $${brentVal.toFixed(1)}/bbl = +${combinedImpact.toFixed(1)}% real cost overshoot`,
      divergenceScore: Math.min(100, combinedImpact * 2),
      flagged: combinedImpact > 20,
    });
  }

  // 10. PPP Misalignment (R&R Ch.4-5: Relative PPP)
  // Relative PPP: %ΔUSDIDR ≈ π_Indonesia − π_USA. Persistent deviation = structural misalignment.
  // Positive misalignment (IDR weaker than PPP predicts) → Dornbusch overshoot → may correct
  // Negative (IDR stronger than PPP) → potential future depreciation pressure
  const idrLongHistory = await getLastN('usdidr_spot', 250);
  if (usdIdrSpot && idrLongHistory.length >= 30) {
    const oldest = idrLongHistory[0]!;
    const daysApart = (Date.parse(usdIdrSpot.date) - Date.parse(oldest.date)) / 86_400_000;
    if (daysApart >= 180) {
      const actualChange = ((usdIdrSpot.value - oldest.value) / oldest.value) * 100;
      const annualizedChange = parseFloat((actualChange * (365 / daysApart)).toFixed(2));
      const pppImplied = parseFloat((APBN_ASSUMPTIONS.inflation - US_CPI_APPROX).toFixed(2));
      const misalignment = parseFloat((annualizedChange - pppImplied).toFixed(2));
      const absMis = Math.abs(misalignment);
      checks.push({
        dimension: 'USDIDR vs Relative PPP Fair Value (R&R)',
        officialClaim: `PPP-implied annual IDR change: ${pppImplied >= 0 ? '+' : ''}${pppImplied.toFixed(1)}% (ID CPI ${APBN_ASSUMPTIONS.inflation}% − US CPI ~${US_CPI_APPROX}%)`,
        marketSignal: `IDR actual ${Math.round(daysApart)}d annualized: ${annualizedChange >= 0 ? '+' : ''}${annualizedChange.toFixed(1)}% — misalignment: ${misalignment >= 0 ? '+' : ''}${misalignment.toFixed(1)}pp${absMis > 10 ? (misalignment > 0 ? ' (IDR overshooting PPP — Dornbusch: expect partial reversion)' : ' (IDR outperforming PPP — latent pressure building)') : ' (broadly within PPP range)'}`,
        divergenceScore: Math.min(100, Math.round(absMis * 5)),
        flagged: absMis > 10,
      });
    }
  }

  // 11. BBM domestic price vs cost recovery — "harga BBM terjangkau" narrative
  // Uses brentSpot + usdIdrSpot already fetched above; reads Pertalite price from DB
  const pertalitePoint = await getLatestPoint('pertalite_price_idr_liter');
  if (brentSpot && usdIdrSpot && pertalitePoint) {
    const costRecovery = computeCostRecovery(brentSpot.value, usdIdrSpot.value);
    const gap = costRecovery - pertalitePoint.value;
    const divergenceScore = gap > 7_000 ? 90 : gap > 4_000 ? 65 : gap > 2_000 ? 35 : 10;
    checks.push({
      dimension: 'BBM Price vs Cost Recovery (Subsidi Gap)',
      officialClaim: `Pertamina maintains Pertalite at IDR ${pertalitePoint.value.toLocaleString('id-ID')}/liter ("harga BBM terjangkau")`,
      marketSignal: `Cost recovery: IDR ${costRecovery.toLocaleString('id-ID')}/liter → gap IDR ${gap.toLocaleString('id-ID')}/liter${gap > 4_000 ? ' — BBM hike pressure HIGH; fiscal subsidi burden' : gap > 2_000 ? ' — subsidi burden building' : ' — manageable at current oil+IDR'}`,
      divergenceScore,
      flagged: gap > 2_000,
    });
  }

  // 12. Pertamax non-subsidi single-step hike magnitude vs "stable non-subsidi pricing" narrative
  // A >20% single-step hike on non-subsidi BBM = political price suppression released in one shot,
  // contradicting BI's "pre-emptive, gradual" framing and implying pent-up inflationary pressure.
  const pertamaxPoint = await getLatestPoint('pertamax_price_idr_liter');
  const PERTAMAX_PRE_HORMUZ_BASELINE = 12_300; // last stable price before Hormuz crisis (Sep 2022–Jun 2026)
  if (pertamaxPoint) {
    const stepChangePct = ((pertamaxPoint.value - PERTAMAX_PRE_HORMUZ_BASELINE) / PERTAMAX_PRE_HORMUZ_BASELINE) * 100;
    const divergenceScore = stepChangePct > 30 ? 75 : stepChangePct > 20 ? 50 : stepChangePct > 10 ? 25 : 5;
    const flagged = stepChangePct > 20;
    checks.push({
      dimension: 'Pertamax Non-Subsidi Hike Magnitude vs Stable Energy Narrative',
      officialClaim: `Non-subsidi BBM harga mengikuti formula keekonomian secara berkala (Kepmen ESDM)`,
      marketSignal: `Pertamax IDR ${pertamaxPoint.value.toLocaleString('id-ID')}/liter — +${stepChangePct.toFixed(1)}% single-step dari baseline pre-Hormuz IDR ${PERTAMAX_PRE_HORMUZ_BASELINE.toLocaleString('id-ID')}${flagged ? ' — catch-up hike setelah 18+ bulan suppressed; implied CPI transportasi overshoot' : ''}`,
      divergenceScore,
      flagged,
    });
  }

  // 13. Dubai physical crude vs APBN ICP + Brent-Dubai spread (Haye framework)
  // ICP formula is Brent-linked (for royalty/revenue calculation).
  // Pertamina's actual physical crude procurement = Dubai/Oman spot + freight + risk premium.
  // During Hormuz disruption: Brent (paper) spikes on fear; Dubai (physical) discounts
  // on delivery risk → Brent-Dubai spread widens to $10-27/bbl (vs normal $1-3/bbl).
  // Signal: Dubai still +30% above APBN $70 even when deeply discounted vs Brent.
  if (dubaiData !== null) {
    const dubaiVsApbn = ((dubaiData.dubaiPriceUsd - APBN_ASSUMPTIONS.oilPrice) / APBN_ASSUMPTIONS.oilPrice) * 100;
    const spread = dubaiData.brentDubaiSpreadUsd;
    const spreadStr = spread !== null
      ? (() => {
          if (spread > 10) return `Brent-Dubai spread: +$${spread.toFixed(1)}/bbl — EXTREME: paper spike vs physical discount (Hormuz delivery risk)`;
          if (spread > 5)  return `Brent-Dubai spread: +$${spread.toFixed(1)}/bbl — elevated: paper/physical market disconnection`;
          if (spread < -2) return `Brent-Dubai spread: $${spread.toFixed(1)}/bbl — INVERTED: physical Dubai premium above Brent (supply crunch)`;
          return `Brent-Dubai spread: +$${spread.toFixed(1)}/bbl (normal range)`;
        })()
      : '';
    const sourceNote = dubaiData.source === 'brent_proxy' ? ' [estimated via Brent−$1.50]' : dubaiData.source === 'worldbank_pinksheet' ? ' [WB Pink Sheet, ~1mo lag]' : '';
    const divergenceScore = Math.min(100,
      Math.abs(dubaiVsApbn) * 1.5 +                                                         // cost overrun
      (dubaiData.brentDubaiSpreadUsd !== null && dubaiData.hormuzFlag ? Math.min(30, dubaiData.brentDubaiSpreadUsd * 2) : 0), // spread penalty
    );
    checks.push({
      dimension: 'Dubai Physical Crude vs APBN ICP + Brent-Dubai Spread (Haye)',
      officialClaim: `APBN ICP basis: $${APBN_ASSUMPTIONS.oilPrice}/bbl (Brent-linked royalty formula). Pertamina buys physical at Dubai spot + freight.`,
      marketSignal: `Dubai: $${dubaiData.dubaiPriceUsd.toFixed(1)}/bbl (${dubaiVsApbn >= 0 ? '+' : ''}${dubaiVsApbn.toFixed(1)}% vs APBN)${sourceNote}. ${spreadStr}`.trim(),
      divergenceScore: Math.round(divergenceScore),
      flagged: Math.abs(dubaiVsApbn) > 10 || dubaiData.hormuzFlag,
    });
  }

  // 14. O&G import bill: BPS actuals vs APBN price-implied baseline (validated Jun 2026)
  // Official claim: APBN $70/bbl ICP implies manageable O&G import bill.
  // Gap is PRICE-BASED: $26B = estimated volume × ICP $70 (not a document figure; not in APBN).
  // Not a composition gap — APBN subsidi BBM partial-accounts refined via cost-recovery formula.
  // BPS "impor migas" breakdown 2025: crude $9.31B (28%) + refined+LPG $23.46B (72%) = $32.77B total.
  // BPS "migas" excludes batubara (coal = non-migas in BPS classification).
  // Subsidi BBM+LPG realisasi Q1 2026: Rp 118.7T vs APBN full-year target Rp 105.4T (+266% YoY).
  // Data source: BPS impor migas monthly (6-8wk lag). Update when new BPS release publishes.
  {
    const BPS_2025_ACTUAL = 32.77;      // full-year 2025 BPS actual ($B); crude $9.31B + refined+LPG $23.46B
    const BPS_2026_ANNUALIZED = 38.8;   // Jan-Apr 2026 annualized × 12/4 ($B)
    const BPS_APR_2026_ALONE = 4.60;    // April 2026 spike ($B, +82.5% YoY; crude +67%, refined +88%)
    const APBN_IMPLIED = 26;            // price-implied: est. volume × ICP $70 — NOT an official APBN figure
    const overrunPct = (BPS_2026_ANNUALIZED - APBN_IMPLIED) / APBN_IMPLIED * 100;
    const divergenceScore = Math.round(Math.min(100, overrunPct * 1.2));
    checks.push({
      dimension: "O&G Import Bill Actual vs APBN ICP Price-Implied (BPS impor migas)",
      officialClaim: `APBN ICP $${APBN_ASSUMPTIONS.oilPrice}/bbl assumption → price-implied O&G import bill ~$${APBN_IMPLIED}B/yr (est. volume × ICP; not an official APBN line item).`,
      marketSignal: `BPS 2025 actual: $${BPS_2025_ACTUAL}B (crude 28% + refined+LPG 72%). 2026 run-rate: ~$${BPS_2026_ANNUALIZED}B (+${overrunPct.toFixed(0)}% vs ICP-implied). Apr 2026: $${BPS_APR_2026_ALONE}B (+82.5% YoY post-Hormuz). Price shock above APBN ICP: ~$${(BPS_2026_ANNUALIZED - APBN_IMPLIED).toFixed(0)}B/yr. Subsidi Q1 realisasi: Rp 118.7T vs full-year APBN Rp 105.4T. [BPS impor migas, last update Apr 2026]`,
      divergenceScore,
      flagged: overrunPct > 30,
    });
  }

  // 15. Morris-Shin Signal Precision Index
  // Four oil price beliefs float simultaneously in public discourse, creating dispersion:
  //   L1: $70 APBN official (UU No.17/2025) — state-anchored public signal
  //   L2: $83 Lapsem Jun 2026 operational ICP anchor (Laporan Semester I, revised from UU $70)
  //   L3: ICP actual (live Brent proxy — Oct actual $117.24, Nov proj $103-109)
  //   L4: Full delivered cost = Dubai spot + MOPS/LPG/freight ~$20/bbl premium (BPS-verified)
  // CV = σ/μ across 4 levels. High CV → low public signal precision (τ_z) → Morris-Shin (2002):
  //   when τ_z < threshold, coordination attack self-fulfilling regardless of fundamentals.
  // "Sudden revelation" events (Pertamina loss disclosure, APBN Kita quarterly release)
  //   collapse dispersion instantly → discontinuous CDS jump. CDS velocity (M2) = observable proxy.
  // Note: l1=$70 intentionally kept UU legal benchmark (M6 measures divergence from legislative
  //   commitment, not Lapsem — Lapsem = acknowledgment, not revised commitment).
  {
    const l1 = APBN_ASSUMPTIONS.oilPrice;                            // $70 UU legal benchmark
    const l2 = 83;                                                    // $83 Lapsem Jun 2026 operational anchor
    const brentLive = (await getLatestPoint('brent_price_usd'))?.value ?? null;
    const l3 = brentLive ?? 91.86;                                    // ICP actual (Brent proxy; Oct $117.24)
    const l4 = (dubaiData?.dubaiPriceUsd ?? l3 - 1.5) + 20;         // Dubai + MOPS+freight
    const levels = [l1, l2, l3, l4];
    const mean = levels.reduce((s, v) => s + v, 0) / levels.length;
    const variance = levels.reduce((s, v) => s + (v - mean) ** 2, 0) / levels.length;
    const cvPct = (Math.sqrt(variance) / mean) * 100;
    const divergenceScore = Math.round(Math.min(100, cvPct * 4));
    const fragility =
      cvPct > 20 ? 'EXTREME — self-fulfilling attack threshold (Morris-Shin)' :
      cvPct > 15 ? 'HIGH — fragile equilibrium, sudden revelation risk' :
      cvPct > 10 ? 'ELEVATED — dispersion above warning threshold' :
                   'LOW — belief stack reasonably aligned';
    checks.push({
      dimension: 'Oil Price Belief Dispersion — Morris-Shin Signal Precision',
      officialClaim: `APBN UU $${l1}/bbl legal benchmark. Lapsem Jun 2026 operational anchor $${l2}/bbl (Laporan Semester I, disampaikan ke DPR, bukan UU/APBN-P baru). ICP Oct 2026 realisasi $117.24/bbl (Kepmen ESDM No.416.K). Government: Lapsem = operational revision, formal UU target remains $70.`,
      marketSignal: `4-level belief stack: $${l1} APBN UU | $${l2} Lapsem operational | $${l3.toFixed(1)} ICP actual | $${l4.toFixed(1)} full-cost (Dubai+MOPS+freight). CV=${cvPct.toFixed(1)}% → precision index ${Math.max(0, 100 - Math.round(cvPct * 4))}/100. ${fragility}. Lapsem $83 acknowledged reduces UU-market gap; but ICP Oct $117.24 means Lapsem itself now $34 below realisasi. New revelation risk: subsidi blow-through Rp500T pagu in Nov-Dec.`,
      divergenceScore,
      flagged: cvPct > 12,
    });
    // Persist CV% for time-series charting (Morris-Shin threshold evolution over time)
    await upsertPoints([{
      indicator: 'narrative_ms_cv_pct',
      category: 'sovereign',
      date: new Date().toISOString().slice(0, 10),
      value: parseFloat(cvPct.toFixed(2)),
      unit: '%',
      source: 'computed_morris_shin',
      fetchedAt: new Date().toISOString(),
    }]);
  }

  // 16. Kemenkeu commitment credibility decay — Suahasil "APBN on track" vs deficit trajectory
  // Barro-Gordon time inconsistency: government announces fiscal discipline (3% ceiling commitment),
  // then faces incentive to deviate under political cost (BBM hike avoidance, MBG spending, PHK relief).
  // Signal: linear projection (YTD/months × 12) is what officials present; run-rate-aware
  // projection (accounting for subsidi energi spike Nov-Dec) is what engine computes.
  // Credibility decay fires when the two diverge beyond 0.5pp GDP — commitment under test.
  {
    const GDP_IDR_T = 25_714.2;                     // APBN 2026 GDP (UU No.17/2025)
    const DEFICIT_CEILING_PCT = 3.0;                // constitutional ceiling (UU 17/2003)
    const DEFICIT_TARGET_PCT = 2.68;                // APBN 2026 target
    const deficitYtd = await getLatestPoint('apbn_deficit_ytd_idr_t');
    if (deficitYtd) {
      const ytdT = deficitYtd.value;                // e.g. 379.0T (Oct 2026)
      const ytdDate = new Date(deficitYtd.date);
      const monthElapsed = ytdDate.getMonth() + 1;  // Oct = month 10
      // Linear projection: what officials present in konpers ("on track")
      const linearProjectedPct = monthElapsed > 0
        ? ((ytdT / monthElapsed) * 12 / GDP_IDR_T) * 100
        : 0;
      // Run-rate-aware: subsidi energi YTD 93% of full-year target by Oct → Nov-Dec backloaded
      const subsidiYtd = await getLatestPoint('subsidi_energi_ytd_idr_t');
      const subsidiFullYearEst = subsidiYtd
        ? subsidiYtd.value * (12 / (monthElapsed || 10)) * 1.15  // +15% Nov-Dec seasonal uplift (Brent sustained)
        : ytdT * 0.35;  // fallback: subsidi ~35% of deficit
      const remainingSubsidiOverrun = Math.max(0, subsidiFullYearEst - (subsidiYtd?.value ?? 0));
      const runRateProjectedT = ytdT + remainingSubsidiOverrun;
      const runRateProjectedPct = (runRateProjectedT / GDP_IDR_T) * 100;
      const commitmentGap = runRateProjectedPct - DEFICIT_TARGET_PCT;
      const ceilingGap = runRateProjectedPct - DEFICIT_CEILING_PCT;
      const divergenceScore =
        ceilingGap > 1.5 ? 90 :
        ceilingGap > 0.5 ? 70 :
        commitmentGap > 1.0 ? 55 :
        commitmentGap > 0.5 ? 35 : 10;
      const flagged = commitmentGap > 0.5;
      checks.push({
        dimension: 'Kemenkeu Fiscal Commitment vs Deficit Trajectory (Barro-Gordon)',
        officialClaim: `Suahasil: "APBN on track, defisit ${(ytdT / GDP_IDR_T * 100).toFixed(2)}% GDP per ${monthElapsed} bulan" — linear proj ${linearProjectedPct.toFixed(2)}% GDP vs target ${DEFICIT_TARGET_PCT}% (ceiling ${DEFICIT_CEILING_PCT}%).`,
        marketSignal: `Run-rate proj: ${runRateProjectedPct.toFixed(2)}% GDP (+${commitmentGap.toFixed(2)}pp vs target${ceilingGap > 0 ? `, +${ceilingGap.toFixed(2)}pp ABOVE constitutional ceiling` : ''}) — subsidi energi Nov-Dec backlog est. +Rp${remainingSubsidiOverrun.toFixed(0)}T. Linear vs run-rate gap: ${(runRateProjectedPct - linearProjectedPct).toFixed(2)}pp GDP = Barro-Gordon deviation measure.`,
        divergenceScore,
        flagged,
      });
    }
  }

  // 17. Official vs Perceived Growth Gap (LPEM FEB UI proxy)
  // LPEM FEB UI uses ikk_low_income as "perceived growth" proxy because low-income households
  // (<Rp2.5jt/month, ~60% of workforce) drive consumption-led GDP and are insulated from
  // asset-price gains that inflate ikk_overall. When ikk_low_income diverges from what a
  // 5-6% GDP growth economy implies (~115 historically), the gap = unpriced social contract stress.
  // Formula: perceived = official − ikkAdj − laborAdj
  //   ikkAdj: use ikk_low_income if available (LPEM primary), else ikk_overall; neutral=115
  //   laborAdj: each 10k PHK YTD → −0.03pp (Acemoglu-Robinson social contract channel)
  // Benchmark: LPEM Q3 2026 found perceived 4.90% vs official 5.25% = 0.35pp gap.
  {
    const gdpPoint = await getLatestPoint('gdp_growth_pct');
    const ikkOverallPoint = await getLatestPoint('ikk_overall');
    const ikkLowPoint = await getLatestPoint('ikk_low_income');
    const phkYtdPoint = await getLatestPoint('phk_ytd_kemnaker');
    if (gdpPoint && (ikkOverallPoint || ikkLowPoint)) {
      const IKK_NEUTRAL = 115.0;  // BI historical: 5-6% GDP growth → IKK ~115-120
      // Prefer low-income (LPEM primary signal); fall back to overall
      const ikkSignal = ikkLowPoint ?? ikkOverallPoint!;
      const ikkLabel = ikkLowPoint ? `IKK low-income ${ikkSignal.value.toFixed(1)}` : `IKK overall ${ikkSignal.value.toFixed(1)}`;
      const ikkAdj = Math.max(0, (IKK_NEUTRAL - ikkSignal.value) * 0.05);
      const phkYtdWorkers = phkYtdPoint?.value ?? 0;
      const laborAdj = (phkYtdWorkers / 10_000) * 0.03;
      const perceivedGrowth = Math.max(0, gdpPoint.value - ikkAdj - laborAdj);
      const growthGap = gdpPoint.value - perceivedGrowth;
      const flagged = growthGap > 0.3;
      const divergenceScore = growthGap > 1.5 ? 80 : growthGap > 0.8 ? 55 : growthGap > 0.3 ? 35 : 10;
      checks.push({
        dimension: 'Official vs Perceived Growth Gap (LPEM FEB UI proxy)',
        officialClaim: `BPS GDP growth ${gdpPoint.value.toFixed(2)}% — official narrative: "ekonomi resilient, pertumbuhan 5% di atas regional peers."`,
        marketSignal: `Perceived growth ${perceivedGrowth.toFixed(2)}% [official ${gdpPoint.value.toFixed(2)}% − IKK adj ${ikkAdj.toFixed(2)}pp (${ikkLabel} vs neutral ${IKK_NEUTRAL}) − labor adj ${laborAdj.toFixed(2)}pp (PHK YTD ${phkYtdWorkers.toLocaleString('id')} workers)]. Gap ${growthGap.toFixed(2)}pp. LPEM Q3 2026 benchmark: 0.35pp. ${ikkLowPoint ? 'Using low-income IKK (LPEM primary proxy — non-asset-owning majority).' : 'ikk_low_income not yet seeded; set IKK_LOW_INCOME env or await Exa fetch.'}`,
        divergenceScore,
        flagged,
      });
    }
  }

  // Compute overall credibility score (inverted average divergence)
  const avgDivergence = checks.length > 0
    ? checks.reduce((s, c) => s + c.divergenceScore, 0) / checks.length
    : 0;
  const narrativeCredibilityScore = Math.max(0, Math.round(100 - avgDivergence));
  const alertLevel = alertFromScore(avgDivergence);

  const flags = checks.filter((c) => c.flagged).map(
    (c) => `${c.dimension}: ${c.marketSignal}`,
  );

  const narrative = [
    `Narrative Credibility Score: ${narrativeCredibilityScore}/100.`,
    `${checks.filter((c) => c.flagged).length}/${checks.length} divergence checks flagged.`,
    flags.length > 0
      ? `Key divergence: ${flags[0]}`
      : 'Official guidance broadly aligned with market pricing.',
  ].join(' ');

  // ── Bayesian Credibility — Phase 1: Institution-Specific Posteriors ────────
  // Uses announcement_outcomes DB track record (backfilled 2020–2026).
  // Infer signal specificity from divergence level: high divergence → vague guidance.
  const inferredSpecificity: AnnouncementSignal['specificity'] =
    avgDivergence > 60 ? 'vague' :
    avgDivergence > 35 ? 'general' :
    avgDivergence > 15 ? 'specific' : 'verifiable';

  const [biCredibility, kemenkeuCredibility] = await Promise.all([
    computeCredibilityResult({
      institution: 'bi_monetary', announcementType: 'rate_guidance',
      specificity: inferredSpecificity, timebound: false, magnitude: 'medium', rawText: narrative,
    }),
    computeCredibilityResult({
      institution: 'kemenkeu_fiscal', announcementType: 'deficit_ceiling',
      specificity: inferredSpecificity, timebound: true, magnitude: 'large', rawText: narrative,
    }),
  ]);

  // Composite posterior: weighted avg (BI 60% / Kemenkeu 40%) — BI more market-relevant
  const posterior = Math.max(0.05, Math.min(0.95,
    parseFloat((biCredibility.posterior * 0.60 + kemenkeuCredibility.posterior * 0.40).toFixed(4))
  ));

  // Apply Bayesian credibility bump to final score (±12pts range vs old ±6)
  const bayesianAdj = credibilityBump(posterior);
  const adjustedCredibilityScore = Math.max(0, Math.min(100, narrativeCredibilityScore + bayesianAdj));

  await upsertPoints([{
    indicator: 'narrative_credibility_posterior',
    category: 'sovereign',
    date: new Date().toISOString().slice(0, 10),
    value: posterior,
    unit: 'probability',
    source: 'computed_bayesian_m6_p1',
    fetchedAt: new Date().toISOString(),
  }]);
  const bayesianRegime: NarrativeDivergenceOutput['bayesianRegime'] =
    posterior >= 0.65 ? 'credible' :
    posterior >= 0.50 ? 'watch' :
    posterior >= 0.35 ? 'strained' : 'not_credible';

  return {
    narrativeCredibilityScore,
    adjustedCredibilityScore,
    alertLevel,
    checks,
    flags,
    narrative,
    date: new Date().toISOString().slice(0, 10),
    bayesianPosterior: posterior,
    bayesianRegime,
    biCredibilityPct: Math.round(biCredibility.posterior * 100),
    kemenkeuCredibilityPct: Math.round(kemenkeuCredibility.posterior * 100),
    bayesianAdj,
    bumnPrivatization,
  };
}

function formatOutput(output: NarrativeDivergenceOutput): string {
  return [
    `# Narrative Divergence Engine — Indonesia`,
    `**Date:** ${output.date}`,
    `**Alert:** ${alertLabel(output.alertLevel)} | **Credibility Score:** ${output.narrativeCredibilityScore}/100 (adj: ${output.adjustedCredibilityScore}) | **Bayesian P(credible):** ${(output.bayesianPosterior * 100).toFixed(1)}% [${output.bayesianRegime.toUpperCase()}] | BI: ${output.biCredibilityPct}% | Kemenkeu: ${output.kemenkeuCredibilityPct}% | Adj: ${output.bayesianAdj >= 0 ? '+' : ''}${output.bayesianAdj}pts`,
    ``,
    `## Summary`,
    output.narrative,
    ``,
    `## Divergence Checks`,
    ...output.checks.map((c) => [
      `### ${c.dimension} ${c.flagged ? '⚠️' : '✓'}`,
      `- **Official:** ${c.officialClaim}`,
      `- **Market:** ${c.marketSignal}`,
      `- **Divergence:** ${c.divergenceScore}/100`,
    ].join('\n')),
    ``,
    output.flags.length > 0 ? `## Active Divergences\n${output.flags.map((f) => `- ⚠️ ${f}`).join('\n')}` : '## No Critical Divergences Detected',
    ``,
    `_APBN 2026 UU No. 17/2025: USDIDR 16,500 | ICP $70/bbl | GDP 5.4% | CPI 2.5% | SBN10Y 6.9% | Revenue 3,154T | Spending 3,843T | Deficit 2.68% GDP; post-efisiensi ~3,534T. **Lapsem Jun 2026 revision**: USDIDR 17,500 | ICP $83/bbl | Subsidi+Kompensasi energi Rp338T→Rp500T (sumber: Plt. DJA Hidayat Amir, APBN KiTa Nov 14 2026). Realisasi YTD Nov'26: kurs avg Rp17,529 | ICP avg $94.4/bbl. M6 divergence scored vs UU original (not Lapsem) — Lapsem = acknowledgment, not revised commitment._`,
  ]
    .filter((l) => l !== '')
    .join('\n');
}

export const narrativeDivergenceEngine = new DynamicStructuredTool({
  name: 'narrative_divergence_engine',
  description:
    'Narrative Divergence Engine: compares official BI/government guidance vs market pricing (CDS, yields, USDIDR, reserves). Generates Narrative Credibility Score. Detects optimistic spin contradicted by market signals.',
  schema: z.object({
    query: z.string().describe('e.g. "Is BI credible?" or "Does official guidance match markets?" or "Show narrative divergence"'),
  }),
  func: async (_input) => {
    try {
      const output = await runNarrativeDivergenceEngine();
      return formatToolResult({ analysis: formatOutput(output), raw: output });
    } catch (error) {
      return formatToolResult({ error: error instanceof Error ? error.message : String(error) });
    }
  },
});
