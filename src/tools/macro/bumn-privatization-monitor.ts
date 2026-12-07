/**
 * BUMN Privatization / HSC Reform Monitor — Persona VI Strategic Feed (P7)
 *
 * Tracks two distinct but related strategic actor signals:
 *
 *   1. BUMN Privatization / IPO Pipeline
 *      Government announces BUMN IPOs/divestments → new equity supply absorbs
 *      foreign allocation → mechanical foreign flow effect (M5).
 *      Announced but unexecuted pipeline → government reform narrative vs execution
 *      gap (M6).
 *
 *   2. BPI Danantara Offshore Capital Deployment
 *      Danantara is officially framed as "domestic strategic engine" for BUMN
 *      revitalization. When Danantara deploys capital OFFSHORE (foreign assets),
 *      this directly contradicts the domestic-reform narrative → M6 divergence.
 *      Offshore capital = domestic market liquidity drain → M5 signal.
 *      Rosan Roeslani confirmed as chief (BPI_DANANTARA_CHIEF env → M5/M6 DIM).
 *
 *   3. HSC Disclosure Rules Reform Status
 *      MSCI explicitly named "clearer HSC disclosure rules" as one of 5 Fernandez
 *      conditions (Nov 10 2026 Prabowo call). Pending HSC reform → MSCI reversal
 *      probability dampened → M5 downgrade-risk regime sustained.
 *      Pending > 90d post-consultation → government "MSCI reform" narrative vs
 *      regulatory execution gap → M6.
 *
 * Game theory framing:
 *   Danantara = Schelling focal point for offshore capital flight debate.
 *   Each Danantara offshore announcement updates international investors' prior
 *   about whether Indonesia is committed to domestic capital market development
 *   vs sovereign wealth extraction. Morris-Shin: enough investors updating priors
 *   toward "extraction" → self-fulfilling foreign outflow from IDX.
 *
 *   HSC reform = verifiable structural commitment (Fernandez conditions).
 *   Verifiable structural implementation — not announcement — changes MSCI
 *   reversal probability (Thread 24 "INFO ACQUISITION" phase).
 *
 * Outputs:
 *   checkForM6  — DivergenceCheck injected into M6 checks array (before avg computation)
 *   scoreAdjM5  — M5 score supplement (cap +8)
 *   flags       — Persona VI strategic feed flags
 *
 * Env vars (all optional, env always wins):
 *   DANANTARA_OFFSHORE_AUM_USD_BN   Total confirmed offshore deployment ($bn, e.g. 15.0)
 *   DANANTARA_OFFSHORE_DATE         ISO date of latest offshore announcement
 *   DANANTARA_DEPLOYMENT_STATUS     announced | deploying | deployed | unknown (default: unknown)
 *   BUMN_IPO_PIPELINE               Comma-separated TICKER:YYYY-MM-DD:sizeUsdBn
 *                                   e.g. "BBNI:2027-03-15:2.0,PERTAMINA:2027-06-01:5.0"
 *   MSCI_REFORM_HSC_RULES           pending | partial | met (from MSCI reform conditions system)
 */

export type DanantaraDeploymentStatus = 'announced' | 'deploying' | 'deployed' | 'unknown';
export type HscReformStatus = 'pending' | 'partial' | 'met';

export interface BumnIpoAnnouncement {
  ticker: string;
  targetDate: string;         // ISO date
  daysToIpo: number;
  estimatedSizeUsdBn: number | null;
}

export interface DanantaraStatus {
  offshoreAumUsdBn: number | null;
  announcedDate: string | null;
  deploymentStatus: DanantaraDeploymentStatus;
  source: 'env_manual' | 'default';
}

export interface BumnM6DivergenceCheck {
  dimension: string;
  officialClaim: string;
  marketSignal: string;
  divergenceScore: number;    // 0–100
  flagged: boolean;
}

export interface BumnPrivatizationStructure {
  danantara: DanantaraStatus;
  ipoPipeline: BumnIpoAnnouncement[];     // active IPOs ≤180d
  hscReformStatus: HscReformStatus;
  checkForM6: BumnM6DivergenceCheck | null;  // inject into M6 checks before avg
  scoreAdjM5: number;                     // cap +8
  scoreBreakdown: {
    danantaraAdj: number;
    ipoAdj: number;
    hscAdj: number;
  };
  flags: string[];
}

// ─── Calendar helpers ─────────────────────────────────────────────────────────

function daysUntil(isoDate: string, today: string): number {
  return Math.max(0, Math.ceil((new Date(isoDate).getTime() - new Date(today).getTime()) / 86_400_000));
}

function daysSince(isoDate: string, today: string): number {
  return Math.max(0, Math.ceil((new Date(today).getTime() - new Date(isoDate).getTime()) / 86_400_000));
}

// ─── BUMN IPO pipeline parser ─────────────────────────────────────────────────
// Parses BUMN_IPO_PIPELINE="TICKER:DATE:SIZE,TICKER2:DATE2:SIZE2"
// Size is optional (omit → null). Date must be ISO YYYY-MM-DD.

function parseBumnIpoPipeline(today: string): BumnIpoAnnouncement[] {
  const raw = process.env['BUMN_IPO_PIPELINE'];
  if (!raw || !raw.trim()) return [];
  return raw.split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(entry => {
      const parts = entry.split(':');
      const ticker = parts[0]?.trim() ?? '';
      const dateStr = parts[1]?.trim() ?? '';
      const sizeStr = parts[2]?.trim() ?? '';
      if (!ticker || !dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) return null;
      const days = daysUntil(dateStr, today);
      if (days > 180) return null;  // only within 6-month horizon
      return {
        ticker,
        targetDate: dateStr,
        daysToIpo: days,
        estimatedSizeUsdBn: sizeStr ? parseFloat(sizeStr) || null : null,
      };
    })
    .filter((x): x is BumnIpoAnnouncement => x !== null)
    .sort((a, b) => a.daysToIpo - b.daysToIpo);
}

// ─── Main computation ─────────────────────────────────────────────────────────

export function computeBumnPrivatizationStructure(): BumnPrivatizationStructure {
  const today = new Date().toISOString().slice(0, 10);

  // ── Danantara offshore status ─────────────────────────────────────────────
  const danantaraAumStr = process.env['DANANTARA_OFFSHORE_AUM_USD_BN'];
  const danantaraDate   = process.env['DANANTARA_OFFSHORE_DATE'] ?? null;
  const danantaraStatusRaw = (process.env['DANANTARA_DEPLOYMENT_STATUS'] ?? 'unknown').toLowerCase();
  const deploymentStatus: DanantaraDeploymentStatus =
    ['announced', 'deploying', 'deployed', 'unknown'].includes(danantaraStatusRaw)
      ? (danantaraStatusRaw as DanantaraDeploymentStatus)
      : 'unknown';

  const danantara: DanantaraStatus = {
    offshoreAumUsdBn: danantaraAumStr ? parseFloat(danantaraAumStr) || null : null,
    announcedDate: danantaraDate,
    deploymentStatus,
    source: danantaraAumStr ? 'env_manual' : 'default',
  };

  // ── BUMN IPO pipeline ─────────────────────────────────────────────────────
  const ipoPipeline = parseBumnIpoPipeline(today);

  // ── HSC reform status ─────────────────────────────────────────────────────
  const hscRaw = (process.env['MSCI_REFORM_HSC_RULES'] ?? 'pending').toLowerCase();
  const hscReformStatus: HscReformStatus =
    hscRaw === 'met' ? 'met' : hscRaw === 'partial' ? 'partial' : 'pending';

  // MSCI consultation start (Oct 15 2026 — Bryant event)
  const MSCI_CONSULT_START = '2026-10-15';
  const daysSinceConsultation = daysSince(MSCI_CONSULT_START, today);

  // ── Score breakdown ───────────────────────────────────────────────────────
  // M5: Danantara offshore drain
  const offshore = danantara.offshoreAumUsdBn ?? 0;
  const danantaraAdj = offshore >= 15 ? 4 : offshore >= 8 ? 3 : offshore >= 3 ? 2 : offshore > 0 ? 1 : 0;

  // M5: BUMN IPO ≤90d — each IPO absorbs foreign allocation (new supply)
  const activeIpos = ipoPipeline.filter(e => e.daysToIpo <= 90);
  const ipoAdj = Math.min(2, activeIpos.length) * 2;  // +2/IPO, cap +4 total

  // M5: HSC pending — MSCI reversal probability dampened
  const hscAdj = hscReformStatus === 'pending' ? 1 : hscReformStatus === 'partial' ? 0 : 0;

  const rawAdj = danantaraAdj + ipoAdj + hscAdj;
  const scoreAdjM5 = Math.min(8, rawAdj);

  // ── M6 divergence check ───────────────────────────────────────────────────
  // Official narrative: Danantara = "domestic strategic engine / revitalize BUMN"
  // Market signal: offshore deployment + HSC reform pending = execution gap
  let m6DivergenceScore = 0;
  const m6Details: string[] = [];

  if (offshore > 0) {
    const offshoreAdj = offshore >= 15 ? 35 : offshore >= 8 ? 25 : offshore >= 3 ? 20 : 15;
    m6DivergenceScore += offshoreAdj;
    m6Details.push(`Danantara offshore $${offshore.toFixed(1)}B deployed`);
  }

  if (hscReformStatus === 'pending' && daysSinceConsultation > 90) {
    m6DivergenceScore += 20;
    m6Details.push(`HSC reform still pending ${daysSinceConsultation}d post-consultation`);
  } else if (hscReformStatus === 'partial') {
    m6DivergenceScore += 8;
    m6Details.push('HSC reform partial — incomplete structural delivery');
  }

  if (ipoPipeline.length === 0 && daysSinceConsultation > 120) {
    m6DivergenceScore += 10;
    m6Details.push('BUMN IPO pipeline empty — capital market reform narrative unexecuted');
  }

  m6DivergenceScore = Math.min(80, m6DivergenceScore);

  const checkForM6: BumnM6DivergenceCheck | null = (m6DivergenceScore > 0 || m6Details.length > 0)
    ? {
        dimension: 'BUMN Reform / Danantara vs Structural Execution',
        officialClaim:
          'Official: BPI Danantara = sovereign wealth engine to revitalize BUMN competitiveness ' +
          'and finance domestic strategic projects. HSC disclosure reforms and BUMN capital market ' +
          'development = investor confidence restoration pillar.',
        marketSignal: m6Details.length > 0
          ? m6Details.join('; ') + '. ' +
            'Structural reform narrative vs verifiable implementation gap. ' +
            '[Thread 24 INFO ACQUISITION: market monitors concrete delivery not announcements]'
          : 'No divergence detected — BUMN reform pipeline executing on schedule.',
        divergenceScore: m6DivergenceScore,
        flagged: m6DivergenceScore >= 35,
      }
    : null;

  // ── Flags ─────────────────────────────────────────────────────────────────
  const flags: string[] = [];

  if (offshore >= 8) {
    flags.push(
      `DANANTARA OFFSHORE DEPLOYMENT $${offshore.toFixed(1)}B (${deploymentStatus.toUpperCase()}): ` +
      `BPI Danantara committing capital to offshore assets despite "domestic strategic engine" framing. ` +
      `Domestic market liquidity drain — IDX foreign allocation crowded out. ` +
      `[Morris-Shin: each offshore commitment updates investor priors toward capital extraction → ` +
      `self-fulfilling IDX outflow risk. +${danantaraAdj} M5 score]`
    );
  } else if (offshore > 0) {
    flags.push(
      `DANANTARA OFFSHORE $${offshore.toFixed(1)}B (${deploymentStatus}): ` +
      `Offshore deployment active. Watch for scaling. +${danantaraAdj} M5 score.`
    );
  }

  if (hscReformStatus === 'pending' && daysSinceConsultation > 90) {
    flags.push(
      `HSC REFORM PENDING (${daysSinceConsultation}d post-consultation): ` +
      `MSCI Fernandez condition #3 (clearer HSC disclosure rules) unmet. ` +
      `Structural reform announcement Oct 15 2026 — no regulatory execution visible. ` +
      `P(MSCI reversal) formula penalizes unmet conditions. ` +
      `[Thread 24: INFO ACQUISITION phase — market watching verifiable delivery vs announcement-only. +1 M5 / +20 M6 divergence]`
    );
  } else if (hscReformStatus === 'partial') {
    flags.push(
      `HSC REFORM PARTIAL: Fernandez condition #3 partially met — incomplete regulatory delivery. ` +
      `P(reversal) partially unlocked but full Fernandez credit requires OJK implementation.`
    );
  } else if (hscReformStatus === 'met') {
    flags.push(
      `HSC REFORM MET ✓: Clearer HSC disclosure rules implemented. ` +
      `Fernandez condition #3 satisfied — contributes +7pp to P(MSCI reversal) formula.`
    );
  }

  if (activeIpos.length > 0) {
    const ipoSummary = activeIpos.map(e =>
      `${e.ticker} T-${e.daysToIpo}d${e.estimatedSizeUsdBn ? ` ($${e.estimatedSizeUsdBn.toFixed(1)}B)` : ''}`
    ).join(', ');
    flags.push(
      `BUMN IPO PIPELINE ACTIVE (≤90d): ${ipoSummary}. ` +
      `New equity supply absorbs foreign allocation — EM funds rebalance existing positions to fund new BUMN subscriptions. ` +
      `Net M5 effect: crowding-out existing IDX holdings. +${ipoAdj} M5 score.`
    );
  }

  if (checkForM6?.flagged) {
    flags.push(
      `M6 BUMN DIVERGENCE FLAGGED (score ${m6DivergenceScore}/100): ` +
      `Structural reform narrative unsupported by execution. ${m6Details.join('. ')}.`
    );
  }

  return {
    danantara,
    ipoPipeline,
    hscReformStatus,
    checkForM6,
    scoreAdjM5,
    scoreBreakdown: { danantaraAdj, ipoAdj, hscAdj },
    flags,
  };
}
