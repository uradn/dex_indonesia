/**
 * Refresh all 13 new indicators added Dec 2026.
 * Run manually or add to cron after morning-check completes.
 *
 *   bun scripts/refresh-new-indicators.ts
 *   bun scripts/refresh-new-indicators.ts --dry-run   # list only, no fetch
 */
import { upsertPoints, getLatestPoint } from '../src/tools/macro/time-series-db.js';
import { closeBrowser } from '../src/tools/macro/sources/playwright-browser.js';

const DRY = process.argv.includes('--dry-run');
const TODAY = () => new Date().toISOString().slice(0, 10);
const NOW   = () => new Date().toISOString();

type Result = { indicator: string; value: number | null; source: string; status: 'ok' | 'fail' | 'skip' };
const results: Result[] = [];

function row(r: Result) {
  const icon = r.status === 'ok' ? '✅' : r.status === 'skip' ? '⏭️' : '❌';
  const val  = r.value != null ? String(r.value) : 'null';
  console.log(`  ${icon}  ${r.indicator.padEnd(36)} ${val.padStart(12)}  ${r.source}`);
}

async function run() {
  console.log('\n=== refresh-new-indicators ===', new Date().toISOString(), '\n');

  if (DRY) {
    const names = [
      'nickel_lme_price_usd_ton','cds_1y_bps','ihsg_volume_daily',
      'ihsg_realized_vol_30d_pct','sbn_ytd_issuance_pct','fdi_net_bn_quarterly',
      'puab_on_rate_pct','bpdpks_fund_balance_idr_t','dpr_approval_pct',
      'regional_conflict_score','press_freedom_rank','bps_retail_sales_growth_pct',
      'gini_coefficient',
    ];
    for (const n of names) {
      const p = await getLatestPoint(n);
      console.log(`  ${n.padEnd(36)} last=${p?.date ?? 'none'}  val=${p?.value ?? 'n/a'}`);
    }
    return;
  }

  // ── 1. IHSG volume + realized vol (computed from DB) ──────────────────────
  {
    const { Database } = await import('bun:sqlite');
    const db = new Database('/Users/victoriuselvino/Downloads/dexter/.dexter/macro/macro.db');

    // ihsg_volume_daily: already written by idx-closing-check.ts; check last value
    const vol = db.query<{ date: string; value: number }, []>(
      `SELECT date, value FROM macro_series WHERE indicator='ihsg_volume_daily' ORDER BY date DESC LIMIT 1`
    ).get();
    results.push({ indicator: 'ihsg_volume_daily', value: vol?.value ?? null,
      source: 'idx_closing_check_cron', status: vol ? 'skip' : 'fail' });

    // ihsg_realized_vol_30d_pct: compute from last 35 ihsg_close_daily
    const closes = db.query<{ date: string; value: number }, []>(
      `SELECT date, value FROM macro_series WHERE indicator='ihsg_close_daily' ORDER BY date DESC LIMIT 35`
    ).all().reverse();

    if (closes.length >= 20) {
      const prices = closes.map(r => r.value);
      const logRets = prices.slice(1).map((p, i) => Math.log(p / prices[i]));
      const mean = logRets.reduce((a, b) => a + b, 0) / logRets.length;
      const variance = logRets.reduce((a, b) => a + (b - mean) ** 2, 0) / (logRets.length - 1);
      const annualVol = Math.sqrt(variance * 252) * 100;
      const latestDate = closes[closes.length - 1].date;
      await upsertPoints([{
        indicator: 'ihsg_realized_vol_30d_pct', category: 'market', date: latestDate,
        value: parseFloat(annualVol.toFixed(2)), unit: '%', source: 'computed_ihsg_close_daily',
        fetchedAt: NOW(),
      }]);
      results.push({ indicator: 'ihsg_realized_vol_30d_pct', value: parseFloat(annualVol.toFixed(2)),
        source: 'computed', status: 'ok' });
    } else {
      results.push({ indicator: 'ihsg_realized_vol_30d_pct', value: null,
        source: 'insufficient_data', status: 'fail' });
    }
    db.close();
  }

  // ── 2. CDS 1Y (WGB Playwright) ────────────────────────────────────────────
  try {
    const { fetchCds1yWgb } = await import('../src/tools/macro/sources/sovereign-scraper.js');
    const pt = await fetchCds1yWgb();
    results.push({ indicator: 'cds_1y_bps', value: pt?.value ?? null,
      source: pt?.source ?? 'wgb', status: pt ? 'ok' : 'fail' });
  } catch (e) {
    results.push({ indicator: 'cds_1y_bps', value: null, source: String(e), status: 'fail' });
  }

  // ── 3. PUAB O/N (Exa) ─────────────────────────────────────────────────────
  try {
    const { fetchPuabOnRate } = await import('../src/tools/macro/sources/bi.js');
    const pt = await fetchPuabOnRate();
    results.push({ indicator: 'puab_on_rate_pct', value: pt?.value ?? null,
      source: pt?.source ?? 'bi_exa', status: pt ? 'ok' : 'fail' });
  } catch (e) {
    results.push({ indicator: 'puab_on_rate_pct', value: null, source: String(e), status: 'fail' });
  }

  // ── 4. Nickel LME ─────────────────────────────────────────────────────────
  try {
    const { fetchNickelLmePrice } = await import('../src/tools/macro/sources/fiscal-extra.js');
    const pt = await fetchNickelLmePrice();
    results.push({ indicator: 'nickel_lme_price_usd_ton', value: pt?.value ?? null,
      source: pt?.source ?? 'exa', status: pt ? 'ok' : 'fail' });
  } catch (e) {
    results.push({ indicator: 'nickel_lme_price_usd_ton', value: null, source: String(e), status: 'fail' });
  }

  // ── 5. SBN issuance % ─────────────────────────────────────────────────────
  try {
    const { fetchSbnYtdIssuancePct } = await import('../src/tools/macro/sources/fiscal-extra.js');
    const pt = await fetchSbnYtdIssuancePct();
    results.push({ indicator: 'sbn_ytd_issuance_pct', value: pt?.value ?? null,
      source: pt?.source ?? 'exa', status: pt ? 'ok' : 'fail' });
  } catch (e) {
    results.push({ indicator: 'sbn_ytd_issuance_pct', value: null, source: String(e), status: 'fail' });
  }

  // ── 6. BPDPKS fund balance ────────────────────────────────────────────────
  try {
    const { fetchBpdpksFundBalance } = await import('../src/tools/macro/sources/fiscal-extra.js');
    const pt = await fetchBpdpksFundBalance();
    results.push({ indicator: 'bpdpks_fund_balance_idr_t', value: pt?.value ?? null,
      source: pt?.source ?? 'exa', status: pt ? 'ok' : 'fail' });
  } catch (e) {
    results.push({ indicator: 'bpdpks_fund_balance_idr_t', value: null, source: String(e), status: 'fail' });
  }

  // ── 7. FDI quarterly ──────────────────────────────────────────────────────
  try {
    const { fetchFdiNetQuarterly } = await import('../src/tools/macro/sources/fiscal-extra.js');
    const pt = await fetchFdiNetQuarterly();
    results.push({ indicator: 'fdi_net_bn_quarterly', value: pt?.value ?? null,
      source: pt?.source ?? 'exa', status: pt ? 'ok' : 'fail' });
  } catch (e) {
    results.push({ indicator: 'fdi_net_bn_quarterly', value: null, source: String(e), status: 'fail' });
  }

  // ── 8-13. Social indicators ───────────────────────────────────────────────
  try {
    const {
      fetchDprApproval, fetchRegionalConflictScore, fetchPressFreedomRank,
      fetchRetailSalesGrowth, fetchGiniCoefficient,
    } = await import('../src/tools/macro/sources/social-indicators.js');

    const socialFetches: Array<[string, () => Promise<{ value: number } | null>]> = [
      ['dpr_approval_pct',            fetchDprApproval],
      ['regional_conflict_score',     fetchRegionalConflictScore],
      ['press_freedom_rank',          fetchPressFreedomRank],
      ['bps_retail_sales_growth_pct', fetchRetailSalesGrowth],
      ['gini_coefficient',            fetchGiniCoefficient],
    ];
    for (const [name, fn] of socialFetches) {
      try {
        const pt = await fn();
        results.push({ indicator: name, value: pt?.value ?? null,
          source: 'social_indicators', status: pt ? 'ok' : 'fail' });
      } catch (e) {
        results.push({ indicator: name, value: null, source: String(e), status: 'fail' });
      }
    }
  } catch (e) {
    console.error('social-indicators import error:', e);
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('Results:\n');
  results.forEach(row);
  const ok   = results.filter(r => r.status === 'ok').length;
  const fail = results.filter(r => r.status === 'fail').length;
  console.log(`\nSummary: ${ok} ok | ${fail} failed | ${results.length} total`);

  await closeBrowser().catch(() => {});
}

run().catch(e => { console.error(e); process.exit(1); });
