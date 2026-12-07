/**
 * Rating Agency Monitor — Persona VI Strategic Feed (P2)
 *
 * Tracks Fitch / S&P / Moody's sovereign rating actions on Indonesia as
 * strategic actors with predictable review calendars and lag-from-market dynamics.
 *
 * Game theory framing:
 *   Rating agencies lag CDS markets by 90–180 days (empirical). Once CDS leads
 *   actual rating by ≥2 notches sustained >90d, downgrade probability at next
 *   review ~65-70%. Agency actions are not independent — Fitch/S&P/Moody's have
 *   peer pressure: once one downgrades, others follow within 1-2 review cycles.
 *
 *   Morris-Shin amplifier: rating downgrade → EM passive forced sell (index-linked
 *   mandates) → incremental outflow beyond market-driven → self-fulfilling.
 *
 *   DIM (Downgrade Imminent) scenario estimated Q1-Q2 2027 at current CDS/fiscal
 *   trajectory (Fitch typical Apr review; S&P May; Moody's Jul).
 *
 * Data hierarchy (env always wins):
 *   1. Env override — FITCH_SOVEREIGN_RATING, SP_SOVEREIGN_RATING, MOODYS_SOVEREIGN_RATING, etc.
 *   2. DB cache  — from prior Exa scrapes (7d freshness gate)
 *   3. Defaults  — known Dec 2026 state (BBB/Baa2, stable)
 *
 * Scoring: feeds M2 (Sovereign Risk Engine) as sub-signal.
 *   Outlook negative:    +5 per agency
 *   Watch negative:     +12 per agency (not additive with outlook)
 *   CDS leads ≥2 notch: +8 (market pricing downgrade; agencies lagging)
 *   Inertia >365d+rise:  +5 (overdue review while CDS rising)
 *   Max cap:            +20
 *
 * Env vars (all optional, env always wins):
 *   FITCH_SOVEREIGN_RATING     e.g. 'BBB' | 'BBB-' | 'BB+'
 *   FITCH_SOVEREIGN_OUTLOOK    'stable' | 'negative' | 'positive' | 'watch_negative' | 'watch_positive'
 *   FITCH_LAST_ACTION_DATE     ISO date e.g. '2026-04-16'
 *   SP_SOVEREIGN_RATING        e.g. 'BBB'
 *   SP_SOVEREIGN_OUTLOOK       same outlook values
 *   SP_LAST_ACTION_DATE        ISO date
 *   MOODYS_SOVEREIGN_RATING    e.g. 'Baa2' (Moody's scale; auto-normalized)
 *   MOODYS_SOVEREIGN_OUTLOOK   same outlook values
 *   MOODYS_LAST_ACTION_DATE    ISO date
 */

import { getLatestPoint, upsertPoints } from './time-series-db.js';
import type { MacroDataPoint } from './types.js';
import { ratingToScore } from './sources/sovereign-scraper.js';

export type RatingOutlook = 'stable' | 'positive' | 'negative' | 'watch_negative' | 'watch_positive';

export interface AgencyRating {
  agency: 'fitch' | 'sp' | 'moodys';
  rating: string;              // as reported: "BBB", "Baa2", etc.
  standardized: string;        // normalized to S&P scale
  numericScore: number;        // 0-100 (ratingToScore scale)
  outlook: RatingOutlook;
  lastActionDate: string | null;
  daysSinceAction: number | null;
  nextEstimatedReview: string | null;
  source: 'env_manual' | 'db_cache' | 'default';
}

export interface RatingLagModel {
  cdsImpliedRating: string;    // what rating CDS level implies
  cdsImpliedScore: number;
  avgActualScore: number;      // mean of Fitch + S&P + Moody's
  notchLag: number;            // >0 = market leads agencies (agencies over-optimistic)
  lagCategory: 'leading' | 'neutral' | 'lagging';
  dimRiskEstimate: string | null;  // e.g. "Q1-Q2 2027 (Fitch Apr review)" or null
}

export interface RatingScoreBreakdown {
  outlookNegative: number;    // sum across agencies: +5 each
  watchNegative: number;      // sum across agencies: +12 each
  cdsLeadNotch: number;       // +8 if market leads ≥2 notches
  inertiaRisk: number;        // +5 if overdue + CDS rising
}

export interface RatingAgencyStructure {
  fitch: AgencyRating;
  sp: AgencyRating;
  moodys: AgencyRating;
  lagModel: RatingLagModel;
  scoreAdj: number;
  scoreBreakdown: RatingScoreBreakdown;
  flags: string[];
}

// ─── Moody's → S&P normalization ─────────────────────────────────────────────

const MOODYS_TO_SP: Record<string, string> = {
  Aaa: 'AAA', 'Aa1': 'AA+', 'Aa2': 'AA', 'Aa3': 'AA-',
  A1: 'A+', A2: 'A', A3: 'A-',
  Baa1: 'BBB+', Baa2: 'BBB', Baa3: 'BBB-',
  Ba1: 'BB+', Ba2: 'BB', Ba3: 'BB-',
  B1: 'B+', B2: 'B', B3: 'B-',
  Caa1: 'CCC+', Caa2: 'CCC', Caa3: 'CCC-',
  Ca: 'CC', C: 'C',
};

function normalizeMoodys(raw: string): string {
  const upper = raw.trim();
  return MOODYS_TO_SP[upper] ?? upper;
}

// ─── CDS → implied rating ─────────────────────────────────────────────────────

function cdsToImpliedRating(cdsBps: number): { rating: string; score: number } {
  if (cdsBps < 60)  return { rating: 'A-',   score: 80 };
  if (cdsBps < 80)  return { rating: 'BBB+',  score: 77 };
  if (cdsBps < 100) return { rating: 'BBB',   score: 73 };
  if (cdsBps < 120) return { rating: 'BBB-',  score: 70 };
  if (cdsBps < 150) return { rating: 'BB+',   score: 60 };
  if (cdsBps < 200) return { rating: 'BB',    score: 53 };
  if (cdsBps < 300) return { rating: 'BB-',   score: 47 };
  return { rating: 'B+', score: 40 };
}

function notchDiff(cdsImpliedScore: number, actualScore: number): number {
  // Each ~7pt score gap ≈ 1 notch (BBB→BBB-=70-73=3pt gap in ratingToScore scale is 1 notch)
  // Use coarser: each 7pt ≈ 1 notch
  return Math.round((actualScore - cdsImpliedScore) / 7);
}

// ─── Next review date estimator ───────────────────────────────────────────────

type ReviewPattern = number[];  // array of months (1-indexed)

const REVIEW_PATTERNS: Record<string, ReviewPattern> = {
  fitch:  [4, 10],  // Apr + Oct
  sp:     [5, 11],  // May + Nov
  moodys: [1,  7],  // Jan + Jul
};

function estimateNextReview(agency: string, lastActionDate: string | null, today: string): string {
  const pattern = REVIEW_PATTERNS[agency]!;
  const baseDate = lastActionDate ?? today;
  const base = new Date(baseDate);
  const now = new Date(today);

  // Try each review month in the current and next year
  const candidates: Date[] = [];
  for (const yr of [now.getFullYear(), now.getFullYear() + 1]) {
    for (const mon of pattern) {
      const d = new Date(yr, mon - 1, 15);  // mid-month estimate
      if (d > now) candidates.push(d);
    }
  }
  if (candidates.length === 0) {
    // Fallback: 6 months from last action
    const fallback = new Date(base);
    fallback.setMonth(fallback.getMonth() + 6);
    return fallback.toISOString().slice(0, 10);
  }
  // Pick earliest future candidate; if last action was recent (<30d), skip to the one after next
  const minGap = lastActionDate ? 60 : 0;  // don't estimate same review as last action
  const eligible = candidates.filter(c => (c.getTime() - new Date(lastActionDate ?? today).getTime()) / 86_400_000 > minGap);
  const next = eligible[0] ?? candidates[0]!;
  return next!.toISOString().slice(0, 10);
}

// ─── Outlook numeric encoding for DB ─────────────────────────────────────────

const OUTLOOK_NUMERIC: Record<RatingOutlook, number> = {
  watch_negative: -2,
  negative:        -1,
  stable:           0,
  positive:         1,
  watch_positive:   2,
};

function numericToOutlook(n: number): RatingOutlook {
  if (n <= -2) return 'watch_negative';
  if (n === -1) return 'negative';
  if (n === 0)  return 'stable';
  if (n === 1)  return 'positive';
  return 'watch_positive';
}

// ─── Exa scrape for rating agency news ───────────────────────────────────────

const FRESHNESS_DAYS = 7;

const AGENCY_QUERIES: Record<string, string[]> = {
  fitch: [
    'Fitch Ratings Indonesia BBB sovereign rating outlook 2026',
    'Fitch affirmed downgraded Indonesia credit rating BBB stable negative',
    'Fitch Ratings Indonesia kredit sovereign peringkat 2026',
  ],
  sp: [
    'S&P Global Ratings Indonesia BBB sovereign rating outlook 2026',
    'Standard Poors Indonesia BBB credit rating affirmed downgraded',
    'S&P Indonesia sovereign rating stable negative 2026',
  ],
  moodys: [
    'Moody\'s Indonesia Baa2 sovereign rating outlook 2026',
    'Moody\'s affirmed Indonesia Baa2 credit rating stable negative',
    'Moody\'s Indonesia peringkat kredit Baa2 2026',
  ],
};

const AGENCY_DOMAINS = [
  'reuters.com', 'bloomberg.com', 'bloombergtechnoz.com',
  'bisnis.com', 'cnbcindonesia.com', 'kontan.co.id', 'katadata.co.id',
  'antaranews.com', 'detik.com', 'finance.yahoo.com',
];

const RATING_PATTERN = /\b(AAA|AA[+\-]?|A[+\-]?|BBB[+\-]?|BB[+\-]?|B[+\-]?|CCC[+\-]?|CC|C|D|Aaa|Aa[123]|A[123]|Baa[123]|Ba[123]|B[123]|Caa[123]|Ca)\b/;
const OUTLOOK_PATTERN = /\b(stable|negatif|negative|positif|positive|watch\s+negative|rating\s+watch\s+negative|watch\s+positiv|CreditWatch\s+Negative)\b/i;

function parseRatingFromText(text: string): { rating: string; outlook: RatingOutlook; date: string | null } | null {
  const upper = text.toUpperCase();
  const lower = text.toLowerCase();

  // Must contain an action verb to be an announcement (not commentary)
  const hasActionVerb = /\b(affirm|assigned|confirm|revise|downgrad|upgrad|placed|menemp|menetap|menurunkan|menaik|merevisi|mempertahan)\w*/i.test(text);
  if (!hasActionVerb) return null;

  const ratingMatch = text.match(RATING_PATTERN);
  if (!ratingMatch) return null;
  const rating = ratingMatch[1]!;

  const outlookMatch = text.match(OUTLOOK_PATTERN);
  let outlook: RatingOutlook = 'stable';
  if (outlookMatch) {
    const ow = outlookMatch[1]!.toLowerCase();
    if (ow.includes('watch') && (ow.includes('neg') || ow.includes('credit'))) outlook = 'watch_negative';
    else if (ow.includes('watch') && ow.includes('pos')) outlook = 'watch_positive';
    else if (ow.includes('neg') || ow.includes('negatif')) outlook = 'negative';
    else if (ow.includes('pos') || ow.includes('positif')) outlook = 'positive';
  }

  // Date: look for ISO date or "April 2026" / "Apr 2026" near top
  let date: string | null = null;
  const isoMatch = text.match(/\b(202[0-9]-\d{2}-\d{2})\b/);
  if (isoMatch) {
    date = isoMatch[1]!;
  } else {
    const monthMap: Record<string, string> = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
      januari: '01', februari: '02', maret: '03', april: '04', mei: '05',
      juni: '06', juli: '07', agustus: '08', september: '09', oktober: '10',
      november: '11', desember: '12',
    };
    const dateMatch = text.match(/\b([a-zA-Z]{3,10})\s+(202[0-9])\b/);
    if (dateMatch) {
      const mon = monthMap[dateMatch[1]!.toLowerCase()];
      if (mon) {
        const yr = dateMatch[2]!;
        const lastDay = new Date(parseInt(yr), parseInt(mon), 0).getDate();
        date = `${yr}-${mon}-${String(lastDay).padStart(2, '0')}`;
      }
    }
  }

  return { rating, outlook, date };
}

type AgencyKey = 'fitch' | 'sp' | 'moodys';

async function scrapeRatingViaExa(agency: AgencyKey): Promise<{ rating: string; outlook: RatingOutlook; date: string } | null> {
  if (!process.env.EXASEARCH_API_KEY) return null;
  try {
    const { default: Exa } = await import('exa-js');
    const exa = new Exa(process.env.EXASEARCH_API_KEY);
    const startDate = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);  // 1yr lookback for rating actions

    for (const query of (AGENCY_QUERIES[agency] ?? [])) {
      const response = await exa.search(query, {
        numResults: 5,
        type: 'auto',
        startPublishedDate: startDate,
        includeDomains: AGENCY_DOMAINS,
        contents: { text: { maxCharacters: 2000 } },
      } as Parameters<typeof exa.search>[1]).catch(() => null);
      if (!response) continue;

      for (const r of (response.results ?? [])) {
        const text = ((r as { text?: string }).text ?? '') + ' ' + (r.title ?? '');
        const parsed = parseRatingFromText(text);
        if (parsed) {
          return {
            rating: parsed.rating,
            outlook: parsed.outlook,
            date: parsed.date ?? new Date().toISOString().slice(0, 10),
          };
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchAndCacheAgencyRating(agency: AgencyKey): Promise<void> {
  const ratingIndicator = `${agency}_sovereign_rating_score`;
  const outlookIndicator = `${agency}_sovereign_outlook_code`;

  // Freshness gate
  const cached = await getLatestPoint(ratingIndicator);
  if (cached) {
    const ageMs = Date.now() - new Date(cached.date).getTime();
    if (ageMs < FRESHNESS_DAYS * 86_400_000) return;
  }

  const result = await scrapeRatingViaExa(agency);
  if (!result) return;

  const standardized = agency === 'moodys' ? normalizeMoodys(result.rating) : result.rating;
  const score = ratingToScore(standardized);
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const points: MacroDataPoint[] = [
    {
      indicator: ratingIndicator,
      category: 'sovereign',
      date: result.date,
      value: score,
      unit: 'score_0_100',
      source: `${agency}_exa_scrape`,
      fetchedAt: now,
    },
    {
      indicator: outlookIndicator,
      category: 'sovereign',
      date: result.date,
      value: OUTLOOK_NUMERIC[result.outlook],
      unit: 'code',
      source: `${agency}_exa_scrape`,
      fetchedAt: now,
    },
    // Also store last action date as days-ago (for lag model)
    {
      indicator: `${agency}_last_action_date_iso`,
      category: 'sovereign',
      date: today,
      value: Math.floor((Date.now() - new Date(result.date).getTime()) / 86_400_000),
      unit: 'days_ago',
      source: `${agency}_exa_scrape`,
      fetchedAt: now,
    },
  ];
  await upsertPoints(points);
}

// ─── Main compute function ────────────────────────────────────────────────────

const DEFAULTS: Record<AgencyKey, { rating: string; outlook: RatingOutlook; lastAction: string }> = {
  fitch:  { rating: 'BBB',  outlook: 'stable', lastAction: '2026-04-16' },
  sp:     { rating: 'BBB',  outlook: 'stable', lastAction: '2026-05-21' },
  moodys: { rating: 'Baa2', outlook: 'stable', lastAction: '2026-07-15' },
};

async function resolveAgency(agency: AgencyKey, cdsLevel: number, today: string): Promise<AgencyRating> {
  const envRating    = process.env[`${agency.toUpperCase()}_SOVEREIGN_RATING`] ?? (agency === 'sp' ? process.env['SP_SOVEREIGN_RATING'] : undefined);
  const envOutlook   = process.env[`${agency.toUpperCase()}_SOVEREIGN_OUTLOOK`] ?? (agency === 'sp' ? process.env['SP_SOVEREIGN_OUTLOOK'] : undefined);
  const envLastDate  = process.env[`${agency.toUpperCase()}_LAST_ACTION_DATE`] ?? (agency === 'sp' ? process.env['SP_LAST_ACTION_DATE'] : undefined);

  // Handle SP_ prefix separately (env uses SP_ not S_P_)
  const spRating   = process.env['SP_SOVEREIGN_RATING'];
  const spOutlook  = process.env['SP_SOVEREIGN_OUTLOOK'];
  const spDate     = process.env['SP_LAST_ACTION_DATE'];

  let rating: string;
  let outlook: RatingOutlook;
  let lastActionDate: string | null;
  let source: AgencyRating['source'];

  if (agency === 'fitch' && process.env['FITCH_SOVEREIGN_RATING']) {
    rating = process.env['FITCH_SOVEREIGN_RATING']!;
    outlook = (process.env['FITCH_SOVEREIGN_OUTLOOK'] as RatingOutlook) ?? 'stable';
    lastActionDate = process.env['FITCH_LAST_ACTION_DATE'] ?? null;
    source = 'env_manual';
  } else if (agency === 'sp' && spRating) {
    rating = spRating;
    outlook = (spOutlook as RatingOutlook) ?? 'stable';
    lastActionDate = spDate ?? null;
    source = 'env_manual';
  } else if (agency === 'moodys' && process.env['MOODYS_SOVEREIGN_RATING']) {
    rating = process.env['MOODYS_SOVEREIGN_RATING']!;
    outlook = (process.env['MOODYS_SOVEREIGN_OUTLOOK'] as RatingOutlook) ?? 'stable';
    lastActionDate = process.env['MOODYS_LAST_ACTION_DATE'] ?? null;
    source = 'env_manual';
  } else {
    // Try DB cache
    const ratingPoint  = await getLatestPoint(`${agency}_sovereign_rating_score`);
    const outlookPoint = await getLatestPoint(`${agency}_sovereign_outlook_code`);
    const lagPoint     = await getLatestPoint(`${agency}_last_action_date_iso`);

    const def = DEFAULTS[agency]!;
    // Prefer DB cache ONLY when it's newer than the hardcoded default lastAction date.
    // Early-2026 Exa scrapes predate the Apr/Jul review cycle — if DB cache date < default
    // lastAction, the default represents the more recent confirmed state and wins.
    const useDbCache = ratingPoint && outlookPoint && ratingPoint.date >= def.lastAction;

    if (useDbCache) {
      const reconstructedRating = scoreToRating(ratingPoint!.value);
      rating = reconstructedRating;
      outlook = numericToOutlook(outlookPoint!.value);
      lastActionDate = lagPoint
        ? new Date(Date.now() - lagPoint.value * 86_400_000).toISOString().slice(0, 10)
        : ratingPoint!.date;
      source = 'db_cache';
    } else {
      rating = def.rating;
      outlook = def.outlook;
      lastActionDate = def.lastAction;
      source = 'default';
    }
  }

  const standardized = agency === 'moodys' ? (normalizeMoodys(rating) || rating) : rating;
  const numericScore = ratingToScore(standardized);
  const daysSinceAction = lastActionDate
    ? Math.floor((Date.now() - new Date(lastActionDate).getTime()) / 86_400_000)
    : null;
  const nextEstimatedReview = estimateNextReview(agency, lastActionDate, today);

  return {
    agency,
    rating,
    standardized,
    numericScore,
    outlook,
    lastActionDate,
    daysSinceAction,
    nextEstimatedReview,
    source,
  };
}

function scoreToRating(score: number): string {
  // Reverse lookup (approximate) — for DB cache reconstruction
  const scale: Array<[number, string]> = [
    [100, 'AAA'], [97, 'AA+'], [93, 'AA'], [90, 'AA-'],
    [87, 'A+'], [83, 'A'], [80, 'A-'],
    [77, 'BBB+'], [73, 'BBB'], [70, 'BBB-'],
    [60, 'BB+'], [53, 'BB'], [47, 'BB-'],
    [40, 'B+'], [33, 'B'], [27, 'B-'],
    [20, 'CCC+'], [13, 'CCC'], [7, 'CCC-'],
    [4, 'CC'], [2, 'C'], [0, 'D'],
  ];
  let best = 'BBB';
  let bestDiff = Infinity;
  for (const [s, r] of scale) {
    const diff = Math.abs(s - score);
    if (diff < bestDiff) { bestDiff = diff; best = r; }
  }
  return best;
}

export async function computeRatingAgencyStructure(cdsLevel: number): Promise<RatingAgencyStructure> {
  const today = new Date().toISOString().slice(0, 10);

  // Refresh DB cache if stale (non-blocking — env override agencies are skipped)
  await Promise.allSettled([
    fetchAndCacheAgencyRating('fitch'),
    fetchAndCacheAgencyRating('sp'),
    fetchAndCacheAgencyRating('moodys'),
  ]);

  const [fitch, sp, moodys] = await Promise.all([
    resolveAgency('fitch', cdsLevel, today),
    resolveAgency('sp', cdsLevel, today),
    resolveAgency('moodys', cdsLevel, today),
  ]);

  // ── Lag model ─────────────────────────────────────────────────────────────
  const { rating: cdsImpliedRating, score: cdsImpliedScore } = cdsToImpliedRating(cdsLevel);
  const avgActualScore = Math.round((fitch.numericScore + sp.numericScore + moodys.numericScore) / 3);
  const rawNotchLag = notchDiff(cdsImpliedScore, avgActualScore);  // >0 = agencies too optimistic
  const lagCategory: RatingLagModel['lagCategory'] =
    rawNotchLag >= 2 ? 'leading' :  // market leading agencies
    rawNotchLag <= -1 ? 'lagging' : // agencies more pessimistic than market
    'neutral';

  // DIM estimate: triggered when CDS ≥120bps sustained (market pricing BBB- or below)
  // + at least one agency still at BBB or above → next review = risk
  let dimRiskEstimate: string | null = null;
  const worstActual = Math.min(fitch.numericScore, sp.numericScore, moodys.numericScore);
  if (cdsLevel >= 120 && worstActual >= 70 /* BBB- */) {
    // Closest upcoming review among agencies with gap
    const candidates = [fitch, sp, moodys]
      .filter(a => a.numericScore >= 70 && a.nextEstimatedReview)
      .sort((a, b) => (a.nextEstimatedReview ?? '').localeCompare(b.nextEstimatedReview ?? ''));
    if (candidates.length > 0) {
      const next = candidates[0]!;
      const yr = next.nextEstimatedReview!.slice(0, 4);
      const mon = parseInt(next.nextEstimatedReview!.slice(5, 7));
      const qtr = mon <= 3 ? 'Q1' : mon <= 6 ? 'Q2' : mon <= 9 ? 'Q3' : 'Q4';
      dimRiskEstimate = `${qtr} ${yr} (${next.agency.toUpperCase()} ${next.nextEstimatedReview!.slice(0, 7)} review)`;
    }
  }

  const lagModel: RatingLagModel = {
    cdsImpliedRating,
    cdsImpliedScore,
    avgActualScore,
    notchLag: rawNotchLag,
    lagCategory,
    dimRiskEstimate,
  };

  // ── Score breakdown ────────────────────────────────────────────────────────
  const agencies = [fitch, sp, moodys];

  const outlookNegative = agencies.filter(a => a.outlook === 'negative').length * 5;
  const watchNegative   = agencies.filter(a => a.outlook === 'watch_negative').length * 12;
  const cdsLeadNotch    = lagCategory === 'leading' ? 8 : 0;

  // Inertia: any agency with >365d since last action AND CDS rising (velocity > 3bps/week proxy: CDS ≥100)
  const inertiaAgencies = agencies.filter(a => (a.daysSinceAction ?? 0) > 365 && cdsLevel >= 100);
  const inertiaRisk = inertiaAgencies.length > 0 ? 5 : 0;

  const rawAdj = outlookNegative + watchNegative + cdsLeadNotch + inertiaRisk;
  const scoreAdj = Math.min(20, rawAdj);

  // ── Flags ──────────────────────────────────────────────────────────────────
  const flags: string[] = [];

  for (const a of agencies.filter(a => a.outlook === 'watch_negative')) {
    flags.push(
      `${a.agency.toUpperCase()} RATING WATCH NEGATIVE: ${a.rating} placed on watch — downgrade probability ~70% at next review ` +
      `(${a.nextEstimatedReview ?? 'unknown'}). Peer pressure: other agencies typically follow within 1-2 cycles. +${12} M2 score.`
    );
  }

  for (const a of agencies.filter(a => a.outlook === 'negative')) {
    flags.push(
      `${a.agency.toUpperCase()} NEGATIVE OUTLOOK: ${a.rating} outlook negative. ` +
      `Next review: ${a.nextEstimatedReview ?? 'unknown'} — downgrade risk elevated if fiscal/political deterioration continues. +5 M2 score.`
    );
  }

  if (lagCategory === 'leading') {
    flags.push(
      `CDS-IMPLIED RATING: CDS ${cdsLevel}bps implies ${cdsImpliedRating} (score ${cdsImpliedScore}) — ` +
      `agencies currently average ${scoreToRating(avgActualScore)} (score ${avgActualScore}). ` +
      `Market leads agencies by ~${rawNotchLag} notch(es). ` +
      `${dimRiskEstimate ? `DIM risk: ${dimRiskEstimate}.` : ''} ` +
      `[Morris-Shin: forced EM passive sell at downgrade → incremental beyond market-driven outflow. +8 M2 score]`
    );
  }

  if (inertiaRisk > 0) {
    const inertiaNames = inertiaAgencies.map(a => `${a.agency.toUpperCase()} (${a.daysSinceAction}d)`).join(', ');
    flags.push(
      `RATING INERTIA: ${inertiaNames} overdue for review (>365d). ` +
      `CDS ${cdsLevel}bps rising above quiet-time range — agencies have not repriced. ` +
      `Inertia creates cliff-edge downgrade risk at next scheduled review. +5 M2 score.`
    );
  }

  if (scoreAdj >= 15) {
    flags.push(
      `RATING AGENCY STRESS HIGH (+${scoreAdj} M2 adj): Sovereign repricing from agency actions imminent. ` +
      `Peer agency cascade likely if one downgrades. ` +
      `Passive index mandates (EM funds) = forced seller at downgrade — not priced into current CDS.`
    );
  }

  // Always emit agency status table for Persona VI
  const statusLines = [fitch, sp, moodys].map(a =>
    `${a.agency.toUpperCase()} ${a.rating} (${a.outlook.replace('_', ' ')}, ` +
    `last: ${a.lastActionDate ?? 'unknown'}, next: ~${a.nextEstimatedReview ?? 'unknown'}, src: ${a.source})`
  );
  flags.push(`RATING AGENCIES: ${statusLines.join(' | ')}`);

  if (dimRiskEstimate) {
    flags.push(
      `DIM ESTIMATE: ${dimRiskEstimate} — ` +
      `[Acemoglu-Robinson: credit rating = lagging legitimacy signal; ` +
      `market CDS = leading. Fitch/S&P lag validates thesis, not refutes it.]`
    );
  }

  return {
    fitch,
    sp,
    moodys,
    lagModel,
    scoreAdj,
    scoreBreakdown: { outlookNegative, watchNegative, cdsLeadNotch, inertiaRisk },
    flags,
  };
}
