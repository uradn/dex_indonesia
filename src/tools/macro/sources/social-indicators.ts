/**
 * Social & governance indicators (M11/M12):
 *   dpr_approval_pct        — DPR institutional approval (monthly survey)
 *   regional_conflict_score — Papua/separatism incident count (Exa weekly)
 *   press_freedom_rank      — RSF World Press Freedom Index (annual)
 *   bps_retail_sales_growth_pct — BI SPE retail sales growth (monthly)
 *   gini_coefficient        — BPS Gini (annual, March survey)
 *
 * Env overrides (always-wins pattern):
 *   DPR_APPROVAL_PCT, REGIONAL_CONFLICT_SCORE, PRESS_FREEDOM_RANK,
 *   BPS_RETAIL_SALES_GROWTH_PCT, GINI_COEFFICIENT
 */
import { upsertPoints } from '../time-series-db.js';
import type { MacroDataPoint } from '../types.js';

const TODAY = () => new Date().toISOString().slice(0, 10);
const NOW   = () => new Date().toISOString();

async function exaSearch(
  queries: string[],
  domains: string[],
  days: number,
): Promise<Array<{ title: string; text: string; url: string }>> {
  if (!process.env.EXASEARCH_API_KEY) return [];
  try {
    const { default: Exa } = await import('exa-js');
    const exa = new Exa(process.env.EXASEARCH_API_KEY);
    const startDate = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    const results: Array<{ title: string; text: string; url: string }> = [];
    for (const query of queries) {
      const resp = await exa.search(query, {
        numResults: 5, type: 'auto', startPublishedDate: startDate,
        includeDomains: domains,
        contents: { text: { maxCharacters: 2000 } },
      } as Parameters<typeof exa.search>[1]).catch(() => null);
      if (!resp) continue;
      for (const r of (resp.results ?? [])) {
        results.push({ title: r.title ?? '', text: (r as any).text ?? '', url: r.url ?? '' });
      }
    }
    return results;
  } catch { return []; }
}

function parseNumber(text: string, pats: RegExp[], min: number, max: number): number | null {
  for (const p of pats) {
    const m = text.match(p);
    if (m?.[1]) {
      const v = parseFloat(m[1].replace(',', '.'));
      if (!isNaN(v) && v >= min && v <= max) return v;
    }
  }
  return null;
}

/** DPR (Dewan Perwakilan Rakyat) approval rating — monthly survey. */
export async function fetchDprApproval(): Promise<MacroDataPoint | null> {
  const envVal = process.env.DPR_APPROVAL_PCT;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= 0 && val <= 100) {
      const pt: MacroDataPoint = {
        indicator: 'dpr_approval_pct', category: 'political', date: TODAY(),
        value: val, unit: '%', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  const results = await exaSearch(
    [
      'tingkat kepercayaan DPR survei 2026 persen',
      'DPR approval rating survey Indonesia 2026 percent',
      'survei Indikator Politik DPR kepercayaan masyarakat',
    ],
    ['indikator.or.id', 'saifulmujani.com', 'lsi.or.id', 'kompas.com', 'tempo.co', 'cnnindonesia.com', 'detik.com', 'antaranews.com', 'cnbcindonesia.com', 'bisnis.com'],
    60,
  );
  const pats = [
    /(?:kepercayaan|approval|kepuasan)\s+(?:terhadap\s+)?dpr[\s\S]{0,120}?([\d]+(?:[.,][\d]+)?)\s*%/i,
    /([\d]+(?:[.,][\d]+)?)\s*%[\s\S]{0,80}?(?:dpr|parlemen|legislatif)/i,
  ];
  for (const r of results) {
    const text = `${r.title} ${r.text}`;
    const val = parseNumber(text, pats, 10, 90);
    if (val != null) {
      const pt: MacroDataPoint = {
        indicator: 'dpr_approval_pct', category: 'political', date: TODAY(),
        value: val, unit: '%', source: r.url || 'exa_dpr_survey', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  return null;
}

/** Regional conflict score — count of Papua/separatism incidents (Exa weekly). */
export async function fetchRegionalConflictScore(): Promise<MacroDataPoint | null> {
  const envVal = process.env.REGIONAL_CONFLICT_SCORE;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= 0 && val <= 100) {
      const pt: MacroDataPoint = {
        indicator: 'regional_conflict_score', category: 'political', date: TODAY(),
        value: val, unit: 'score', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  const results = await exaSearch(
    [
      'Papua insiden kekerasan separatisme 2026',
      'KKB Papua TNI Polri operasi 2026',
      'separatisme Papua Merdeka serangan militer desember 2026',
    ],
    ['kompas.com', 'tempo.co', 'antaranews.com', 'cnnindonesia.com', 'detik.com', 'thejakartapost.com'],
    30,
  );
  // Score = incident count × 10, capped at 100; >3 incidents/30d = elevated (score ≥30)
  const incidentPats = [
    /(?:serangan|insiden|bentrokan|penembakan|korban|ditembak|tewas)/gi,
    /(?:kkb|tpnpb|opm|kelompok\s+bersenjata)/gi,
  ];
  let count = 0;
  const seenUrls = new Set<string>();
  for (const r of results) {
    if (seenUrls.has(r.url)) continue;
    seenUrls.add(r.url);
    const text = `${r.title} ${r.text}`;
    for (const p of incidentPats) {
      const matches = text.match(p);
      if (matches) count += Math.min(matches.length, 2);
    }
  }
  const score = Math.min(100, Math.round(count * 5));
  if (results.length > 0 || score > 0) {
    const pt: MacroDataPoint = {
      indicator: 'regional_conflict_score', category: 'political', date: TODAY(),
      value: score, unit: 'score_0_100', source: 'exa_incident_count', fetchedAt: NOW(),
    };
    await upsertPoints([pt]);
    return pt;
  }
  return null;
}

/** RSF Press Freedom rank (annual). Lower rank = better. Indonesia ~100/180. */
export async function fetchPressFreedomRank(): Promise<MacroDataPoint | null> {
  const envVal = process.env.PRESS_FREEDOM_RANK;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= 1 && val <= 200) {
      const pt: MacroDataPoint = {
        indicator: 'press_freedom_rank', category: 'political', date: TODAY(),
        value: val, unit: 'rank', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  const results = await exaSearch(
    [
      'Indonesia press freedom index RSF rank 2026',
      'kebebasan pers Indonesia RSF ranking 2026',
    ],
    ['rsf.org', 'thejakartapost.com', 'kompas.com', 'tempo.co'],
    400,
  );
  const pats = [
    /indonesia[\s\S]{0,80}?(?:rank(?:ed)?|peringkat|posisi)\s*(?:ke[-\s]?|#|no\.?\s*)?([\d]{2,3})/i,
    /(?:rank(?:ed)?|peringkat)\s*(?:ke[-\s]?|#|no\.?\s*)?([\d]{2,3})[\s\S]{0,80}?indonesia/i,
  ];
  for (const r of results) {
    const text = `${r.title} ${r.text}`;
    const val = parseNumber(text, pats, 50, 180);
    if (val != null) {
      const pt: MacroDataPoint = {
        indicator: 'press_freedom_rank', category: 'political', date: TODAY(),
        value: val, unit: 'rank', source: r.url || 'exa_rsf', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  return null;
}

/** BI Survei Penjualan Eceran (SPE) — monthly retail sales growth YoY %. */
export async function fetchRetailSalesGrowth(): Promise<MacroDataPoint | null> {
  const envVal = process.env.BPS_RETAIL_SALES_GROWTH_PCT;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= -30 && val <= 50) {
      const pt: MacroDataPoint = {
        indicator: 'bps_retail_sales_growth_pct', category: 'domestic', date: TODAY(),
        value: val, unit: '%', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  const results = await exaSearch(
    [
      'survei penjualan eceran BI pertumbuhan persen 2026',
      'BI retail sales survey SPE tumbuh persen bulan',
      'Bank Indonesia penjualan eceran growth terbaru',
    ],
    ['bi.go.id', 'bisnis.com', 'cnbcindonesia.com', 'kontan.co.id', 'katadata.co.id', 'antaranews.com'],
    60,
  );
  const pats = [
    /(?:penjualan\s+eceran|spe|retail\s+sales)[\s\S]{0,120}?([-]?[\d]+(?:[.,][\d]+)?)\s*%/i,
    /(?:tumbuh|naik|turun|growth)[\s\S]{0,60}?([-]?[\d]+(?:[.,][\d]+)?)\s*%[\s\S]{0,60}?(?:eceran|retail|spe)/i,
  ];
  for (const r of results) {
    const text = `${r.title} ${r.text}`;
    const val = parseNumber(text, pats, -30, 50);
    if (val != null) {
      const pt: MacroDataPoint = {
        indicator: 'bps_retail_sales_growth_pct', category: 'domestic', date: TODAY(),
        value: val, unit: '%', source: r.url || 'exa_spe', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  return null;
}

/** BPS Gini coefficient — annual (March survey). Indonesia ~0.37-0.40. */
export async function fetchGiniCoefficient(): Promise<MacroDataPoint | null> {
  const envVal = process.env.GINI_COEFFICIENT;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= 0.2 && val <= 0.7) {
      const pt: MacroDataPoint = {
        indicator: 'gini_coefficient', category: 'social', date: TODAY(),
        value: val, unit: 'ratio', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  const results = await exaSearch(
    [
      'koefisien gini Indonesia BPS 2025 2026',
      'Indonesia gini coefficient inequality BPS',
      'ketimpangan pendapatan gini Indonesia terbaru',
    ],
    ['bps.go.id', 'thejakartapost.com', 'kompas.com', 'worldbank.org', 'databoks.katadata.co.id'],
    400,
  );
  const pats = [
    /(?:gini|koefisien\s+gini)[\s\S]{0,80}?(0[.,][3-5][\d]{1,3})/i,
    /(0[.,][3-5][\d]{1,3})[\s\S]{0,50}?gini/i,
  ];
  for (const r of results) {
    const text = `${r.title} ${r.text}`;
    const val = parseNumber(text, pats, 0.25, 0.65);
    if (val != null) {
      const pt: MacroDataPoint = {
        indicator: 'gini_coefficient', category: 'social', date: TODAY(),
        value: val, unit: 'ratio', source: r.url || 'exa_gini', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  return null;
}
