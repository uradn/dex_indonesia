/**
 * Major Event Calendar — Persona VI Strategic Feed (P6)
 *
 * Tracks major global diplomatic/financial forums as focal points for collective
 * investor re-coordination (Morris-Shin amplifier) and statement risk.
 *
 * Game theory framing:
 *   International forums = **coordination focal points** for the global investor
 *   community. When Indonesia is in a stress regime, these events:
 *     1. Synchronize global macro narrative (Davos consensus, Jackson Hole EM signal)
 *     2. Create statement risk — BI Governor / Menkeu commitments at G20/IMF forums
 *        trigger Barro-Gordon credibility test: promise is made, market will verify
 *     3. Enable bilateral pressure (IMF Article IV followup, G20 peer review) →
 *        can surface reform demands OR provide informal liquidity signaling
 *     4. Accelerate rating agency action timing — agencies often synchronize
 *        credit actions to coincide with forum calendar
 *
 *   Morris-Shin mechanism: approaching forum = approaching coordination point.
 *   Each investor asks "will Indonesia officials deliver at G20?" → incremental
 *   sell ahead of forum if expectations are low → self-fulfilling pre-forum
 *   pressure. Reverses sharply if statement surprises positively.
 *
 *   Distinct from P4 (IMF Article IV) which tracks the annual consultation cycle.
 *   P6 tracks the IMF/WB Annual Meetings (Oct) as a SEPARATE shorter-horizon event
 *   where EM market sentiment coalesces around current-year signals.
 *
 * Events tracked:
 *   Davos/WEF        Annual — ~Jan 20 (3rd week)
 *   G7 Summit        Annual — ~Jun 8 (early Jun, host rotates)
 *   Jackson Hole     Annual — ~Aug 21 (3rd Thursday Aug; Federal Reserve KC)
 *   IMF/WB Annual    Annual — ~Oct 13 (Oct mid-week; alternates DC/member city)
 *   G20 Summit       Annual — ~Nov 18 (late Nov; host rotates)
 *   ASEAN Summit     Semi-annual — ~May 10 + ~Nov 10 (Indonesia = ASEAN member, often co-chair)
 *
 * Scoring (M12 supplement, cap +8):
 *   Next event ≤7d:                              +4  (immediate window — statement risk peak)
 *   Next event ≤14d (not already scored ≤7d):   +3  (front-run window)
 *   High-significance event ≤30d:               +2  (G20/Jackson Hole/IMF Annual)
 *   Any event ≤30d (medium significance):       +1
 *   Cap: +8
 *
 * Env vars (all optional, env always wins):
 *   DAVOS_NEXT_DATE             ISO date of next Davos/WEF Annual Meeting start
 *   G7_NEXT_SUMMIT_DATE         ISO date of next G7 Leaders Summit
 *   JACKSON_HOLE_NEXT_DATE      ISO date of next Jackson Hole Symposium start
 *   IMF_WB_ANNUAL_DATE          ISO date of next IMF/WB Annual Meetings start
 *   G20_NEXT_SUMMIT_DATE        ISO date of next G20 Leaders Summit
 *   ASEAN_NEXT_SUMMIT_DATE      ISO date of next ASEAN Summit (nearest)
 */

export type MajorEventType = 'jackson_hole' | 'g20' | 'g7' | 'davos' | 'asean' | 'imf_wb_annual';
export type EventSignificance = 'high' | 'medium';

export interface MajorEvent {
  name: string;
  type: MajorEventType;
  date: string;              // ISO date (start date)
  daysAway: number;
  significance: EventSignificance;
  source: 'env_manual' | 'inferred';
}

export interface MajorEventStructure {
  events: MajorEvent[];          // all upcoming events, sorted by date
  nextEvent: MajorEvent | null;  // nearest upcoming event
  scoreAdj: number;              // M12 supplement, cap +8
  scoreBreakdown: {
    immediateWindow: number;     // ≤7d adj
    frontRunWindow: number;      // ≤14d adj
    highSignificanceWindow: number; // ≤30d high-sig adj
    mediumSignificanceWindow: number; // ≤30d medium-sig adj
  };
  flags: string[];
}

// ─── Calendar inference ───────────────────────────────────────────────────────

function daysUntil(isoDate: string, today: string): number {
  return Math.max(0, Math.ceil((new Date(isoDate).getTime() - new Date(today).getTime()) / 86_400_000));
}

function inferNextAfter(today: string, candidates: Array<{ date: Date; label: string }>): { date: string; label: string } | null {
  const now = new Date(today);
  const future = candidates.filter(c => c.date > now).sort((a, b) => a.date.getTime() - b.date.getTime());
  if (future.length === 0) return null;
  return { date: future[0].date.toISOString().slice(0, 10), label: future[0].label };
}

function inferDavos(today: string): { date: string; label: string } | null {
  const yr = new Date(today).getFullYear();
  return inferNextAfter(today, [
    { date: new Date(yr, 0, 20), label: `Davos/WEF ${yr}` },
    { date: new Date(yr + 1, 0, 20), label: `Davos/WEF ${yr + 1}` },
  ]);
}

function inferG7(today: string): { date: string; label: string } | null {
  const yr = new Date(today).getFullYear();
  return inferNextAfter(today, [
    { date: new Date(yr, 5, 8), label: `G7 Summit ${yr}` },
    { date: new Date(yr + 1, 5, 8), label: `G7 Summit ${yr + 1}` },
  ]);
}

function inferJacksonHole(today: string): { date: string; label: string } | null {
  const yr = new Date(today).getFullYear();
  return inferNextAfter(today, [
    { date: new Date(yr, 7, 21), label: `Jackson Hole ${yr}` },
    { date: new Date(yr + 1, 7, 21), label: `Jackson Hole ${yr + 1}` },
  ]);
}

function inferImfWbAnnual(today: string): { date: string; label: string } | null {
  const yr = new Date(today).getFullYear();
  return inferNextAfter(today, [
    { date: new Date(yr, 9, 13), label: `IMF/WB Annual ${yr}` },
    { date: new Date(yr + 1, 9, 13), label: `IMF/WB Annual ${yr + 1}` },
  ]);
}

function inferG20(today: string): { date: string; label: string } | null {
  const yr = new Date(today).getFullYear();
  return inferNextAfter(today, [
    { date: new Date(yr, 10, 18), label: `G20 Summit ${yr}` },
    { date: new Date(yr + 1, 10, 18), label: `G20 Summit ${yr + 1}` },
  ]);
}

function inferAsean(today: string): { date: string; label: string } | null {
  const yr = new Date(today).getFullYear();
  return inferNextAfter(today, [
    { date: new Date(yr, 4, 10), label: `ASEAN Summit May ${yr}` },
    { date: new Date(yr, 10, 10), label: `ASEAN Summit Nov ${yr}` },
    { date: new Date(yr + 1, 4, 10), label: `ASEAN Summit May ${yr + 1}` },
  ]);
}

export function computeMajorEventStructure(): MajorEventStructure {
  const today = new Date().toISOString().slice(0, 10);

  const events: MajorEvent[] = [];

  const defs: Array<{
    type: MajorEventType;
    envKey: string;
    significance: EventSignificance;
    inferFn: (t: string) => { date: string; label: string } | null;
  }> = [
    { type: 'davos',        envKey: 'DAVOS_NEXT_DATE',          significance: 'medium', inferFn: inferDavos },
    { type: 'g7',           envKey: 'G7_NEXT_SUMMIT_DATE',       significance: 'medium', inferFn: inferG7 },
    { type: 'jackson_hole', envKey: 'JACKSON_HOLE_NEXT_DATE',    significance: 'high',   inferFn: inferJacksonHole },
    { type: 'imf_wb_annual',envKey: 'IMF_WB_ANNUAL_DATE',        significance: 'high',   inferFn: inferImfWbAnnual },
    { type: 'g20',          envKey: 'G20_NEXT_SUMMIT_DATE',      significance: 'high',   inferFn: inferG20 },
    { type: 'asean',        envKey: 'ASEAN_NEXT_SUMMIT_DATE',    significance: 'medium', inferFn: inferAsean },
  ];

  for (const def of defs) {
    const envDate = process.env[def.envKey];
    const inferred = def.inferFn(today);
    const dateStr = envDate ?? inferred?.date ?? null;
    if (!dateStr) continue;
    const d = daysUntil(dateStr, today);
    if (d > 180) continue; // only track within 6 months
    events.push({
      name: inferred?.label ?? def.type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
      type: def.type,
      date: dateStr,
      daysAway: d,
      significance: def.significance,
      source: envDate ? 'env_manual' : 'inferred',
    });
  }

  // Sort by date
  events.sort((a, b) => a.date.localeCompare(b.date));
  const nextEvent = events[0] ?? null;

  // ── Score breakdown ────────────────────────────────────────────────────────
  const nearestDays = nextEvent?.daysAway ?? 999;
  const nearestSig  = nextEvent?.significance ?? 'medium';

  const immediateWindow       = nearestDays <= 7  ? 4 : 0;
  const frontRunWindow        = nearestDays > 7 && nearestDays <= 14 ? 3 : 0;
  const hasHighSig30d         = events.some(e => e.significance === 'high' && e.daysAway <= 30);
  const hasMedSig30d          = events.some(e => e.significance === 'medium' && e.daysAway <= 30 && !hasHighSig30d);
  const highSignificanceWindow = (immediateWindow === 0 && frontRunWindow === 0 && hasHighSig30d) ? 2 : 0;
  const mediumSignificanceWindow = (immediateWindow === 0 && frontRunWindow === 0 && hasMedSig30d) ? 1 : 0;

  const rawAdj = immediateWindow + frontRunWindow + highSignificanceWindow + mediumSignificanceWindow;
  const scoreAdj = Math.min(8, rawAdj);

  // ── Flags ────────────────────────────────────────────────────────────────
  const flags: string[] = [];

  if (events.length > 0) {
    const eventSummary = events.slice(0, 4).map(e =>
      `${e.name}: ${e.date} (T-${e.daysAway}d)`
    ).join(' | ');
    flags.push(`GLOBAL EVENTS CALENDAR: ${eventSummary}`);
  }

  if (nextEvent && nearestDays <= 7) {
    flags.push(
      `${nextEvent.name.toUpperCase()} IMMEDIATE (T-${nearestDays}d, ${nextEvent.date}): ` +
      `Statement risk peak — BI Governor / Menkeu commitments at forum create Barro-Gordon credibility test. ` +
      `Market positioned ahead; surprise reversal possible. ` +
      `[Morris-Shin: forum = coordination focal point → EM investors re-synchronize views on Indonesia. +4 M12 score]`
    );
  } else if (nextEvent && nearestDays <= 14) {
    flags.push(
      `${nextEvent.name.toUpperCase()} FRONT-RUN WINDOW (T-${nearestDays}d, ${nextEvent.date}): ` +
      `Pre-forum positioning active 2-7d ahead. Watch for BI/Kemenkeu pre-statements and bilateral meetings. ` +
      `[Morris-Shin amplifier: approaching coordination point → incremental repositioning. +3 M12 score]`
    );
  } else if (hasHighSig30d) {
    const highEvents = events.filter(e => e.significance === 'high' && e.daysAway <= 30);
    flags.push(
      `HIGH-SIGNIFICANCE FORUM HORIZON (≤30d): ${highEvents.map(e => `${e.name} T-${e.daysAway}d`).join(', ')}. ` +
      `Institutional investors begin pre-positioning ~2 weeks ahead. ` +
      `Indonesia stress regime → forum may amplify vs provide relief. +2 M12 score.`
    );
  }

  // Jackson Hole specific — EM signal amplifier
  const jacksonHole = events.find(e => e.type === 'jackson_hole' && e.daysAway <= 30);
  if (jacksonHole && jacksonHole !== nextEvent) {
    flags.push(
      `JACKSON HOLE EM SIGNAL (T-${jacksonHole.daysAway}d, ${jacksonHole.date}): ` +
      `Fed policy guidance at Jackson Hole = exogenous DXY + US rate signal. ` +
      `Hawkish surprise → capital outflow from EM Indonesia (USD-denominated debt stress, IDR pressure). ` +
      `Dovish = relief valve. High-vol event for EM sovereign spreads.`
    );
  }

  // G20 — institutional pressure amplifier
  const g20 = events.find(e => e.type === 'g20' && e.daysAway <= 60);
  if (g20 && g20 !== nextEvent && g20.daysAway > 30) {
    flags.push(
      `G20 SUMMIT HORIZON (T-${g20.daysAway}d, ${g20.date}): ` +
      `Indonesia participates as G20 member. Bilateral meetings (US/EU/China) may surface ` +
      `Indonesia-specific asks (debt restructuring, reform commitments). ` +
      `Rating agencies often coordinate action timing with G20 visibility window.`
    );
  }

  return {
    events,
    nextEvent,
    scoreAdj,
    scoreBreakdown: {
      immediateWindow,
      frontRunWindow,
      highSignificanceWindow,
      mediumSignificanceWindow,
    },
    flags,
  };
}
