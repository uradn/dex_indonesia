/**
 * Indonesia Macro Morning Brief — all 13 modules + silent crisis detector.
 * Run: bun scripts/morning-check.ts
 */
import { closeBrowser } from '../src/tools/macro/sources/playwright-browser.js';
import { runFxDefenseEngine } from '../src/tools/macro/fx-defense-engine.js';
import { runBoPEngine } from '../src/tools/macro/bop-engine.js';
import { runSovereignRiskEngine } from '../src/tools/macro/sovereign-risk-engine.js';
import { runForeignFlowEngine } from '../src/tools/macro/foreign-flow-engine.js';
import { runCommodityEngine } from '../src/tools/macro/commodity-engine.js';
import { runRegimeEngine } from '../src/tools/macro/regime-engine.js';
import { runAseanRelativeValueEngine } from '../src/tools/macro/asean-relative-value-engine.js';
import { runNarrativeDivergenceEngine } from '../src/tools/macro/narrative-divergence-engine.js';
import { runBankingStressEngine } from '../src/tools/macro/banking-stress-engine.js';
import { runMarketStressEngine } from '../src/tools/macro/market-stress-engine.js';
import { runFiscalEngine } from '../src/tools/macro/fiscal-engine.js';
import { runDomesticPressureEngine } from '../src/tools/macro/domestic-pressure-engine.js';
import { runPoliticalRiskEngine } from '../src/tools/macro/political-risk-engine.js';
import { runUlnEngine } from '../src/tools/macro/uln-engine.js';
import { computeSilentCrisis, type ModuleScore } from '../src/tools/macro/silent-crisis-detector.js';
import { computeStrategicContext, type StrategicContext } from '../src/tools/macro/strategic-context.js';
import { getLatestThesis, getLatestPoint, updateThesisStatus, saveModuleScore } from '../src/tools/macro/time-series-db.js';
import { alertFromScore } from '../src/tools/macro/scoring.js';
import type { AlertLevel } from '../src/tools/macro/types.js';

const DATE = new Date().toISOString().slice(0, 10);
const BAR = '━'.repeat(50);

function emoji(level: string): string {
  return level === 'red' ? '🔴' : level === 'orange' ? '🟠' : level === 'yellow' ? '🟡' : '🟢';
}

console.log(`\n# Indonesia Macro Morning Brief — ${DATE}`);
console.log('Running all 13 modules in parallel...\n');

const [fx, bop, sov, flow, commodity, regime, aseanRv, narrative, banking, market, fiscal, domestic, political, uln] =
  await Promise.allSettled([
    runFxDefenseEngine(),
    runBoPEngine(),
    runSovereignRiskEngine(),
    runForeignFlowEngine(),
    runCommodityEngine(),
    runRegimeEngine(),
    runAseanRelativeValueEngine(),
    runNarrativeDivergenceEngine(),
    runBankingStressEngine(),
    runMarketStressEngine(),
    runFiscalEngine(),
    runDomesticPressureEngine(),
    runPoliticalRiskEngine(),
    runUlnEngine(),
  ]);

// Build ModuleScore[] from this run's engine outputs — single source of truth.
// Mirrors the scoring logic in silent-crisis-detector.ts getModuleScores() runners.
// Saves each module to DB here so computeSilentCrisis receives pre-verified scores.
const moduleScores: ModuleScore[] = [];
function addScore(mod: string, score: number, alertLevel: AlertLevel, flags?: string[], extra?: Record<string, unknown>) {
  const s = Math.round(score);
  moduleScores.push({ module: mod, score: s, alertLevel, available: true });
  const components: Record<string, unknown> = {};
  if (flags?.length) components.flags = flags;
  if (extra) Object.assign(components, extra);
  saveModuleScore(mod, s, alertLevel, components).catch(() => {});
}
function addFailed(mod: string) {
  moduleScores.push({ module: mod, score: 0, alertLevel: 'green', available: false });
}
if (fx.status        === 'fulfilled') addScore('fx_defense',       fx.value.scoreCard.score,                    fx.value.scoreCard.alertLevel,   fx.value.scoreCard.flags, { gateZone: fx.value.confidenceGate?.zone ?? 'vulnerable', gateNet: fx.value.confidenceGate?.netScore ?? 0, dcScore: fx.value.confidenceGate?.defenseCostIndex ?? 0, acScore: fx.value.confidenceGate?.abandonmentCostIndex ?? 0 }); else addFailed('fx_defense');
if (bop.status       === 'fulfilled') addScore('bop',              bop.value.scoreCard.score,                   bop.value.scoreCard.alertLevel,  bop.value.scoreCard.flags);      else addFailed('bop');
if (sov.status       === 'fulfilled') addScore('sovereign_risk',   sov.value.sovereignRiskScore,                sov.value.scoreCard.alertLevel,  sov.value.scoreCard.flags);      else addFailed('sovereign_risk');
if (flow.status      === 'fulfilled') addScore('foreign_flow',     flow.value.scoreCard.score,                  flow.value.scoreCard.alertLevel, flow.value.scoreCard.flags);     else addFailed('foreign_flow');
if (commodity.status === 'fulfilled') addScore('commodity',        commodity.value.scoreCard.score,             commodity.value.scoreCard.alertLevel, commodity.value.scoreCard.flags); else addFailed('commodity');
if (regime.status    === 'fulfilled') {
  const s = regime.value.currentRegime === 'Q3' ? 80 : regime.value.currentRegime === 'Q4' ? 55 : regime.value.currentRegime === 'Q2' ? 35 : 10;
  addScore('regime', s, regime.value.alertLevel);
} else addFailed('regime');
if (narrative.status === 'fulfilled') { const ns = 100 - narrative.value.adjustedCredibilityScore; addScore('narrative', ns, alertFromScore(ns), narrative.value.flags); } else addFailed('narrative');
if (banking.status   === 'fulfilled') addScore('banking',          banking.value.stressScore,                   banking.value.alert,             banking.value.flags);            else addFailed('banking');
if (market.status    === 'fulfilled') addScore('market',           market.value.stressScore,                    market.value.alert,              market.value.flags);             else addFailed('market');
if (fiscal.status    === 'fulfilled') addScore('fiscal',           fiscal.value.stressScore,                    fiscal.value.alert,              fiscal.value.flags);             else addFailed('fiscal');
if (domestic.status  === 'fulfilled') addScore('domestic_pressure',domestic.value.stressScore,                  domestic.value.alert,            domestic.value.flags);           else addFailed('domestic_pressure');
if (political.status === 'fulfilled') addScore('political_risk',   political.value.stressScore,                 political.value.alert,           political.value.flags);          else addFailed('political_risk');
if (uln.status       === 'fulfilled') addScore('uln',              uln.value.stressScore,                       uln.value.alert,                 uln.value.flags);                else addFailed('uln');
if (aseanRv.status   === 'fulfilled') {
  const s = Math.min(100, Math.round(Math.abs(aseanRv.value.idiosyncraticComponent ?? 0) * 10) + aseanRv.value.peDiscountScore);
  addScore('asean_rv', s, alertFromScore(s), aseanRv.value.flags);
} else addFailed('asean_rv');
// Sort consistent with SCD order
const SCD_ORDER = ['fx_defense', 'uln', 'bop', 'sovereign_risk', 'foreign_flow', 'banking', 'commodity', 'fiscal', 'market', 'domestic_pressure', 'political_risk', 'regime', 'narrative'];
moduleScores.sort((a, b) => SCD_ORDER.indexOf(a.module) - SCD_ORDER.indexOf(b.module));

const crisis = await computeSilentCrisis(moduleScores);

// Persona VI — runs after 13 modules so DB has fresh CDS/Brent
let strategicCtx: StrategicContext | null = null;
try { strategicCtx = await computeStrategicContext(); } catch { /* non-fatal */ }

// ─── HEADER ────────────────────────────────────────────────────────────────
console.log(BAR);
console.log(`SILENT CRISIS PROBABILITY: ${crisis.silentCrisisProbability}%  ${emoji(crisis.alertLevel)} ${crisis.alertLevel.toUpperCase()}` + (crisis.policyResponseReduction > 0 ? `  [−${crisis.policyResponseReduction}pp policy response]` : ''));
const phaseLabel = crisis.syntheticPhase === 'active_transmission' ? '🔴 TRANSMISSION UNDERWAY'
  : crisis.syntheticPhase === 'silent_crisis' ? '🟡 SILENT CRISIS'
  : '🟢 STABLE';
console.log(`SYNTHETIC STABILITY SCORE: ${crisis.syntheticStabilityScore}/100  ${phaseLabel}`);
console.log(`CROSS-CONFIRMED MODULES:   ${crisis.crossConfirmationCount}/13`);
console.log(BAR);

// ─── MODULE SCORECARD ──────────────────────────────────────────────────────
console.log('\n## Module Scorecard\n');
for (const m of crisis.moduleScores) {
  const avail = m.available ? '' : ' [NO DATA]';
  console.log(`  ${emoji(m.alertLevel)} ${m.module.padEnd(24)} ${String(m.score).padStart(3)}/100  ${m.alertLevel.toUpperCase()}${avail}`);
}

// ─── CRITICAL FLAGS ────────────────────────────────────────────────────────
if (crisis.keyFlags.length > 0) {
  console.log('\n## Critical Flags\n');
  for (const f of crisis.keyFlags) console.log(`  ⚠️  ${f}`);
}

// ─── MODULE DETAIL ─────────────────────────────────────────────────────────
console.log('\n## Module Detail\n');

// 1 — FX Defense
if (fx.status === 'fulfilled') {
  const r = fx.value;
  const spot = r.usdIdr?.current;
  const vol = r.usdIdrVol30d?.current;
  const res = r.fxReserves?.current;
  console.log(`### 1. FX Defense  ${emoji(r.scoreCard.alertLevel)} ${r.scoreCard.score}/100`);
  console.log(`  USDIDR: ${spot?.toLocaleString() ?? 'n/a'} | Vol 30d: ${vol?.toFixed(2) ?? 'n/a'}% | Reserves: ${res?.toFixed(1) ?? 'n/a'} bn USD`);
  if (r.dndfOutstandingBn !== null) {
    const dndfPct = res !== undefined && res > 0 ? ((r.dndfOutstandingBn / res) * 100).toFixed(0) : 'n/a';
    console.log(`  DNDF: $${r.dndfOutstandingBn.toFixed(1)}bn contingent (${dndfPct}% of cadev) → effective reserves $${r.effectiveReserveBn?.toFixed(1) ?? 'n/a'}bn`);
  }
  if (r.pseudoStabilityFlag) console.log('  ⚠️  PSEUDO-STABILITY: low vol while reserves depleting');
  for (const f of r.scoreCard.flags ?? []) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`### 1. FX Defense  ❌ ${String(fx.reason).slice(0, 80)}`);
}

// 2 — BoP
if (bop.status === 'fulfilled') {
  const r = bop.value;
  const tb = r.tradeBalance.current;
  const res = r.fxReserves.current;
  console.log(`\n### 2. BoP / External  ${emoji(r.scoreCard.alertLevel)} ${r.scoreCard.score}/100`);
  console.log(`  Trade balance: ${tb?.toFixed(1) ?? 'n/a'} bn USD | Reserves: ${res?.toFixed(1) ?? 'n/a'} bn USD`);
  for (const f of r.scoreCard.flags ?? []) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 2. BoP  ❌ ${String(bop.reason).slice(0, 80)}`);
}

// 3 — Sovereign Risk
if (sov.status === 'fulfilled') {
  const r = sov.value;
  const cds = r.cds5y?.current;
  const sbn = r.sbn10y?.current;
  console.log(`\n### 3. Sovereign Risk  ${emoji(r.scoreCard.alertLevel)} ${r.sovereignRiskScore}/100`);
  console.log(`  CDS 5Y: ${cds?.toFixed(1) ?? 'n/a'} bps | SBN 10Y: ${sbn?.toFixed(3) ?? 'n/a'}% | Fiscal credibility: ${r.fiscalCredibilityIndex}/100`);
  for (const f of r.scoreCard.flags ?? []) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 3. Sovereign Risk  ❌ ${String(sov.reason).slice(0, 80)}`);
}

// 4 — Foreign Flow
if (flow.status === 'fulfilled') {
  const r = flow.value;
  console.log(`\n### 4. Foreign Flow  ${emoji(r.scoreCard.alertLevel)} ${r.scoreCard.score}/100`);
  for (const f of r.scoreCard.flags ?? []) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 4. Foreign Flow  ❌ ${String(flow.reason).slice(0, 80)}`);
}
// KSEI supplementary — non-blocking, best-effort
try {
  const { getInstitutionalFlowSignal } = await import('../src/tools/ownership/ownership-db.js');
  const sig = await getInstitutionalFlowSignal();
  console.log(`  🏦 KSEI inst. flow: AM ${sig.am_net_direction} | SWF ${sig.swf_direction} | dark ${sig.dark_ratio_latest.toFixed(1)}%${sig.dark_rising ? ' ↑' : ''} | ${sig.summary}`);
} catch { /* ownership DB not synced — skip */ }

// 5 — Commodity
if (commodity.status === 'fulfilled') {
  const r = commodity.value;
  console.log(`\n### 5. Commodity  ${emoji(r.scoreCard.alertLevel)} ${r.scoreCard.score}/100`);
  const oilStr = r.brentPrice !== null
    ? `Brent: $${r.brentPrice.toFixed(1)}/bbl` + (r.oilDeviation !== null ? ` (${r.oilDeviation > 0 ? '+' : ''}${r.oilDeviation.toFixed(0)}% vs APBN)` : '')
    : null;
  const cushionStr = `Cushion: ${r.commodityCushionScore}/100 | Oil Vuln: ${r.oilVulnerabilityIndex}/100`;
  if (oilStr) console.log(`  ${oilStr} | ${cushionStr}`);
  else console.log(`  ${cushionStr}`);
  const stressed = r.topExportsByStress.filter((c) => c.stress === 'red' || c.stress === 'orange').slice(0, 3);
  if (stressed.length > 0) {
    console.log(`  Stressed exports: ${stressed.map((c) => `${c.indicator.replace('_usd_per_', '($/')}@${c.price.toFixed(0)} z=${c.zScore?.toFixed(1) ?? 'n/a'}`).join(' | ')}`);
  }
  for (const f of r.scoreCard.flags ?? []) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 5. Commodity  ❌ ${String(commodity.reason).slice(0, 80)}`);
}

// 6 — Regime
if (regime.status === 'fulfilled') {
  const r = regime.value;
  console.log(`\n### 6. Regime  ${emoji(r.alertLevel)} | ${r.regimeLabel ?? r.currentRegime}`);
  const pmiStr = r.latestPmi !== null ? ` | PMI: ${r.latestPmi.toFixed(1)}` : '';
  console.log(`  Growth ROC: ${r.growthRoc >= 0 ? '+' : ''}${r.growthRoc.toFixed(2)}% (${r.growthTrend}) | Inflation ROC: ${r.inflationRoc >= 0 ? '+' : ''}${r.inflationRoc.toFixed(2)}% (${r.inflationTrend})${pmiStr}`);
  if (r.shiftProbability > 20) {
    console.log(`  ⚠️  Regime shift probability: ${r.shiftProbability.toFixed(0)}%${r.mostLikelyShift ? ` → ${r.mostLikelyShift}` : ''}`);
  }
} else {
  console.log(`\n### 6. Regime  ❌ ${String(regime.reason).slice(0, 80)}`);
}

// 7 — ASEAN Relative Value (M7) — JPY carry unwind + IDR idiosyncratic component
if (aseanRv.status === 'fulfilled') {
  const r = aseanRv.value;
  const m7Score = Math.min(100, Math.round(Math.abs(r.idiosyncraticComponent ?? 0) * 10) + r.peDiscountScore);
  const jpyLine = r.jpySpot !== null
    ? `USDJPY: ${r.jpySpot.toFixed(2)} | JPY 1M: ${r.jpyChange1m !== null ? (r.jpyChange1m >= 0 ? '+' : '') + r.jpyChange1m.toFixed(2) + '%' : 'n/a'} | Carry: ${r.jpyCarryUnwind?.toUpperCase() ?? 'n/a'}`
    : 'USDJPY: n/a';
  const carryLine = r.carrySpreadPct !== null
    ? `SBN-UST spread: ${r.carrySpreadPct.toFixed(2)}pp | Carry status: ${r.carryLabel?.toUpperCase() ?? 'n/a'}`
    : '';
  const idioLine = r.idiosyncraticComponent !== null
    ? `IDR idiosyncratic: ${r.idiosyncraticComponent >= 0 ? '+' : ''}${r.idiosyncraticComponent.toFixed(2)}pp vs ASEAN median`
    : '';
  const peLine = r.peIndonesia !== null
    ? `P/E: IHSG ${r.peIndonesia.toFixed(1)}x | TH ${r.peThailand?.toFixed(1) ?? 'n/a'}x (−${r.peDiscountVsTh?.toFixed(1) ?? 'n/a'}%) | EM med ${r.peEmMedian?.toFixed(1) ?? 'n/a'}x | SG gap ${r.sgPremiumGap?.toFixed(2) ?? 'n/a'}×`
    : '';
  console.log(`\n### 7. ASEAN Relative Value  ${emoji(alertFromScore(m7Score))} ${m7Score}/100`);
  console.log(`  ${jpyLine}`);
  if (carryLine) console.log(`  ${carryLine}`);
  if (idioLine) console.log(`  ${idioLine}`);
  if (peLine) console.log(`  ${peLine}`);
  for (const f of r.flags.slice(0, 3)) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 7. ASEAN Relative Value  ❌ ${String((aseanRv as PromiseRejectedResult).reason).slice(0, 80)}`);
}

// 8 — Narrative Credibility
// narrativeCredibilityScore = 100 − avgDivergence (higher = more credible = LESS stress).
// Display stress score = 100 − credibility, consistent with all other modules.
if (narrative.status === 'fulfilled') {
  const r = narrative.value;
  const narrativeStress = 100 - r.adjustedCredibilityScore;
  const narrativeAlert = alertFromScore(narrativeStress);
  console.log(`\n### 8. Narrative Credibility  ${emoji(narrativeAlert)} ${narrativeStress}/100`);
  console.log(`  Credibility index: ${r.narrativeCredibilityScore}/100 (Bayesian adj: ${r.bayesianAdj >= 0 ? '+' : ''}${r.bayesianAdj} → ${r.adjustedCredibilityScore}/100)`);
  for (const f of r.flags.slice(0, 2)) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 8. Narrative  ❌ ${String(narrative.reason).slice(0, 80)}`);
}

// 9 — Banking Stress
if (banking.status === 'fulfilled') {
  const r = banking.value;
  console.log(`\n### 9. Banking Stress  ${emoji(r.alert)} ${r.stressScore}/100`);
  console.log(`  NPL: ${r.nplPct?.toFixed(2) ?? 'n/a'}% | LDR: ${r.ldrPct?.toFixed(1) ?? 'n/a'}% | CAR: ${r.carPct?.toFixed(1) ?? 'n/a'}%`);
  for (const f of r.flags ?? []) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 9. Banking  ❌ ${String(banking.reason).slice(0, 80)}`);
}

// 10 — Market Stress
if (market.status === 'fulfilled') {
  const r = market.value;
  console.log(`\n### 10. Market (IHSG)  ${emoji(r.alert)} ${r.stressScore}/100`);
  const priceStr = r.cascade.priceLevel !== null ? `IHSG ${Math.round(r.cascade.priceLevel).toLocaleString('en')} pts | ` : '';
  const cascadeStr = r.cascade.active
    ? `Cascade ${r.cascade.levelsBreached}/3 BREACHED (+${r.cascade.cascadeBonus}pts)`
    : r.cascade.priceLevel !== null ? 'Cascade CLEAR' : 'Cascade n/a';
  console.log(`  P/E: ${r.peRatio?.toFixed(1) ?? 'n/a'} | A/D ratio: ${r.adRatio?.toFixed(2) ?? 'n/a'} | ${priceStr}${cascadeStr}`);
  for (const f of r.flags ?? []) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 10. Market  ❌ ${String(market.reason).slice(0, 80)}`);
}

// 11 — Fiscal
if (fiscal.status === 'fulfilled') {
  const r = fiscal.value;
  console.log(`\n### 11. Fiscal  ${emoji(r.alert)} ${r.stressScore}/100`);
  console.log(`  Revenue absorption: ${r.revenueAbsorptionPct?.toFixed(0) ?? 'n/a'}% | Projected deficit: ${r.projectedDeficitPctGdp?.toFixed(2) ?? 'n/a'}% GDP`);
  for (const f of r.flags) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 11. Fiscal  ❌ ${String(fiscal.reason).slice(0, 80)}`);
}

// 12 — Domestic Pressure (food/CPI)
if (domestic.status === 'fulfilled') {
  const r = domestic.value;
  console.log(`\n### 12. Domestic Pressure  ${emoji(r.alert)} ${r.stressScore}/100`);
  console.log(`  Food CPI: ${r.foodInflationYoy?.toFixed(2) ?? 'n/a'}% YoY | Food Stress Index: ${r.foodStressIndex.toFixed(0)}/100`);
  if (r.domesticPressureAlert) console.log(`  🚨 DOMESTIC PRESSURE ALERT: ${r.spikedCommodities.join(', ')}`);
  for (const f of r.flags) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 12. Domestic Pressure  ❌ ${String(domestic.reason).slice(0, 80)}`);
}

// 13 — Political Risk
if (political.status === 'fulfilled') {
  const r = political.value;
  console.log(`\n### 13. Political Risk  ${emoji(r.alert)} ${r.stressScore}/100`);
  console.log(`  Unemployment: ${r.unemploymentRate?.toFixed(2) ?? 'n/a'}% | Social unrest: ${r.socialUnrestComponent}/30 | Stability: ${r.stabilityComponent}/25`);
  if (r.seasonalContext) console.log(`  📅 Seasonal: ${r.seasonalContext}`);
  for (const f of r.flags) console.log(`  ⚠️  ${f}`);
  if (r.topHeadlines.length > 0) {
    console.log(`  Top headlines (food/stability):`);
    r.topHeadlines.slice(0, 3).forEach(h => console.log(`    • ${h}`));
  }
  if (r.unrestHeadlines.length > 0) {
    console.log(`  Unrest/BBM headlines (social_unrest signal):`);
    r.unrestHeadlines.slice(0, 4).forEach(h => console.log(`    • ${h}`));
  }
} else {
  console.log(`\n### 13. Political Risk  ❌ ${String(political.reason).slice(0, 80)}`);
}

// 14 — ULN / External Debt
if (uln.status === 'fulfilled') {
  const r = uln.value;
  console.log(`\n### 14. ULN / External Debt  ${emoji(r.alert)} ${r.stressScore}/100`);
  console.log(`  ULN: $${r.ulnTotalBn?.toFixed(1) ?? 'n/a'}bn | ULN/GDP: ${r.ulnGdpRatioPct?.toFixed(1) ?? 'n/a'}% | DSR: ${r.ulnDsrPct?.toFixed(2) ?? 'n/a'}% (IMF thr 25%)`);
  console.log(`  GG ratio: ${r.greenspanGuidotti?.toFixed(2) ?? 'n/a'} | ST%: ${r.ulnShorttermPct?.toFixed(2) ?? 'n/a'}% | Hedging: ${r.hedgingCompliancePct?.toFixed(1) ?? 'n/a (graceful degrade)'}`);
  for (const f of r.flags) console.log(`  ⚠️  ${f}`);
} else {
  console.log(`\n### 14. ULN  ❌ ${String((uln as PromiseRejectedResult).reason).slice(0, 80)}`);
}

// ─── BOTTOM LINE ───────────────────────────────────────────────────────────
console.log(`\n${BAR}`);
console.log('## Bottom Line\n');
console.log(crisis.narrative);
if (crisis.stressVectors.length > 0) {
  console.log(`\nActive stress vectors:`);
  for (const v of crisis.stressVectors) console.log(`  • ${v}`);
}
console.log(`\n${BAR}\n`);

// ─── MORRIS-SHIN CROSS-SIGNAL ─────────────────────────────────────────────
// Fires when M6 belief dispersion (CV>12%) AND M2 CDS velocity (>3bps/wk) both active.
// That combination = public signal precision τ_z breached + market already repricing =
// self-fulfilling coordination attack threshold, not just latent stress.
{
  const msCvFlagged = narrative.status === 'fulfilled'
    && narrative.value.checks.some(c => c.dimension.includes('Morris-Shin') && c.flagged);
  const cdsVelFlagged = sov.status === 'fulfilled'
    && (sov.value.cdsVelocity?.bpsPerWeek ?? 0) > 3;

  if (msCvFlagged && cdsVelFlagged) {
    const vel = sov.value.cdsVelocity!;
    const countdown = vel.daysTo200 !== null ? ` — 200bps watch zone in ~${vel.daysTo200}d` : '';
    console.log(`\n${'⚠️ '.repeat(3)} MORRIS-SHIN THRESHOLD ALERT ${'⚠️ '.repeat(3)}`);
    console.log(`  Oil price belief dispersion (CV>12%) + CDS repricing (+${vel.bpsPerWeek.toFixed(1)}bps/wk${countdown})`);
    console.log(`  Self-fulfilling attack threshold: low signal precision × active market move.`);
    console.log(`  Catalyst watch: Pertamina loss disclosure, APBN Kita quarterly, Pertamina import cost report.`);
    console.log(`  → Monitor M2 CDS velocity daily. Any sudden revelation → discontinuous CDS jump.\n`);
  }
}

// ─── PERSONA VI STRATEGIC CONTEXT ────────────────────────────────────────────
if (strategicCtx) {
  const ctx = strategicCtx;
  const cvEmoji = ctx.convergenceRisk === 'critical' ? '🔴' : ctx.convergenceRisk === 'elevated' ? '🟠' : ctx.convergenceRisk === 'moderate' ? '🟡' : '🟢';
  console.log(`\n## Persona VI — Strategic Actor Registry\n`);
  console.log(`  ${cvEmoji} Convergence: ${ctx.convergenceRisk.toUpperCase()} | Active: ${ctx.activeModules}/7 P-modules | Score adj: +${ctx.totalStrategicAdj}pts`);

  // Active actor table
  const activeActors = ctx.actors.filter(a => a.scoreAdj > 0);
  if (activeActors.length > 0) {
    console.log(``);
    for (const a of activeActors) {
      console.log(`  ${a.pModule}  ${a.actor.padEnd(28)} +${String(a.scoreAdj).padStart(2)}  [${a.feedsModule.padEnd(6)}]  ${a.status}`);
    }
  }

  // Focal points ≤30d
  const upcoming = ctx.focalPointTimeline.filter(e => e.daysAway <= 30);
  if (upcoming.length > 0) {
    console.log(`\n  FOCAL POINTS ≤30d:`);
    for (const fp of upcoming) {
      const sig = fp.significance === 'high' ? '🔴' : '🟡';
      console.log(`    ${sig} T-${String(fp.daysAway).padStart(2)}d  ${fp.date}  ${fp.event}`);
    }
  }

  // Top strategic flags (active P-modules only, skip calendar summaries)
  const pvFlags = ctx.allFlags
    .filter(f => !f.includes('INDEX EVENTS:') && !f.includes('GLOBAL EVENTS CALENDAR:'))
    .filter(f => activeActors.some(a => f.startsWith(`[${a.pModule}]`)))
    .slice(0, 4);
  if (pvFlags.length > 0) {
    console.log(`\n  STRATEGIC FLAGS:`);
    for (const f of pvFlags) console.log(`  ⚠️  ${f}`);
  }

  console.log(`\n${BAR}\n`);
}

// ─── THESIS TRIGGER CHECK ─────────────────────────────────────────────────
try {
  const thesis = await getLatestThesis();
  if (thesis) {
    // Current market values from already-fetched engine results
    const currentCds  = sov.status === 'fulfilled' ? (sov.value.cds5y?.current  ?? null) : null;
    const currentIdr  = fx.status  === 'fulfilled' ? (fx.value.usdIdr?.current  ?? null) : null;
    const currentSbn  = sov.status === 'fulfilled' ? (sov.value.sbn10y?.current ?? null) : null;
    const currentSbnFoRaw = (await getLatestPoint('sbn_foreign_ownership_pct'))?.value ?? null;
    const currentSbnFo = process.env.SBN_FOREIGN_OWNERSHIP_PCT
      ? parseFloat(process.env.SBN_FOREIGN_OWNERSHIP_PCT) : currentSbnFoRaw;
    const polScore = crisis.moduleScores.find(m => m.module === 'political_risk')?.score ?? 0;

    const trigVal = thesis.triggerIndicator === 'political_risk_score'
      ? polScore
      : ((await getLatestPoint(thesis.triggerIndicator))?.value ?? 0);
    const primaryFired = thesis.triggerDirection === 'above'
      ? trigVal >= thesis.triggerThreshold
      : trigVal <= thesis.triggerThreshold;

    const subsidiBbmLpgYtd = (await getLatestPoint('subsidi_energi_ytd_idr_t'))?.value ?? null;
    const subsidyMonthsNow = new Date().getMonth() + 1;
    const subsidyRunRatePct = subsidiBbmLpgYtd !== null
      ? (subsidiBbmLpgYtd / subsidyMonthsNow * 12) / 87 * 100
      : null;
    const subsidyFired = subsidyRunRatePct !== null && subsidyRunRatePct >= 135;
    const fired = primaryFired || subsidyFired;

    const triggerBase  = thesis.triggeredAt ? new Date(thesis.triggeredAt) : new Date(thesis.createdAt);
    const daysSince = Math.round((Date.now() - triggerBase.getTime()) / 86400000);
    const armedDate  = thesis.thesisDate ?? thesis.createdAt.slice(0, 10);
    const t90  = new Date(triggerBase.getTime() +  90 * 86400000).toISOString().slice(0, 10);
    const t180 = new Date(triggerBase.getTime() + 180 * 86400000).toISOString().slice(0, 10);
    const t365 = new Date(triggerBase.getTime() + 365 * 86400000).toISOString().slice(0, 10);
    const ev   = thesis.evEstimate != null
      ? `${thesis.evEstimate > 0 ? '+' : ''}${thesis.evEstimate.toFixed(1)}%` : '—';

    const dayLabel = thesis.triggeredAt ? `${daysSince}d since trigger` : `${daysSince}d`;
    console.log(`\n## Thesis Monitor — ID ${thesis.id} [${thesis.status.toUpperCase()}] (${dayLabel})`);
    console.log(`  Armed: ${armedDate}  |  Divergence: ${thesis.primaryDivergence.replace(/_/g, ' ')}`);

    // ── Thesis statement (word-wrapped at 80 cols) ────────────────────────
    console.log(`\n  THESIS (armed ${armedDate}):`);
    const words = thesis.thesisStatement.split(' ');
    let ln = '  '; let col = 2;
    for (const w of words) {
      if (col + w.length + 1 > 82) { console.log(ln); ln = '  ' + w + ' '; col = 3 + w.length; }
      else { ln += w + ' '; col += w.length + 1; }
    }
    if (ln.trim()) console.log(ln.trimEnd());

    // ── Live trigger signal from today's M12 run ──────────────────────────
    if (political.status === 'fulfilled') {
      const pol = political.value;
      const currentSignal = pol.unrestHeadlines[0] ?? pol.topHeadlines[0] ?? null;
      if (currentSignal) {
        console.log(`\n  LIVE SIGNAL (${DATE}):`);
        console.log(`    "${currentSignal}"`);
      }
    }

    // ── Predicted targets vs current ──────────────────────────────────────
    console.log(`\n  PREDICTED TARGETS  (P=${thesis.crisisProbability ?? '—'}%  EV ${ev})`);
    if (thesis.predictedCdsBps != null) {
      const gap = currentCds != null ? thesis.predictedCdsBps - currentCds : null;
      const gp  = gap != null && currentCds != null
        ? `  (+${gap.toFixed(0)} bps, +${(gap / currentCds * 100).toFixed(0)}% to go)` : '';
      console.log(`    CDS 5Y :  ${currentCds?.toFixed(0) ?? '—'} bps  →  ${thesis.predictedCdsBps} bps${gp}`);
    }
    if (thesis.predictedUsdidr != null) {
      const gap = currentIdr != null ? thesis.predictedUsdidr - currentIdr : null;
      const gp  = gap != null && currentIdr != null
        ? `  (+${Math.round(gap).toLocaleString()}, +${(gap / currentIdr * 100).toFixed(1)}%)` : '';
      console.log(`    USDIDR :  ${currentIdr?.toLocaleString() ?? '—'}  →  ${thesis.predictedUsdidr.toLocaleString()}${gp}`);
    }
    if (thesis.predictedSbn10y != null) {
      const gap = currentSbn != null ? thesis.predictedSbn10y - currentSbn : null;
      const gp  = gap != null ? `  (+${(gap * 100).toFixed(0)} bps to go)` : '';
      console.log(`    SBN 10Y:  ${currentSbn?.toFixed(3) ?? '—'}%  →  ${thesis.predictedSbn10y.toFixed(2)}%${gp}`);
    }

    // ── Triggers ──────────────────────────────────────────────────────────
    console.log(`\n  TRIGGERS`);
    console.log(`    #1 ${thesis.triggerIndicator} ${thesis.triggerDirection} ${thesis.triggerThreshold}  |  ${trigVal.toFixed(1)}  ${primaryFired ? '🔴 FIRED' : '🟡 armed'}`);
    if (subsidyRunRatePct != null) {
      console.log(`    #2 subsidi run-rate >135%  |  ${subsidyRunRatePct.toFixed(0)}%  ${subsidyFired ? '🔴 FIRED' : '🟡 armed'}`);
    }

    // Auto-status: armed → triggered
    if (fired && thesis.status === 'armed') {
      await updateThesisStatus(thesis.id!, 'triggered');
      console.log(`\n  ✓ Status updated: armed → triggered`);
    }

    // ── Kill switches with live values ────────────────────────────────────
    console.log(`\n  KILL SWITCHES`);
    const ks1 = polScore < 55
      ? '🟡 CANDIDATE — verify 14d sustained'
      : `🔴 not firing (${polScore}/100)`;
    console.log(`    #1 polrisk <55/14d    →  ${polScore}/100  ${ks1}`);
    console.log(`    #2 BI pkg [MANUAL]    →  no auto-signal`);
    if (currentSbnFo != null) {
      const ks3 = currentSbnFo > 15
        ? `🟡 WATCH — ${(currentSbnFo - 15).toFixed(2)}pp above threshold`
        : `🔴 below 15% — not firing`;
      console.log(`    #3 SBN asing >15%    →  ${currentSbnFo.toFixed(2)}%  ${ks3}`);
    }
    if (currentCds != null) {
      const ks4 = currentCds < 75
        ? '🟡 BELOW THRESHOLD — run check-thesis.ts to verify 7d sustained'
        : '🔴 not firing';
      console.log(`    #4 CDS <75 bps/7d    →  ${currentCds.toFixed(1)} bps  ${ks4}`);
    }
    const hasKs5 = thesis.killConditions.some(k => k.includes('#5'));
    if (hasKs5) {
      const biGovVacant = process.env.BI_GOVERNOR_VACANT === 'true';
      const ks5 = biGovVacant
        ? '🟡 pending — BI_GOVERNOR_VACANT=true'
        : '✅ Destry dilantik Sep 2 — BI Gov vacancy resolved';
      console.log(`    #5 BI Gov + rate      →  ${ks5}`);
    }

    // ── Timeline ──────────────────────────────────────────────────────────
    console.log(`\n  TIMELINE: T+0=${armedDate}  |  T+90=${t90}  |  T+180=${t180}  |  T+365=${t365}`);

    console.log(`\n${BAR}\n`);
  }
} catch {
  // thesis table may not exist yet — silent fail
}

await closeBrowser();
process.exit(0);
