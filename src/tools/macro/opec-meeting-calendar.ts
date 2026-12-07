/**
 * OPEC+ Meeting Calendar — Persona VI Strategic Feed (P3)
 *
 * Tracks OPEC+ as a strategic actor: predictable meeting calendar + Saudi Arabia
 * fiscal breakeven floor mechanism + Russia production cohesion game.
 *
 * Game theory framing:
 *   Saudi Arabia and Russia are NOT aligned — different objective functions:
 *     Saudi: maximize price (fiscal breakeven ~$85-96/bbl; Vision 2030 spending locked in)
 *     Russia: maximize volume (war financing requires throughput; discount to Urals)
 *   Classic Cournot duopoly with repeated-game punishment:
 *     If Russia cheats on quota → Saudi threatens to open taps (2014/2020 punishment strategy)
 *     Credible threat = cohesion preserved. Breakdown = oil collapse risk.
 *
 *   Morris-Shin amplifier: OPEC+ meeting days = focal point for oil volatility
 *   spikes. Uncertainty about cut/hold/hike = widened Brent bid-ask → Indonesian
 *   import cost uncertainty → BI hedging pressure (M3) + fiscal stress (M10).
 *
 *   Saudi floor: when Brent < Saudi fiscal breakeven, Saudi unilaterally extends cuts
 *   (observed: 2023 Q3 Saudi 1Mbpd voluntary cut when Brent fell to $73). Floor is NOT
 *   guaranteed — punishment strategy is a credible alternative (2014: Brent $110→$30).
 *
 * Data: purely env-based with calendar inference (no scraping).
 * Update env immediately after each OPEC+ ministerial meeting.
 *
 * Scoring: feeds M4 Commodity Engine as sub-signal (cap +10).
 *   Production cut deepened:  +5 (bullish oil → higher import cost pressure)
 *   Production hike:          −5 (bearish oil → lower import cost pressure)
 *   Russia cheating signal:   +3 (cohesion breakdown risk → oil volatility)
 *   Pre-meeting window (<14d): +3 (uncertainty premium)
 *   Punishment phase active:   −8 (Saudi opens taps → oil collapse → Indonesia benefits)
 *   Cap: +10; negative floor: −5 (can help M4 score)
 *
 * Env vars (all optional, env always wins):
 *   OPEC_NEXT_MEETING_DATE    ISO date e.g. '2027-06-02'
 *   OPEC_LAST_DECISION        'hold' | 'cut' | 'hike' | 'extraordinary'
 *   OPEC_LAST_DECISION_DATE   ISO date of last ministerial decision
 *   OPEC_CUTS_ACTIVE_MBPD     active voluntary cuts vs Oct 2022 baseline (Mmbpd; e.g. 3.66)
 *   SAUDI_BREAKEVEN_USD       Saudi fiscal spending breakeven (USD/bbl; default 85)
 *   RUSSIA_CHEATING_SIGNAL    'true' | 'false' — set when media/satellite confirm overproduction
 */

export type OpecDecision = 'hold' | 'cut' | 'hike' | 'extraordinary';
export type OpecGameState = 'cohesion' | 'fracture_risk' | 'punishment_phase';

export interface OpecStructure {
  // Calendar
  nextMeetingDate: string | null;
  daysToMeeting: number | null;
  lastDecision: OpecDecision | null;
  lastDecisionDate: string | null;
  activeCutsMbpd: number | null;

  // Saudi floor mechanism
  saudiBreakevenUsd: number;
  brentVsBreakeven: number | null;   // positive = Brent above breakeven; negative = below

  // Russia divergence
  russiaCheatSignal: boolean;

  // Game theory synthesis
  gameState: OpecGameState;

  // M4 scoring
  scoreAdj: number;
  flags: string[];
}

// ─── Calendar inference ───────────────────────────────────────────────────────
// OPEC+ holds ministerial meetings twice a year: June + December.
// Extraordinary sessions can be called any time (Jan 2024, etc.).

function estimateNextOpecMeeting(lastDecisionDate: string | null, today: string): string | null {
  const now = new Date(today);
  // Try the next June and December window
  const yr = now.getFullYear();
  const candidates = [
    new Date(yr,  5, 1),  // Jun 1
    new Date(yr, 11, 1),  // Dec 1
    new Date(yr + 1,  5, 1),
    new Date(yr + 1, 11, 1),
  ].filter(d => d > now);
  if (candidates.length === 0) return null;

  // If last decision was recent (<60d), skip the same period
  if (lastDecisionDate) {
    const lastMs = new Date(lastDecisionDate).getTime();
    const eligible = candidates.filter(c => c.getTime() - lastMs > 60 * 86_400_000);
    return (eligible[0] ?? candidates[0]!).toISOString().slice(0, 10);
  }
  return candidates[0]!.toISOString().slice(0, 10);
}

// Dec 2026 known state defaults
const DEFAULTS = {
  nextMeetingDate:   '2027-06-02' as string | null,  // after Dec 5 2026 meeting
  lastDecision:      'hold'       as OpecDecision,    // Dec 5 2026: extended cuts (hold)
  lastDecisionDate:  '2026-12-05' as string | null,
  activeCutsMbpd:    3.66,                            // voluntary + Saudi unilateral cuts vs Oct 2022
  saudiBreakevenUsd: 85,                              // IMF fiscal spending breakeven; FY balance ~$96
  russiaCheatSignal: false,
};

export function computeOpecStructure(brentPrice: number | null): OpecStructure {
  const today = new Date().toISOString().slice(0, 10);

  // ── Read env (always-wins) ────────────────────────────────────────────────
  const nextMeetingDate: string | null =
    process.env['OPEC_NEXT_MEETING_DATE'] ??
    estimateNextOpecMeeting(
      process.env['OPEC_LAST_DECISION_DATE'] ?? DEFAULTS.lastDecisionDate,
      today,
    ) ??
    DEFAULTS.nextMeetingDate;

  const lastDecision: OpecDecision | null =
    (process.env['OPEC_LAST_DECISION'] as OpecDecision | undefined) ?? DEFAULTS.lastDecision;

  const lastDecisionDate: string | null =
    process.env['OPEC_LAST_DECISION_DATE'] ?? DEFAULTS.lastDecisionDate;

  const activeCutsMbpd: number | null = process.env['OPEC_CUTS_ACTIVE_MBPD']
    ? parseFloat(process.env['OPEC_CUTS_ACTIVE_MBPD'])
    : DEFAULTS.activeCutsMbpd;

  const saudiBreakevenUsd: number = process.env['SAUDI_BREAKEVEN_USD']
    ? parseFloat(process.env['SAUDI_BREAKEVEN_USD'])
    : DEFAULTS.saudiBreakevenUsd;

  const russiaCheatSignal: boolean =
    process.env['RUSSIA_CHEATING_SIGNAL'] === 'true' ? true :
    process.env['RUSSIA_CHEATING_SIGNAL'] === 'false' ? false :
    DEFAULTS.russiaCheatSignal;

  // ── Derived fields ────────────────────────────────────────────────────────
  const daysToMeeting: number | null = nextMeetingDate
    ? Math.max(0, Math.ceil((new Date(nextMeetingDate).getTime() - new Date(today).getTime()) / 86_400_000))
    : null;

  const brentVsBreakeven: number | null = brentPrice !== null
    ? parseFloat((brentPrice - saudiBreakevenUsd).toFixed(1))
    : null;

  // ── Game theory state ─────────────────────────────────────────────────────
  let gameState: OpecGameState;
  if (lastDecision === 'hike' && brentVsBreakeven !== null && brentVsBreakeven < -5) {
    // Saudi opened taps despite low price → punishment strategy
    gameState = 'punishment_phase';
  } else if (russiaCheatSignal || (lastDecision === 'hike' && activeCutsMbpd !== null && activeCutsMbpd < 1.0)) {
    // Russia overproducing OR hike decision effectively ends cuts
    gameState = 'fracture_risk';
  } else {
    gameState = 'cohesion';
  }

  // ── Score breakdown ───────────────────────────────────────────────────────
  const cutBonus  = lastDecision === 'cut' ? 5 : 0;         // bullish oil = worse for Indonesia
  const hikeAdj   = lastDecision === 'hike' ? -5 : 0;       // bearish oil = better for Indonesia
  const cheatAdj  = russiaCheatSignal ? 3 : 0;               // cohesion risk = volatility
  const preAdj    = (daysToMeeting !== null && daysToMeeting <= 14) ? 3 : 0;
  const punishAdj = gameState === 'punishment_phase' ? -8 : 0;  // Saudi floods = oil collapse

  const rawAdj = cutBonus + hikeAdj + cheatAdj + preAdj + punishAdj;
  const scoreAdj = Math.max(-5, Math.min(10, rawAdj));

  // ── Flags ────────────────────────────────────────────────────────────────
  const flags: string[] = [];

  // Always emit calendar status
  const daysStr = daysToMeeting !== null ? `${daysToMeeting}d away` : 'unknown';
  const cutStr = activeCutsMbpd !== null ? `active cuts: ${activeCutsMbpd.toFixed(2)} Mbpd vs Oct 2022 baseline` : '';
  flags.push(
    `OPEC+: last decision ${lastDecision?.toUpperCase() ?? 'unknown'} (${lastDecisionDate ?? 'unknown'}) | ` +
    `next meeting ~${nextMeetingDate ?? 'unknown'} (${daysStr})${cutStr ? ' | ' + cutStr : ''}. ` +
    `Game state: ${gameState.replace('_', ' ').toUpperCase()}.`
  );

  // Saudi breakeven floor
  if (brentPrice !== null && brentVsBreakeven !== null) {
    if (brentVsBreakeven < 0) {
      flags.push(
        `SAUDI FLOOR ACTIVATED: Brent $${brentPrice.toFixed(1)} below Saudi breakeven $${saudiBreakevenUsd}. ` +
        `Historical: Saudi unilaterally extends/deepens cuts when Brent falls below fiscal breakeven. ` +
        `(2023: 1 Mbpd voluntary cut at $73 Brent). Price floor credible but NOT guaranteed — ` +
        `2014 punishment counter-example: Brent $110→$30 when Saudi chose market share.`
      );
    } else if (brentVsBreakeven < 10) {
      flags.push(
        `SAUDI BREAKEVEN WATCH: Brent $${brentPrice.toFixed(1)} only $${brentVsBreakeven.toFixed(0)} above ` +
        `Saudi fiscal floor $${saudiBreakevenUsd}. ` +
        `Saudi voluntary cut extension likely at next review. ` +
        `[Cournot: Saudi best-response = cut if price below breakeven, hold if above]`
      );
    }
  }

  // Russia cheating
  if (russiaCheatSignal) {
    flags.push(
      `RUSSIA CHEATING SIGNAL: tanker-tracking / secondary sources indicate Russia above quota. ` +
      `Saudi patience finite — OPEC+ cohesion risk. ` +
      `Scenarios: (1) Saudi accepts → lower oil price floor; ` +
      `(2) Saudi rebalances quota in next meeting; ` +
      `(3) Saudi opens taps (punishment) → Brent $60-70 collapse. ` +
      `[Repeated game: Saudi has credibly threatened punishment before (2014, 2020). +3 M4 score]`
    );
  }

  // Pre-meeting window
  if (daysToMeeting !== null && daysToMeeting <= 14) {
    flags.push(
      `PRE-MEETING WINDOW: OPEC+ ministerial ${nextMeetingDate} in ${daysToMeeting}d. ` +
      `Brent bid-ask widens pre-meeting — oil price uncertainty elevated. ` +
      `Watch Saudi/UAE/Russia bilateral signals 48-72h before. ` +
      `+3 M4 score (uncertainty premium).`
    );
  }

  // Punishment phase
  if (gameState === 'punishment_phase') {
    flags.push(
      `OPEC+ PUNISHMENT PHASE: Saudi flooding market to regain share. ` +
      `Historical duration: 6-18 months (2014: 18 months; 2020: 2 months before COVID-driven reversal). ` +
      `Indonesia benefits: lower import cost (−8 M4 adj). ` +
      `But IDR carry trade unwinds as oil EM benchmark falls → watch M3 FX engine.`
    );
  }

  // Hike decision (bearish oil — good for Indonesia)
  if (lastDecision === 'hike') {
    flags.push(
      `OPEC+ HIKE DECISION (${lastDecisionDate}): production increase → oil price headwind. ` +
      `Indonesia import bill relief at margin. ` +
      `Saudi Vision 2030: hike = acceptance of lower price range. ` +
      `Watch Brent vs Saudi breakeven trajectory. −5 M4 adj.`
    );
  }

  // Cut decision (bullish oil — bad for Indonesia)
  if (lastDecision === 'cut') {
    flags.push(
      `OPEC+ CUT DECISION (${lastDecisionDate}): production reduction → price support. ` +
      `Indonesia import cost pressure elevated. ` +
      `Each $10/bbl above APBN $83 = +$2.45B/yr import bill. +5 M4 adj.`
    );
  }

  return {
    nextMeetingDate,
    daysToMeeting,
    lastDecision,
    lastDecisionDate,
    activeCutsMbpd,
    saudiBreakevenUsd,
    brentVsBreakeven,
    russiaCheatSignal,
    gameState,
    scoreAdj,
    flags,
  };
}
