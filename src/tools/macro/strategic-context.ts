/**
 * Persona VI Strategic Context — Unified Strategic Actor Registry (P1–P7)
 *
 * Single entry point that aggregates all 7 strategic actor modules into one
 * coherent Persona VI view. Used by morning-check, dashboard, and LLM tool.
 *
 * Strategic Actor Registry:
 *   P1 Government Structure  → M12  UUD 1945 Pasal 8 succession + caretaker risk
 *   P2 Rating Agencies       → M2   Fitch/S&P/Moody's lag model + DIM estimate
 *   P3 OPEC+ Calendar        → M4   Saudi floor + Russia Cournot + ministerial calendar
 *   P4 IMF Article IV        → M2+M10  Upstream sovereign signal + FCL game theory
 *   P5 Index Events          → M5   MSCI/LQ45/FTSE rebalancing mechanical flows
 *   P6 Major Event Calendar  → M12  Davos/G7/JH/IMF Annual/G20/ASEAN focal points
 *   P7 BUMN/Danantara/HSC    → M5+M6  Offshore capital drain + reform narrative gap
 *
 * Game theory synthesis (Morris-Shin global-games framing):
 *   Each strategic actor has a predictable calendar. Investors don't just react to
 *   events — they PRE-POSITION based on calendar proximity. Persona VI identifies
 *   which actor calendars are converging, creating compound focal-point pressure.
 *   Convergence of 3+ P-module pressure windows = Morris-Shin cascade risk.
 */

import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { formatToolResult } from '../types.js';
import { getLatestPoint } from './time-series-db.js';
import { computeGovernmentStructure, type GovernmentStructure } from './government-structure-monitor.js';
import { computeRatingAgencyStructure, type RatingAgencyStructure } from './rating-agency-monitor.js';
import { computeOpecStructure, type OpecStructure } from './opec-meeting-calendar.js';
import { computeImfArticleIvStructure, type ImfArticleIvStructure } from './imf-article-iv-monitor.js';
import { computeIndexEventStructure, type IndexEventStructure } from './index-event-calendar.js';
import { computeMajorEventStructure, type MajorEventStructure } from './major-event-calendar.js';
import { computeBumnPrivatizationStructure, type BumnPrivatizationStructure } from './bumn-privatization-monitor.js';

export const STRATEGIC_CONTEXT_DESCRIPTION = `
PERSONA VI — Strategic Actor Registry (P1–P7)

Unified view of all 7 strategic actors that operate on predictable calendars and
create mechanical forced flows, focal points, and institutional pressure on
Indonesia's macro regime.

Tracks:
- Government succession + ministry map (P1 → M12)
- Rating agency lag model + DIM estimate (P2 → M2)
- OPEC+ meeting calendar + Saudi floor + Russia divergence (P3 → M4)
- IMF Article IV as upstream sovereign signal + FCL game theory (P4 → M2+M10)
- MSCI quarterly + LQ45 + FTSE rebalancing calendar (P5 → M5)
- Global forum calendar: Davos/G7/JH/IMF Annual/G20/ASEAN (P6 → M12)
- Danantara offshore deployment + BUMN IPO + HSC reform (P7 → M5+M6)

Morris-Shin synthesis: identifies converging calendar pressure windows that
create compound focal-point risk (3+ P-modules simultaneously active = cascade risk).

## When to Use
- "What strategic actors are active right now?"
- "Show Persona VI strategic context"
- "Which calendar events create focal-point risk in the next 30/60/90 days?"
- "What is the game-theory framing for Indonesia's current macro regime?"
- "Which P-modules are adding most score pressure?"
`.trim();

export interface FocalPoint {
  date: string;
  event: string;
  actor: string;         // P-module label
  module: string;        // macro module (M2, M4, M5, M12 etc.)
  daysAway: number;
  significance: 'high' | 'medium' | 'low';
}

export interface StrategicActorSummary {
  actor: string;
  pModule: string;        // P1–P7
  feedsModule: string;    // M2, M4, M5, M12 etc.
  scoreAdj: number;
  cap: number;
  status: string;
  // Structured per-P-module detail for /pv accordion + /ownership overlays.
  // Consumed as plain JSON in browser JS — no TypeScript in script blocks.
  detail?: Record<string, unknown>;
}

export interface StrategicContext {
  date: string;
  govStructure: GovernmentStructure;
  ratingAgency: RatingAgencyStructure;
  opec: OpecStructure;
  imfArticleIv: ImfArticleIvStructure;
  indexEvents: IndexEventStructure;
  majorEvents: MajorEventStructure;
  bumnPrivatization: BumnPrivatizationStructure;
  actors: StrategicActorSummary[];
  focalPointTimeline: FocalPoint[];  // next 90d events, sorted by date
  allFlags: string[];                // all P-module flags, labeled by source
  totalStrategicAdj: number;        // sum of all scoreAdjs across all P-modules
  activeModules: number;            // count of P-modules with scoreAdj > 0
  convergenceRisk: 'low' | 'moderate' | 'elevated' | 'critical';
  personaVINarrative: string;
}

// ─── Focal point builder ──────────────────────────────────────────────────────

function daysUntil(isoDate: string, today: string): number {
  return Math.max(0, Math.ceil((new Date(isoDate).getTime() - new Date(today).getTime()) / 86_400_000));
}

function buildFocalPointTimeline(
  today: string,
  ratingAgency: RatingAgencyStructure,
  opec: OpecStructure,
  imfArticleIv: ImfArticleIvStructure,
  indexEvents: IndexEventStructure,
  majorEvents: MajorEventStructure,
): FocalPoint[] {
  const points: FocalPoint[] = [];
  const HORIZON = 90;

  // P2: Rating agency review dates
  for (const ag of [ratingAgency.fitch, ratingAgency.sp, ratingAgency.moodys]) {
    if (!ag.nextEstimatedReview) continue;
    const d = daysUntil(ag.nextEstimatedReview, today);
    if (d > HORIZON) continue;
    points.push({
      date: ag.nextEstimatedReview,
      event: `${ag.agency.toUpperCase()} sovereign review (${ag.rating} ${ag.outlook})`,
      actor: 'Rating Agencies (P2)',
      module: 'M2',
      daysAway: d,
      significance: ag.outlook === 'negative' || ag.outlook === 'watch_negative' ? 'high' : 'medium',
    });
  }

  // P3: OPEC+ next meeting
  if (opec.nextMeetingDate) {
    const d = daysUntil(opec.nextMeetingDate, today);
    if (d <= HORIZON) {
      points.push({
        date: opec.nextMeetingDate,
        event: `OPEC+ Ministerial (last: ${opec.lastDecision ?? 'unknown'})`,
        actor: 'OPEC+ Calendar (P3)',
        module: 'M4',
        daysAway: d,
        significance: opec.russiaCheatSignal || opec.gameState === 'fracture_risk' ? 'high' : 'medium',
      });
    }
  }

  // P4: IMF next consultation
  if (imfArticleIv.nextConsultDate) {
    const d = daysUntil(imfArticleIv.nextConsultDate, today);
    if (d <= HORIZON) {
      points.push({
        date: imfArticleIv.nextConsultDate,
        event: `IMF Article IV consultation window opens`,
        actor: 'IMF Article IV (P4)',
        module: 'M2+M10',
        daysAway: d,
        significance: imfArticleIv.fiscalAssessment === 'concerned' || imfArticleIv.fiscalAssessment === 'critical' ? 'high' : 'medium',
      });
    }
  }

  // P5: Index rebalancing events
  for (const ev of indexEvents.upcomingEvents) {
    const d = daysUntil(ev.effectiveDate, today);
    if (d > HORIZON) continue;
    points.push({
      date: ev.effectiveDate,
      event: ev.name + (ev.estimatedOutflowUsdBn ? ` (est. $${ev.estimatedOutflowUsdBn.toFixed(2)}B outflow)` : ''),
      actor: 'Index Events (P5)',
      module: 'M5',
      daysAway: d,
      significance: ev.estimatedOutflowUsdBn && ev.estimatedOutflowUsdBn >= 0.5 ? 'high' : 'medium',
    });
  }

  // P6: Major forums
  for (const ev of majorEvents.events) {
    if (ev.daysAway > HORIZON) continue;
    points.push({
      date: ev.date,
      event: ev.name,
      actor: 'Major Events (P6)',
      module: 'M12',
      daysAway: ev.daysAway,
      significance: ev.significance,
    });
  }

  return points.sort((a, b) => a.date.localeCompare(b.date));
}

// ─── Main computation ─────────────────────────────────────────────────────────

export async function computeStrategicContext(): Promise<StrategicContext> {
  const today = new Date().toISOString().slice(0, 10);

  // DB lookups for P2/P3 parametric inputs (parallel)
  const [cdsPoint, brentPoint] = await Promise.all([
    getLatestPoint('indonesia_cds_5y_bps'),
    getLatestPoint('brent_price_usd'),
  ]);
  const cdsLevel = cdsPoint?.value ?? 80;
  const brentPrice = brentPoint?.value ?? null;

  // P1/P3/P4/P5/P6/P7 sync; P2 async — run P2 async + rest sync in parallel via Promise.all
  const [ratingAgency] = await Promise.all([
    computeRatingAgencyStructure(cdsLevel),
  ]);

  const govStructure      = computeGovernmentStructure();
  const opec              = computeOpecStructure(brentPrice);
  const imfArticleIv      = computeImfArticleIvStructure();
  const indexEvents       = computeIndexEventStructure();
  const majorEvents       = computeMajorEventStructure();
  const bumnPrivatization = computeBumnPrivatizationStructure();

  // ── Actor summaries ───────────────────────────────────────────────────────
  const actors: StrategicActorSummary[] = [
    {
      actor: 'Government Structure',
      pModule: 'P1',
      feedsModule: 'M12',
      scoreAdj: govStructure.scoreAdj,
      cap: 75,
      status: `Pres: ${govStructure.presidentStatus} | VP: ${govStructure.vpStatus} | ${govStructure.successionPath}`,
      detail: {
        presidentStatus: govStructure.presidentStatus,
        vpStatus: govStructure.vpStatus,
        daysSinceVPVacant: govStructure.daysSinceVPVacant,
        successionPath: govStructure.successionPath,
        caretakerMode: govStructure.caretakerMode,
        mprElectionDeadline: govStructure.mprElectionDeadline,
        daysInMprWindow: govStructure.daysInMprWindow,
        menkeu: govStructure.menkeu,
        menkopolhukam: govStructure.menkopolhukam,
        menkoperekonomian: govStructure.menkoperekonomian,
        bpiDanantaraChief: govStructure.bpiDanantaraChief,
        scoreBreakdown: govStructure.scoreBreakdown,
      },
    },
    {
      actor: 'Rating Agencies',
      pModule: 'P2',
      feedsModule: 'M2',
      scoreAdj: ratingAgency.scoreAdj,
      cap: 20,
      status: `Fitch ${ratingAgency.fitch.rating}/${ratingAgency.fitch.outlook} S&P ${ratingAgency.sp.rating}/${ratingAgency.sp.outlook} Moody's ${ratingAgency.moodys.rating}/${ratingAgency.moodys.outlook} | lag ${ratingAgency.lagModel.notchLag}n`,
      detail: {
        agencies: [
          { name: 'Fitch',    rating: ratingAgency.fitch.rating,   outlook: ratingAgency.fitch.outlook,   nextReview: ratingAgency.fitch.nextEstimatedReview,   numericScore: ratingAgency.fitch.numericScore },
          { name: 'S&P',      rating: ratingAgency.sp.rating,      outlook: ratingAgency.sp.outlook,      nextReview: ratingAgency.sp.nextEstimatedReview,      numericScore: ratingAgency.sp.numericScore },
          { name: "Moody's",  rating: ratingAgency.moodys.rating,  outlook: ratingAgency.moodys.outlook,  nextReview: ratingAgency.moodys.nextEstimatedReview,  numericScore: ratingAgency.moodys.numericScore },
        ],
        lagNotch: ratingAgency.lagModel.notchLag,
        lagCategory: ratingAgency.lagModel.lagCategory,
        dimRiskEstimate: ratingAgency.lagModel.dimRiskEstimate,
        cdsLevel,
      },
    },
    {
      actor: 'OPEC+ Calendar',
      pModule: 'P3',
      feedsModule: 'M4',
      scoreAdj: opec.scoreAdj,
      cap: 10,
      status: `Last: ${opec.lastDecision ?? 'n/a'} | Next: ${opec.nextMeetingDate ?? 'n/a'} | Brent vs floor: ${opec.brentVsBreakeven !== null ? (opec.brentVsBreakeven >= 0 ? '+' : '') + opec.brentVsBreakeven.toFixed(1) : 'n/a'}`,
      detail: {
        brentPrice,
        saudiBreakeven: parseFloat(process.env['SAUDI_BREAKEVEN_USD'] ?? '85'),
        brentVsBreakeven: opec.brentVsBreakeven,
        gameState: opec.gameState,
        russiaCheatSignal: opec.russiaCheatSignal,
        lastDecision: opec.lastDecision,
        lastDecisionDate: opec.lastDecisionDate,
        nextMeetingDate: opec.nextMeetingDate,
        activeCutsMbpd: opec.activeCutsMbpd,
      },
    },
    {
      actor: 'IMF Article IV',
      pModule: 'P4',
      feedsModule: 'M2+M10',
      scoreAdj: imfArticleIv.scoreAdjM2 + imfArticleIv.scoreAdjM10,
      cap: 22,
      status: `${imfArticleIv.fiscalAssessment.toUpperCase()} | GDP ${imfArticleIv.gdpGrowthForecast ?? 'n/a'}% | FCL: ${imfArticleIv.fclRequested ? 'requested' : imfArticleIv.fclEligible ? 'eligible/not-requested' : 'ineligible'}`,
      detail: {
        fiscalAssessment: imfArticleIv.fiscalAssessment,
        gdpForecast: imfArticleIv.gdpGrowthForecast,
        gdpApbnTarget: 5.4,
        fclEligible: imfArticleIv.fclEligible,
        fclRequested: imfArticleIv.fclRequested,
        nextConsultDate: imfArticleIv.nextConsultDate,
        daysToNextConsult: imfArticleIv.daysToNextConsult,
      },
    },
    {
      actor: 'Index Events',
      pModule: 'P5',
      feedsModule: 'M5',
      scoreAdj: indexEvents.scoreAdj,
      cap: 5,
      status: indexEvents.upcomingEvents.length > 0
        ? `${indexEvents.upcomingEvents[0].name} T-${indexEvents.upcomingEvents[0].daysAway}d`
        : 'No events ≤180d',
      detail: {
        upcomingEvents: indexEvents.upcomingEvents.map(e => ({
          name: e.name, effectiveDate: e.effectiveDate,
          daysAway: e.daysAway, estimatedOutflowUsdBn: e.estimatedOutflowUsdBn,
        })),
        watchTickers: indexEvents.watchTickers,
        lq45Removals: indexEvents.lq45Removals,
        ftseRemovals: indexEvents.ftseRemovals,
        msciRemovals: indexEvents.msciRemovals,
        msciReformConditions: {
          ojkBoard:      process.env['MSCI_REFORM_OJK_BOARD']       ?? 'pending',
          investorComms: process.env['MSCI_REFORM_INVESTOR_COMMS']  ?? 'pending',
          hscRules:      process.env['MSCI_REFORM_HSC_RULES']       ?? 'pending',
          lq45:          process.env['MSCI_REFORM_LQ45']            ?? 'pending',
          criminal:      process.env['MSCI_REFORM_CRIMINAL']        ?? 'pending',
        },
        msciClassificationStatus: process.env['MSCI_CLASSIFICATION_STATUS'] ?? 'downgrade_risk',
      },
    },
    {
      actor: 'Major Events',
      pModule: 'P6',
      feedsModule: 'M12',
      scoreAdj: majorEvents.scoreAdj,
      cap: 8,
      status: majorEvents.nextEvent
        ? `Next: ${majorEvents.nextEvent.name} T-${majorEvents.nextEvent.daysAway}d`
        : 'No events ≤180d',
      detail: {
        events: majorEvents.events.slice(0, 4).map(e => ({
          name: e.name, date: e.date, daysAway: e.daysAway, significance: e.significance,
        })),
        nextEvent: majorEvents.nextEvent ? {
          name: majorEvents.nextEvent.name,
          date: majorEvents.nextEvent.date,
          daysAway: majorEvents.nextEvent.daysAway,
        } : null,
      },
    },
    {
      actor: 'BUMN / Danantara / HSC',
      pModule: 'P7',
      feedsModule: 'M5+M6',
      scoreAdj: bumnPrivatization.scoreAdjM5,
      cap: 8,
      status: `HSC: ${bumnPrivatization.hscReformStatus} | Danantara offshore: $${bumnPrivatization.danantara.offshoreAumUsdBn?.toFixed(1) ?? '0'}B | IPO pipeline: ${bumnPrivatization.ipoPipeline.length} items`,
      detail: {
        hscReformStatus: bumnPrivatization.hscReformStatus,
        danantaraStatus: bumnPrivatization.danantara.deploymentStatus,
        offshoreAum: bumnPrivatization.danantara.offshoreAumUsdBn,
        announcedDate: bumnPrivatization.danantara.announcedDate,
        ipoPipeline: bumnPrivatization.ipoPipeline.map(p => ({
          ticker: p.ticker, date: p.targetDate, daysToIpo: p.daysToIpo,
          sizeUsdBn: p.estimatedSizeUsdBn ?? null,
        })),
      },
    },
  ];

  // ── Focal point timeline ──────────────────────────────────────────────────
  const focalPointTimeline = buildFocalPointTimeline(
    today, ratingAgency, opec, imfArticleIv, indexEvents, majorEvents,
  );

  // ── Aggregate flags ───────────────────────────────────────────────────────
  const allFlags: string[] = [];
  const prefix = (label: string, flags: string[]) =>
    flags.map(f => `[${label}] ${f}`);

  allFlags.push(...prefix('P1', govStructure.flags));
  allFlags.push(...prefix('P2', ratingAgency.flags));
  allFlags.push(...prefix('P3', opec.flags));
  allFlags.push(...prefix('P4', imfArticleIv.flags));
  allFlags.push(...prefix('P5', indexEvents.flags));
  allFlags.push(...prefix('P6', majorEvents.flags));
  allFlags.push(...prefix('P7', bumnPrivatization.flags));

  // ── Summary metrics ───────────────────────────────────────────────────────
  const totalStrategicAdj = actors.reduce((s, a) => s + a.scoreAdj, 0);
  const activeModules = actors.filter(a => a.scoreAdj > 0).length;

  const convergenceRisk: StrategicContext['convergenceRisk'] =
    activeModules >= 6 ? 'critical' :
    activeModules >= 4 ? 'elevated' :
    activeModules >= 2 ? 'moderate' : 'low';

  // ── Persona VI narrative ──────────────────────────────────────────────────
  const nearestFocal = focalPointTimeline[0];
  const highSigCount = focalPointTimeline.filter(e => e.significance === 'high' && e.daysAway <= 30).length;

  const narrativeParts: string[] = [
    `Strategic Actor Registry: ${activeModules}/7 P-modules active, total score contribution +${totalStrategicAdj}pts.`,
    `Convergence risk: ${convergenceRisk.toUpperCase()} — ${activeModules} actors simultaneously pressing.`,
  ];

  if (nearestFocal) {
    narrativeParts.push(
      `Nearest focal point: ${nearestFocal.event} (${nearestFocal.actor}, T-${nearestFocal.daysAway}d, ${nearestFocal.date}).`
    );
  }

  if (highSigCount >= 2) {
    narrativeParts.push(
      `${highSigCount} high-significance events within 30d — Morris-Shin compound focal-point risk active.`
    );
  }

  if (ratingAgency.lagModel.lagCategory === 'leading') {
    narrativeParts.push(
      `CDS leading agencies ${ratingAgency.lagModel.notchLag} notch(es) — downgrade pressure building.`
    );
  }

  if (govStructure.caretakerMode) {
    narrativeParts.push('Tripartite caretaker mode ACTIVE — maximum structural uncertainty (+25 M12).');
  }

  const personaVINarrative = narrativeParts.join(' ');

  return {
    date: today,
    govStructure,
    ratingAgency,
    opec,
    imfArticleIv,
    indexEvents,
    majorEvents,
    bumnPrivatization,
    actors,
    focalPointTimeline,
    allFlags,
    totalStrategicAdj,
    activeModules,
    convergenceRisk,
    personaVINarrative,
  };
}

// ─── Format output ────────────────────────────────────────────────────────────

function formatOutput(ctx: StrategicContext): string {
  const lines: string[] = [
    `# Persona VI — Strategic Actor Registry`,
    `**Date:** ${ctx.date}`,
    `**Convergence Risk:** ${ctx.convergenceRisk.toUpperCase()} | **Active P-modules:** ${ctx.activeModules}/7 | **Total Score Contribution:** +${ctx.totalStrategicAdj}pts`,
    ``,
    `## Summary`,
    ctx.personaVINarrative,
    ``,
    `## Strategic Actor Score Table`,
    `| Actor | P | Feeds | Score Adj | Cap | Status |`,
    `|-------|---|-------|-----------|-----|--------|`,
    ...ctx.actors.map(a =>
      `| ${a.actor} | ${a.pModule} | ${a.feedsModule} | +${a.scoreAdj} | ${a.cap} | ${a.status} |`
    ),
    `| **TOTAL** | — | — | **+${ctx.totalStrategicAdj}** | — | ${ctx.activeModules} active |`,
    ``,
  ];

  if (ctx.focalPointTimeline.length > 0) {
    lines.push(`## Focal Point Timeline (next 90d)`);
    lines.push(`_Morris-Shin calendar: approaching events = investor re-coordination windows._`);
    lines.push(`| Date | Event | Actor | Module | T-Days | Sig |`);
    lines.push(`|------|-------|-------|--------|--------|-----|`);
    for (const fp of ctx.focalPointTimeline) {
      lines.push(`| ${fp.date} | ${fp.event} | ${fp.actor} | ${fp.module} | T-${fp.daysAway}d | ${fp.significance.toUpperCase()} |`);
    }
    lines.push(``);
  }

  // Active flags (non-trivial — skip calendar summary flags)
  const substantiveFlags = ctx.allFlags.filter(f =>
    !f.includes('INDEX EVENTS:') && !f.includes('GLOBAL EVENTS CALENDAR:')
  );
  if (substantiveFlags.length > 0) {
    lines.push(`## Active Strategic Flags`);
    for (const f of substantiveFlags) {
      lines.push(`- ⚠️ ${f}`);
    }
    lines.push(``);
  }

  lines.push(`_Persona VI = game-theoretic strategic actor layer. Each P-module tracks a predictable calendar-driven actor that creates mechanical forced flows, focal points, or institutional pressure. Convergence of 3+ active P-modules = Morris-Shin cascade risk elevated._`);

  return lines.filter(l => l !== '').join('\n');
}

// ─── Tool export ──────────────────────────────────────────────────────────────

export const strategicContextTool = new DynamicStructuredTool({
  name: 'persona_vi_strategic_context',
  description:
    'Persona VI Strategic Actor Registry (P1–P7): unified view of all strategic actors operating on predictable calendars — government succession (P1), rating agencies (P2), OPEC+ (P3), IMF Article IV (P4), index rebalancing (P5), global forums (P6), Danantara/BUMN/HSC (P7). Returns focal point timeline, convergence risk, and total score contribution across all 7 P-modules.',
  schema: z.object({
    query: z.string().describe('e.g. "Show Persona VI strategic context" or "Which actors are active?" or "Focal point calendar next 60 days"'),
  }),
  func: async (_input) => {
    try {
      const ctx = await computeStrategicContext();
      return formatToolResult({ analysis: formatOutput(ctx), raw: ctx });
    } catch (error) {
      return formatToolResult({ error: error instanceof Error ? error.message : String(error) });
    }
  },
});
