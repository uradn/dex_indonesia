/**
 * IDX (Indonesia Stock Exchange) data scrapers.
 *
 * Foreign Net Flow: daily IDR billion foreign buy/sell balance on IDX equity market.
 * Positive = net buy (inflow). Negative = net sell (outflow).
 *
 * Source priority:
 *   1. CNBC Indonesia market page (cnbcindonesia.com — plain fetch, daily close headline)
 *   2. IDX GetStockSummary direct (idx.co.id/primary/TradingSummary) via:
 *        a. FlareSolverr (if FLARESOLVERR_URL set — docker run -p 8191:8191 ghcr.io/flaresolverr/flaresolverr:latest)
 *        b. curl-impersonate binary (if installed — brew install curl-impersonate)
 *   3. EODHD macro indicator API (eodhd.com — no foreign-flow series; placeholder)
 *   4. IDX JSON API endpoints (idx.co.id — frequently 403)
 *   5. IDX market summary Playwright scrape (idx.co.id — JS-rendered, last resort)
 *
 * Note: values in IDR billion. Typical daily range ±500–3000 IDR bn.
 * Monthly cumulative > -5000 IDR bn = significant exit signal.
 */
import type { MacroDataPoint } from '../types.js';
import { fetchRenderedTextWithBrowser } from './playwright-browser.js';
import { spawnSync } from 'node:child_process';

const NOW = () => new Date().toISOString();
const TODAY = () => new Date().toISOString().slice(0, 10);

const IDX_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/html, */*',
  'Referer': 'https://www.idx.co.id/',
};

/**
 * CNBC Indonesia market page scrape — primary source.
 * cnbcindonesia.com/market publishes daily end-of-session foreign net buy/sell
 * in article headlines, e.g. "Tutup Perdagangan dengan Net Sell Rp1,27 T".
 * Plain fetch, no Playwright, no auth required.
 *
 * Sign convention: Net Sell → negative IDR bn. Net Buy → positive IDR bn.
 * Indonesian number format: comma = decimal separator ("1,27" = 1.27 trillion).
 */
async function fetchIdxForeignFlowCnbcIndonesia(): Promise<number | null> {
  try {
    const res = await fetch('https://www.cnbcindonesia.com/market', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,*/*',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const html = await res.text();

    // Extract candidate strings from dtr-ttl attributes and h2 text nodes.
    // Target: end-of-session aggregate articles, e.g.:
    //   "Tutup Perdagangan dengan Net Sell Rp1,27 T"
    //   "Asing Net Buy Rp0,83 T di Sesi Penutupan"
    const candidates: string[] = [];
    const attrMatches = html.matchAll(/dtr-ttl="([^"]*(?:net\s+(?:sell|buy)|net\s+asing)[^"]*)"/gi);
    for (const m of attrMatches) candidates.push(m[1]!);
    const h2Matches = html.matchAll(/<h2[^>]*>([^<]*(?:net\s+(?:sell|buy)|net\s+asing)[^<]*)<\/h2>/gi);
    for (const m of h2Matches) candidates.push(m[1]!);

    // Parse "Net Sell Rp1,27 T" or "Net Buy Rp0,83 T"
    // Indonesian decimal: comma ("1,27" = 1.27). Thousand sep: dot ("1.270" = 1270).
    for (const candidate of candidates) {
      const m = candidate.match(/Net\s+(Sell|Buy)\s+Rp([\d.,]+)\s*T/i);
      if (!m) continue;
      const isSell = m[1]!.toLowerCase() === 'sell';
      // Normalize: remove dot thousand-sep, replace comma decimal with dot
      const normalized = m[2]!.replace(/\./g, '').replace(',', '.');
      const val = parseFloat(normalized);
      if (isNaN(val) || val <= 0 || val > 50) continue; // sanity: 0–50 trillion range
      const idrBn = val * 1000;
      return isSell ? -idrBn : idrBn;
    }
  } catch { /* fall through */ }
  return null;
}

// ── Shared IDX GetStockSummary bypass ──────────────────────────────────────────

interface IdxStockRow {
  code: string;
  close: number;
  foreignBuy: number;   // shares (not IDR)
  foreignSell: number;  // shares (not IDR)
}

interface IdxRawResult {
  rows: IdxStockRow[];
  source: string;
  date: string; // YYYY-MM-DD
}

/**
 * Fetches IDX GetStockSummary via 3-path Cloudflare bypass and parses per-stock rows.
 * ForeignBuy/ForeignSell are share counts. Multiply × Close to get IDR value.
 * Covers Regular board only (~40-60% of headline; non-regular aggregate → 503).
 */
async function fetchIdxRawStockSummary(): Promise<IdxRawResult | null> {
  const dateCandidates: string[] = [];
  for (let i = 0; i < 4; i++) {
    const d = new Date(Date.now() - i * 86_400_000);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) {
      dateCandidates.push(d.toISOString().slice(0, 10).replace(/-/g, ''));
    }
    if (dateCandidates.length >= 3) break;
  }

  for (const dateCandidate of dateCandidates) {
    const url = `https://www.idx.co.id/primary/TradingSummary/GetStockSummary?length=9999&start=0&date=${dateCandidate}`;
    let rawJson: string | null = null;
    let usedSource = '';

    // Path A: FlareSolverr
    const solverrUrl = process.env.FLARESOLVERR_URL?.replace(/\/$/, '');
    if (solverrUrl) {
      try {
        const res = await fetch(`${solverrUrl}/v1`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cmd: 'request.get', url, maxTimeout: 60000 }),
          signal: AbortSignal.timeout(70_000),
        });
        if (res.ok) {
          const j = await res.json() as { solution?: { response?: string } };
          const body = j.solution?.response ?? '';
          if (body.length > 100) { rawJson = body; usedSource = 'idx_direct_flaresolverr'; }
        }
      } catch { /* try next */ }
    }

    // Path B: curl-impersonate binary (chrome131 profile — verified Nov 2026)
    if (!rawJson) {
      for (const bin of ['curl-impersonate', 'curl-impersonate-chrome']) {
        try {
          const result = spawnSync(bin, ['--impersonate', 'chrome131', '--silent', '--max-time', '15', url], {
            encoding: 'utf8', timeout: 20_000,
          });
          if (result.status === 0 && result.stdout.length > 100) {
            rawJson = result.stdout; usedSource = 'idx_direct_curl_impersonate'; break;
          }
        } catch { /* binary not found */ }
      }
    }

    // Path C: Python curl_cffi (pip install curl_cffi — chrome131 verified Nov 2026)
    if (!rawJson) {
      try {
        const pyScript = [
          'import curl_cffi.requests as req',
          `resp = req.get(${JSON.stringify(url)}, impersonate="chrome131", timeout=15)`,
          'print(resp.text)',
        ].join('; ');
        const result = spawnSync('python3', ['-c', pyScript], { encoding: 'utf8', timeout: 20_000 });
        if (result.status === 0 && result.stdout.length > 100) {
          rawJson = result.stdout; usedSource = 'idx_direct_curl_cffi';
        }
      } catch { /* python3 or curl_cffi not available */ }
    }

    if (!rawJson) continue;

    try {
      const jsonStart = rawJson.indexOf('{');
      const jsonEnd = rawJson.lastIndexOf('}');
      if (jsonStart === -1 || jsonEnd === -1) continue;
      const parsed = JSON.parse(rawJson.slice(jsonStart, jsonEnd + 1)) as {
        recordsTotal?: number;
        data?: Array<Record<string, unknown>>;
        Data?: Array<Record<string, unknown>>;
      };
      if (!parsed.recordsTotal) continue;
      const rawRows = parsed.data ?? parsed.Data;
      if (!Array.isArray(rawRows) || rawRows.length === 0) continue;

      const rows: IdxStockRow[] = rawRows
        .map(r => ({
          code: String(r['StockCode'] ?? r['IDX_Stock_ID'] ?? r['Stock'] ?? '').trim().toUpperCase(),
          close: Number(r['Close'] ?? r['Previous'] ?? 0),
          foreignBuy:  Number(r['ForeignBuy']  ?? 0),
          foreignSell: Number(r['ForeignSell'] ?? 0),
        }))
        .filter(r => r.code.length > 0 && r.close > 0);

      if (rows.length === 0) continue;

      const dateStr = `${dateCandidate.slice(0,4)}-${dateCandidate.slice(4,6)}-${dateCandidate.slice(6,8)}`;
      return { rows, source: usedSource, date: dateStr };
    } catch { continue; }
  }

  return null;
}

/** Aggregate-only wrapper — backward-compatible with existing callers. */
async function fetchIdxForeignFlowDirect(): Promise<{ value: number; source: string } | null> {
  const raw = await fetchIdxRawStockSummary();
  if (!raw) return null;
  let totalBuyIdr = 0;
  let totalSellIdr = 0;
  for (const r of raw.rows) {
    totalBuyIdr  += r.foreignBuy  * r.close;
    totalSellIdr += r.foreignSell * r.close;
  }
  const netIdr = totalBuyIdr - totalSellIdr;
  if (Math.abs(netIdr) < 1_000_000) return null;
  const netIdrBn = netIdr / 1_000_000_000;
  if (Math.abs(netIdrBn) > 50_000) return null;
  return { value: parseFloat(netIdrBn.toFixed(2)), source: `${raw.source}_regular_board` };
}

// ── Per-stock daily flow types + fetch ──────────────────────────────────────────

/** Per-stock foreign flow for one trading day. Values in IDR millions. */
export interface StockDailyFlow {
  shareCode: string;
  buyIdrMn:  number;
  sellIdrMn: number;
  netIdrMn:  number;
  closePrice: number;
}

/** Aggregate + per-stock summary from IDX GetStockSummary for one trading day. */
export interface IdxTradingDaySummary {
  date: string;            // YYYY-MM-DD
  aggregateIdrBn: number;  // total net buy (positive) / sell (negative) across all stocks
  perStock: StockDailyFlow[]; // sorted by |netIdrMn| desc, only stocks with flow > Rp1mn
  source: string;
}

/**
 * Fetches IDX GetStockSummary via bypass and returns both aggregate net flow
 * and per-stock breakdown. Preferred over fetchIdxForeignNetFlow() when
 * per-stock data is needed. Only uses IDX direct bypass (not CNBC/Playwright).
 */
export async function fetchIdxTradingDaySummary(): Promise<IdxTradingDaySummary | null> {
  const raw = await fetchIdxRawStockSummary();
  if (!raw) return null;

  let totalBuyIdr = 0;
  let totalSellIdr = 0;
  const perStock: StockDailyFlow[] = [];

  for (const r of raw.rows) {
    const buyIdr  = r.foreignBuy  * r.close;
    const sellIdr = r.foreignSell * r.close;
    totalBuyIdr  += buyIdr;
    totalSellIdr += sellIdr;
    if (buyIdr > 1_000_000 || sellIdr > 1_000_000) {
      perStock.push({
        shareCode:  r.code,
        buyIdrMn:  parseFloat((buyIdr  / 1_000_000).toFixed(2)),
        sellIdrMn: parseFloat((sellIdr / 1_000_000).toFixed(2)),
        netIdrMn:  parseFloat(((buyIdr - sellIdr) / 1_000_000).toFixed(2)),
        closePrice: r.close,
      });
    }
  }

  const netIdrBn = (totalBuyIdr - totalSellIdr) / 1_000_000_000;
  if (Math.abs(netIdrBn) < 0.001 || Math.abs(netIdrBn) > 50_000) return null;

  return {
    date: raw.date,
    aggregateIdrBn: parseFloat(netIdrBn.toFixed(2)),
    perStock: perStock.sort((a, b) => Math.abs(b.netIdrMn) - Math.abs(a.netIdrMn)),
    source: raw.source,
  };
}

/**
 * EODHD macro indicator fallback.
 * EODHD does not currently publish an IDX foreign-flow series; returns null.
 * Placeholder: if EODHD adds the series, set EODHD_FOREIGN_FLOW_INDICATOR here.
 */
async function fetchIdxForeignFlowEodhd(): Promise<number | null> {
  const key = process.env.EODHD_API_KEY;
  if (!key) return null;
  // No known EODHD series for IDX daily foreign net flow as of 2026.
  // Kept as fallback slot; returns null to pass through to IDX sources.
  return null;
}

/**
 * Try IDX JSON API for daily foreign net flow on equity market.
 * Returns net buy in IDR billion (positive = inflow).
 */
async function fetchIdxForeignFlowApi(): Promise<number | null> {
  // IDX TradingSummary API — foreign investor net buy summary
  // Note: old TradingData/StockData prefixes return 503; TradingSummary is current.
  const urls = [
    'https://www.idx.co.id/primary/TradingSummary/GetForeignSummary?length=5&start=0',
    'https://www.idx.co.id/primary/TradingSummary/GetForeignFlow?length=5&start=0',
    'https://www.idx.co.id/primary/TradingSummary/GetForeignSummary',
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: IDX_HEADERS,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) continue;
      const data = await res.json() as unknown;

      // TradingSummary returns {data: [...], recordsTotal: N}
      const rows = Array.isArray(data)
        ? data
        : (data as Record<string, unknown>)?.['data'] as unknown[] | undefined;

      if (Array.isArray(rows) && rows.length > 0) {
        const latest = rows[rows.length - 1] as Record<string, unknown>;
        // Field names: SellValue/BuyValue (IDR), or Net/NetBuy/NetValue
        const net = latest['Net'] ?? latest['NetBuy'] ?? latest['net_buy'] ?? latest['Foreign_Net'] ?? latest['NetValue'];
        const buy = latest['BuyValue'] ?? latest['Buy'];
        const sell = latest['SellValue'] ?? latest['Sell'];

        if (typeof net === 'number' && Math.abs(net) > 0) {
          // TradingSummary values are in IDR (not already in bn) if >1e9, else already in bn
          return Math.abs(net) > 1e6 ? net / 1_000_000_000 : net;
        }
        if (typeof buy === 'number' && typeof sell === 'number') {
          const netVal = buy - sell;
          return Math.abs(netVal) > 1e6 ? netVal / 1_000_000_000 : netVal;
        }
        if (typeof net === 'string') {
          const parsed = parseFloat(net.replace(/,/g, ''));
          if (!isNaN(parsed)) return Math.abs(parsed) > 1e6 ? parsed / 1_000_000_000 : parsed;
        }
      }
    } catch { /* try next */ }
  }
  return null;
}

/**
 * Playwright fallback: parse IDX market summary page for foreign investor section.
 * IDX shows foreign net buy/sell in IDR trillion — converts to IDR billion.
 */
async function fetchIdxForeignFlowPlaywright(): Promise<number | null> {
  // Try both English and Indonesian market summary pages
  for (const url of [
    'https://www.idx.co.id/en/market-data/market-summary/',
    'https://www.idx.co.id/id/data-pasar/ringkasan-perdagangan/',
  ]) {
    const text = await fetchRenderedTextWithBrowser(url);
    if (!text) continue;

    // Pattern: "Foreign Net Buy/Sell  +1.23 T" or "-0.56 T" (IDR trillion)
    // IDX shows values like: "Net Beli Asing: -0.56T" or "Foreign Net: +1.23T"
    const patterns = [
      /Foreign\s+Net\s+(?:Buy|Sell)?\s*[:\s]\s*([+-]?[\d,]+\.?\d*)\s*T(?:rillion)?/i,
      /Net\s+(?:Beli|Jual)?\s*Asing\s*[:\s]\s*([+-]?[\d,]+\.?\d*)\s*T/i,
      /Asing\s+Net\s*[:\s]\s*([+-]?[\d,]+\.?\d*)\s*(?:T|Trn|IDR)?/i,
      /Foreign\s+Net\s+([+-]?[\d,]+\.?\d*)\s*(?:T|Trillion|IDR)/i,
    ];

    for (const pat of patterns) {
      const m = text.match(pat);
      if (m) {
        const val = parseFloat(m[1]!.replace(/,/g, ''));
        if (!isNaN(val) && Math.abs(val) < 50) { // T = trillion, typical ±3T/day max
          return val * 1000; // convert IDR trillion → IDR billion
        }
      }
    }

    // Fallback: "Buy: Rp X.XXt  Sell: Rp X.XXt" → compute net
    const buyMatch = text.match(/(?:Buy|Beli).*?(?:Rp\s*)?([\d.]+)\s*[tT]/);
    const sellMatch = text.match(/(?:Sell|Jual).*?(?:Rp\s*)?([\d.]+)\s*[tT]/);
    if (buyMatch && sellMatch) {
      const buy = parseFloat(buyMatch[1]!);
      const sell = parseFloat(sellMatch[1]!);
      if (!isNaN(buy) && !isNaN(sell) && buy < 50 && sell < 50) {
        return (buy - sell) * 1000; // net in IDR billion
      }
    }

    // Last resort: look for "Foreign Net" label and first number after it
    const fnIdx = text.toLowerCase().indexOf('foreign net');
    if (fnIdx >= 0) {
      const section = text.slice(fnIdx, fnIdx + 300);
      const numMatch = section.match(/([+-]?[\d,]+\.?\d+)\s*(?:T|Trn|IDR)?/);
      if (numMatch) {
        const val = parseFloat(numMatch[1]!.replace(/,/g, ''));
        if (!isNaN(val)) {
          // Heuristic: if value <50, likely trillion; if <50000, likely billion
          if (Math.abs(val) < 50) return val * 1000;
          if (Math.abs(val) < 50_000) return val;
        }
      }
    }
  }

  return null;
}

/**
 * Fetch IDX daily foreign equity net flow.
 * Returns MacroDataPoint with indicator 'idx_foreign_net_buy_idr_bn'.
 * Positive = net inflow (foreigners buying). Negative = net outflow (foreigners selling).
 */
export async function fetchIdxForeignNetFlow(): Promise<MacroDataPoint | null> {
  // Priority: CNBC Indonesia → IDX direct (Cloudflare bypass) → EODHD → IDX API → Playwright
  let netBuyIdrBn: number | null = null;
  let source = 'idx_scrape';

  netBuyIdrBn = await fetchIdxForeignFlowCnbcIndonesia();
  if (netBuyIdrBn !== null) { source = 'cnbc_indonesia'; }

  if (netBuyIdrBn === null) {
    const direct = await fetchIdxForeignFlowDirect();
    if (direct !== null) { netBuyIdrBn = direct.value; source = direct.source; }
  }

  if (netBuyIdrBn === null) {
    netBuyIdrBn = await fetchIdxForeignFlowEodhd();
    if (netBuyIdrBn !== null) { source = 'eodhd'; }
  }

  if (netBuyIdrBn === null) {
    netBuyIdrBn = await fetchIdxForeignFlowApi();
  }

  if (netBuyIdrBn === null) {
    netBuyIdrBn = await fetchIdxForeignFlowPlaywright();
  }

  if (netBuyIdrBn === null) return null;

  return {
    indicator: 'idx_foreign_net_buy_idr_bn',
    category: 'flow',
    date: TODAY(),
    value: parseFloat(netBuyIdrBn.toFixed(2)),
    unit: 'IDR_bn',
    source,
    fetchedAt: NOW(),
  };
}
