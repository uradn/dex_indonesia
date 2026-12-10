/**
 * Government Structure Monitor — Persona VI Strategic Feed
 *
 * Tracks Indonesia's executive succession structure as a game-theoretic input.
 * UUD 1945 Pasal 8 defines three succession paths with radically different
 * stability profiles:
 *
 *   Pasal 8 ayat 1: President vacancy only → VP auto-ascends (clean, 1 actor)
 *   Pasal 8 ayat 2: Both vacant, >3yr term remaining → MPR elects within 30d
 *   Pasal 8 ayat 3: Both vacant, ≤3yr remaining → tripartite Menko caretaker
 *                   (Polhukam + Perekonomian + Kesra) hold jointly → MPR elects
 *
 * Pasal 8 ayat 3 = maximum ambiguity: 3 Menkos with divergent incentives +
 * MPR dealmaking in 30-day window = multi-player coordination game.
 * Morris-Shin: enough investor belief in vacuum → attack becomes rational.
 *
 * Also tracks key ministry → Dexter module linkages for Persona VI.
 *
 * Scoring bonuses feed into M12 Political Risk Engine.
 * Replaces legacy VP_RESIGNATION_RISK env var (backward-compatible).
 *
 * Env vars (all optional, env always wins over defaults):
 *   PRESIDENT_STATUS         'active' | 'vacant' | 'acting'       default: active
 *   VP_STATUS                'active' | 'vacant' | 'resigned'      default: resigned (Gibran Nov 2026)
 *   SUCCESSION_ARTICLE       'normal' | 'pasal8ayat1' | 'pasal8ayat2' | 'pasal8ayat3'
 *   CARETAKER_MODE           'true' | 'false'                      default: false
 *   MPR_ELECTION_DEADLINE    ISO date — only if caretaker active
 *   MENKEU_NAME              default: Suahasil Nazara (Reshuffle 6, Sep 14 2026)
 *   MENKOPOLHUKAM_NAME       default: Dudung Abdurachman (Reshuffle 7, Oct 1 2026)
 *   MENKOPEREKONOMIAN_NAME   default: Airlangga Hartarto (unchanged)
 *   MENKO_HILIRISASI_NAME    default: Bahlil Lahadalia (Menko Hilirisasi+Menteri ESDM, Oct 1 2026)
 *
 * Kabinet Merah Putih reshuffle history:
 *   R1 Feb 19 2025 — Mendiktisaintek: Satryo → Brian Yuliarto
 *   R2 Sep 8  2025 — Menko Polkam: Budi Gunawan dicopot; Menkeu: (interim)
 *   R3 Sep 17 2025 — Menko Polkam: Djamari Chaniago; Menpora: Erick Thohir
 *   R4 Oct    2025 — Wamen Dagri + Wamen Kesehatan
 *   R5 Apr 27 2026 — 6 jabatan (Menteri LH + others)
 *   R6 Sep 14 2026 — Menkeu: Purbaya Yudhi Sadewa → Suahasil Nazara
 *   R7 Oct 1  2026 — 18 pejabat: Menko Polkam Dudung, Menko Hilirisasi Bahlil (merangkap ESDM),
 *                    Menko PMK Sugiono, Menlu Arrmanatha Nasir, Kapolri Suyudi Ario Seto,
 *                    KSP Listyo Sigit Prabowo, Wamen Menkeu x2
 */

export type PresidentStatus = 'active' | 'vacant' | 'acting';
export type VpStatus = 'active' | 'vacant' | 'resigned';
export type SuccessionArticle = 'normal' | 'pasal8ayat1' | 'pasal8ayat2' | 'pasal8ayat3';

export interface GovScoreBreakdown {
  presidentVacant: number;      // +20 if President vacant/acting
  vpVacant: number;             // +10 if VP vacant or resigned
  tripartiteCaretaker: number;  // +25 if Pasal 8 ayat 3 active
  mprWindowDays: number;        // +2/day since caretaker, cap +20
}

export interface GovernmentStructure {
  // Status
  presidentStatus: PresidentStatus;
  vpStatus: VpStatus;
  successionPath: SuccessionArticle;
  caretakerMode: boolean;
  mprElectionDeadline: string | null;
  daysInMprWindow: number | null;
  // Vacancy clock — days since position became vacant (null if not vacant or no date available)
  // Pattern: VP_VACANCY_DATE env → daysSinceVPVacant. Add *_VACANCY_DATE env for each official.
  daysSinceVPVacant: number | null;

  // Key ministries → Dexter module linkages
  menkeu: string;               // → M10 Fiscal (APBN direct)
  menkopolhukam: string;        // → M12 Political stability
  menkoperekonomian: string;    // → M10/M13 (koordinasi ekonomi)
  menkoHilirisasi: string;      // → M4/M11 (energi/BBM/hilirisasi, Oct 2026 new Menko)
  bpiDanantaraChief: string;    // → M5/M6 (DIM offshore, capital flow)

  // M12 scoring
  scoreAdj: number;
  scoreBreakdown: GovScoreBreakdown;
  flags: string[];
}

// Current known state (Dec 2026) as defaults — env overrides always win
const DEFAULTS = {
  presidentStatus: 'active'  as PresidentStatus,
  vpStatus:        'resigned' as VpStatus,         // Gibran mundur Nov 2026
  successionPath:  'normal'  as SuccessionArticle, // no vacancy yet
  caretakerMode:   false,
  mprElectionDeadline: null as string | null,
  menkeu:               'Suahasil Nazara',          // Reshuffle R6 Sep 14 2026
  menkopolhukam:        'Dudung Abdurachman',       // Reshuffle R7 Oct 1 2026 (Keppres 104/P/2026)
  menkoperekonomian:    'Airlangga Hartarto',       // unchanged
  menkoHilirisasi:      'Bahlil Lahadalia',         // Reshuffle R7 Oct 1 2026 — merangkap Menteri ESDM
  bpiDanantaraChief:    'Rosan Roeslani',           // unchanged
};

export function computeGovernmentStructure(): GovernmentStructure {
  const today = new Date().toISOString().slice(0, 10);
  const flags: string[] = [];

  // ── Read env (always-wins pattern) ──────────────────────────────────────────
  const presidentStatus: PresidentStatus =
    (process.env.PRESIDENT_STATUS as PresidentStatus | undefined) ?? DEFAULTS.presidentStatus;

  // VP_STATUS wins over legacy VP_RESIGNATION_RISK
  let vpStatus: VpStatus = DEFAULTS.vpStatus;
  if (process.env.VP_STATUS) {
    vpStatus = process.env.VP_STATUS as VpStatus;
  } else if (process.env.VP_RESIGNATION_RISK === 'active') {
    vpStatus = 'resigned';  // backward compat: treat active resignation as resigned
  } else if (process.env.VP_RESIGNATION_RISK === 'watch') {
    // watch = risk signal, not confirmed — keep as default
  }

  const caretakerMode: boolean =
    process.env.CARETAKER_MODE === 'true' ? true :
    process.env.CARETAKER_MODE === 'false' ? false :
    DEFAULTS.caretakerMode;

  const mprElectionDeadline: string | null =
    process.env.MPR_ELECTION_DEADLINE ?? DEFAULTS.mprElectionDeadline;

  const menkeu = process.env.MENKEU_NAME ?? DEFAULTS.menkeu;
  const menkopolhukam = process.env.MENKOPOLHUKAM_NAME ?? DEFAULTS.menkopolhukam;
  const menkoperekonomian = process.env.MENKOPEREKONOMIAN_NAME ?? DEFAULTS.menkoperekonomian;
  const menkoHilirisasi = process.env.MENKO_HILIRISASI_NAME ?? DEFAULTS.menkoHilirisasi;
  const bpiDanantaraChief = process.env.BPI_DANANTARA_CHIEF ?? DEFAULTS.bpiDanantaraChief;

  // ── Derive succession path ───────────────────────────────────────────────────
  let successionPath: SuccessionArticle =
    (process.env.SUCCESSION_ARTICLE as SuccessionArticle | undefined) ?? 'normal';

  // Auto-derive if not explicitly set
  if (!process.env.SUCCESSION_ARTICLE) {
    if (presidentStatus !== 'active' && (vpStatus === 'vacant' || vpStatus === 'resigned')) {
      // Both seats empty → check if caretaker
      successionPath = caretakerMode ? 'pasal8ayat3' : 'pasal8ayat2';
    } else if (presidentStatus !== 'active') {
      successionPath = 'pasal8ayat1';
    } else {
      successionPath = 'normal';
    }
  }

  // ── VP vacancy clock ─────────────────────────────────────────────────────────
  // VP_VACANCY_DATE env: ISO date when VP seat became vacant.
  // Default '2026-11-12' = Gibran Rakabuming Raka resignation effective date.
  // Pattern extends to any official: add *_VACANCY_DATE env when status becomes vacant/resigned.
  const vpVacancyDate: string | null =
    process.env.VP_VACANCY_DATE ??
    (vpStatus !== 'active' ? '2026-11-12' : null);

  let daysSinceVPVacant: number | null = null;
  if (vpStatus !== 'active' && vpVacancyDate) {
    daysSinceVPVacant = Math.max(0, Math.floor(
      (new Date(today).getTime() - new Date(vpVacancyDate).getTime()) / 86_400_000
    ));
  }

  // ── Days in MPR window ───────────────────────────────────────────────────────
  let daysInMprWindow: number | null = null;
  if (caretakerMode && mprElectionDeadline) {
    const deadline = new Date(mprElectionDeadline);
    const now = new Date(today);
    const msLeft = deadline.getTime() - now.getTime();
    const daysLeft = Math.ceil(msLeft / 86400000);
    daysInMprWindow = Math.max(0, 30 - daysLeft);  // days elapsed in 30-day window
  }

  // ── Score breakdown ──────────────────────────────────────────────────────────
  const presidentVacant = (presidentStatus === 'vacant' || presidentStatus === 'acting') ? 20 : 0;
  const vpVacant = (vpStatus === 'vacant' || vpStatus === 'resigned') ? 10 : 0;
  const tripartiteCaretaker = (successionPath === 'pasal8ayat3') ? 25 : 0;
  const mprWindowDays = daysInMprWindow !== null
    ? Math.min(20, daysInMprWindow * 2)  // +2/day, cap at 20
    : 0;

  const scoreAdj = presidentVacant + vpVacant + tripartiteCaretaker + mprWindowDays;

  // ── Flags ────────────────────────────────────────────────────────────────────
  if (vpStatus === 'resigned') {
    flags.push(
      `VP VACANT (resigned): Gibran Rakabuming Raka mundur ${vpVacancyDate ?? 'Nov 2026'} — ` +
      `${daysSinceVPVacant !== null ? `${daysSinceVPVacant} hari kursi kosong. ` : ''}` +
      `UUD 1945 Pasal 8: jika Presiden juga berhalangan → Pasal 8 ayat 3 tripartite caretaker aktif. ` +
      `[Acemoglu-Robinson: principal-agent breakdown top executive = legitimacy crisis, faster than BI gov vacancy. +${vpVacant} score]`
    );
  } else if (vpStatus === 'vacant') {
    flags.push(
      `VP VACANT: kursi Wapres kosong. ` +
      `Succession risk elevated: presidential health/resignation = Pasal 8 ayat 3 tripartite. +${vpVacant} score`
    );
  }

  if (presidentStatus === 'vacant' || presidentStatus === 'acting') {
    flags.push(
      `PRESIDEN ${presidentStatus.toUpperCase()}: kursi Presiden kosong atau dijabat Plt. ` +
      `Pasal 8 ayat ${successionPath === 'pasal8ayat1' ? '1 — VP auto-ascend' : successionPath === 'pasal8ayat3' ? '3 — TRIPARTITE CARETAKER AKTIF' : '2 — MPR pilih'} ` +
      `+${presidentVacant} score`
    );
  }

  if (successionPath === 'pasal8ayat3') {
    flags.push(
      `TRIPARTITE CARETAKER AKTIF (Pasal 8 ayat 3): Menko Polhukam (${menkopolhukam}) + ` +
      `Menko Perekonomian (${menkoperekonomian}) + Menko Kesra pegang kekuasaan kolektif. ` +
      `MPR pilih Presiden dalam 30 hari. ` +
      `Game theory: 3 aktor dengan payoff berbeda + 700+ MPR = multi-player bargaining game. ` +
      `Morris-Shin: political vacuum → coordination sell jadi rasional. ` +
      `[+25 score adj — MAXIMUM STRUCTURAL STRESS]`
    );
    if (daysInMprWindow !== null) {
      flags.push(
        `MPR WINDOW: Hari ke-${daysInMprWindow} dari 30 hari batas MPR pilih Presiden. ` +
        `Deadline: ${mprElectionDeadline ?? 'unknown'}. ` +
        `+${mprWindowDays} score (${daysInMprWindow}d × 2, cap 20)`
      );
    }
  }

  if (scoreAdj >= 30) {
    flags.push(
      `GOVERNMENT STRUCTURE STRESS HIGH (+${scoreAdj} total): M12 score materially elevated from structural vacancy alone. ` +
      `M6 Bayesian credibility reset: policy announcements from ${
        successionPath === 'pasal8ayat3' ? 'tripartite caretaker' : 'acting government'
      } carry lower market credibility. ` +
      `M5 passive outflow risk: political vacuum → MSCI Standalone probability increases.`
    );
  }

  // Key ministry → module map (for Persona VI strategic reasoning)
  // Menkopolkam domain: security forces (TNI/Polri), law enforcement, separatism, civil order.
  // NOT monetary policy. Monetary policy pressure actors = Prabowo/Istana + Menko Perekonomian.
  flags.push(
    `GOV STRUCTURE: Menkeu ${menkeu} → M10 Fiscal (APBN, SBN yield, debt service). ` +
    `Menko Ekono ${menkoperekonomian} → M10/M13 coordination + MONETARY POLICY pressure channel (growth vs stability tradeoff). ` +
    `Menko Hilirisasi+ESDM ${menkoHilirisasi} → M4/M11 BBM/energi harga. ` +
    `BPI Danantara ${bpiDanantaraChief} → M5/M6 DIM offshore capital flow. ` +
    `Menkopolkam ${menkopolhukam} → M12 security/unrest ONLY (TNI/Polri, separatisme, ketertiban sipil) — BUKAN kebijakan moneter.`
  );

  return {
    presidentStatus,
    vpStatus,
    successionPath,
    caretakerMode,
    mprElectionDeadline,
    daysInMprWindow,
    daysSinceVPVacant,
    menkeu,
    menkopolhukam,
    menkoperekonomian,
    menkoHilirisasi,
    bpiDanantaraChief,
    scoreAdj,
    scoreBreakdown: { presidentVacant, vpVacant, tripartiteCaretaker, mprWindowDays },
    flags,
  };
}
