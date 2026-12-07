/**
 * Index Event Calendar — Persona VI Strategic Feed (P5)
 *
 * Tracks MSCI quarterly rebalancing, LQ45 reconstitution, and FTSE EM rebalancing
 * as mechanical forced-flow events distinct from the MSCI classification decision
 * (which is handled by M5 foreign-flow-engine + msci-classification.ts).
 *
 * Game theory framing:
 *   Index rebalancing = perfectly predictable forced flows. Fast money (hedge funds,
 *   index arbitrageurs) front-run passive fund execution by 2-7 days → creates price
 *   pressure BEFORE official rebalancing date, then reverses AFTER.
 *
 *   Morris-Shin amplifier: when Indonesia is in "downgrade_risk" regime (Standalone
 *   consultation active), each quarterly rebalancing becomes a focal point for
 *   coordination sell. Investors ask "is this the last major rebalancing before
 *   Standalone implementation?" → incremental redemption beyond forced-sell minimum.
 *
 *   Distinct from P2 (agencies) and M5 MSCI classification:
 *     P2  = rating agency LAG (backward-looking)
 *     M5  = classification STATUS (current state)
 *     P5  = rebalancing CALENDAR (forward-looking mechanical flows)
 *
 * Data: purely env-based with calendar inference.
 * M5 existing SAIR bonus (via MSCI_SAIR_DATE) handles the semi-annual classification
 * confirmation event. P5 adds the QUARTERLY MECHANICAL rebalancing schedule.
 *
 * Scoring: M5 supplement (cap +5; small since M5 already has SAIR/classification adj).
 *   Next rebalancing <14d: +3 (front-running window active)
 *   Outflow estimate ≥$0.5B: +2
 *   LQ45 removal of large-cap stock (institutional domestic sell): +2
 *   FTSE rebalancing concurrent (<30d): +1
 *   Cap: +5
 *
 * Calendar (Indonesia):
 *   MSCI:  Quarterly — Feb, May, Aug, Nov (semi-annual: May + Nov = major w/ free-float)
 *   LQ45:  Semi-annual — Jan–Feb (effective ~Feb 1) + Jul–Aug (effective ~Aug 1)
 *   FTSE:  Semi-annual — Jun + Dec
 *
 * Env vars (all optional, env always wins):
 *   MSCI_NEXT_REBALANCING_DATE      ISO date of next quarterly rebalancing effective date
 *   MSCI_NEXT_REBALANCING_AUM_USD_BN  estimated passive outflow from next rebalancing ($bn)
 *   MSCI_REMOVAL_TICKERS            comma-separated tickers removed from MSCI index (e.g. "BRPT,BRMS")
 *   LQ45_NEXT_REBALANCING_DATE      ISO date of next LQ45 reconstitution effective date
 *   LQ45_REMOVAL_TICKERS            comma-separated tickers announced for removal (e.g. "GOTO,BUKA")
 *   FTSE_NEXT_REBALANCING_DATE      ISO date of next FTSE EM reconstitution
 *   FTSE_REMOVAL_TICKERS            comma-separated tickers removed from FTSE EM (e.g. "MDKA,TINS")
 */

export interface IndexRebalancingEvent {
  name: string;         // e.g. "MSCI Quarterly (Feb)"
  effectiveDate: string;
  daysAway: number;
  estimatedOutflowUsdBn: number | null;
  source: 'env_manual' | 'inferred';
}

export interface IndexEventStructure {
  msciNextRebalancing: IndexRebalancingEvent | null;
  lq45NextRebalancing: IndexRebalancingEvent | null;
  ftseNextRebalancing: IndexRebalancingEvent | null;
  // Upcoming events sorted by date
  upcomingEvents: IndexRebalancingEvent[];
  // Removal ticker watch sets (for /ownership overlay)
  lq45Removals: string[];
  ftseRemovals: string[];
  msciRemovals: string[];
  watchTickers: string[];  // union of all removal tickers across all 3 indices
  // M5 score supplement
  scoreAdj: number;
  flags: string[];
}

// ─── Calendar inference ───────────────────────────────────────────────────────

// MSCI quarterly: effective day ~last business day of Feb/May/Aug/Nov
// In practice: last Friday of the month → estimate as 28th/31st/31st/30th
const MSCI_REBALANCING_MONTHS = [1, 4, 7, 10]; // 0-indexed: Feb=1, May=4, Aug=7, Nov=10

function inferNextMsciRebalancing(today: string): { date: string; label: string } {
  const now = new Date(today);
  const yr = now.getFullYear();
  const candidates: Array<{ date: Date; label: string }> = [];
  for (let y = yr; y <= yr + 1; y++) {
    for (const mon of MSCI_REBALANCING_MONTHS) {
      const d = new Date(y, mon, 28);  // ~last week of month estimate
      if (d > now) candidates.push({ date: d, label: `MSCI Quarterly ${d.toLocaleString('en', { month: 'short' })} ${y}` });
    }
  }
  const next = candidates[0] ?? { date: new Date(yr + 1, 1, 28), label: 'MSCI Quarterly Feb' };
  return { date: next.date.toISOString().slice(0, 10), label: next.label };
}

// LQ45: effective ~Feb 1 and Aug 1 (announcement ~1-2 weeks prior)
function inferNextLq45Rebalancing(today: string): { date: string; label: string } {
  const now = new Date(today);
  const yr = now.getFullYear();
  const candidates = [
    { date: new Date(yr, 1, 1), label: `LQ45 Feb ${yr}` },
    { date: new Date(yr, 7, 1), label: `LQ45 Aug ${yr}` },
    { date: new Date(yr + 1, 1, 1), label: `LQ45 Feb ${yr + 1}` },
  ].filter(c => c.date > now);
  const next = candidates[0] ?? { date: new Date(yr + 1, 1, 1), label: `LQ45 Feb ${yr + 1}` };
  return { date: next.date.toISOString().slice(0, 10), label: next.label };
}

// FTSE EM: effective ~last Friday of Jun and Dec
function inferNextFtseRebalancing(today: string): { date: string; label: string } {
  const now = new Date(today);
  const yr = now.getFullYear();
  const candidates = [
    { date: new Date(yr, 5, 20), label: `FTSE Jun ${yr}` },
    { date: new Date(yr, 11, 20), label: `FTSE Dec ${yr}` },
    { date: new Date(yr + 1, 5, 20), label: `FTSE Jun ${yr + 1}` },
  ].filter(c => c.date > now);
  const next = candidates[0] ?? { date: new Date(yr + 1, 5, 20), label: `FTSE Jun ${yr + 1}` };
  return { date: next.date.toISOString().slice(0, 10), label: next.label };
}

function daysUntil(isoDate: string, today: string): number {
  return Math.max(0, Math.ceil((new Date(isoDate).getTime() - new Date(today).getTime()) / 86_400_000));
}

export function computeIndexEventStructure(): IndexEventStructure {
  const today = new Date().toISOString().slice(0, 10);

  // ── MSCI quarterly rebalancing ────────────────────────────────────────────
  const msciInferred = inferNextMsciRebalancing(today);
  const msciDateStr = process.env['MSCI_NEXT_REBALANCING_DATE'] ?? msciInferred.date;
  const msciOutflow = process.env['MSCI_NEXT_REBALANCING_AUM_USD_BN']
    ? parseFloat(process.env['MSCI_NEXT_REBALANCING_AUM_USD_BN'])
    : null;

  const msciNextRebalancing: IndexRebalancingEvent = {
    name: msciInferred.label,
    effectiveDate: msciDateStr,
    daysAway: daysUntil(msciDateStr, today),
    estimatedOutflowUsdBn: msciOutflow,
    source: process.env['MSCI_NEXT_REBALANCING_DATE'] ? 'env_manual' : 'inferred',
  };

  // ── LQ45 reconstitution ───────────────────────────────────────────────────
  const lq45Inferred = inferNextLq45Rebalancing(today);
  const lq45DateStr = process.env['LQ45_NEXT_REBALANCING_DATE'] ?? lq45Inferred.date;
  const lq45Removals = process.env['LQ45_REMOVAL_TICKERS']
    ? process.env['LQ45_REMOVAL_TICKERS'].split(',').map(t => t.trim()).filter(Boolean)
    : [];
  const ftseRemovals = process.env['FTSE_REMOVAL_TICKERS']
    ? process.env['FTSE_REMOVAL_TICKERS'].split(',').map(t => t.trim()).filter(Boolean)
    : [];
  const msciRemovals = process.env['MSCI_REMOVAL_TICKERS']
    ? process.env['MSCI_REMOVAL_TICKERS'].split(',').map(t => t.trim()).filter(Boolean)
    : [];
  const watchTickers = [...new Set([...lq45Removals, ...ftseRemovals, ...msciRemovals])];

  const lq45NextRebalancing: IndexRebalancingEvent = {
    name: lq45Inferred.label,
    effectiveDate: lq45DateStr,
    daysAway: daysUntil(lq45DateStr, today),
    estimatedOutflowUsdBn: null,  // LQ45 is IDR-denominated; not converted here
    source: process.env['LQ45_NEXT_REBALANCING_DATE'] ? 'env_manual' : 'inferred',
  };

  // ── FTSE EM reconstitution ────────────────────────────────────────────────
  const ftseInferred = inferNextFtseRebalancing(today);
  const ftseDateStr = process.env['FTSE_NEXT_REBALANCING_DATE'] ?? ftseInferred.date;

  const ftseNextRebalancing: IndexRebalancingEvent = {
    name: ftseInferred.label,
    effectiveDate: ftseDateStr,
    daysAway: daysUntil(ftseDateStr, today),
    estimatedOutflowUsdBn: null,
    source: process.env['FTSE_NEXT_REBALANCING_DATE'] ? 'env_manual' : 'inferred',
  };

  // Sort upcoming events by date
  const upcomingEvents = [msciNextRebalancing, lq45NextRebalancing, ftseNextRebalancing]
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));

  // ── Score breakdown (M5 supplement, cap +5) ───────────────────────────────
  const preWindowAdj = msciNextRebalancing.daysAway <= 14 ? 3 : 0;
  const outflowAdj   = (msciOutflow !== null && msciOutflow >= 0.5) ? 2 : 0;
  const lq45RemAdj   = lq45Removals.length > 0 && lq45NextRebalancing.daysAway <= 30 ? 2 : 0;
  const ftseAdj      = ftseNextRebalancing.daysAway <= 30 ? 1 : 0;

  const rawAdj = preWindowAdj + outflowAdj + lq45RemAdj + ftseAdj;
  const scoreAdj = Math.min(5, rawAdj);

  // ── Flags ──────────────────────────────────────────────────────────────────
  const flags: string[] = [];

  // Always emit event calendar
  const eventLines = upcomingEvents.map(e =>
    `${e.name}: ${e.effectiveDate} (T-${e.daysAway}d)${e.estimatedOutflowUsdBn !== null ? ` est. $${e.estimatedOutflowUsdBn.toFixed(2)}B outflow` : ''}`
  );
  flags.push(`INDEX EVENTS: ${eventLines.join(' | ')}`);

  if (preWindowAdj > 0) {
    flags.push(
      `MSCI REBALANCING WINDOW: ${msciNextRebalancing.name} in ${msciNextRebalancing.daysAway}d (${msciNextRebalancing.effectiveDate}). ` +
      `Fast money front-run window active 2-7d before effective date. ` +
      `${msciOutflow !== null ? `Est. outflow $${msciOutflow.toFixed(2)}B. ` : ''}` +
      `[Morris-Shin: Standalone consultation status → coordination sell focal point. +3 M5 score]`
    );
  }

  if (lq45RemAdj > 0 && lq45Removals.length > 0) {
    flags.push(
      `LQ45 REMOVAL ANNOUNCED: ${lq45Removals.join(', ')} scheduled for removal. ` +
      `Effective ~${lq45NextRebalancing.effectiveDate}. ` +
      `Domestic institutional forced sell: BPJS/DPLK/asuransi tracking LQ45 must liquidate. ` +
      `+2 M5 score.`
    );
  } else if (lq45NextRebalancing.daysAway <= 30) {
    flags.push(
      `LQ45 RECONSTITUTION WINDOW: ${lq45NextRebalancing.name} effective ~${lq45NextRebalancing.effectiveDate} ` +
      `(${lq45NextRebalancing.daysAway}d). IDX announces changes ~2 weeks prior. ` +
      `Watch for IDX press release on composition changes.`
    );
  }

  if (ftseAdj > 0) {
    flags.push(
      `FTSE EM REBALANCING: ${ftseNextRebalancing.name} effective ~${ftseNextRebalancing.effectiveDate} ` +
      `(${ftseNextRebalancing.daysAway}d). FTSE EM tracks different Indonesia universe than MSCI — ` +
      `concurrent events compound passive sell pressure. +1 M5 score.`
    );
  }

  if (ftseRemovals.length > 0 && ftseNextRebalancing.daysAway <= 30) {
    flags.push(
      `FTSE REMOVAL TICKERS: ${ftseRemovals.join(', ')} — passive forced sell at rebalancing. ` +
      `Cross-ref /ownership Anomalies: delta changes on these tickers ≤T+7d = expected mechanical outflow, not stress signal.`
    );
  }

  if (msciRemovals.length > 0) {
    flags.push(
      `MSCI REMOVAL TICKERS: ${msciRemovals.join(', ')} — foreign passive exit on these tickers expected. ` +
      `Cross-ref /ownership Anomalies: anomalies on removal tickers = expected, not unexpected stress.`
    );
  }

  return {
    msciNextRebalancing,
    lq45NextRebalancing,
    ftseNextRebalancing,
    upcomingEvents,
    lq45Removals,
    ftseRemovals,
    msciRemovals,
    watchTickers,
    scoreAdj,
    flags,
  };
}
