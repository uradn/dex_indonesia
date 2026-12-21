/**
 * Monthly data refresh — auto-fetch BPS CPI/GDP/trade, BI cadev, S&P PMI, SULNI ULN/GDP,
 * ESDM HBA, SRBI outstanding.
 * Writes to time-series DB; dashboard picks up on next reload.
 *
 * Run manually: bun scripts/refresh-monthly-data.ts
 * Registered cron: 2nd/8th/16th of month 09:00 WIB (02:00 UTC).
 *   2nd  → CPI (released ~1st), PMI (released ~1st)
 *   8th  → cadev (released ~7th), HBA (released ~1st week), SRBI outstanding
 *   16th → trade balance (released ~15th), APBN revenue
 *
 * Dependencies: EXASEARCH_API_KEY (required). Reads BI_DNDF_OUTSTANDING_BN from env.
 */

import 'dotenv/config';
import { upsertPoints, getLastN } from '../src/tools/macro/time-series-db.js';
import type { MacroDataPoint } from '../src/tools/macro/types.js';

function parseNum(text: string, patterns: RegExp[]): number | null {
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const v = parseFloat(m[1].replace(',', '.'));
      if (!isNaN(v)) return v;
    }
  }
  return null;
}

// Use Grok (fast, good at extracting numbers from news text) to parse a value from search results.
// Falls back to regex if XAI_API_KEY not set or LLM call fails.
async function grokExtract(text: string, prompt: string, fallbackFn: () => number | null): Promise<number | null> {
  const key = process.env.XAI_API_KEY;
  if (!key) return fallbackFn();
  try {
    const res = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'grok-3-mini',
        messages: [
          { role: 'system', content: 'Extract a single numeric value from the text. Reply with ONLY the number (e.g. 3.19 or 49.8). If not found, reply: null' },
          { role: 'user', content: `${prompt}\n\nText:\n${text.slice(0, 4000)}` },
        ],
        temperature: 0,
        max_tokens: 20,
      }),
    });
    const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
    const raw = data.choices?.[0]?.message?.content?.trim() ?? 'null';
    if (raw === 'null') return fallbackFn();
    const v = parseFloat(raw.replace(',', '.'));
    return isNaN(v) ? fallbackFn() : v;
  } catch {
    return fallbackFn();
  }
}

function lastDayOfPrevMonth(): string {
  const d = new Date();
  d.setDate(0);
  return d.toISOString().slice(0, 10);
}

function latestGdpQuarterEnd(): string {
  const now = new Date();
  const mo = now.getMonth() + 1;
  const yr = now.getFullYear();
  // BPS release schedule: Q1 (Jan-Mar) →May 5, Q2 (Apr-Jun) →Aug 5, Q3 (Jul-Sep) →Nov 5, Q4 (Oct-Dec) →Feb 5
  if (mo >= 11) return `${yr}-09-30`;   // Nov-Dec → Q3 data
  if (mo >= 8)  return `${yr}-06-30`;   // Aug-Oct → Q2 data
  if (mo >= 5)  return `${yr}-03-31`;   // May-Jul → Q1 data
  if (mo >= 2)  return `${yr - 1}-12-31`; // Feb-Apr → Q4 prior year
  return `${yr - 1}-09-30`;              // Jan → Q3 prior year
}

async function searchExa(query: string, days = 50): Promise<string> {
  const key = process.env.EXASEARCH_API_KEY;
  if (!key) throw new Error('EXASEARCH_API_KEY not set');
  const { default: Exa } = await import('exa-js');
  const exa = new Exa(key);
  const startDate = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const res = await exa.searchAndContents(query, {
    numResults: 5,
    startPublishedDate: startDate,
    text: { maxCharacters: 3000 },
  } as Parameters<typeof exa.searchAndContents>[1]);
  return (res.results ?? []).map((r: { text?: string; title?: string }) => r.text ?? r.title ?? '').join('\n');
}

async function fetchCpi(): Promise<MacroDataPoint | null> {
  const text = await searchExa('BPS Indonesia inflasi CPI persen year-on-year yoy bulan terbaru 2026', 50);
  const val = await grokExtract(
    text,
    'What is the latest Indonesia CPI inflation rate YEAR-ON-YEAR (annual, YoY) in percent? NOT month-on-month change. For Indonesia in 2026 this is typically 2-5%. Return just the number (e.g. 3.01).',
    () => parseNum(text, [
      /inflasi.*?(\d+[.,]\d+)\s*(?:persen|%)[^\n]*(?:yoy|tahunan|year)/i,
      /annual inflation.*?(\d+[.,]\d+)\s*(?:percent|%)/i,
      /(\d+[.,]\d+)\s*(?:persen|percent)\s*(?:year.on.year|\(yoy\)|yoy)/i,
    ]),
  );
  if (val === null || val < 0.5 || val > 20) return null;
  const date = lastDayOfPrevMonth();
  console.log(`  CPI YoY: ${val}% → ${date}`);
  return { indicator: 'inflation_cpi_pct', category: 'regime', date, value: val, unit: '%', source: 'bps_exa', fetchedAt: new Date().toISOString() };
}

async function fetchGdp(): Promise<MacroDataPoint | null> {
  const text = await searchExa('BPS Indonesia GDP economic growth percent YoY quarterly 2026');
  const val = await grokExtract(
    text,
    'What is the latest Indonesia GDP growth rate year-on-year (YoY) in percent for the most recent quarter? Return just the number.',
    () => parseNum(text, [
      /economy.*?grew.*?(\d+[.,]\d+)\s*(?:percent|%)[^\n]*(?:y.on.y|yoy)/i,
      /(?:tumbuh|pertumbuhan).*?(\d+[.,]\d+)\s*(?:persen|%)[^\n]*(?:yoy|tahunan)/i,
      /(\d+[.,]\d+)\s*(?:persen|percent)[^\n]*(?:q\d|kuartal|quarter)/i,
    ]),
  );
  if (val === null || val < -5 || val > 15) return null;
  const date = latestGdpQuarterEnd();
  console.log(`  GDP YoY: ${val}% → ${date}`);
  return { indicator: 'gdp_growth_pct', category: 'regime', date, value: val, unit: '%', source: 'bps_exa', fetchedAt: new Date().toISOString() };
}

async function fetchCadev(): Promise<MacroDataPoint | null> {
  const text = await searchExa('Bank Indonesia cadangan devisa cadev miliar dolar posisi akhir bulan 2026');
  const val = await grokExtract(
    text,
    'What is the latest Bank Indonesia foreign exchange reserves (cadangan devisa) in USD billion? Return just the number (e.g. 146.5).',
    () => parseNum(text, [
      /cadev.*?(\d{3}[.,]\d)\s*miliar/i,
      /cadangan devisa.*?(\d{3}[.,]\d)\s*(?:miliar|billion)/i,
      /(\d{3}[.,]\d)\s*(?:miliar|billion)\s*(?:dolar|dollar)/i,
      /reserves.*?(\d{3}[.,]\d)\s*(?:bn|billion)/i,
    ]),
  );
  if (val === null || val < 50 || val > 300) return null;
  const date = lastDayOfPrevMonth();
  console.log(`  Cadev: $${val}bn → ${date}`);
  return { indicator: 'bi_fx_reserves_bn', category: 'bop', date, value: val, unit: 'bn_USD', source: 'bi_exa', fetchedAt: new Date().toISOString() };
}

async function fetchPmi(): Promise<MacroDataPoint | null> {
  const text = await searchExa('Indonesia S&P Global manufacturing PMI index latest month 2026');
  const val = await grokExtract(
    text,
    'What is the latest Indonesia S&P Global manufacturing PMI index value? Return just the number (e.g. 49.8).',
    () => parseNum(text, [
      /PMI.*?(\d{2}[.,]\d)/i,
      /(\d{2}[.,]\d)\s*(?:in|pada|points?)[^\n]*(?:August|September|October|November|Agustus|September|Oktober)/i,
      /purchasing managers.{0,30}(\d{2}[.,]\d)/i,
    ]),
  );
  if (val === null || val < 20 || val > 80) return null;
  const date = lastDayOfPrevMonth();
  console.log(`  PMI: ${val} → ${date}`);
  return { indicator: 'indonesia_pmi_manufacturing', category: 'regime', date, value: val, unit: 'index', source: 'sp_global_exa', fetchedAt: new Date().toISOString() };
}

async function fetchUlnGdp(): Promise<MacroDataPoint | null> {
  const text = await searchExa('Indonesia utang luar negeri ULN rasio PDB persen SULNI BI 2026');
  const val = await grokExtract(
    text,
    'What is the latest Indonesia external debt (ULN) to GDP ratio in percent? Return just the number (e.g. 30.5).',
    () => parseNum(text, [
      /rasio ULN.*?(\d{2}[.,]\d)\s*(?:persen|%)/i,
      /ULN.*?(?:GDP|PDB).*?(\d{2}[.,]\d)\s*(?:persen|%)/i,
      /external debt.*?(\d{2}[.,]\d)\s*(?:percent|%)[^\n]*(?:gdp|pdb)/i,
      /(\d{2}[.,]\d)\s*(?:persen|%)[^\n]*(?:PDB|GDP)/i,
    ]),
  );
  if (val === null || val < 5 || val > 80) return null;
  const date = latestGdpQuarterEnd();
  console.log(`  ULN/GDP: ${val}% → ${date}`);
  return { indicator: 'uln_gdp_ratio_pct', category: 'uln', date, value: val, unit: '%', source: 'bi_sulni_exa', fetchedAt: new Date().toISOString() };
}

async function fetchCpo(): Promise<MacroDataPoint | null> {
  const text = await searchExa('CPO crude palm oil price USD per metric ton World Bank Pink Sheet 2026');
  const val = await grokExtract(
    text,
    'What is the latest crude palm oil (CPO) price in USD per metric ton from World Bank Pink Sheet? Return just the number (e.g. 1117).',
    () => parseNum(text, [
      /palm oil.*?\$?\s*(\d{3,4}(?:[.,]\d{1,2})?)\s*(?:\/mt|per metric ton|USD\/MT)/i,
      /CPO.*?\$?\s*(\d{3,4}(?:[.,]\d{1,2})?)\s*(?:\/mt|per metric ton)/i,
      /(\d{3,4}(?:[.,]\d{1,2})?)\s*USD.*?palm oil/i,
    ]),
  );
  if (val === null || val < 400 || val > 2500) return null;
  // Outlier guard: reject if >50% drop from recent average (bad Exa parse protection)
  const recent = await getLastN('cpo_price_myr', 6);
  if (recent.length >= 3) {
    const avgRecent = recent.reduce((s, p) => s + p.value, 0) / recent.length;
    if (val < avgRecent * 0.5) {
      console.log(`  CPO: rejected outlier $${val}/MT (avg recent $${avgRecent.toFixed(0)})`);
      return null;
    }
  }
  // World Bank Pink Sheet monthly — use first of current month
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  console.log(`  CPO: $${val}/MT → ${date}`);
  return { indicator: 'cpo_price_myr', category: 'commodity', date, value: val, unit: 'USD/MT', source: 'worldbank_pinksheet_exa', fetchedAt: new Date().toISOString() };
}

async function fetchUnemployment(): Promise<MacroDataPoint | null> {
  const text = await searchExa('BPS Indonesia tingkat pengangguran terbuka TPT persen Agustus Februari 2026');
  const val = await grokExtract(
    text,
    'What is the latest Indonesia open unemployment rate (TPT - Tingkat Pengangguran Terbuka) in percent? BPS publishes twice yearly (Feb and Aug). Return just the number (e.g. 4.82).',
    () => parseNum(text, [
      /tingkat pengangguran terbuka.*?(\d[.,]\d{2})\s*(?:persen|%)/i,
      /TPT.*?(\d[.,]\d{2})\s*(?:persen|%)/i,
      /pengangguran.*?(\d[.,]\d{2})\s*(?:persen|%)/i,
      /unemployment rate.*?(\d[.,]\d{2})\s*(?:percent|%)/i,
    ]),
  );
  if (val === null || val < 1 || val > 20) return null;
  // BPS publishes Feb (data Feb) and Aug (data Aug) — use current year Aug or last Feb
  const now = new Date();
  const month = now.getMonth() + 1; // 1-12
  const year = now.getFullYear();
  const date = month >= 8 ? `${year}-08-01` : `${year}-02-01`;
  console.log(`  Unemployment (TPT): ${val}% → ${date}`);
  return { indicator: 'unemployment_rate_pct', category: 'pangan', date, value: val, unit: '%', source: 'bps_exa', fetchedAt: new Date().toISOString() };
}

async function fetchSubsidiEnergi(): Promise<MacroDataPoint | null> {
  const text = await searchExa('Kemenkeu APBN realisasi subsidi energi BBM listrik triliun rupiah 2026');
  const val = await grokExtract(
    text,
    'What is the latest year-to-date realization of Indonesia energy subsidy (subsidi energi) in trillion rupiah (triliun rupiah) for 2026? This includes BBM and electricity subsidies. Return just the number (e.g. 233.5).',
    () => parseNum(text, [
      /subsidi energi.*?(?:Rp|IDR)?\s*(\d{2,3}[.,]\d)\s*(?:triliun|T\b)/i,
      /(\d{2,3}[.,]\d)\s*triliun.*?subsidi energi/i,
      /realisasi subsidi.*?(\d{2,3}[.,]\d)\s*(?:triliun|T\b)/i,
    ]),
  );
  if (val === null || val < 10 || val > 1000) return null;
  const date = new Date().toISOString().slice(0, 10);
  console.log(`  Subsidi Energi YTD: Rp${val}T → ${date}`);
  return { indicator: 'subsidi_energi_ytd_idr_t', category: 'fiscal', date, value: val, unit: 'IDR trillion YTD', source: 'kemenkeu_apbn_exa', fetchedAt: new Date().toISOString() };
}

async function fetchTradeBalance(): Promise<MacroDataPoint | null> {
  // BPS releases trade data ~15th of following month; run on 16th → need 50d window to find data
  const text = await searchExa('BPS neraca perdagangan Indonesia surplus defisit miliar dolar Oktober November 2026', 50);
  const val = await grokExtract(
    text,
    'What is the latest Indonesia MONTHLY trade balance (neraca perdagangan bulanan) in USD billion for the most recent single month (not cumulative YTD)? Positive = surplus, negative = deficit. Return just the number (e.g. 1.65).',
    () => parseNum(text, [
      /surplus.*?USD?\s*(\d+[.,]\d+)\s*(?:miliar|billion)/i,
      /neraca perdagangan.*?(\d+[.,]\d+)\s*(?:miliar|billion)/i,
      /trade balance.*?(\d+[.,]\d+)\s*(?:billion|bn)/i,
    ]),
  );
  if (val === null || Math.abs(val) > 20) return null;
  // Use last day of month-before-last (BPS releases ~15th of following month)
  const d = new Date();
  d.setDate(0); d.setDate(0); // 2 months back
  const date = new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
  console.log(`  Trade Balance: $${val}bn → ${date}`);
  return { indicator: 'trade_balance_bn', category: 'bop', date, value: val, unit: 'bn_USD', source: 'bps_exa', fetchedAt: new Date().toISOString() };
}

async function fetchHba(): Promise<MacroDataPoint | null> {
  const text = await searchExa('ESDM HBA harga batubara acuan Desember 2026 USD per ton Kementerian ESDM');
  const val = await grokExtract(
    text,
    'What is the latest HBA (Harga Batubara Acuan) benchmark coal price in USD per ton set by Indonesia ESDM? Return just the number (e.g. 136.48).',
    () => parseNum(text, [
      /HBA.*?USD\s*(\d{2,3}[.,]\d+)\s*(?:per ton|\/ton)/i,
      /batubara acuan.*?USD?\s*(\d{2,3}[.,]\d+)/i,
      /(\d{2,3}[.,]\d+)\s*(?:USD|dolar).*?(?:ton|per ton)/i,
    ]),
  );
  if (val === null || val < 50 || val > 400) return null;
  // ESDM releases HBA twice monthly (1st and 15th); use 1st of current month
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  console.log(`  HBA: $${val}/ton → ${date}`);
  return { indicator: 'hba_price_usd_ton', category: 'commodity', date, value: val, unit: 'USD/ton', source: 'esdm_exa', fetchedAt: new Date().toISOString() };
}

async function fetchSrbiOutstandingExa(): Promise<MacroDataPoint | null> {
  const text = await searchExa('Bank Indonesia SRBI Sekuritas Rupiah outstanding beredar Desember 2026 triliun rupiah', 20);
  const val = await grokExtract(
    text,
    'What is the latest SRBI (Sekuritas Rupiah Bank Indonesia) outstanding balance (saldo beredar) in trillion rupiah (triliun rupiah)? Return just the number (e.g. 962.7).',
    () => parseNum(text, [
      /SRBI.*?(?:outstanding|beredar|saldo).*?(\d{3,4}[.,]\d)\s*triliun/i,
      /(\d{3,4}[.,]\d)\s*triliun.*?SRBI/i,
      /SRBI.*?Rp\s*(\d{3,4}[.,]\d)\s*T\b/i,
    ]),
  );
  if (val === null || val < 100 || val > 3000) return null;
  const date = new Date().toISOString().slice(0, 10);
  console.log(`  SRBI Outstanding: Rp${val}T → ${date}`);
  return { indicator: 'srbi_outstanding_trn_idr', category: 'fx_defense', date, value: val, unit: 'IDR_trn', source: 'bi_exa', fetchedAt: new Date().toISOString() };
}

async function main() {
  console.log('=== Monthly Data Refresh — Indonesia Macro ===');
  console.log(`Run: ${new Date().toISOString()}\n`);

  const FETCH_NAMES = ['CPI','GDP','Cadev','PMI','ULN/GDP','Unemployment','SubsidiEnergi','CPO','TradeBalance','HBA','SrbiOutstanding'];
  const results = await Promise.allSettled([
    fetchCpi(), fetchGdp(), fetchCadev(), fetchPmi(), fetchUlnGdp(),
    fetchUnemployment(), fetchSubsidiEnergi(), fetchCpo(),
    fetchTradeBalance(), fetchHba(), fetchSrbiOutstandingExa(),
  ]);
  const points: MacroDataPoint[] = results
    .filter((r): r is PromiseFulfilledResult<MacroDataPoint | null> => r.status === 'fulfilled')
    .map(r => r.value)
    .filter((p): p is MacroDataPoint => p !== null);

  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      console.error(`  ✗ ${FETCH_NAMES[i]} failed: ${r.reason}`);
    }
  });

  if (points.length === 0) {
    console.error('\nNo data points fetched — check EXASEARCH_API_KEY.');
    process.exit(1);
  }

  await upsertPoints(points);
  console.log(`\n✓ Saved ${points.length}/${FETCH_NAMES.length} indicators to DB`);

  // Auto-recompute G-G ratio if cadev updated
  const newCadev = points.find(p => p.indicator === 'bi_fx_reserves_bn');
  if (newCadev) {
    const ST_ULN_BN = 70.1; // update quarterly from SULNI
    const DNDF_BN = parseFloat(process.env.BI_DNDF_OUTSTANDING_BN ?? '8');
    const gg = parseFloat((newCadev.value / ST_ULN_BN).toFixed(2));
    await upsertPoints([{
      indicator: 'greenspan_guidotti', category: 'uln',
      date: newCadev.date, value: gg, unit: 'ratio',
      source: 'derived', fetchedAt: new Date().toISOString(),
    }]);
    console.log(`  greenspan_guidotti: ${gg}x (cadev $${newCadev.value}bn / ST $${ST_ULN_BN}bn)`);
    console.log(`  effective_reserves: $${(newCadev.value - DNDF_BN).toFixed(1)}bn (−DNDF $${DNDF_BN}bn)`);
  }

  console.log('\n✓ Done. Reload dashboard to see updated values.');
}

main().catch(err => { console.error(err); process.exit(1); });
