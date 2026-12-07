import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { formatToolResult } from '../types.js';
import { upsertPoints, getLatestPoint, getLastN } from './time-series-db.js';
import { buildSnapshot, compositeScore, alertFromScore, alertLabel, rollingZScore } from './scoring.js';
import {
  fetchCommodityPrices,
  INDONESIA_COMMODITIES,
  computeCommodityCushionScore,
  computeOilVulnerabilityIndex,
} from './sources/commodities.js';
import { fetchEiaCrudeStocks, type EiaInventoryData } from './sources/eia-inventory.js';
import { fetchHormuzGhostTransit, formatGhostTransit, type GhostTransitData } from './sources/ghost-transit.js';
import { fetchBiodieselStatus, B50_MANDATE_DATE } from './sources/biodiesel.js';
import { fetchCoalDmoStatus } from './sources/coal-dmo.js';
import { fetchChinaPmi, scoreChinaPmi } from './sources/china-pmi.js';
import { computeOpecStructure, type OpecStructure } from './opec-meeting-calendar.js';
import type { AlertLevel, IndicatorSnapshot, ModuleScoreCard } from './types.js';

export const COMMODITY_DESCRIPTION = `
MACRO INTELLIGENCE — Commodity Engine (Module 4)

Tracks Indonesia's commodity export cushion and oil import vulnerability.

Indonesia export basket (tracked):
- Coal ($24.5B) — BTU (Peabody Energy proxy; KOL delisted)
- CPO/Palm Oil ($24.4B) — World Bank Pink Sheet (FCPO.KL unavailable on Yahoo)
- Ferro-alloys/NPI ($15.9B) — SLX ETF (steel proxy for downstream nickel)
- Nickel ($8.4B) — VALE ADR (NI=F LME unavailable on Yahoo)
- LNG ($6.6B) — NG=F (Henry Hub proxy; JKM not freely available)
- Copper ($5B) — HG=F (COMEX Copper)
- Gold ($3B) — GC=F
- Natural Rubber ($2.5B) — RB=F (COMEX RSS3). Oil shock HEDGE: high Brent → synthetic rubber expensive → demand shift to natural rubber. Indonesia #2 world producer.
- Aluminum ($1.5B) — ALI=F (bauxite downstream proxy)

Oil Shock Positive Offset (when Brent >$90):
- Natural rubber + CPO biofuel premium + coal energy substitute = ~$8-12B/yr export upside
- Partially offsets crude import overrun (~$14-17B/yr additional at $150 oil)
- Net BoP deterioration at $150: ~$5-9B/yr (not the full $14-17B headline figure)

Oil Import Risk (net importer ~245M bbl/yr):
- Brent — BZ=F
- APBN assumption baseline: $82/bbl (APBN 2026 — update annually in sources/commodities.ts)

Scores:
- Commodity Cushion Score (0-100): 0 = max cushion, 100 = prices below trend
- Oil Vulnerability Index (0-100): higher oil price → more BoP drain

## When to Use

- "Show commodity risk"
- "Is the export cushion weakening?"
- "What happens to Indonesia if coal/nickel prices fall?"
- "Oil shock scenario"
- Any time commodity prices move >5% in a session

## Sawan Thesis Tracker (OECD Inventory)
Wael Sawan (Shell CEO, May 2026): China SPR destocking 700-800k bpd ends Q3 2026
→ OECD commercial stocks fall to 2003 lows by December 2026
→ violent price discovery → $150-160/bbl
US crude stocks (EIA weekly) used as OECD proxy:
- GREEN:  >370 Mmbbl (>80 above 2003 lows)
- YELLOW: 320-370 Mmbbl
- ORANGE: 290-320 Mmbbl (approaching critical)
- RED:    ≤290 Mmbbl (thesis confirmed)
`.trim();

interface CommodityEngineOutput {
  scoreCard: ModuleScoreCard;
  commodityCushionScore: number;
  oilVulnerabilityIndex: number;
  brentPrice: number | null;
  impliedOilImportBillBnUsd: number | null;
  oilDeviation: number | null;
  topExportsByStress: Array<{ indicator: string; price: number; unit: string; zScore: number | null; stress: AlertLevel }>;
  // Oil shock positive offset: commodities that benefit when oil is high
  oilShockHedge: { rubberPriceUsd: number | null; cpoPriceUsd: number | null; coalEtfUsd: number | null; estimatedOffsetBnUsd: number | null } | null;
  // OECD inventory proxy — Sawan thesis tracker
  eiaInventory: EiaInventoryData | null;
  // Hormuz ghost transit — dark shipping / AIS-invisible tanker flow
  ghostTransit: GhostTransitData | null;
  // China PMI — demand signal for coal/nickel/CPO exports
  chinaPmi: number | null;
  // OPEC+ strategic actor feed (P3)
  opec: OpecStructure;
  narrative: string;
}

export async function runCommodityEngine(): Promise<CommodityEngineOutput> {
  // Fetch current prices
  const prices = await fetchCommodityPrices();
  if (prices.length > 0) await upsertPoints(prices);

  // Build snapshots for key indicators
  const snapshots: IndicatorSnapshot[] = [];
  const currentPrices: Record<string, number> = {};
  const historicalStats: Record<string, { mean: number; std: number }> = {};
  const stressDetails: Array<{ indicator: string; price: number; unit: string; zScore: number | null; stress: AlertLevel }> = [];

  const exportCommodities = INDONESIA_COMMODITIES.filter((c) => c.role === 'export');

  for (const spec of exportCommodities) {
    const current = await getLatestPoint(spec.indicator);
    if (!current) continue;
    currentPrices[spec.indicator] = current.value;

    const history = await getLastN(spec.indicator, 90);
    const values = history.map((p) => p.value);
    if (values.length >= 5) {
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const std = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
      historicalStats[spec.indicator] = { mean, std };
    }

    const prev = history.length > 1 ? history[history.length - 2] : null;
    const snap = await buildSnapshot(spec.indicator, current, prev);
    snapshots.push(snap);

    const zScore = historicalStats[spec.indicator]
      ? rollingZScore(
          history.slice(0, -1).map((p) => p.value),
          current.value,
        )
      : null;

    const stress: AlertLevel =
      zScore !== null
        ? Math.abs(zScore) >= 2.5 ? 'red' : Math.abs(zScore) >= 2.0 ? 'orange' : Math.abs(zScore) >= 1.5 ? 'yellow' : 'green'
        : 'green';

    stressDetails.push({
      indicator: spec.indicator,
      price: current.value,
      unit: spec.unit,
      zScore,
      stress,
    });
  }

  // Cushion score + EIA inventory + ghost transit + biodiesel + DMO + China PMI (parallel)
  const [{ score: cushionScore }, eiaInventory, ghostTransit, biodieselData, coalDmoData, chinaPmiData] = await Promise.all([
    Promise.resolve(computeCommodityCushionScore(currentPrices, historicalStats)),
    fetchEiaCrudeStocks(),
    fetchHormuzGhostTransit(),
    fetchBiodieselStatus(),
    fetchCoalDmoStatus(),
    fetchChinaPmi(),
  ]);

  // Oil vulnerability
  const brentPoint = await getLatestPoint('brent_price_usd');
  const brentPrice = brentPoint?.value ?? null;
  const oilResult = brentPrice !== null ? computeOilVulnerabilityIndex(brentPrice) : null;

  // Oil shock positive offset: rubber + CPO + coal rally at high oil prices
  // Natural rubber: high Brent → synthetic rubber (SBR/NBR) expensive → demand shift to natural rubber
  // CPO: biofuel mandate premium rises at high oil prices
  // Coal: energy substitute demand rises when oil expensive
  const rubberPoint  = await getLatestPoint('natural_rubber_price_usd');
  const cpoPoint     = await getLatestPoint('cpo_price_myr');
  const coalPoint    = await getLatestPoint('coal_etf_usd');
  const rubberPriceUsd = rubberPoint?.value ?? null;
  const cpoPriceUsd    = cpoPoint?.value ?? null;
  const coalEtfUsd     = coalPoint?.value ?? null;

  // Rough offset estimate (directional only, not precise):
  // Rubber: each $0.50/kg above $2.00 baseline × ~3M ton/yr export = ~$1.5B incremental
  // CPO: tracked in M4 cushion score already; biofuel premium ~$50/MT × ~50M ton → $2.5B
  // Coal: BTU proxy — directional only
  let estimatedOffsetBnUsd: number | null = null;
  if (rubberPriceUsd !== null && brentPrice !== null && brentPrice > 90) {
    const rubberBaseline = 2.0; // USD/kg approximate baseline at $70-80 oil
    const rubberPremium = Math.max(0, rubberPriceUsd - rubberBaseline);
    estimatedOffsetBnUsd = parseFloat((rubberPremium * 3_000_000 / 1_000_000_000).toFixed(2));
  }

  const oilShockHedge = (brentPrice !== null && brentPrice > 90)
    ? { rubberPriceUsd, cpoPriceUsd, coalEtfUsd, estimatedOffsetBnUsd }
    : null;

  const chinaPmiValue = chinaPmiData?.value ?? null;
  const chinaPmiAdj = chinaPmiValue !== null ? scoreChinaPmi(chinaPmiValue) : 0;

  // OPEC+ strategic actor (P3) — sync, brentPrice needed for Saudi floor check
  const opec = computeOpecStructure(brentPrice);

  const finalCushionScore = Math.min(100, Math.max(0, cushionScore + chinaPmiAdj + opec.scoreAdj));

  const compositeAlert = alertFromScore(finalCushionScore);
  const flags: string[] = [];
  for (const f of opec.flags) flags.push(f);
  if (chinaPmiValue !== null && chinaPmiValue < 49) {
    const pmiDir = chinaPmiValue < 48 ? 'DEMAND DESTRUCTION' : 'CONTRACTION';
    flags.push(
      `CHINA PMI ${pmiDir}: ${chinaPmiValue.toFixed(1)} (manufacturing, ${chinaPmiData!.date}) — ` +
      `Indonesia's largest export market contracting. Coal (HBA-linked), nickel (HPAL feedstock), CPO (processed food demand) at risk. ` +
      `(+${chinaPmiAdj} score pts)`
    );
  } else if (chinaPmiValue !== null && chinaPmiValue > 51) {
    flags.push(`China PMI EXPANDING: ${chinaPmiValue.toFixed(1)} — demand tailwind for Indonesian exports (coal/nickel/CPO). (−${Math.abs(chinaPmiAdj)} score pts)`);
  }
  if (oilResult && oilResult.deviation > 20) {
    flags.push(`Oil ${oilResult.deviation.toFixed(0)}% above APBN assumption — import bill ${oilResult.impliedImportBillBnUsd.toFixed(1)} bn USD/yr`);
  }
  const redCommodities = stressDetails.filter((s) => s.stress === 'red' && s.zScore !== null && s.zScore < 0);
  if (redCommodities.length >= 2) {
    flags.push(`Multiple export commodities at stress lows: ${redCommodities.map((c) => c.indicator).join(', ')}`);
  }
  if (oilShockHedge && estimatedOffsetBnUsd !== null && estimatedOffsetBnUsd > 0.5) {
    flags.push(`OIL SHOCK HEDGE ACTIVE: rubber at $${rubberPriceUsd?.toFixed(2)}/kg — synthetic rubber substitution demand; estimated natural rubber export premium ~$${estimatedOffsetBnUsd.toFixed(1)}B/yr. CPO biofuel + coal energy substitute add further BoP cushion.`);
  }
  // Ghost transit: Hormuz dark shipping signal
  if (ghostTransit) {
    const gt = ghostTransit;
    if (gt.alert === 'red' || gt.alert === 'orange') {
      const ghostStr = gt.ghostTransitMbpd !== null ? ` Ghost transits ~${gt.ghostTransitMbpd.toFixed(1)}M bbl/d (off-AIS, risk premium embedded).` : '';
      flags.push(`HORMUZ SUPPLY VISIBILITY: visible traffic ${gt.visiblePctPrewar?.toFixed(0) ?? '?'}% of pre-war [${gt.alert.toUpperCase()}].${ghostStr} Physical supply worse than paper Brent implies — compounding M6 check #11 Brent-Dubai spread signal.`);
    } else if (gt.alert === 'yellow') {
      flags.push(`Hormuz watch: visible traffic ${gt.visiblePctPrewar?.toFixed(0) ?? '?'}% of pre-war. ${gt.ghostTransitMbpd !== null ? `~${gt.ghostTransitMbpd.toFixed(1)}M bbl/d dark shipping.` : ''}`);
    }
  }

  // B50 biodiesel mandate (Jul 1 2026) — CPO export diversion risk to BoP
  const today = new Date();
  const daysToB50 = Math.round((new Date(B50_MANDATE_DATE).getTime() - today.getTime()) / 86_400_000);
  if (biodieselData) {
    if (biodieselData.b50StatusNumeric === 50) {
      flags.push(`B50 mandate ACTIVE — quota 19.6M kL biodiesel (~17.8M MT CPO feedstock); export volume diversion → BoP drain (CPO export $24.4B basket); domestic CPO shortage risk → minyak goreng spike (M11)`);
    } else if (biodieselData.b50StatusNumeric === 45) {
      flags.push(`B45 de-facto (B50 mandate not met by Jul 1) — 2026 quota flat at 15.6M kL signals feedstock constraint; less BoP drag than B50 but BPDPKS subsidy still elevated`);
    }
  }
  if (daysToB50 > 0 && daysToB50 <= 14) {
    flags.push(`B50 mandate Jul 1 2026 (${daysToB50}d ahead) — watch CPO domestic diversion + BPDPKS levy + minyak goreng knock-on; industry expects de-facto B45`);
  }

  // Coal DMO compliance + PLN supply — domestic energy security cross-feed (M10 TDL, M11 input cost, M12 political)
  if (coalDmoData) {
    if (coalDmoData.plnSecuredPct !== null && coalDmoData.plnSecuredPct < 90) {
      flags.push(`PLN coal secured ${coalDmoData.plnSecuredPct.toFixed(0)}% of 2026 need — shortfall risk: TDL hike pressure (M10) or imported coal at HBA (BoP drag, M11 input cost)`);
    }
    if (coalDmoData.dmoCompliancePct !== null && coalDmoData.dmoCompliancePct < 90) {
      flags.push(`Coal DMO compliance ${coalDmoData.dmoCompliancePct.toFixed(0)}% — producers diverting to export at HBA premium; subsidi listrik pressure rising`);
    }
    if (coalDmoData.hbaUsdTon !== null) {
      const dmoFixed = 70;
      const gap = ((coalDmoData.hbaUsdTon - dmoFixed) / coalDmoData.hbaUsdTon) * 100;
      if (gap > 40) {
        flags.push(`Coal DMO-HBA gap ${gap.toFixed(0)}% (HBA $${coalDmoData.hbaUsdTon.toFixed(0)}/ton vs DMO $70 fixed) — producer disincentive widening; ESDM evaluating DMO revision`);
      }
    }
  }

  // Sawan thesis: OECD inventory flag
  if (eiaInventory) {
    if (eiaInventory.sawanThesisAlert === 'red') {
      flags.push(`SAWAN THESIS CONFIRMED: US crude stocks ${eiaInventory.usCrudeStocksMmbbl.toFixed(0)} Mmbbl — at/below 2003 lows (${eiaInventory.pctVs5yrAvg.toFixed(0)}% vs 5yr avg). Price discovery to $150-160 imminent per Sawan (Shell CEO May 2026).`);
    } else if (eiaInventory.sawanThesisAlert === 'orange') {
      flags.push(`SAWAN THESIS ADVANCING: US crude stocks ${eiaInventory.usCrudeStocksMmbbl.toFixed(0)} Mmbbl — ${eiaInventory.distanceToSawanLowMmbbl.toFixed(0)} Mmbbl above 2003 low trigger (${eiaInventory.pctVs5yrAvg.toFixed(0)}% vs 5yr avg). Watch Q3 2026 China SPR destocking completion.`);
    } else if (eiaInventory.sawanThesisAlert === 'yellow') {
      flags.push(`Sawan thesis watch: US crude stocks ${eiaInventory.usCrudeStocksMmbbl.toFixed(0)} Mmbbl (${eiaInventory.pctVs5yrAvg.toFixed(0)}% vs 5yr avg). Dec 2026 OECD-lows thesis requires further drawdown of ${eiaInventory.distanceToSawanLowMmbbl.toFixed(0)} Mmbbl.`);
    }
  }

  const narrative = buildNarrative({ cushionScore: finalCushionScore, oilResult, brentPrice, stressDetails, compositeAlert, oilShockHedge, eiaInventory, ghostTransit });

  return {
    scoreCard: {
      module: 'commodity',
      scoreDate: new Date().toISOString().slice(0, 10),
      score: finalCushionScore,
      alertLevel: compositeAlert,
      indicators: snapshots,
      narrative,
      flags,
    },
    commodityCushionScore: finalCushionScore,
    oilVulnerabilityIndex: oilResult?.score ?? 50,
    brentPrice,
    impliedOilImportBillBnUsd: oilResult?.impliedImportBillBnUsd ?? null,
    oilDeviation: oilResult?.deviation ?? null,
    topExportsByStress: stressDetails.sort((a, b) => (a.zScore ?? 0) - (b.zScore ?? 0)),
    oilShockHedge,
    eiaInventory,
    ghostTransit,
    chinaPmi: chinaPmiValue,
    opec,
    narrative,
  };
}

function buildNarrative(ctx: {
  cushionScore: number;
  oilResult: ReturnType<typeof computeOilVulnerabilityIndex> | null;
  brentPrice: number | null;
  stressDetails: Array<{ indicator: string; price: number; unit: string; zScore: number | null; stress: AlertLevel }>;
  compositeAlert: AlertLevel;
  oilShockHedge: { rubberPriceUsd: number | null; cpoPriceUsd: number | null; coalEtfUsd: number | null; estimatedOffsetBnUsd: number | null } | null;
  eiaInventory: EiaInventoryData | null;
  ghostTransit: GhostTransitData | null;
}): string {
  const parts: string[] = [];
  parts.push(`Commodity Cushion Score: ${ctx.cushionScore}/100 (${ctx.compositeAlert.toUpperCase()}).`);
  if (ctx.brentPrice) {
    parts.push(`Brent crude: $${ctx.brentPrice.toFixed(1)}/bbl.`);
    if (ctx.oilResult) {
      const dir = ctx.oilResult.deviation >= 0 ? 'above' : 'below';
      parts.push(`${Math.abs(ctx.oilResult.deviation).toFixed(0)}% ${dir} APBN assumption — implied oil import bill ${ctx.oilResult.impliedImportBillBnUsd.toFixed(1)} bn USD/yr.`);
    }
  }
  const stressed = ctx.stressDetails.filter((s) => s.zScore !== null && s.zScore < -1.5);
  if (stressed.length > 0) {
    parts.push(`Export cushion eroding: ${stressed.map((s) => s.indicator.replace('_price_usd', '').replace('_etf_usd', '').replace('_etf_', '_')).join(', ')} below 90d trend.`);
  }
  if (ctx.oilShockHedge) {
    const { rubberPriceUsd, estimatedOffsetBnUsd } = ctx.oilShockHedge;
    parts.push(`Oil shock partial hedge: natural rubber $${rubberPriceUsd?.toFixed(2) ?? '?'}/kg (synthetic substitution demand); CPO biofuel premium + coal energy substitute provide additional BoP cushion (~$${estimatedOffsetBnUsd?.toFixed(1) ?? '?'}B/yr rubber premium estimate).`);
  }
  if (ctx.eiaInventory && ctx.eiaInventory.sawanThesisAlert !== 'green') {
    parts.push(`Sawan thesis (OECD lows Dec 2026): US crude ${ctx.eiaInventory.usCrudeStocksMmbbl.toFixed(0)} Mmbbl (${ctx.eiaInventory.pctVs5yrAvg.toFixed(0)}% vs 5yr avg) — ${ctx.eiaInventory.distanceToSawanLowMmbbl.toFixed(0)} Mmbbl above critical level.`);
  }
  if (ctx.ghostTransit && ctx.ghostTransit.alert !== 'green') {
    parts.push(formatGhostTransit(ctx.ghostTransit));
  }
  return parts.join(' ');
}

function formatOutput(output: CommodityEngineOutput): string {
  return [
    `# Commodity Engine — Indonesia`,
    `**Date:** ${output.scoreCard.scoreDate}`,
    `**Alert:** ${alertLabel(output.scoreCard.alertLevel)} | **Cushion Score:** ${output.commodityCushionScore}/100 | **Oil Vuln:** ${output.oilVulnerabilityIndex}/100`,
    ``,
    `## Summary`,
    output.narrative,
    ``,
    `## Export Commodities (Stress Ranking — worst first)`,
    `| Commodity | Price | Unit | 90d Z-Score | Stress |`,
    `|-----------|-------|------|-------------|--------|`,
    ...output.topExportsByStress.map((c) => {
      // Rename cpo_price_myr → Palm Oil (CPO) for clarity; indicator has misleading "myr" suffix
      const displayName = c.indicator === 'cpo_price_myr' ? 'palm_oil_cpo_usd' : c.indicator;
      return `| ${displayName} | ${c.price.toFixed(2)} | ${c.unit} | ${c.zScore?.toFixed(2) ?? 'n/a'} | ${c.stress.toUpperCase()} |`;
    }),
    ``,
    `## Oil Import Risk`,
    `| Metric | Value |`,
    `|--------|-------|`,
    `| Brent Price | $${output.brentPrice?.toFixed(2) ?? 'n/a'}/bbl |`,
    `| APBN Deviation | ${output.oilDeviation !== null ? `${output.oilDeviation >= 0 ? '+' : ''}${output.oilDeviation.toFixed(1)}%` : 'n/a'} |`,
    `| Implied Annual Import Bill | ${output.impliedOilImportBillBnUsd !== null ? `$${output.impliedOilImportBillBnUsd.toFixed(1)} bn` : 'n/a'} |`,
    `| Oil Vulnerability Index | ${output.oilVulnerabilityIndex}/100 |`,
    `| China Manufacturing PMI | ${output.chinaPmi !== null ? output.chinaPmi.toFixed(1) + (output.chinaPmi < 49 ? ' ⚠️ CONTRACTING' : output.chinaPmi > 51 ? ' ✅ EXPANDING' : ' — neutral') : 'n/a'} |`,
    ``,
    output.scoreCard.flags.length > 0 ? `## Flags\n${output.scoreCard.flags.map((f) => `- ⚠️ ${f}`).join('\n')}` : '',
    ``,
    output.oilShockHedge ? [
      `## Oil Shock Positive Offset (Brent >$90)`,
      `| Commodity | Price | Mechanism |`,
      `|-----------|-------|-----------|`,
      `| Natural Rubber | $${output.oilShockHedge.rubberPriceUsd?.toFixed(2) ?? 'n/a'}/kg | Synthetic rubber (SBR/NBR) expensive → demand shift; ID #2 world producer |`,
      `| CPO Palm Oil | $${output.oilShockHedge.cpoPriceUsd?.toFixed(0) ?? 'n/a'}/MT | Biofuel mandate premium rises at high oil prices |`,
      `| Coal (BTU proxy) | $${output.oilShockHedge.coalEtfUsd?.toFixed(2) ?? 'n/a'} | Energy substitute demand surge |`,
      `_Estimated rubber export premium: ~$${output.oilShockHedge.estimatedOffsetBnUsd?.toFixed(1) ?? '?'}B/yr above $2.00/kg baseline._`,
      `_Net BoP impact at $150 oil: crude import +$14-17B/yr partially offset by rubber+CPO+coal ~$8-12B/yr._`,
    ].join('\n') : '',
    ``,
    output.eiaInventory ? [
      `## OECD Inventory Proxy — Sawan Thesis Tracker`,
      `| Metric | Value |`,
      `|--------|-------|`,
      `| US Crude Stocks (commercial) | ${output.eiaInventory.usCrudeStocksMmbbl.toFixed(1)} Mmbbl (${output.eiaInventory.date}) |`,
      `| vs 5yr avg (~435 Mmbbl) | ${output.eiaInventory.pctVs5yrAvg >= 0 ? '+' : ''}${output.eiaInventory.pctVs5yrAvg.toFixed(1)}% |`,
      `| Distance to 2003 lows (290 Mmbbl) | ${output.eiaInventory.distanceToSawanLowMmbbl.toFixed(1)} Mmbbl above |`,
      `| Sawan Thesis Alert | ${output.eiaInventory.sawanThesisAlert.toUpperCase()} |`,
      `_Sawan thesis (Shell CEO, May 2026): China SPR destocking 700-800k bpd ends Q3 2026 → OECD stocks → 2003 lows Dec 2026 → violent price discovery $150-160/bbl._`,
      `_Indonesia transmission: each $10/bbl above $70 APBN = +$2.45B/yr import bill + IDR depreciation pressure._`,
    ].join('\n') : '',
    ``,
    `## OPEC+ Strategic Actor (P3)`,
    `| Field | Value |`,
    `|-------|-------|`,
    `| Last Decision | ${output.opec.lastDecision?.toUpperCase() ?? 'unknown'} (${output.opec.lastDecisionDate ?? 'unknown'}) |`,
    `| Next Meeting | ~${output.opec.nextMeetingDate ?? 'unknown'} (${output.opec.daysToMeeting !== null ? output.opec.daysToMeeting + 'd' : '?'} away) |`,
    `| Active Cuts | ${output.opec.activeCutsMbpd !== null ? output.opec.activeCutsMbpd.toFixed(2) + ' Mbpd vs Oct 2022 baseline' : 'unknown'} |`,
    `| Saudi Breakeven | $${output.opec.saudiBreakevenUsd}/bbl fiscal floor |`,
    `| Brent vs Breakeven | ${output.opec.brentVsBreakeven !== null ? (output.opec.brentVsBreakeven >= 0 ? '+' : '') + output.opec.brentVsBreakeven.toFixed(1) + ' USD' : 'n/a'} |`,
    `| Russia Cheat Signal | ${output.opec.russiaCheatSignal ? '⚠️ YES' : 'No'} |`,
    `| Game State | ${output.opec.gameState.replace(/_/g, ' ').toUpperCase()} |`,
    `| M4 Score Adj | ${output.opec.scoreAdj >= 0 ? '+' : ''}${output.opec.scoreAdj} |`,
    ``,
    `_Note: Coal proxy = BTU (Peabody Energy); LNG proxy = Henry Hub. Ferro-alloys proxy = SLX (steel ETF). Rubber proxy = RB=F (COMEX RSS3). Direct Newcastle/JKM prices require Bloomberg._`,
  ]
    .filter((l) => l !== '')
    .join('\n');
}

export const commodityEngine = new DynamicStructuredTool({
  name: 'commodity_engine',
  description:
    'Commodity Engine: tracks Indonesia export commodity basket (coal, CPO, nickel, ferro-alloys, LNG, copper, gold) and oil import vulnerability. Computes Commodity Cushion Score and Oil Vulnerability Index.',
  schema: z.object({
    query: z.string().describe('e.g. "Show commodity risk" or "What if oil hits $100?" or "Is the export cushion weakening?"'),
  }),
  func: async (_input) => {
    try {
      const output = await runCommodityEngine();
      return formatToolResult(
        { analysis: formatOutput(output), raw: output },
        ['https://finance.yahoo.com'],
      );
    } catch (error) {
      return formatToolResult({ error: error instanceof Error ? error.message : String(error) });
    }
  },
});
