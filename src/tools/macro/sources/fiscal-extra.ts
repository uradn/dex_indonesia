/**
 * Fiscal supplementary indicators:
 *   sbn_ytd_issuance_pct     — SBN YTD issuance as % of annual target (DJPPR)
 *   bpdpks_fund_balance_idr_t — BPDPKS CPO levy fund balance (IDR triliun)
 *   fdi_net_bn_quarterly      — FDI net inflows quarterly (USD billion, BKPM)
 *   nickel_lme_price_usd_ton  — LME nickel spot price (USD/ton)
 *
 * Env overrides: SBN_YTD_ISSUANCE_PCT, BPDPKS_FUND_BALANCE_IDR_T,
 *                FDI_NET_BN_QUARTERLY, NICKEL_LME_PRICE_USD_TON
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

/** SBN YTD issuance vs annual target (% of pagu). DJPPR quarterly konpers. */
export async function fetchSbnYtdIssuancePct(): Promise<MacroDataPoint | null> {
  const envVal = process.env.SBN_YTD_ISSUANCE_PCT;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= 0 && val <= 200) {
      const pt: MacroDataPoint = {
        indicator: 'sbn_ytd_issuance_pct', category: 'fiscal', date: TODAY(),
        value: val, unit: '%', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  const results = await exaSearch(
    [
      'realisasi penerbitan SBN 2026 persen target DJPPR',
      'SBN gross issuance 2026 pagu persen Kemenkeu',
      'Surat Berharga Negara penerbitan ytd 2026 persen realisasi',
    ],
    ['djppr.kemenkeu.go.id', 'kemenkeu.go.id', 'bisnis.com', 'kontan.co.id', 'cnbcindonesia.com', 'katadata.co.id'],
    60,
  );
  const pats = [
    /(?:realisasi|penerbitan|issuance)\s+(?:sbn|surat\s+berharga)[\s\S]{0,120}?([\d]+(?:[.,][\d]+)?)\s*%/i,
    /([\d]+(?:[.,][\d]+)?)\s*%[\s\S]{0,80}?(?:target|pagu)[\s\S]{0,40}?sbn/i,
  ];
  for (const r of results) {
    const text = `${r.title} ${r.text}`;
    const val = parseNumber(text, pats, 10, 150);
    if (val != null) {
      const pt: MacroDataPoint = {
        indicator: 'sbn_ytd_issuance_pct', category: 'fiscal', date: TODAY(),
        value: val, unit: '%', source: r.url || 'exa_sbn_issuance', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  return null;
}

/** BPDPKS CPO levy fund balance (IDR triliun). B50 mandate sustainability. */
export async function fetchBpdpksFundBalance(): Promise<MacroDataPoint | null> {
  const envVal = process.env.BPDPKS_FUND_BALANCE_IDR_T;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= 0 && val <= 200) {
      const pt: MacroDataPoint = {
        indicator: 'bpdpks_fund_balance_idr_t', category: 'fiscal', date: TODAY(),
        value: val, unit: 'IDR_trn', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  const results = await exaSearch(
    [
      'BPDPKS dana kelolaan saldo 2026 triliun',
      'BPDP sawit pungutan ekspor saldo dana 2026',
      'BPDPKS fund balance CPO levy triliun',
    ],
    ['bpdpks.or.id', 'pertanian.go.id', 'bisnis.com', 'kontan.co.id', 'cnbcindonesia.com', 'sawit.or.id'],
    120,
  );
  const pats = [
    /(?:dana|saldo|balance|kelolaan)[\s\S]{0,120}?([\d]+(?:[.,][\d]+)?)\s*(?:triliun|T\b)/i,
    /([\d]+(?:[.,][\d]+)?)\s*(?:triliun|T\b)[\s\S]{0,80}?(?:bpdpks|dana\s+sawit|pungutan)/i,
  ];
  for (const r of results) {
    const text = `${r.title} ${r.text}`;
    const val = parseNumber(text, pats, 0.5, 200);
    if (val != null) {
      const pt: MacroDataPoint = {
        indicator: 'bpdpks_fund_balance_idr_t', category: 'fiscal', date: TODAY(),
        value: val, unit: 'IDR_trn', source: r.url || 'exa_bpdpks', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  return null;
}

/** BKPM FDI net inflows quarterly (USD billion). BKPM quarterly press release. */
export async function fetchFdiNetQuarterly(): Promise<MacroDataPoint | null> {
  const envVal = process.env.FDI_NET_BN_QUARTERLY;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= -50 && val <= 100) {
      const pt: MacroDataPoint = {
        indicator: 'fdi_net_bn_quarterly', category: 'bop', date: TODAY(),
        value: val, unit: 'USD_bn', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  const results = await exaSearch(
    [
      'realisasi investasi BKPM triwulan III 2026 miliar dolar',
      'FDI Indonesia 2026 BKPM quarterly billion USD',
      'penanaman modal asing langsung Indonesia 2026 triwulan',
    ],
    ['bkpm.go.id', 'bkpm.id', 'bisnis.com', 'kontan.co.id', 'cnbcindonesia.com', 'thejakartapost.com', 'antaranews.com'],
    120,
  );
  const pats = [
    /(?:pma|fdi|foreign\s+direct\s+investment|penanaman\s+modal\s+asing)[\s\S]{0,120}?(?:USD\s+)?([\d]+(?:[.,][\d]+)?)\s*(?:miliar|billion|B\b)/i,
    /([\d]+(?:[.,][\d]+)?)\s*(?:miliar|billion)\s+(?:USD|dolar)[\s\S]{0,80}?(?:pma|fdi|investasi\s+asing)/i,
  ];
  for (const r of results) {
    const text = `${r.title} ${r.text}`;
    const val = parseNumber(text, pats, 0.5, 80);
    if (val != null) {
      const pt: MacroDataPoint = {
        indicator: 'fdi_net_bn_quarterly', category: 'bop', date: TODAY(),
        value: val, unit: 'USD_bn', source: r.url || 'exa_bkpm', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }
  return null;
}

/** LME Nickel spot price (USD/ton). Indonesia #1 global producer. */
export async function fetchNickelLmePrice(): Promise<MacroDataPoint | null> {
  const envVal = process.env.NICKEL_LME_PRICE_USD_TON;
  if (envVal) {
    const val = parseFloat(envVal);
    if (!isNaN(val) && val >= 5_000 && val <= 100_000) {
      const pt: MacroDataPoint = {
        indicator: 'nickel_lme_price_usd_ton', category: 'commodity', date: TODAY(),
        value: val, unit: 'USD/ton', source: 'env_manual', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  }

  // Try Yahoo Finance NI=F (CME nickel futures)
  try {
    const yf = await import('yahoo-finance2').then((m: { default: { quote: (t: string) => Promise<{ regularMarketPrice?: number }> } }) => m.default);
    const q = await yf.quote('NI=F').catch(() => null) as { regularMarketPrice?: number } | null;
    if (q?.regularMarketPrice && q.regularMarketPrice > 5_000) {
      const pt: MacroDataPoint = {
        indicator: 'nickel_lme_price_usd_ton', category: 'commodity', date: TODAY(),
        value: q.regularMarketPrice, unit: 'USD/ton', source: 'yahoo_NI_F', fetchedAt: NOW(),
      };
      await upsertPoints([pt]);
      return pt;
    }
  } catch { /* fallback */ }

  // Exa news fallback
  const results = await exaSearch(
    [
      'LME nickel price USD per ton today 2026',
      'harga nikel LME USD per ton terbaru 2026',
      'nickel spot price USD metric ton December 2026',
    ],
    ['lme.com', 'mining.com', 'metal.com', 'kitco.com', 'investing.com', 'cnbcindonesia.com', 'bisnis.com', 'cnbc.com'],
    7,
  );
  const pats = [
    /nickel[\s\S]{0,80}?\$?([\d][,\d]*(?:[.,][\d]+)?)\s*(?:per\s+(?:metric\s+)?ton|\/(?:mt|t)\b)/i,
    /\$?([\d][,\d]*(?:[.,][\d]+)?)\s*(?:per\s+(?:metric\s+)?ton|\/(?:mt|t)\b)[\s\S]{0,50}?nickel/i,
  ];
  for (const r of results) {
    const text = `${r.title} ${r.text}`.replace(/,/g, '');
    for (const p of pats) {
      const m = text.match(p);
      if (m?.[1]) {
        const v = parseFloat(m[1].replace(',', ''));
        if (!isNaN(v) && v >= 5_000 && v <= 100_000) {
          const pt: MacroDataPoint = {
            indicator: 'nickel_lme_price_usd_ton', category: 'commodity', date: TODAY(),
            value: v, unit: 'USD/ton', source: r.url || 'exa_nickel', fetchedAt: NOW(),
          };
          await upsertPoints([pt]);
          return pt;
        }
      }
    }
  }
  return null;
}
