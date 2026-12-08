/**
 * Political Risk data sources — Module 12
 *
 * 1. Unemployment rate — Trading Economics meta scrape (BPS quarterly)
 * 2. News sentiment — Exa search across 3 political risk signals
 *
 * Exa searches:
 *   food_pressure    — government response to sembako prices, farmer protests
 *   social_unrest    — labor protests (demo, PHK, unjuk rasa, mogok)
 *   political_stability — international/domestic political risk assessments
 *
 * Scoring: keyword-based title analysis (no LLM call). High-severity keywords
 * (Economist, otoriter, authoritarian, chaos) count 2x.
 *
 * Results cached as MacroDataPoint in time-series DB (once per day).
 * Exa only called when EXASEARCH_API_KEY is set.
 */
import type { MacroDataPoint } from '../types.js';
import { NEGATIVE_TERMS, POSITIVE_TERMS, HIGH_SEVERITY_TERMS } from './political-risk-terms.js';

const NOW = () => new Date().toISOString();
const TODAY = () => new Date().toISOString().slice(0, 10);

// ─── Unemployment (BPS quarterly via Trading Economics) ────────────────────

/**
 * Fetch Indonesia unemployment rate from Trading Economics.
 * BPS quarterly — latest as of Q1 2026: 4.68%.
 * Pattern: "Unemployment Rate in Indonesia decreased to 4.68 ... in Q1 of 2026"
 */
export async function fetchUnemploymentTe(): Promise<MacroDataPoint | null> {
  try {
    const res = await fetch('https://tradingeconomics.com/indonesia/unemployment-rate', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const html = await res.text();

    // Value: "Unemployment Rate in Indonesia decreased to 4.68"
    const valMatch = html.match(/Unemployment Rate in Indonesia \w+ to\s*([\d.]+)/i);
    if (!valMatch) return null;
    const value = parseFloat(valMatch[1]!);
    if (isNaN(value) || value < 1 || value > 25) return null;

    // Date: "in Q1 of 2026" or "in Q3 2025"
    const dateMatch = html.match(/in Q(\d)\s+(?:of\s+)?(\d{4})/i);
    let dateStr = TODAY();
    if (dateMatch) {
      const quarter = parseInt(dateMatch[1]!);
      const year = dateMatch[2]!;
      const quarterEndMonth: Record<number, string> = { 1: '03-31', 2: '06-30', 3: '09-30', 4: '12-31' };
      dateStr = `${year}-${quarterEndMonth[quarter] ?? '12-31'}`;
    }

    return {
      indicator: 'unemployment_rate_pct',
      category: 'pangan', // re-use available category — political is closest to social/pangan context
      date: dateStr,
      value: parseFloat(value.toFixed(2)),
      unit: '%',
      source: 'trading_economics_scrape',
      fetchedAt: NOW(),
    };
  } catch {
    return null;
  }
}

// ─── Exa news sentiment ────────────────────────────────────────────────────

export type NewsSentimentSignal = 'food_pressure' | 'social_unrest' | 'political_stability' | 'geopolitical_risk';

export interface SentimentResult {
  signal: NewsSentimentSignal;
  stressScore: number;   // 0-100
  negativeCount: number;
  positiveCount: number;
  highSeverityCount: number;
  headlines: string[];
  urls: string[];
  publishedDates: string[];  // ISO date per headline, parallel to headlines[]
}

const SIGNAL_QUERIES: Record<NewsSentimentSignal, string> = {
  food_pressure:       'Indonesia Prabowo sembako pangan harga naik kelangkaan langka antrean protes 2026',
  social_unrest:       'Indonesia demo unjuk rasa protes PHK pengangguran buruh BBM langka antrean Pertalite Solar kelangkaan 2026',
  political_stability: 'Indonesia governance failure pemerintah absen bencana Prabowo separatism Aceh GAM Papua OPM penembakan kerusuhan etnis Dayak approval rating tidak puas instabilitas 2026',
  geopolitical_risk:   'Indonesia Prabowo China military drill geopolitical alignment risk investor concern democratic backsliding 2026',
};

// Tavily queries skew toward Indonesian domestic news portals
const SIGNAL_QUERIES_TAVILY: Record<NewsSentimentSignal, string> = {
  food_pressure:       'Indonesia harga sembako beras naik kelangkaan langka antri antrean demo protes petani buruh pangan 2026',
  social_unrest:       'Indonesia demo unjuk rasa kerusuhan PHK buruh mogok protes jalanan BBM langka antri SPBU kelangkaan 2026',
  political_stability: 'Indonesia negara absen bencana penanganan Prabowo tidak puas separatisme Aceh GAM Papua OAP OPM penembakan kerusuhan etnis Dayak Borneo bantuan asing ditolak NTT gempa 2026',
  geopolitical_risk:   'Indonesia China latihan militer geopolitik risiko investor Prabowo demokrasi backsliding 2026',
};

const INDONESIAN_NEWS_DOMAINS = [
  'detik.com', 'kompas.com', 'tribunnews.com', 'tempo.co',
  'cnnindonesia.com', 'bisnis.com', 'kontan.co.id', 'antaranews.com',
  'republika.co.id', 'mediaindonesia.com', 'jpnn.com', 'suara.com',
  // expanded — captures regional/tabloid/broadcast missed before
  'rmol.id', 'jawapos.com', 'kompas.tv', 'cnbcindonesia.com',
  'okezone.com', 'merdeka.com', 'viva.co.id', 'kumparan.com',
  // regional portals — catches supply crisis news before national desks pick it up
  'balipost.com', 'bali.tribunnews.com', 'bali.idntimes.com',
  'nttonlinenow.com', 'gesuri.id', 'suaramakassar.com',
  'sulawesitoday.com', 'fajar.co.id', 'wartaberita.id',
  // official sources — faster for ombudsman/pemda crisis declarations
  'ombudsman.go.id', 'bpbd.go.id',
];


function scoreTitle(title: string): { negative: number; positive: number; highSeverity: number } {
  const lower = title.toLowerCase();
  const negative = NEGATIVE_TERMS.filter((t) => lower.includes(t)).length;
  const positive = POSITIVE_TERMS.filter((t) => lower.includes(t)).length;
  const highSeverity = HIGH_SEVERITY_TERMS.filter((t) => lower.includes(t)).length;
  return { negative, positive, highSeverity };
}

/**
 * Run a single Exa news search and compute sentiment score.
 * Returns null if EXASEARCH_API_KEY not set or search fails.
 */
export async function searchNewsSentiment(signal: NewsSentimentSignal, daysBack = 7, numResults = 8): Promise<SentimentResult | null> {
  if (!process.env.EXASEARCH_API_KEY) return null;

  try {
    const { default: Exa } = await import('exa-js');
    const exa = new Exa(process.env.EXASEARCH_API_KEY);
    const startDate = new Date(Date.now() - daysBack * 86_400_000).toISOString().slice(0, 10);

    const response = await exa.search(SIGNAL_QUERIES[signal], {
      numResults,
      type: 'auto',
      startPublishedDate: startDate,
    });

    const results = response.results ?? [];
    let totalNegative = 0;
    let totalPositive = 0;
    let totalHighSeverity = 0;

    for (const item of results) {
      const { negative, positive, highSeverity } = scoreTitle(item.title ?? '');
      totalNegative += negative + highSeverity; // high-severity adds to negative
      totalPositive += positive;
      totalHighSeverity += highSeverity;
    }

    // Stress score: (negativeWeighted - positive) / results × 100, clamped 0-100
    const weightedNegative = totalNegative + totalHighSeverity; // high-severity counted twice
    const netStress = Math.max(0, weightedNegative - totalPositive);
    const stressScore = Math.min(100, Math.round((netStress / Math.max(results.length, 1)) * 25));

    const top4 = results.slice(0, 4);
    return {
      signal,
      stressScore,
      negativeCount: totalNegative,
      positiveCount: totalPositive,
      highSeverityCount: totalHighSeverity,
      headlines: top4.map((r) => r.title ?? '').filter(Boolean),
      urls: top4.map((r) => r.url ?? '').filter(Boolean),
      publishedDates: top4.map((r) => (r.publishedDate ?? '').slice(0, 10)),
    };
  } catch {
    return null;
  }
}

/**
 * Tavily fallback for news sentiment — Bing-indexed Indonesian portals.
 * Scores article titles + first 200 chars of content via same keyword logic as Exa.
 * Returns null if TAVILY_API_KEY not set or search fails.
 */
export async function searchNewsSentimentTavily(signal: NewsSentimentSignal, daysBack = 7, maxResults = 8): Promise<SentimentResult | null> {
  if (!process.env.TAVILY_API_KEY) return null;
  try {
    const { TavilySearchAPIWrapper } = await import('@langchain/tavily');
    const tavily = new TavilySearchAPIWrapper({ tavilyApiKey: process.env.TAVILY_API_KEY });

    const tavilyParams: Record<string, unknown> = {
      query: SIGNAL_QUERIES_TAVILY[signal],
      max_results: maxResults,
      time_range: daysBack <= 2 ? 'day' : daysBack <= 7 ? 'week' : 'month',
    };
    // geopolitical_risk: allow international press (AFR, SCMP, FT, Reuters) — no domain filter
    if (signal !== 'geopolitical_risk') {
      tavilyParams['include_domains'] = INDONESIAN_NEWS_DOMAINS;
    }
    const response = await (tavily as any).rawResults(tavilyParams);

    const results = (response.results ?? []) as Array<{ title?: string; url?: string; content?: string; published_date?: string }>;
    let totalNegative = 0;
    let totalPositive = 0;
    let totalHighSeverity = 0;

    for (const item of results) {
      // Score title + first 200 chars of content snippet for richer signal
      const text = (item.title ?? '') + ' ' + (item.content ?? '').slice(0, 200);
      const { negative, positive, highSeverity } = scoreTitle(text);
      totalNegative += negative + highSeverity;
      totalPositive += positive;
      totalHighSeverity += highSeverity;
    }

    const weightedNegative = totalNegative + totalHighSeverity;
    const netStress = Math.max(0, weightedNegative - totalPositive);
    const stressScore = Math.min(100, Math.round((netStress / Math.max(results.length, 1)) * 25));

    const top4 = results.slice(0, 4);
    return {
      signal,
      stressScore,
      negativeCount: totalNegative,
      positiveCount: totalPositive,
      highSeverityCount: totalHighSeverity,
      headlines: top4.map((r) => r.title ?? '').filter(Boolean),
      urls: top4.map((r) => r.url ?? '').filter(Boolean),
      publishedDates: top4.map((r) => (r.published_date ?? '').slice(0, 10)),
    };
  } catch {
    return null;
  }
}

/**
 * 48-hour breaking scan — higher numResults in compressed window.
 * Catches regional breaking news before national desks syndicate it.
 * Score is higher when a crisis just broke (12 recent results vs 8 over 7 days).
 */
export async function searchBreakingNewsSentiment(signal: 'food_pressure' | 'social_unrest'): Promise<SentimentResult | null> {
  const [exa, tavily] = await Promise.allSettled([
    searchNewsSentiment(signal, 2, 12),
    searchNewsSentimentTavily(signal, 2, 12),
  ]);
  const exaResult    = exa.status    === 'fulfilled' ? exa.value    : null;
  const tavilyResult = tavily.status === 'fulfilled' ? tavily.value : null;
  if (!exaResult && !tavilyResult) return null;
  // Return whichever has higher stress score (best-of-both in 48h window)
  if (!tavilyResult) return exaResult;
  if (!exaResult)    return tavilyResult;
  return exaResult.stressScore >= tavilyResult.stressScore ? exaResult : tavilyResult;
}

// ─── Seasonal context ──────────────────────────────────────────────────────

interface SeasonalEvent {
  name: string;
  // year: specific year only; undefined = every year (Natal/Tahun Baru are fixed-date)
  window: { year?: number; month: number; dayStart: number; dayEnd: number };
}

// Iduladha (10 Dzulhijjah) drifts ~11 days earlier each solar year — must be year-specific.
// Government sets date via rukyat; these are SKB/Kepmen confirmed dates + ±5d window.
// 2025: Jun 6  → Jun 1-15
// 2026: Jun 6  → Jun 1-15  (rukyat; hisab est. May 27)
// 2027: May 27 → May 22-31 + Jun 1-5
// 2028: May 16 → May 11-25
// Update each year when SKB 3 Menteri is published (biasanya Feb-Mar).
const SEASONAL_EVENTS: SeasonalEvent[] = [
  { name: 'Iduladha', window: { year: 2025, month: 6, dayStart: 1,  dayEnd: 15 } },
  { name: 'Iduladha', window: { year: 2026, month: 6, dayStart: 1,  dayEnd: 15 } },
  { name: 'Iduladha', window: { year: 2027, month: 5, dayStart: 22, dayEnd: 31 } },
  { name: 'Iduladha', window: { year: 2027, month: 6, dayStart: 1,  dayEnd: 5  } },
  { name: 'Iduladha', window: { year: 2028, month: 5, dayStart: 11, dayEnd: 25 } },
  { name: 'Natal/Tahun Baru', window: { month: 12, dayStart: 20, dayEnd: 31 } },
  { name: 'Tahun Baru',       window: { month: 1,  dayStart: 1,  dayEnd: 7  } },
];

/**
 * Returns seasonal event name if today is within a known food-price spike window.
 * Food price stress during these windows = partially expected (seasonal, lower political weight).
 */
export function detectSeasonalContext(): string | null {
  const now = new Date();
  const year  = now.getFullYear();
  const month = now.getMonth() + 1;
  const day   = now.getDate();
  for (const event of SEASONAL_EVENTS) {
    if (event.window.year !== undefined && event.window.year !== year) continue;
    if (event.window.month === month && day >= event.window.dayStart && day <= event.window.dayEnd) {
      return event.name;
    }
  }
  return null;
}
