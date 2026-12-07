/**
 * IMF Article IV Monitor — Persona VI Strategic Feed (P4)
 *
 * Tracks IMF Annual Article IV consultation as a strategic actor calendar.
 * IMF Article IV is Indonesia's formal sovereign "checkup" — results precede
 * Fitch/S&P/Moody's rating actions by 3-6 months (agencies read IMF staff reports).
 *
 * Game theory framing:
 *   IMF is NOT a passive observer — it has agency incentives:
 *     1. Avoid "Jakarta consensus" optics (too harsh = political blowback)
 *     2. Signal credibly to markets without triggering panic
 *     3. FCL (Flexible Credit Line) offer = carrot for maintaining buffers
 *   Indonesia's response game: request FCL preemptively (signal strength) or avoid
 *   it (avoid stigma). Indonesia used FCL in 2020-2021 during COVID.
 *
 *   Morris-Shin cascade: if IMF publishes "concerned" Article IV → rating agencies
 *   cite it at next review → CDS widens → self-fulfilling sovereign stress.
 *   This is the standard 3-6 month IMF→Fitch→market transmission chain.
 *
 *   Distinct from P2 (Rating Agency Monitor): IMF leads, agencies lag.
 *   IMF Article IV is the upstream signal. P2 and P4 are complementary.
 *
 * Data: purely env-based with calendar inference (no scraping).
 * Update env after each IMF Article IV concluding statement / WEO publication.
 *
 * Scoring: feeds M2 (Sovereign Risk) + M10 (Fiscal).
 *   Fiscal assessment concerned:  M2 +5, M10 +5
 *   Fiscal assessment critical:   M2 +10, M10 +8
 *   FCL requested (distress):     M2 +8, M10 +6
 *   FCL eligible (backstop):      M2 −3 (implicit insurance reduces sovereign risk)
 *   Growth forecast <official −1pp: M10 +3 (IMF sees fiscal headwinds)
 *   Cap each: M2 max +12, M10 max +10; floor −3
 *
 * Calendar (Indonesia):
 *   Consultation:    Oct–Nov each year (IMF mission to Jakarta)
 *   Concluding stmt: typically Dec–Jan
 *   Board approval:  typically Feb–May following year
 *   WEO updates:     Apr + Oct (interim GDP/deficit forecasts)
 *
 * Env vars (all optional, env always wins):
 *   IMF_ARTICLE4_LAST_REPORT_DATE   ISO date of last Article IV executive board approval
 *   IMF_ARTICLE4_NEXT_CONSULT_DATE  ISO date of next expected consultation start
 *   IMF_ARTICLE4_FISCAL_ASSESSMENT  'favorable' | 'neutral' | 'concerned' | 'critical'
 *   IMF_ARTICLE4_GDP_FORECAST       IMF GDP growth forecast % for current year (e.g. 5.1)
 *   IMF_ARTICLE4_DEFICIT_FORECAST   IMF fiscal deficit forecast % of GDP (e.g. 2.8)
 *   IMF_FCL_ELIGIBLE                'true' | 'false' — FCL access historically confirmed
 *   IMF_FCL_REQUESTED               'true' | 'false' — Prabowo government requested?
 */

export type ImfFiscalAssessment = 'favorable' | 'neutral' | 'concerned' | 'critical';

export interface ImfArticleIvStructure {
  // Calendar
  lastReportDate: string | null;
  nextConsultDate: string | null;
  daysToNextConsult: number | null;
  nextReportDate: string | null;    // estimated board approval date

  // IMF assessment
  fiscalAssessment: ImfFiscalAssessment;
  gdpGrowthForecast: number | null;    // IMF forecast % for current year
  fiscalDeficitForecast: number | null; // IMF forecast % GDP

  // FCL
  fclEligible: boolean;
  fclRequested: boolean;

  // Scoring
  scoreAdjM2: number;   // M2 (Sovereign Risk) adjustment
  scoreAdjM10: number;  // M10 (Fiscal) adjustment

  flags: string[];
}

// ─── Calendar inference ───────────────────────────────────────────────────────

function estimateNextConsult(lastReportDate: string | null, today: string): string {
  const now = new Date(today);
  const yr = now.getFullYear();
  // Consultation window: Oct 1 each year
  const thisOct = new Date(yr, 9, 1);
  const nextOct = new Date(yr + 1, 9, 1);
  if (now < thisOct) return thisOct.toISOString().slice(0, 10);
  return nextOct.toISOString().slice(0, 10);
}

function estimateNextReport(nextConsultDate: string): string {
  // Report ~5 months after consultation start
  const d = new Date(nextConsultDate);
  d.setMonth(d.getMonth() + 5);
  return d.toISOString().slice(0, 10);
}

// Dec 2026 known state defaults
// - 2026 Article IV consultation: in progress (Oct-Nov 2026) or just concluded
// - Last report: Apr 2026 (2025 Article IV approval)
// - IMF WEO Oct 2026: Indonesia GDP 5.1%, deficit ~2.8% GDP
// - FCL: not requested; historically eligible
const DEFAULTS = {
  lastReportDate:          '2026-04-10' as string | null,
  fiscalAssessment:        'neutral' as ImfFiscalAssessment,
  gdpGrowthForecast:       5.1,    // IMF WEO Oct 2026 estimate
  fiscalDeficitForecast:   2.8,    // IMF forecast; above 2.68% UU but tolerated
  fclEligible:             true,
  fclRequested:            false,
  // Official government forecast for divergence check
  officialGdpForecast:     5.4,    // APBN 2026 UU target
};

export function computeImfArticleIvStructure(): ImfArticleIvStructure {
  const today = new Date().toISOString().slice(0, 10);

  // ── Read env (always-wins) ────────────────────────────────────────────────
  const lastReportDate: string | null =
    process.env['IMF_ARTICLE4_LAST_REPORT_DATE'] ?? DEFAULTS.lastReportDate;

  const fiscalAssessment: ImfFiscalAssessment =
    (process.env['IMF_ARTICLE4_FISCAL_ASSESSMENT'] as ImfFiscalAssessment | undefined)
    ?? DEFAULTS.fiscalAssessment;

  const gdpGrowthForecast: number | null = process.env['IMF_ARTICLE4_GDP_FORECAST']
    ? parseFloat(process.env['IMF_ARTICLE4_GDP_FORECAST'])
    : DEFAULTS.gdpGrowthForecast;

  const fiscalDeficitForecast: number | null = process.env['IMF_ARTICLE4_DEFICIT_FORECAST']
    ? parseFloat(process.env['IMF_ARTICLE4_DEFICIT_FORECAST'])
    : DEFAULTS.fiscalDeficitForecast;

  const fclEligible: boolean =
    process.env['IMF_FCL_ELIGIBLE'] === 'true' ? true :
    process.env['IMF_FCL_ELIGIBLE'] === 'false' ? false :
    DEFAULTS.fclEligible;

  const fclRequested: boolean =
    process.env['IMF_FCL_REQUESTED'] === 'true' ? true :
    process.env['IMF_FCL_REQUESTED'] === 'false' ? false :
    DEFAULTS.fclRequested;

  // ── Calendar derivation ───────────────────────────────────────────────────
  const nextConsultDate: string = process.env['IMF_ARTICLE4_NEXT_CONSULT_DATE']
    ?? estimateNextConsult(lastReportDate, today);

  const daysToNextConsult: number = Math.max(0,
    Math.ceil((new Date(nextConsultDate).getTime() - new Date(today).getTime()) / 86_400_000),
  );

  const nextReportDate: string = estimateNextReport(nextConsultDate);

  // ── Score breakdown ───────────────────────────────────────────────────────
  const assessmentAdj =
    fiscalAssessment === 'critical'  ? 10 :
    fiscalAssessment === 'concerned' ? 5  :
    fiscalAssessment === 'favorable' ? -2 : 0;

  const fclRequestAdj = fclRequested ? 8 : 0;    // distress signal
  const fclBackstopAdj = (fclEligible && !fclRequested) ? -3 : 0;  // insurance value

  const growthDivergence = gdpGrowthForecast !== null
    ? DEFAULTS.officialGdpForecast - gdpGrowthForecast  // positive = IMF more pessimistic
    : 0;
  const growthAdj = growthDivergence >= 1.0 ? 3 : 0;  // IMF >1pp below official = fiscal concern

  const rawM2 = assessmentAdj + fclRequestAdj + fclBackstopAdj;
  const rawM10 = (
    (assessmentAdj > 0 ? Math.min(assessmentAdj, 8) : assessmentAdj) +
    (fclRequested ? 6 : 0) +
    growthAdj
  );

  const scoreAdjM2  = Math.max(-3, Math.min(12, rawM2));
  const scoreAdjM10 = Math.max(-3, Math.min(10, rawM10));

  // ── Flags ────────────────────────────────────────────────────────────────
  const flags: string[] = [];

  // Always emit calendar status
  const inConsultWindow = daysToNextConsult === 0;
  const consultStatus = inConsultWindow
    ? 'CONSULTATION IN PROGRESS'
    : `next consultation ~${nextConsultDate} (${daysToNextConsult}d)`;

  flags.push(
    `IMF ARTICLE IV: last report ${lastReportDate ?? 'unknown'} | ${consultStatus} | ` +
    `next board approval ~${nextReportDate} | ` +
    `assessment: ${fiscalAssessment.toUpperCase()} | ` +
    `GDP forecast: ${gdpGrowthForecast?.toFixed(1) ?? 'n/a'}% | ` +
    `deficit forecast: ${fiscalDeficitForecast?.toFixed(1) ?? 'n/a'}% GDP.`
  );

  if (fiscalAssessment === 'critical') {
    flags.push(
      `IMF CRITICAL ASSESSMENT: IMF explicitly flagged Indonesia fiscal sustainability risk. ` +
      `Transmission chain (3-6 months): IMF staff report → Fitch/S&P/Moody's cite at next review → ` +
      `CDS widening → Morris-Shin self-fulfilling sovereign stress. ` +
      `Historical: Indonesia 1998 IMF LOI + 2020 FCL activation. +10 M2, +8 M10 score.`
    );
  } else if (fiscalAssessment === 'concerned') {
    flags.push(
      `IMF CONCERNED ASSESSMENT: IMF flagged fiscal/structural risks without crisis language. ` +
      `Agencies read this as early warning — downgrade probability at next Fitch/S&P review elevated. ` +
      `P2 (Rating Agency Monitor) + P4 (IMF) are upstream-downstream in transmission chain. ` +
      `+5 M2, +5 M10 score.`
    );
  } else if (fiscalAssessment === 'favorable') {
    flags.push(
      `IMF FAVORABLE ASSESSMENT: IMF affirmed Indonesia macro fundamentals — provides implicit ` +
      `credibility boost. Rating agencies less likely to act against in next 6-9 months. ` +
      `−2 M2 adj.`
    );
  }

  if (fclRequested) {
    flags.push(
      `FCL REQUESTED: Prabowo government requested IMF Flexible Credit Line. ` +
      `FCL = preemptive backstop (non-stigmatizing per IMF framing), BUT market reads it as ` +
      `distress signal — carry trade unwind risk elevated. ` +
      `Historical: Indonesia activated FCL during COVID (2020: $11.7B, 2021: $10B). ` +
      `+8 M2, +6 M10 score.`
    );
  } else if (fclEligible) {
    flags.push(
      `FCL ELIGIBLE (not requested): Indonesia meets IMF FCL qualification criteria ` +
      `(strong fundamentals, low debt, credible policy). ` +
      `FCL option = implicit $20-30B backstop without market stigma. ` +
      `Reduces sovereign tail risk credibility gap. −3 M2 adj.`
    );
  }

  if (growthAdj > 0) {
    flags.push(
      `IMF-GOVERNMENT GROWTH DIVERGENCE: IMF forecasts ${gdpGrowthForecast?.toFixed(1)}% vs ` +
      `government ${DEFAULTS.officialGdpForecast}% — ${growthDivergence.toFixed(1)}pp gap. ` +
      `IMF pessimism implies lower revenue realization → fiscal pressure. ` +
      `[Chatib Basri: r-g framework — if IMF growth lower, r-g spread narrows, ` +
      `debt dynamics deteriorate faster.] +3 M10 score.`
    );
  }

  if (inConsultWindow) {
    flags.push(
      `IMF CONSULTATION ACTIVE: Article IV mission in Jakarta. ` +
      `Watch for IMF press briefings + bilateral BI/Kemenkeu statements. ` +
      `Concluding statement typically released 2-4 weeks after mission end. ` +
      `Assessment may change — update IMF_ARTICLE4_FISCAL_ASSESSMENT when published.`
    );
  }

  return {
    lastReportDate,
    nextConsultDate,
    daysToNextConsult,
    nextReportDate,
    fiscalAssessment,
    gdpGrowthForecast,
    fiscalDeficitForecast,
    fclEligible,
    fclRequested,
    scoreAdjM2,
    scoreAdjM10,
    flags,
  };
}
