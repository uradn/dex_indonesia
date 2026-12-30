# dex_indonesia 🇮🇩

**Indonesia Sovereign Macro Intelligence System** — fork dari [virattt/dexter](https://github.com/virattt/dexter), dikustomisasi untuk monitoring risiko sovereign Indonesia secara institusional.

> **Tentang fork ini:** Repository ini bukan general-purpose financial agent. Fokus tunggal: deteksi dini krisis sovereign Indonesia sebelum pasar repricing — *Big Short mode* untuk IDR, SBN, dan IHSG. Dan mungkin MBG!

<img width="1080" height="1080" alt="image" src="https://github.com/user-attachments/assets/80d387bd-6c30-4f5d-9160-db8929a4786a" />


---

## Apa itu Dexter (aslinya)?

Dexter dibuat oleh [@virattt](https://twitter.com/virattt) sebagai autonomous financial research agent — think Claude Code, tapi khusus untuk riset keuangan. Ia bisa decompose pertanyaan finansial kompleks, eksekusi riset bertahap, self-validate, dan iterasi sampai dapat jawaban berbasis data.

**Kemampuan asli Dexter:**
- Task planning otomatis untuk riset keuangan
- Akses real-time: income statement, balance sheet, cash flow
- Self-reflection dan loop detection
- WhatsApp gateway (chat langsung dari HP)
- Eval suite dengan LangSmith tracking

Semua kemampuan asli di atas **tetap ada** di fork ini.

---

## Apa yang ditambahkan di fork ini?

### Big Short Mode — Silent Crisis Detector

13 modul macro intelligence khusus Indonesia, berjalan paralel, agregat ke satu angka: **Silent Crisis Probability (0–100%)**.

```
Silent Crisis Probability: 21%  🟢 GREEN
Synthetic Stability Score: 44/100
Cross-confirmed modules: 1/13
```

| # | Modul | Signal |
|---|-------|--------|
| M1 | BoP | Trade balance, FX reserves, synthetic CAD risk, Greenspan-Guidotti cross-feed |
| M2 | Sovereign Risk | CDS 5Y + velocity (bps/week), SBN yield, foreign SBN %, term premium (ORANGE ≥2%), **BI yield policy flag** (Perry Jun 10 2026; review di era Destry), **S&P interest/revenue proximity risk** (>15% = negative watch; current: 20.5%) |
| M3 | FX Defense | USDIDR z-score, pseudo-stability, BI intervention, **SRBI auction bid-cover** (weekly capital flow proxy — 1wk lead vs DJPPR), 1st/2nd-gen crisis gates |
| M4 | Commodity | Ekspor basket (coal/CPO/nickel/LNG), oil import vulnerability, ICP threshold watch, **B50 biodiesel mandate** (Jul 1 2026 CPO diversion → BoP), **PLN coal DMO compliance** (HBA gap, TDL hike risk), **nickel LME spot** (`nickel_lme_price_usd_ton` — Yahoo NI=F) |
| M5 | Foreign Flow | EIDO ETF, silent exit detection, SSVI (Sudden Stop Vulnerability Index), **MSCI EM status** (Standalone consultation Oct 15 2026; `downgrade_risk` P(downgrade)=85%; `msciReversalProbability` field; Bryant phase tracker), May 2026 rebalancing outflow |
| M6 | Narrative Divergence | Official guidance vs market — APBN assumptions vs aktual, BBM narrative vs cost recovery, **BPS data credibility** (3-episode timing anomaly: Agu 2025 Paramadina critique, Sep 3 2026 "selisih proyeksi dan realisasi", Nov 5 2026 GDP Q3 beat dirilis T-6d sebelum MSCI SAIR — M6 signal aktif), **Danantara management overestimate pattern** (pre-audit Rp276T → actual annualized Rp259,6T; Annual Report 2025 publik sebagai PDF tapi full LK+CALK tidak terpisah = opacity gap vs Temasek/PIF), **DIM Policy-Action Gap** (klaim market stabilizer vs aksi 86,7% offshore — 39,6% US, hanya 13,3% IDN; state capital USD7,65B tidak masuk IDX di tengah IHSG −39% YTD), **BPK LKPP irregularity** (BUMN jadi "cucu" bukan "anak" BPI Danantara — PP 15/2025 conflict dengan UU 16/2025; saham DIM dialihkan via perjanjian bukan PP sesuai Pasal 4A ayat 2) |
| M7 | ASEAN Relative Value | IDR idiosyncratic component vs ASEAN peers (supplementary — not in SCD weight) |
| M8 | Banking Stress | NPL (OJK/World Bank API), LDR, CAR, IndONIA corridor (DFR = BI Rate −100bps / LF = BI Rate +75bps), FSAP nexus (implied CAR hit), KLR signals, M2/FX reserves ratio, **BNPL sub-indicator** (OJK IKNB fintech NPL), **Himbara AT1 issuance** (env pin: BNI $700M Apr + Mandiri $750M Sep 2026 = $1.45B — FX mismatch on capital base), **GWM signal** (`bi-gwm.ts`: level + direction + LDR interaction; 7% Oct 23 cut from 9%; env `BI_GWM_PCT`), **OJK tier discrimination** (BPR=0 / commercial=+15 / HIMBARA=+25 — routine BPR revocations not systemic) |
| M9 | Market Stress | IHSG P/E + breadth, valuation disconnect, **stop-loss cascade** (3 threshold nodes: 5,000/4,800/4,500 pts — mechanical forced-sell amplifier, independent of fundamentals; +10pts/node bonus), **IHSG realized vol 30d** (`ihsg_realized_vol_30d_pct` — computed from daily closes), **IHSG daily volume** (`ihsg_volume_daily` — idx-closing-check cron) |
| M10 | Fiscal | APBN realisasi vs target, revenue shortfall, deficit trajectory, **S&P interest/revenue threshold** (≥15% = negative action watch; BI hike cycle uplift computed), **MBG burn rate** (Rp 335T = 8.7% APBN, 4× subsidi energi), **BPDPKS biodiesel insentif** (B50 transition cost), **Danantara structural shortfall** (dividen ke APBN Rp0 2026+2027; PP Pasal 3H ayat 4 belum terbit; DIM ROAE 0,8% miss → return ke sovereign sangat kecil di tahun pertama), **SBN YTD issuance %** (`sbn_ytd_issuance_pct` — DJPPR quarterly konpers), **BPDPKS fund balance** (`bpdpks_fund_balance_idr_t` — B50 mandate sustainability) |
| M11 | Domestic Pressure | PIHPS 10 komoditas pangan + BBM subsidy gap (Pertalite + Solar B50 MOPS/FAME blended) + ICP threshold watch, **BI SPE retail sales growth** (`bps_retail_sales_growth_pct` — monthly YoY%) |
| M12 | Political Risk | Unemployment + **4-signal Exa/Tavily news** (food pressure, social unrest, political stability, **geopolitical_risk** — China drill, democratic backsliding, intl investor concern) + **governance failure** (negara absen, disaster response capacity, **separatisme nasional: Aceh/GAM, Papua/OPM/OAP, Dayak/Borneo** — penembakan, kerusuhan etnis) + **X API v2 real-time social feed** (unrest detection, minute-zero) + **PHK/relokasi event tracker** (≥5,000 workers = FDI exit signal). Tavily geopolitical: no domain filter → AFR/SCMP/FT indexed. **DPR approval rating** (`dpr_approval_pct` — Indikator Politik/LSI monthly), **regional conflict score** (`regional_conflict_score` — Papua/separatisme incident count weekly), **RSF press freedom rank** (`press_freedom_rank` — annual), **BPS Gini coefficient** (`gini_coefficient` — annual March survey). |
| M13 | ULN / External Debt | DSR (IMF threshold 25%), Greenspan-Guidotti ratio, ULN/GDP, BI hedging compliance (PBI 21/14/2019; BI SULNI Playwright + Exa/Tavily news fallback), 1997 transmission mechanism |

**Logika inti:** Satu modul di RED bisa noise. Dua modul di ORANGE = deteriorasi struktural. Tiga+ = systemic fragility.

### Persona VI — Strategic Actor Registry (P1–P7)

Layer game-theoretic di atas 13 modul: 7 "P-module" masing-masing melacak **strategic actor** dengan kalender yang dapat diprediksi. Setiap P-module menyuntikkan `scoreAdj` ke modul makro terkait + emit Persona VI flags. Morris-Shin amplifier: approaching calendar event = investor re-coordination focal point.

| P | Actor | Inject ke | File | Score Cap |
|---|-------|-----------|------|-----------|
| P1 | Government Structure (UUD 1945 Pasal 8 succession) | M12 | `government-structure-monitor.ts` | +75 |
| P2 | Rating Agencies (Fitch/S&P/Moody's lag model + DIM) | M2 | `rating-agency-monitor.ts` | +20 |
| P3 | OPEC+ Calendar (Saudi floor + Russia Cournot) | M4 | `opec-meeting-calendar.ts` | +10 |
| P4 | IMF Article IV (upstream sovereign signal + FCL game) | M2+M10 | `imf-article-iv-monitor.ts` | +12/+10 |
| P5 | Index Events (MSCI quarterly / LQ45 / FTSE EM) | M5 | `index-event-calendar.ts` | +5 |
| P6 | Major Event Calendar (Davos/G7/JH/IMF Annual/G20/ASEAN) | M12 | `major-event-calendar.ts` | +8 |
| P7 | BUMN/Danantara offshore + HSC reform | M5+M6 | `bumn-privatization-monitor.ts` | +8/+6 |

**Unified entry point:** `computeStrategicContext()` → `src/tools/macro/strategic-context.ts`. LLM tool: `persona_vi_strategic_context`. Dashboard: **`/pv` — Signal Desk** (7 tabs: Overview · Countdown · Heatmap · Score History · Credibility · War Room · Ownership). API: `GET /api/strategic-context`. Morning-check runs Persona VI section after all 13 modules complete (DB fresh). Convergence risk: `critical` ≥6 active P-modules, `elevated` ≥4, `moderate` ≥2.

### Research Frameworks

**KLR EWS (Kaminsky-Reinhart-Lizondo):**
21-indicator dual crisis signal matrix (12 currency + 9 banking). Threshold-based early warning kalibrasi untuk EM. Includes Module 13 ULN signals: Greenspan-Guidotti ratio (<1.0), DSR (>25%), hedging compliance (<70%). Crisis probability: LOW (0–3 sinyal), MODERATE (4–7), HIGH (8–12), CRITICAL (13+). Invoke via skill `klr-ews`.

**IMF FSAP Sovereign-Bank Nexus:**
SBN yield shock → implied bank CAR erosion: `(sbn_10y − 6.5% baseline) × 6yr duration × 20% SBN/assets`. At +100bps: −1.2pp CAR. Doom loop signal di >1.5pp. Terintegrasi langsung ke Module 8 scoring.

**BI Interest Rate Corridor:**
IndONIA harus stay dalam corridor DFR (BI Rate −100bps) sampai LF Rate (BI Rate +75bps). Spread >30bps = YELLOW, >50bps = ORANGE, >75bps = RED (BI terpaksa inject liquidity = crisis signal).

**Rivera-Batiz & Rivera-Batiz (R&R) — International Finance & Open Economy Macroeconomics:**

Framework teoritis utama yang di-embed ke dalam sistem ini. Setiap sinyal berikut bukan heuristic — ada basis teori makro terbuka yang eksplisit:

| Framework R&R | Chapter | Diimplementasikan di | Sinyal yang dihasilkan |
|---------------|---------|----------------------|------------------------|
| Purchasing Power Parity (PPP) | Ch. 4–5 | Module 6 (Narrative Divergence) | USDIDR vs PPP fair value; Dornbusch overshoot flag |
| Uncovered Interest Parity (UIP) | Ch. 5 | Module 7 (ASEAN RV) | UIP Carry Attractiveness Index: real carry = SBN spread − IDR depreciation. Leads Module 5 foreign flow 2–3 minggu |
| Mundell-Fleming Open Economy | Ch. 8 | Stress Simulator | MBG fiscal shock: ΔG → ΔIDR → term premium → foreign flow (param `fiscalOverrunIdrT`) |
| Dornbusch Overshooting | Ch. 10 | Stress Simulator | IDR shock >15%: short-run overshoot sebelum PPP mean-reversion. Note otomatis di output |
| Trilemma (Mundell) | Ch. 11 | Module 10 (Fiscal) | SRBI sterilization cost: open capital + monetary autonomy → wajib sterilisasi → quasi-fiscal drag BI |
| r-g Debt Dynamics | Ch. 14–16 | Module 13 (ULN) | r−g = SBN 10Y − GDP growth. Jika positif tanpa primary surplus → debt/GDP expands mechanically |
| 1st-gen Crisis (Krugman-FG) | Ch. 12 | Module 3 (FX Defense) | Shadow exchange rate + months-to-attack: GG breach vs SRBI ceiling binding constraint |
| 2nd-gen Self-fulfilling Crisis | Ch. 13 | Module 3 (FX Defense) | Confidence Gate: DC vs AC balance → SAFE / VULNERABLE / ATTACK zone. Upgrades alert to ORANGE if ATTACK |
| Sudden Stop (Calvo) | Ch. 15 | Module 5 (Foreign Flow) | Sudden Stop Vulnerability Index (SSVI): SBN cliff (0.30) + UIP carry (0.25) + EIDO trend (0.25) + GG ratio (0.20) → 0–100, phase low/watch/elevated/imminent |

**Contoh output r-g (Module 13):**
```
### R-G Debt Dynamics (R&R Ch.14–16)
r−g = SBN 10Y 7.10% − GDP growth 5.47% = +1.63pp [ADVERSE]
Debt/GDP: 27.8% → Primary surplus needed to stabilize: +0.36% GDP
Flag: R-G ADVERSE — without primary surplus, debt/GDP expands mechanically
```

### Shock Scenario Simulator

Forward-looking stress test — simulasi bagaimana satu atau compound shock mengubah seluruh 13 modul sekaligus. Tersedia sebagai CLI script (`scripts/shock-scenario.ts`) maupun skill agent (`shock-scenario`).

```bash
bun scripts/shock-scenario.ts --list          # lihat semua preset
bun scripts/shock-scenario.ts crisis          # 1997/2008 severity analog
bun scripts/shock-scenario.ts idr-freefall    # sudden stop + forced BI hike
bun scripts/shock-scenario.ts moderate        # baseline stress test
# Custom parameter override
bun scripts/shock-scenario.ts moderate --sbn 8.5 --usdidr 21000 --npl 4.5
```

**10 named presets (CLI script):**

| Preset | Deskripsi | SBN Δ | USDIDR Δ | Reserves Δ |
|--------|-----------|-------|----------|------------|
| `mild` | Early deterioration | +50bps | +1,500 | −$20bn |
| `moderate` | Standard stress | +100bps | +3,000 | −$40bn |
| `severe` | Pre-crisis | +150bps | +5,000 | −$60bn |
| `crisis` | 1997/2008 analog | +250bps | +8,000 | −$80bn |
| `trump-tariff` | US tariff shock + EM selloff | +75bps | +2,000 | −$15bn |
| `em-selloff` | Global EM risk-off | +125bps | +4,000 | −$35bn |
| `oil-spike` | Commodity shock + imported inflation | +50bps | +1,000 | −$10bn |
| `idr-freefall` | Sudden stop + forced BI hike | +150bps | +5,000 | −$50bn |
| `bank-crisis` | Credit shock (NPL surge) | +100bps | +2,000 | −$20bn |
| `bi-hike` | Aggressive rate tightening | +200bps | +1,000 | −$5bn |

**3 additional presets (agent skill only — invoke via `shock-scenario` skill, not CLI):**

| Preset | Deskripsi | Primer melalui |
|--------|-----------|----------------|
| `china-slowdown` | China demand shock: coal/CPO/nickel −30%, GG mendekati 1.8, DSR crosses 25% | Step 3H |
| `bi-rate-cut` | Premature BI rate cut −50bps: SBN repricing net +80bps, IDR jatuh +1,200, confidence gate check | Step 3I |
| `sovereign-downgrade` | Rating downgrade ke BB+: CDS +100bps, SBN +125bps, IG-mandate exit ~$19bn, doom loop check | Step 3J |

**Output per scenario:**
- Before vs After score tiap modul (GREEN/YELLOW/ORANGE/RED)
- Transmission chain narrative (doom loop detection, fiscal breach, foreign ownership buffer)
- Silent Crisis Probability: Before → After
- Critical thresholds yang terlewati

**Contoh output (Full Crisis):**
```
## Shock Scenario: Full Crisis
Baseline regime: Q3 — Stagflation (Growth↓ Inflation↑)

| Module         | Before       | After        | Alert Δ       |
|----------------|--------------|--------------|---------------|
| FX Defense     | 32 🟢 GREEN  | 100 🔴 RED   | GREEN→RED     |
| Sovereign Risk | 16 🟢 GREEN  |  97 🔴 RED   | GREEN→RED     |
| Banking Stress |  2 🟢 GREEN  | 100 🔴 RED   | GREEN→RED     |
| Fiscal         | 33 🟡 YELLOW |  55 🟠 ORANGE| YELLOW→ORANGE |

Silent Crisis Probability: 24% 🟢 → 85% 🔴
DOOM LOOP TERRITORY: CAR erosion 3.26pp (threshold >1.5pp)
```

---

## 📊 Situasi Terkini — Dec 30 2026 _(snapshot; run morning-check untuk update)_

> Scores dari morning-check **Dec 30 2026**. Run `bun scripts/morning-check.ts` untuk refresh.

**SCD: 51% 🟠 ORANGE** | Thesis #15 hari ke-44 TRIGGERED | 4/13 cross-confirmed

| Modul | Score | Status | Key Signal |
|-------|-------|--------|------------|
| M1 BoP | 25 | 🟢 GREEN | CAD Q2 −3.3% PDB 🟠; reserves $147.9B (eff $139.9B) |
| M2 Sovereign Risk | 32 | 🟢 GREEN | CDS 103.0bps · SBN 8.131% · term premium 1.88% |
| M3 FX Defense | 41 | 🟡 YELLOW | Morris-Shin VULNERABILITY ZONE (DC+15); SRBI 1.78x; NDF −280 IDR |
| M4 Commodity | 67 | 🟠 ORANGE | Brent $86.3 ($1 above Saudi floor $85); Coal DMO 50% |
| M5 Foreign Flow | 27 | 🟢 GREEN | MSCI consultation 39% complete; P(reversal) 11%; Bryant T+76d |
| M6 Narrative | 47 | 🟡 YELLOW | USDIDR +12.1% vs APBN; ICP +24.2% vs APBN; Subsidi+Komp 104% pagu |
| M7 ASEAN RV | 16 | 🟢 GREEN | IDR idiosyncratic +0.10pp (DXY story); UIP carry −13.01pp (unattractive) |
| M8 Banking | 42 | 🟡 YELLOW | CAR 26.5% · LDR 84.0% · FSAP CAR hit ~2.0pp; B-P spiral 1/3 |
| M9 Market Stress | 0 | 🟢 GREEN | IHSG 5,147 · A/D 3.00 🟢 · P/E 7.6x · breadth fully recovered |
| M10 Fiscal | 88 | 🔴 RED | Defisit 3.59% GDP; Subsidi+Komp run-rate 263%; S&P ratio 19.6% |
| M11 Domestic | 66 | 🟠 ORANGE | 3 spike: Cabai Rawit+Telur+Gula · Pertalite gap Rp6,631/L 🟠 · BBM Bali langka |
| M12 Political | 88 | 🔴 RED | PHK 80.8k YTD; beras HET ludes; BBM Bali langka (tambang ilegal); demo 21 negara |
| M13 ULN | 5 | 🟢 GREEN | SULNI Q3 DSR 13.31% (thr 19.5%); ULN/GDP 31.2% |

**Thesis #15:** CDS 103.0→192bps · IDR 18,490→20,327 · SBN 8.131→9.11% — T+90 = **Feb 14 2027**
**Key watch:** BI Rate 6.25% (Dec 16 hike, cumul 150bps) · Moody's review **Jan 14** (T-15d) · Davos T-20d · MSCI Apr 30

---

## 💰 Fiskal [M10]

### APBN 2026 Baseline

#### 3-Layer Architecture: UU → Lapsem → Realisasi

| Layer | Kurs (IDR/USD) | ICP (USD/bbl) | Subsidi+Komp Energi | Mekanisme |
|---|---|---|---|---|
| **UU No.17/2025** (legal benchmark) | **16,500** | **$70** | Rp338T (pagu awal) | Disahkan DPR 22 Okt 2025 — benchmark legal, tidak berubah tanpa APBN-P |
| **Lapsem I Jun 2026** (operational benchmark) | **17,500** | **$83** | **Rp500T** _(+48% dari pagu awal)_ | Laporan Semester I ke DPR Jun 2026 — bukan UU baru; tidak ada APBN-P 2026 |
| **Realisasi YTD** (APBN KiTa Nov 13 2026) | **17,529** avg · **18,154** EOP (12 Nov) | **$94.4** avg (Oct YTD) | Rp415.8T (93% of Rp500T) | Sensitivitas: +Rp6.1T/belanja per Rp100 kurs; +Rp10.3T per $1 ICP |

> **Verbatim** — Plt. Dirjen Strategi Ekonomi & Fiskal Kemenkeu **Hidayat Amir**, konferensi pers APBN KiTa, **14 November 2026**:
> *"Yang menonjol adalah nilai tukar waktu itu. Dari Rp 16.500 menjadi Rp 17.500 dan juga harga minyak mentah dunia, dari US$ 70 per barel menjadi US$ 83 per barel. Assessment waktu itu karena memang ketika ada kenaikan biasanya akan segera turun."*
>
> *"Sebetulnya, kalau kita lihat deviasinya tidak terlalu tinggi."*
>
> Sumber: [Kemenkeu APBN KiTa November 2026 — PDF resmi](https://media.kemenkeu.go.id/getmedia/e15f6400-fc1e-4c21-aa7f-903cc971721d/Publikasi-Web-Konpers-APBN-KITA-Nov-2026.pdf?ext=.pdf) · [Tempo (13 Nov)](https://www.tempo.co/ekonomi/asumsi-makro-apbn-2026-meleset-2304894) · [Investor Trust (14 Nov)](https://investortrust.id/macro/122570/kemenkeu-akui-luput-proyeksi-gejolak-perang-di-timur-tengah-dan-gejolak-domestik)

**Timeline revisi:**

| Tanggal | Event | Angka Kunci |
|---|---|---|
| **22 Okt 2025** | UU No.17/2025 disahkan DPR | Kurs Rp16,500 · ICP $70 · Subsidi+Komp Rp338T |
| **28 Feb 2026** | Perang Iran-AS-Israel meletus | Brent $70 → $113 dalam 2 minggu; kurs mulai tertekan |
| **Jun 2026** | Lapsem I disampaikan ke DPR | Kurs direvisi Rp17,500 · ICP $83 · Subsidi+Komp Rp500T |
| **3 Nov 2026** | KSSK — Suahasil konfirmasi | Subsidi+Komp YTD Rp333.9T · avg kurs Rp17,508 · ICP avg $93 |
| **13-14 Nov 2026** | APBN KiTa konpers | Realisasi: kurs avg **Rp17,529** · ICP avg **$94.4** · Subsidi+Komp **Rp415.8T** |
| **17 Nov 2026** | JISDOR cetak ATH **Rp18,264** | Rekor terlemah sepanjang sejarah modern (melampaui 1998 AFC) |
| **17-18 Nov 2026** | RDG BI: hike +25bps → 6.00% | IDR defense + imported inflation — kurs MASIH di atas Lapsem Rp17,500 |
| **24 Nov 2026** | APBN KiTa today | Kurs spot ~Rp18,212 · Brent $88.97 (relief dari Oct $112 peak) |

**Implikasi fiskal gap vs Lapsem (bukan UU — Lapsem = baseline operasional):**
- Kurs EOP Rp18,154 vs Lapsem Rp17,500 → gap **Rp654** → tambahan belanja **~Rp39.9T** (Rp654/100 × Rp6.1T)
- ICP $94.4 vs Lapsem $83 → gap **$11.4** → tambahan belanja **~Rp117.4T** ($11.4 × Rp10.3T)
- **Total stress di atas Lapsem: ~Rp157T** — belum termasuk lifting miss

**UU No.17/2025 lainnya:** GDP growth 5.4% | CPI 2.5% | SBN 10Y 6.9% | Revenue 3,154T | Spending 3,843T | Deficit 2.68% GDP | Post-efisiensi spending ~3,534.7T | GDP 25,714.2T

### 📊 Live Readings — Dec 30 2026

> Bullets di bawah mencakup sinyal lintas-modul. Cross-ref: [Pasar Modal & FX](#pasar-modal--fx-m2m3m5m9) · [Energi & Komoditas](#energi--komoditas-m4--m11) · [Fiskal detail](#apbn-2026-baseline)

#### 🏛️ Kebijakan Moneter

- BI Rate: **6.25%** — **hike +25bps RDG Dec 15-16 2026** (IDR defense, cumul 150bps dari 4.75% Jan 2026); DFR **5.50%**, LF **7.00%** | Nov 17-18: 6.00%; sebelumnya: 5.75% ditahan Jun–Nov
- BI Gov: **Destry Damayanti** (dilantik 2 Sep 2026, Keppres 92/P/2026) — pro-stability + pro-growth; GWM rupiah **7%** (dipotong 23 Oct 2026 dari 9% — M8 signal active)
- **Menkeu: Suahasil Nazara** (dilantik 14 Sep 2026, Keppres 97p/2026) — Menkeu ke-3 era Prabowo (SMI → Purbaya → Suahasil); prioritas: APBN kredibel, defisit <3% PDB, transparansi ALCo; rhetoric signal COMMITMENT (CI −6pts)

> ### 🚨 MSCI STANDALONE CONSULTATION — Oct 15 2026 (20:40 GMT)
>
> **MSCI meluncurkan konsultasi untuk reklasifikasi Indonesia dari Emerging Market → Standalone Market** — bukan Frontier, langsung Standalone. Pertama kali di dunia untuk alasan governance (bukan geopolitik/capital controls).
>
> **Market reaction Oct 16:**
> - IHSG **-10.41% ke 5,253** (intraday -11.16% ke 5,206) — **TRADING HALT** circuit breaker 8% fired
> - USDIDR **tembus 18,000** → settle ~**18,063** (+125 dari 17,938)
> - 780 saham turun, 16 naik — total market capitulation
> - Bank besar (BBCA, BMRI, BBRI, BBNI) + tambang/energi (ADRO, AADI, ITMG, MEDC) semua anjlok
>
> **Apa itu Standalone:** Di bawah Frontier. Tidak masuk index MSCI manapun. Zero passive AUM tracking. Berbeda dari Frontier (masih indexed ~$15B AUM). MSCI explicitly bypass Frontier: *"reclassification to Frontier would not properly recognize the depth of the market problems."*
>
> **Issues MSCI:** (1) Opaque shareholding structures, (2) Suspected coordinated trading behavior, (3) Lack of enforcement — despite announced reforms (1% disclosure, HSC reporting, 15% free float roadmap), market participants see no evidence of sustained impact.
>
> **Capital outflow at risk:** Mirae $3B (konservatif) | Goldman Sachs **$5.6B passive + >$8B active discretionary** (Oct 19 note) | Samuel Sekuritas **$5.8–7.3B** (Rp105–132T) — vs May 2026 rebalancing $1.8B = **3–4× lebih besar.** Net foreign equity sell YTD Nov 2: **Rp97.92T (~$5.4B)** per OJK/PiQ.
>
> **Bangkok Context (Oct 13, 2 hari sebelum):** Danantara menggelar roundtable di Bangkok mempertemukan Kemenkeu + BI + OJK + BEI + MSCI + Moody's + Fitch + S&P + JPM + investor global. MSCI hadir, ajukan pertanyaan seputar policy enforcement — tapi **tidak ada sinyal reclassification**. BEI: *"tidak ada pembahasan downgrade di Bangkok"*. Direktur BEI Iding Pardi menyatakan **kaget** (no advance signal). Implikasi: keputusan MSCI sudah bulat **sebelum Bangkok** — pertemuan itu irrelevant terhadap outcome. Indonesia gagal meyakinkan.
>
> **Timing anomaly:** MSCI majukan pengumuman ke luar jadwal (out-of-cycle, sebelum November Index Review). Ini sinyal severity — MSCI tidak mau tunggu November; situasi dianggap cukup buruk untuk act now.
>
> **Precedents:** Russia 2022 (EM→Standalone, geopolitik/sanksi), Argentina 2021 (EM→Standalone, capital controls). Indonesia = **satu-satunya** yang EM→Standalone karena market integrity/governance — tanpa geopolitik, tanpa capital controls.
>
> **Eskalasi MSCI 2026:**
>
> | Tanggal | Event |
> |---|---|
> | **Jan 2026** | MSCI freeze semua saham Indonesia; Frontier downgrade warning; "fundamental investability concerns" |
> | **Jun 23 2026** | MSCI extend review ke November; *"profound investability concern"* — opaque ownership + coordinated trading |
> | **Oct 13 2026** | Danantara Bangkok roundtable (Kemenkeu+BI+OJK+IDX+MSCI) — MSCI hadir, **tidak ada sinyal** reclassification; BEI *"kaget"* |
> | **Oct 15 2026** | **Standalone consultation launched (out-of-cycle)** — bypass Frontier, langsung 2 level turun; severity signal |
> | **Oct 16–19** | Deepest-ever 2-day selloff; circuit breaker Oct 16 (−11.25%); IHSG 4,918 intraday Oct 19 |
> | **Oct 26** | IDX reforms: 80 saham high-concentration dikeluarkan dari indeks efektif Nov 2; buyback tanpa RUPS diperpanjang Jun 2027 |
> | **Nov 1–2** | Bloomberg **"Wash Trades and 5,000% Gains"** + Nikkei **"Political Maneuvers Hinder Market Reforms"** — media global konfirmasi wash trade scandal: PT Abadi +5,000% (Samuel Sekuritas >50% volume); total OJK fines **Rp2.1T** (>12 entitas); IHSG **−41.52% YTD** (worst major index globally) |
>
> **Timeline:** Consultation open until Apr 30 2027 → final decision Jun 30 2027 → implementation ~Sep-Dec 2027. MSCI language: *"expects to proceed unless consultation identifies clear evidence of material improvements"* = essentially pre-decided.
>
> **Thesis #14 acceleration:** MSCI Standalone = eksogenous shock yang mempercepatkan repricing. CDS target 164bps / USDIDR 20,020 / SBN 8.62% sebelumnya diproyeksikan T+12 (Mar 2027) — sekarang mungkin T+3 (Des 2026) atau T+6 (Mar 2027 dipercepat). KS#2 (BI coordinated package) = satu-satunya kill switch yang relevan saat ini; KS#3/KS#4 bergerak berlawanan arah.
>
> **Bryant (1980) common knowledge — EVENT TERJADI:** Oct 15 announcement = threshold common knowledge yang kita monitor sejak T-45d. Setiap EM fund manager sekarang tahu, dan tahu bahwa yang lain tahu. Rational equilibrium = sell now. Ini bukan panik; ini koordinasi rasional.

#### 💰 Fiskal

- **APBN per September 2026** (APBN KiTa, Oct 9): Pendapatan **Rp2.341,5T** (74.2% target) · Belanja **Rp2.660,5T** (69.2% pagu) · **Defisit Rp319T = 1.24% PDB** (9-bulan aktual) · Keseimbangan Primer **+Rp125.5T** (positif). **Subsidi+Kompensasi Energi YTD**: Rp376.8T per Sep (subsidi 222.5T + kompensasi 154.4T); **Rp333.9T per 30 Oct energi only** (Suahasil KSSK Nov 3) vs target subsidi energi original Rp87T → run-rate **~460%** 🔴; **target direvisi Rp500T** (dari Rp338T awal, Lapsem). ICP Oktober rata-rata **$93/bbl** (Suahasil KSSK). **Outlook full-year: defisit 4.23% GDP** (engine projection, melampaui 3% constitutional limit). **ICP Oktober resmi $117.24/bbl** (Kepmen ESDM No.416.K, publik Nov 2026) — lebih tinggi dari KSSK Nov 3 estimate ($93 = YTD rata-rata, bukan Oktober monthly)
#### 💱 FX & Sovereign

- Term premium: **~1.88%** (SBN 10Y 8.130% − BI Rate 6.25%) — approaching ORANGE threshold 2.0%
- S&P interest/revenue ratio: **~19.6%** — 4.6pp above S&P 15% negative-watch threshold 🔴
- USDIDR spot: **18,490** (Dec 30; +12.1% vs APBN Rp16,500); cadev **$147.9B** (Nov 30); DNDF contingent $8B → effective **$139.9B** | **ULN SULNI Q3 2026: $458.9B**; short-term 15.74%
- **CAD Q2 2026: −$12.5B = −3.3% PDB** — melampaui R&R 3% danger zone
- CDS 5Y: **103.0bps** (Dec 30); SBN 10Y: **8.131%**; **SBN-UST spread 3.08pp 🟠**; UIP real carry **−13.01pp** (unattractive); FSAP CAR erosion **~2.0pp**; shadow rate implied IDR **19,541** (8mo ke floor)
#### 🛢️ Energi & BBM

- Brent: **$86.3/bbl** 🟡 ($16.3 di atas APBN $70, +23%; ICP Oct actual $117.24 (Kepmen resmi); turun dari Oct $112 peak); Pertalite gap **Rp6,631/L** 🟠; Solar B50 gap **Rp13,292/L** 🔴; Subsidi+Komp run-rate **263% APBN**; Coal DMO compliance 50% (HBA gap 49%)
- BBM: Pertamax Rp15.950 | Pertamax Green Rp19.150 | **Pertalite Rp10,000 + Solar Rp6,800 TIDAK NAIK** (komitmen Bahlil — tapi fiskal sudah menanggung)
- **LNG**: JKM spot $28+/MMBtu; Hormuz effectively closed; vessel transits single digit/hari
- **Russia-Indonesia Energy Deal**: Framework MoU ~**150 juta barel** G2G crude oil via **Lemigas** + LPG (Apr–Sep 2026); ESPO API 34–36° = Minas-compatible; "jangan tanya harga" (Bahlil); ESPO discount vs Brent est. ~$10–15/bbl → engine override: `RUSSIA_CRUDE_DISCOUNT_USD` (default 0). Lihat [Russia-Indonesia Energy Deal](#russia-indonesia-energy-deal-2026)
#### 📈 Pasar Modal

- **Rezim: Q1 Goldilocks** (Growth↑ Inflation↓) — PMI 54.8; Growth ROC +3.66%; Inflation ROC −56.33%
- **IHSG**: **5,147 pts** 🟡 (Dec 30) | P/E **7.6x** | **A/D ratio 3.00** 🟢 breadth recovered | realized vol **19.76% ann** | M9 0/100 | P/E discount **38.4%** vs Thailand (7.6x vs 12.3x); IHSG floor estimate **4,189** (−18%, PE reversion: P(downgrade)=89%×5.5x + P(rev)=11%×12x)
#### ⚠️ Alerts & Transmisi

- **⚠️ DNDF 1M ZERO BIDS Oct 27**: BI tawarkan forward Rp18,199/USD 1 bulan — **tidak ada pembeli**. NDF offshore 18,210. Artinya: pasar ekspektasi IDR >18,199 dalam 1 bulan. Forward anchor BI gagal. `USDIDR_NDF_1M_RATE=18210` diset.
- **⚠️ Morris-Shin ALERT ACTIVE**: oil belief dispersion (CV>12%) + CDS velocity +4.4bps/wk + **DNDF 1M failure** → self-fulfilling attack window MELEBAR; confidence gate VULNERABILITY ZONE (net DC-AC +14); SRBI sterilization burden 38.7% cadev; catalyst watch: Pertamina loss disclosure, APBN Kita quarterly
- **⚠️ SRBI TREND**: Nov 20 = 1.49x (collapsed post-Nov hike) → **Dec 18 = 1.78x** (Rp31.08T/Rp17.5T, improved post-Dec 16 hike). Foreign inflow Rp23T Dec 18 (post-hike). Sterilization burden 35.3% cadev.
- **⚠️ TRANSMISSION UNDERWAY (SSS=91/100)**: political stress **93/100 🔴** transmitting to financial markets (avg 41/100). Gap CLOSING — forced-sell and mandate-exit mechanics EXECUTION PHASE, not forecast. Silent phase over. A/D ratio collapsed 1.38→0.41 overnight — broad-based selling.
- **✅ MSCI SAIR Nov 12 DONE** — Standalone consultation confirmed; free-float exclusions executed; `MSCI_SAIR_DATE` → `2027-05-08`. Next stage-gate: consultation close **Apr 30 2027** → decision **Jun 30 2027**. P(reversal) auto-formula ~13% base + 5pp Fernandez Nov10 = **~18%** on `/bs`.
  - **Nov 30 2026 rebalancing** (effective close Nov 30 → Dec 1): **Standard deleted:** BRPT (full exit) + BRMS (downgraded to SmallCap). **Standard remaining (7):** BBCA BBRI BMRI BBNI TLKM ASII UNTR. **SmallCap deleted:** AVIA CTRA MTEL EMTK RAJA WIFI. Net: ~43 → ~35 constituents. **Passive outflow bounded:** Rp1.2T (~$68M) per Mirae Asset + Maybank Sekuritas — BRPT Rp700B + BRMS Rp280B dominant. Distinct from $3–8B Standalone downgrade scenario (Jun 2027). Sumber: [Tempo EN](https://en.tempo.co/read/2123462/msci-dumps-8-indonesian-stocks-in-november-review-heres-the-list) · [Kontan](https://investasi.kontan.co.id/news/ada-potensi-outflow-rp-12-triliun-usai-rebalancing-msci-begini-dampaknya-ke-ihsg) · [Kalderanews](https://www.kalderanews.com/2026/11/rebalancing-msci-november-2026-saham-brpt-dan-brms-resmi-terdepak/)
- **⚠️ PHK**: 1.100 pekerja at risk 30d window (trend signal); 2 tahun Prabowo-Gibran berlangsung — public discontent spills to streets (ABC News)
- **⚠️ Gelombang Demo Jakarta Oct 20–29**: (1) **Oct 20** — tuntutan lapangan kerja + karhutla; BBM langka Bali; 2th Prabowo (2) **Oct 28 (Hari Sumpah Pemuda)** — 53 elemen di Bundaran HI, Monas, DPR/MPR, Tugu Tani; BEM UI + Komite Sadar tema *"Tepati atau Pergi"*; three-finger salute; spanduk "Prabowo-Gibran Gagal Total" + "All Eyes on Karhutla" (3) **Oct 29** — 61 titik aksi (Polda Metro Jaya); BEM SI se-Jabodetabek, BEM UNJ, Trisakti, Federasi Serikat Pekerja Global, Gerakan Ojol Bersatu, UMKM; kawasan Monas, DPR/MPR, Istana Negara, kementerian
- **⚠️ HASHIM DJOJOHADIKUSUMO — INNER CIRCLE IDR WARNING (Oct 29, Rapimnas Kadin 2026)**

> ### 🚨 Elite Inner Circle Acknowledges IDR Crash Risk — Narrative Control Breakdown
>
> ![Hashim IDR Warning](docs/screenshots/hashim-idr-warning-oct29-2026.webp)
>
> **Venue:** Rapimnas Kadin 2026, Hotel Borobudur Jakarta — Ketua Dewan Pertimbangan Kadin + adik kandung Presiden Prabowo + Presidential Special Envoy for Climate & Energy.
>
> **Exact quotes:**
> - *"Rupiah bisa semakin lemah. Saya sudah hitung, bisa di Rp 20.000–Rp 21.000. Ada yang bilang Rp 22.000."*
> - *"Ini bisa menjadi bencana dan malapetaka bagi ekonomi Indonesia."*
> - *"Ada indikasi memang ada praktik-praktik yang tidak sehat yang terjadi di pasar saham kita."*
> - *"Mohon dengan sangat praktik goreng-gorengan segera dihentikan."*
>
> **Market conditions saat pernyataan:** USDIDR **18,166** | IHSG **5,098 (−3.49%)** | semua sektor merah | 32.7 juta investor ritel Indonesia at risk.
>
> **Referensi Turkey:** Hashim sebut otoritas pasar Turki menangkap 94 pelaku manipulasi pasar sebagai preseden.
>
> Sumber: [Kompas](https://money.kompas.com/read/2026/10/29/163527826/hashim-peringatkan-rupiah-bisa-tembus-rp-22000-per-dollar-as-jika-masalah-msci-tidak-diselesaikan) · [CNBC Indonesia](https://www.cnbcindonesia.com/market/20261029150348-17-780613/hashim-warning-rupiah-bisa-tembus-rp21000-per-dolar-as) · [Kontan](https://nasional.kontan.co.id/news/minta-kadin-tak-ikut-praktik-saham-gorengan-hashim-rupiah-bisa-anjlok-ke-rp-22000)
>
> **M6 — Narrative Credibility:** Elite inner circle publicly acknowledge IDR crash risk ke Rp22.000 = **narrative credibility breakdown**. Elite rhetoric jauh di depan aksi kebijakan konkret — *gap* itu yang mahal harganya. Classic pre-crisis divergence: pejabat bicara risiko tapi belum ada paket stabilisasi konkret.
>
> **M12 — Political Risk:** Insider (adik Presiden) warn publik = posterior shift market. Kalau orang dalam sudah bilang "bencana", situasi aktual lebih parah dari yang diumumkan resmi. Ini bukan analis luar; ini pengetahuan dari dalam istana yang bocor lewat Kadin.
>
> **M9 — Market Stress:** "Penggorengan saham" = Hashim mengakui thin volume + manipulation yang memperburuk volatilitas. Konsisten dengan A/D ratio 0.04 (Oct 29 morning check) — near total breadth collapse. Market structure rusak, bukan hanya sentimen.
>
> **Ironi / Timing:** Engine sudah signal SCD 89% RED, CDS 119.3bps, Morris-Shin alert sejak 2-3 minggu lalu. Pernyataan Hashim = catching up ke apa yang engine sudah deteksi. Bukan wawasan baru — ini konfirmasi publik dari dalam. **Morris-Shin revelation event terjadi**: informasi privat (elite assessment) menjadi common knowledge → belief dispersion turun → koordinasi attack window menyempit tapi probability naik.

- **⚠️ PANDU SJAHRIR (DANANTARA CIO) — GCG CONFLICT OF INTEREST (Oct 29, Bloomberg Investigasi)**

> ### 💣 MSCI Reform Champion Owns Stake in OJK-Sanctioned Broker — Governance Credibility Bomb
>
> **Bloomberg News, 29 Oktober 2026:** Pandu Sjahrir — Danantara CIO, muka utama Indonesia di MSCI, advocate utama GCG reform — **secara tidak langsung memiliki 27.5% saham di PT Supra Sekuritas Indonesia**, broker yang OJK sanksi Oktober 2026 atas pelanggaran terkait manipulasi pasar.
>
> **Struktur kepemilikan:** Pandu → 99.99% PT Asha Artha Sehati → 27.5% Supra Sekuritas. Supra Sekuritas = "SS" dalam pengumuman sanksi OJK (OJK hanya sebut inisial). Supra Sekuritas trader saham PT Dian Swastatika Sentosa — salah satu perusahaan di jantung kasus sanksi OJK.
>
> **Timeline konflik:** Pandu bertemu CEO MSCI Henry Fernandez Sep 2026 di New York untuk tanya *"apa yang bisa dilakukan Indonesia?"*. Oct 13: Pandu di event Danantara sela-sela IMF Bangkok — MSCI juga hadir. Publik: Pandu bilang MSCI adalah *"wake-up call"* dan Indonesia perlu pasar *"transparan, adil, dan dipercaya"*.
>
> **Respons juru bicara Pandu:** Investasi pasif, tidak pernah di board/komisaris/manajemen, tidak ada peran operasional. *"Kepemilikannya tidak boleh dikaitkan dengan tanggung jawab atas tindakan perusahaan."*
>
> **M6 — Narrative Credibility:** Orang yang paling keras bicara GCG = co-owner broker yang disanksi karena governance failure. Gap antara retorika dan realita tidak bisa lebih lebar dari ini. Narrative credibility Indonesia di mata MSCI: **COLLAPSE**. Pandu adalah wajah reformasi — jika wajah itu cacat, siapa yang tersisa untuk meyakinkan MSCI?
>
> **M5 — Foreign Flow / MSCI Path:** MSCI SAIR Nov 12 T-6d. Defense Indonesia selama ini bergantung pada kredibilitas Pandu sebagai liaison. Bloomberg exposé ini = defense posture Indonesia di konsultasi MSCI melemah dramatically. P(reversal MSCI) turun lebih jauh dari <15%.
>
> **M12 — Political / Institutional Capture:** Danantara (sovereign wealth fund Rp 9.000T AUM) dipimpin oleh orang yang co-owns broker di tengah manipulasi probe. Institutional integrity questioned at sovereign level.
>
> Sumber: [Bloomberg](https://www.bloomberg.com/news/articles/2026-10-29/indonesia-s-wealth-fund-cio-owns-stake-in-sanctioned-brokerage) · [Free Malaysia Today](https://www.freemalaysiatoday.com/category/business/2026/10/29/indonesia-s-wealth-fund-cio-owns-stake-in-sanctioned-brokerage) · [The Star](https://www.thestar.com.my/aseanplus/aseanplus-news/2026/10/29/indonesias-wealth-fund-cio-owns-stake-in-sanctioned-brokerage)
>
> **Konteks keluarga:** Pandu = putra **Dr. Sjahrir** (almarhum — ekonom senior, anggota Wantimpres era Presiden SBY) dan **Nurmala Kartini Sjahrir** (antropolog, Dubes Indonesia untuk Argentina 2010–2014). Ibunya adalah **adik kandung Luhut Binsar Pandjaitan** — Ketua Dewan Ekonomi Nasional (DEN), arsitek utama pembentukan Danantara. Pandu = **keponakan langsung Luhut**. Ini bukan sekadar koneksi jaringan bisnis personal — ini jaringan keluarga yang menempatkan keponakan dari figur policy ekonomi paling konsisten dalam dua dekade terakhir sebagai CIO sovereign wealth fund Rp9.000T. Ketika sosok itu ternyata co-owns broker OJK-sanksi di tengah probe market integrity yang memicu MSCI Standalone consultation, pertanyaannya bukan hanya tentang konflik kepentingan individu — tapi **capture institusional di tingkat sovereign**.

### 📅 Baselines Log — Okt–Nov 2026

> Kronologi morning-check baselines. SCD + module scores + key market data per tanggal.

**📅 Oct 30 2026** | SCD **87% 🔴** | 8/13 | A/D **0.85** (recovery) | CDS **103.0bps** (−16.3 technical relief) | USDIDR **18,150** | Brent **$112.0/bbl**
RED: M12 polrisk 98 · M10 fiscal 72 | ORANGE: M4 cmdy 65 · M5 flow 64 · M11 dom 60 · M2 sov 54 · M3 FX 54 · M6 narr 53 | YELLOW: M8 bank 36 · M7 ASEAN 25 | GREEN: M9 mkt 17 · M1 BoP 25 · M13 ULN 12
Thesis #14 hari ke-38 TRIGGERED: targets CDS 164bps / USDIDR 20,020 / SBN 8.62% | all KS inactive

**📅 Nov 11 2026** | SCD **75% 🔴** | 5/13 | IHSG **5,114** | A/D **1.11** | CDS **98.6bps** | SBN 10Y **7.550%** | USDIDR **18,150** | Brent **$92.4/bbl** | Reserves **$146.8bn**
RED: M12 polrisk 100 · M11 dom 100 · M10 fiscal 95 · M4 cmdy 92 | ORANGE: M3 FX 67 (ATTACK ZONE) · M5 flow 47
⚠ PHK YTD **90k CRITICAL** | Calvo 4.11pp | MSCI SAIR T-1d IMMINENT | Bryant T+27d ETF peak | implied IDR 19,395 | Health: 56 fresh / 1 stale
Thesis #14 hari ke-50 TRIGGERED | all KS inactive

**📅 Nov 13 2026** | SCD **78% 🔴** | IHSG **5,074** | A/D **1.67** | CDS **~105bps** | SBN 10Y **~7.3%** | USDIDR **18,215** | Brent **$97.3/bbl**
⚠ **MSCI SAIR Nov 12 DONE**: Standalone confirmed → `MSCI_SAIR_DATE=2027-04-30` | consultation close Apr 30 2027 → decision Jun 30 2027 → impl Sep-Dec 2027
**APBN KiTa Nov 13**: Deficit YTD **Rp379.0T** (54.9% pagu ✅) | Spending Rp2,763.1T (71.9%) | Subsidi+Kompensasi 93% run-rate
Thesis #14 hari ke-52 TRIGGERED | T+90=Dec 21 → CDS 164 / IDR 20,020 / SBN 8.62% | MSCI next: Apr 30 2027

**📅 Nov 16 2026** | SCD **74% 🔴** | 5/13 | IHSG **5,285** | A/D **0.50** | CDS **97.2bps** | SBN 10Y **7.607%** | USDIDR **18,250** | Brent **$96.3/bbl** | Reserves **$146.8bn**
RED: M10 fiscal 100 · M11 dom 88 · M12 polrisk 100 · M4 cmdy 78 · M3 FX 75 (ATTACK ZONE) | YELLOW: M8 bank 48 · M9 mkt 35
⚠ BBRI Q3: NPL 2.85%/provisions 5.26% seeded | Calvo 4.17pp | Brent $3.7 → Bahlil $100 ceiling | B-P spiral 1/3 | PHK 90k
**Thesis #14 auto-killed** (KS#3: SBN asing 16.73%>15%); partial: 97/164bps · 18,250/20,020 · 7.607/8.62% → **Thesis #15 ARMED+TRIGGERED**: CDS 192 / IDR 20,327 / SBN 9.11% | T+90=Feb 14 2027 | MSCI P(rev) 6%

**🚨 Nov 17–19 2026 — Triple Shock:**
BI Rate **+25bps → 6.00%** (RDG Nov 17-18; DFR 5.25% / LF 6.75%; alasan: IDR defense + imported inflation) | JISDOR **Rp18,264** (record IDR weakest; +10.7% vs APBN Rp16,500) | SULNI Q3 2026: ULN **$458.9B** | ULN/GDP **30.9%** | ST **15.7%** [`ULN_SHORTTERM_PCT=15.70`]
Term premium **1.61%** (7.607%−6.00%) | Calvo r−g **+2.14pp SEVERE** | Health: 80 fresh | `docs/Q4_2026_DOMINO_EFFECT_IDR_ULN_BIRATE.md` created

**📅 Nov 19 2026** | SCD **79% 🔴** (↑8pp) | 6/13 | IHSG **5,249** | CDS **100.0bps** | SBN 10Y **7.607%** | USDIDR **18,263** | Brent **$89.1/bbl** | Reserves **$146.8bn** (eff $138.8bn)
RED: M10 fiscal 100 · M11 dom 100 · M12 polrisk 99 · M4 cmdy 79 · M3 FX 77 · M6 narr 50
⚠ **SULNI DSR Tier-1 auto-fetch LIVE**: 13.31% Q3-2026 (thr 19.5%); M13 dual-track scoring | Calvo +2.14pp | Interest/revenue 20.6% | implied IDR 20,046
Thesis #15 hari ke-3: 100.0→192bps / 18,263→20,327 / 7.607→9.11% | KS#3=13.05% (below 15%) | MSCI P(rev) 6% T-162d

**📅 Nov 22 2026** | SCD **89% 🔴** (↑10pp) | 7/13 | IHSG **5,146** | A/D **0.43** | CDS **99.6bps** | SBN 10Y **7.607%** | USDIDR **18,158** | Brent **$89.5/bbl** | VIX **35.89** (Fri close, +86% week)
⚠ **CONFIDENCE GATE ATTACK ZONE** (M3 FX) | **NEW: Velocity ETA panel** added to /bs | ES/NQ Sun open +0.45%/+0.5% (relief rally) | M9 mkt 40 🟡
Thesis #15 hari ke-6: 99.6→192bps / 18,158→20,327 / 7.607→9.11% | all KS inactive

**📅 Nov 23 2026** | SCD **92% 🔴** (+3pp) | 8/13 | IHSG **5,079** (−1.3%) | A/D **0.10 PANIC** | CDS **103.1bps** (+3.5 breakout) | SBN 10Y **7.711%** | USDIDR **18,158** | Brent **$89.5/bbl** | Reserves **$146.8bn**
RED: M10 fiscal 100 · M12 polrisk 93 · M4 cmdy 79 | ORANGE: M3 FX 64 (ATTACK ZONE) · M11 dom 64 · M6 narr 51 · M5 flow 50 · M9 mkt 50
⚠ **CASCADE APPROACH** (IHSG→5,000 psych floor) | CDS breakout dari Oct stagnation | Calvo +2.14pp | PHK 90k CRITICAL
Thesis #15 hari ke-7: 103.1→192bps / 18,158→20,327 / 7.711→9.11% | T+90=Feb 14 2027 | all KS inactive

**📅 Nov 24 2026** | SCD **63% 🟠** (↓29pp dari Nov 23) | 5/13 | IHSG **5,242** | A/D **2.14** 🟢 | CDS **99.6bps** | SBN 10Y **7.712%** | USDIDR **18,131** | Brent **$88.3/bbl** | Reserves **$146.8bn** (eff $138.8bn)
RED: M10 fiscal 100 · M12 polrisk 88 · M4 cmdy 78 · M11 dom 77 | ORANGE: M3 FX 57 (ATTACK ZONE) | YELLOW: M8 bank 43 · M6 narr 48 · M2 sov 34 | GREEN: M5 flow 28 · M1 BoP 25 · M9 mkt 0 · M13 ULN 5
⚠ Brent $88.3 relief (dari $112 peak Oct) + IHSG breadth recovery (A/D 2.14) → SCD drop 92→63%; SRBI bid-cover 1.49x (early outflow signal) | Calvo +2.24pp | PHK 90k YTD | ULN/GDP **31.2%** (Lapsem 17,500 basis)
Thesis #15 hari ke-8: 99.6→192bps / 18,131→20,327 / 7.712→9.11% | T+90=Feb 14 2027 | all KS inactive

**📅 Nov 25 2026** | SCD **65% 🟠** | 5/13 | IHSG **5,242** | A/D **2.14** 🟢 | CDS **99.6bps** | SBN 10Y **7.712%** | USDIDR **18,131** | Brent **$88.3/bbl** | Reserves **$146.8bn** (eff $138.8bn)
RED: M10 fiscal 100 · M12 polrisk 91 · M4 cmdy 79 · M11 dom 77 | ORANGE: M3 FX 57 | YELLOW: M8 bank 43 · M6 narr 47 · M2 sov 34 | GREEN: M9 mkt 0 · M7 asean 17 · M5 flow 26 · M1 bop 25 · M13 uln 5
🚨 **MORRIS-SHIN CONFIDENCE GATE ESKALASI: VULNERABILITY (DC+14) → ATTACK ZONE (DC+32)** — dominant strategy sekarang attack *regardless of coordination*; komunikasi/SRBI/BI rate tidak lagi cukup untuk deter; hanya perbaikan fundamental (cadev↑ / fiscal credible) yang bisa keluar dari zone ini | SRBI bid-cover 1.49x (di bawah 1.5x) | PMI 54.0 ↑ (Goldilocks) | 4 pangan spike (Nataru) | MSCI_REVERSAL_PROBABILITY_OVERRIDE unset → P(rev) 13% auto
Thesis #15 hari ke-9: 99.6→192bps / 18,131→20,327 / 7.712→9.11% | T+90=Feb 14 2027 | all KS inactive | 5 reform conditions PENDING
📋 **DANANTARA LK 2025 AUDITED RILIS** (25 Nov, 13:00 WIB): Total aset **Rp11.607T** · ekuitas **Rp2.980T** · laba bersih 9bln **Rp203,4T** / annualized **Rp259,6T** · ROE **8,7%** · BPK opini **WTP** · Annual Report PDF publik ([cloudfront](https://d19ypesdspgr78.cloudfront.net/1020/Laporan-Tahunan-2025-Danantara-Indonesia.pdf)); full LK+CALK tidak terpisah · M6↑: laba aktual vs pre-audit Rp276T (−Rp16,4T) + DIM 86,7% offshore (klaim stabilizer vs aksi) + BPK LKPP irregularity (BUMN "cucu" bukan "anak" langsung BPI) · M12↑: DPR 9 catatan; DIM ROAE 0,8% miss 76,5% | Lihat [`docs/Danantara_LK2025_Kontribusi_ke_Negara.md`](docs/Danantara_LK2025_Kontribusi_ke_Negara.md) · Research: [`docs/thesis15_revalidasi_dim_offshore_des2026.docx`](docs/thesis15_revalidasi_dim_offshore_des2026.docx) · [`docs/m6_dim_offshore_scoring_plan.docx`](docs/m6_dim_offshore_scoring_plan.docx)
**📅 Nov 25 2026 (16:13 WIB — afternoon check)** | SCD **79% 🔴 RED** ↑ dari 65% | IHSG **5,198** · A/D **0.60** | USDIDR **18,310** | Brent **$88.2** | CDS **103bps** | SBN **7.696%**
RED: M10 fiscal 100 · M11 dom 100 · M12 polrisk 96 · M4 cmdy 78 | ORANGE: M3 FX 69 (ATTACK ZONE DC+34) · M6 narr 50 | YELLOW: M8 bank 44 · M2 sov 35 | GREEN: M5 flow 26 · M1 bop 25 · M9 mkt 29 · M13 ULN 5 · M7 asean 18
⚡ SCD naik +14pp dari pagi (65→79); M11 dom 77→100 (7 komoditas spike: beras/cabai/bawang putih/daging sapi/daging ayam/telur/gula — Nataru pressure aktif); M6 narr 47→50 ORANGE | ATTACK ZONE DC+34 → spekulan rational attack regardless of coordination | PHK 90k YTD | 7 pangan spike
Thesis #15 hari ke-9 TRIGGERED: CDS 103bps→192bps target (+89bps) | USDIDR 18,310→20,327 target (+2,017) | SBN 7.696→9.11% target (+141bps)

**📅 Dec 3 2026** | SCD **72% 🔴 RED** | 5/13 | IHSG **5,413** · A/D **1.00** | CDS **104bps** | SBN **7.786%** | USDIDR **18,410** | Brent **$91.8/bbl** | Reserves **$146.8bn** (eff $138.8bn)
RED: M10 fiscal 100 · M11 dom 100 · M12 polrisk 91 · M3 FX 77 · M4 cmdy 73 | YELLOW: M5 flow 37 · M8 bank 45 · M6 narr 48 · M2 sov 36 | GREEN: M9 mkt 10 · M1 bop 25 · M7 asean 17 · M13 uln 5
🚨 **M3 FX ESKALASI → RED 77**: USDIDR 18,410 (+100 dari Nov 25) · vol 30d 30.78% (z=3.42 extreme) · ATTACK ZONE DC+31 | Subsidi run-rate **521%** (↑dari 419%) — Pertalite gap Rp7,612/L hike risk **RED** · Solar B50 gap Rp13,571/L RED · ICP $91.8 — margin ke $100 Bahlil hanya **$8.2/bbl** | Hormuz traffic **8% of pre-war** 🔴 | MSCI consultation 25% complete P(rev)=12% | Solar langka Dumai 500 sopir aksi · 1,000 pekerja aksi ke Danantara+Pertamina (Dec 1)
Thesis #15 hari ke-17 TRIGGERED: 104→192bps (+88bps) · 18,410→20,327 (+10.4%) · 7.786→9.11% (+132bps) | all KS inactive | T+90=Feb 14 2027
🚨 **PANDU SJAHRIR MUNDUR dari Danantara** (efektif 30 Nov 2026, diumumkan 1 Des): CIO + CEO DIM mundur — alasan resmi "fokus keluarga"; konteks: 6 hari setelah DIM profit miss 76,5% dipaparkan ke DPR. DIM kini dipimpin langsung Rosan (CEO rangkap); **tidak ada pengganti CIO**. Reuters: *"latest in a string of sudden exits by key financial leaders"*. Bloomberg: *"unexpectedly… fresh uncertainty."* M12↑ (institutional fragility); M5↑ (Pandu = face of MSCI reform dialog — bertemu Fernandez Sep 2026, hadir Bangkok — departure removes primary MSCI engagement champion, P(rev) bias turun). Lihat [README Pandu Bloomberg exposé](#-pandu-supra-sekuritas-october-2026--m6m12)

**📅 Dec 7 2026** | SCD **99% 🔴 RED** | 5/13 | IHSG **5,358** · A/D n/a | CDS **107bps** | SBN **8.13%** | USDIDR **18,410** | Brent **$89.6/bbl** | Reserves **$147.9bn**
RED: M10 fiscal 100 · M12 polrisk 90 · M4 cmdy 73 · M3 FX 77 · M11 dom 77 | YELLOW: M8 bank 48 · M6 narr 50 · M2 sov 36 | GREEN: M5 flow 30 · M1 bop 25 · M9 mkt 17
⚠ CDS spread anomaly (47bps intraday → corrected to 107bps); /pv regex SyntaxError fix; SBN 10Y hits 8.13% (term premium 2.13%)

**📅 Dec 18 2026** | SCD **88% 🔴 RED** | 5/13 | IHSG **5,192** · A/D n/a | CDS **108.1bps** | SBN **8.13%** | USDIDR ~18,400 | Brent **$87.5/bbl** | Reserves **$147.9bn** (eff $139.9bn)
RED: M10 fiscal 100 · M12 polrisk 90 · M4 cmdy 73 · M3 FX 75 · M11 dom 88 | YELLOW: M8 bank 48 · M6 narr 50 · M2 sov 40 | GREEN: M5 flow 34 · M1 bop 25 · M9 mkt 35
⚠ BI Rate hike +25bps Dec 15-16 RDG → 6.25% (DFR 5.50% LF 7.00%); SRBI Dec 18 = 1.78x (↑dari 1.49x, post-hike improvement); Nota Pastoral 11 Uskup; Doom Loop 75/100 5/8 | Health: 80 fresh
Thesis #15 hari ke-32 TRIGGERED: 108.1→192bps · 18,400→20,327 · 8.13→9.11% | T+90=Feb 14 2027

**📅 Dec 22 2026** | SCD **64% 🟠 ORANGE** | 5/13 | IHSG **5,165** · A/D **0.58** | CDS **107.6bps** | SBN **8.127%** | USDIDR **18,426** | Brent **$88.2/bbl** | Reserves **$147.9bn** (eff $139.9bn)
RED: M10 fiscal 87 · M12 polrisk 90 | ORANGE: M4 cmdy 67 · M3 FX 53 (ATTACK ZONE DC+31) · M11 dom 64 | YELLOW: M8 bank 49 · M6 narr 47 · M2 sov 40 · M5 flow 34 | GREEN: M9 mkt 30 · M1 bop 25 · M7 asean 18 · M13 uln 5 · regime 10
✅ 13 new indicators deployed: nickel $12,628/ton · SBN 89.3% · FDI $17.8B · retail 1.2% · Gini 0.368 · conflict 100 | Health: **92 fresh | 2 aging | 0 stale | 0 critical**
⚠ BI Rate 6.25% (cumul 150bps); Calvo 4.03pp SEVERE; B-P spiral 2/3; Minsky FIH SPECULATIVE; Moody's review Jan 14 T-23d | Wapres Amran dilantik 11 Des, VP seat aktif
Thesis #15 hari ke-36 TRIGGERED: 107.6→192bps · 18,426→20,327 · 8.127→9.11% | T+90=Feb 14 2027 | all KS inactive

**📅 Dec 28 2026** | SCD **47% 🟡 YELLOW** (↓17pp) | 4/13 | IHSG **5,190** · A/D **1.38** 🟢 | CDS **104.2bps** | SBN **8.129%** | USDIDR **18,347** | Brent **$88.5/bbl** | Reserves **$147.9bn** (eff $139.9bn)
RED: M10 fiscal 88 · M12 polrisk 83 | ORANGE: M4 cmdy 67 · M11 dom 54 | YELLOW: M3 FX 42 · M8 bank 41 · M6 narr 46 · M5 flow 38 · M2 sov 33 | GREEN: M9 mkt 3 · M7 asean 26 · M1 bop 25 · M13 uln 5 · regime 10
⚠ Holiday lag (Dec 22-28): nickel/CDS 1Y/PUAB/IHSG-vol aging — auto-refresh next trading day | Coordinated response PARTIAL (SCD −4pp policy adj) | Calvo 4.03pp SEVERE | Moody's review **T-17d (Jan 14)** | Health: 85 fresh | 7 aging | 2 stale | 0 critical
Thesis #15 hari ke-42 TRIGGERED: 104.2→192bps · 18,347→20,327 · 8.129→9.11% | T+90=Feb 14 2027 | all KS inactive

**📅 Dec 29 2026** | SCD **56% 🟠 ORANGE** (↑9pp) | 4/13 | IHSG **5,121** · A/D **0.41** 🔴 | CDS **104.2bps** | SBN **8.130%** | USDIDR **18,460** | Brent **$88.9/bbl** | Reserves **$147.9bn** (eff $139.9bn)
RED: M10 fiscal 88 · M12 polrisk 93 | ORANGE: M4 cmdy 67 · M11 dom 63 | YELLOW: M9 mkt 41 · M3 FX 39 · M8 bank 42 · M6 narr 47 · M2 sov 33 · M5 flow 32 | GREEN: M1 bop 25 · M7 asean 19 · M13 uln 5 · regime 10
⚠ A/D breadth panic 0.41 (was 1.38 Dec 28); M12 93 🔴 (↑10pp); M9 41 (was 3); 20 BPR/BPRS berguguran kaleidoskop 2026 (Kompas); Telur+Gula Pasir spike; USDIDR +113 ke 18,460 | Moody's review **T-16d (Jan 14)** | Health: 89 fresh | 3 aging | 2 stale | 0 critical
Thesis #15 hari ke-43 TRIGGERED: 104.2→192bps · 18,460→20,327 · 8.130→9.11% | T+90=Feb 14 2027 | all KS inactive

**📅 Dec 30 2026** | SCD **51% 🟠 ORANGE** (↓5pp) | 4/13 | IHSG **5,147** · A/D **3.00** 🟢 | CDS **103.0bps** | SBN **8.131%** | USDIDR **18,490** | Brent **$86.3/bbl** | Reserves **$147.9bn** (eff $139.9bn)
RED: M10 fiscal 88 · M12 polrisk 88 | ORANGE: M4 cmdy 67 · M11 dom 66 | YELLOW: M3 FX 41 · M8 bank 42 · M6 narr 47 · M2 sov 32 · M5 flow 27 | GREEN: M9 mkt 0 · M7 asean 16 · M1 bop 25 · M13 uln 5 · regime 10
⚠ A/D breadth recovery 3.00 (↑dari 0.41 Dec 29); M12 88 (↓5pp); BBM Bali langka tambang ilegal; demo 21 negara aktif; Brent $86.3 relief (↓$2.6 dari Dec 29) | Moody's review **T-15d (Jan 14)** | Health: 80 fresh | 1 aging | 0 stale | 0 critical
Thesis #15 hari ke-44 TRIGGERED: 103.0→192bps · 18,490→20,327 · 8.131→9.11% | T+90=Feb 14 2027 | all KS inactive

- **🤝 FERNANDEZ + PRABOWO DIRECT CALL — MSCI SOFTENING (Nov 23, Bloomberg Investigasi)**

> ### 💡 MSCI CEO Discussed Avoiding Indonesia Downgrade — Dalio-Brokered Nov 10 Call
>
> <img width="420" alt="Bloomberg: MSCI Discussed Avoiding Indonesia Downgrade With Prabowo, Dalio — Ray Dalio (Photographer: Ore Huiying/Bloomberg)" src="docs/assets/bloomberg-dalio-nov23.jpg" />
>
> **Bloomberg News, 23 November 2026** (Alastair Marsh, Faris Mokhtar, Anders Melin): MSCI CEO **Henry Fernandez** dan **Presiden Prabowo** berbicara lebih dari satu jam dalam conference call **10 November 2026** yang di-broker oleh **Ray Dalio** (Bridgewater). Turut hadir: **Rosan Roeslani** (CEO Danantara) dan beberapa staf/aide.
>
> **Fernandez:** MSCI *"did not necessarily intend to downgrade Indonesia"* — willing to consider alternatives to two-step downgrade. MSCI akan terus memberi advisory pada langkah-langkah yang diperlukan.
>
> **Dalio:** berbicara atas nama **JPMorgan Chase, Goldman Sachs, dan Jane Street** — menganggap MSCI move sebagai *"overreaction."* Dalio adalah longtime acquaintance Fernandez; informal adviser Danantara sejak awal 2025, penerima **Bintang Jasa Utama** (Sep 2026).
>
> **5 Reform Conditions (dari Fernandez — verbatim Bloomberg):**
> | # | Kondisi | Status |
> |---|---------|--------|
> | 1 | Remove political affiliates from DK OJK ("conflicted, should take more robust action") | 🔴 PENDING |
> | 2 | Improve investor communication | 🔴 PENDING |
> | 3 | Clearer rules for HSC list | 🔴 PENDING |
> | 4 | Clearer criteria and timing for LQ45 changes | 🔴 PENDING |
> | 5 | Criminal enforcement beyond largest names (Mirae + Prabowo pledge) | 🔴 PENDING |
>
> **Prabowo:** *"pledged greater enforcement."* Tiga minggu sebelumnya di pidato televisi: Indonesia *"tidak mau diintimidasi"* MSCI — pivot signifikan dalam postur komunikasi.
>
> **Market reaction (Nov 23, saat artikel terbit):**
> IHSG: −1.6% pagi → **+1.9%** siang (balik total, reversal penuh)
> IDR: 18,158 → **18,200** (penguatan terkuat dalam hampir 3 minggu per BI Exec Director Erwin Hutapea)
>
> **Mirae** (base case tetap standalone): *"Would revisit position if Financial Services Authority board changes are carried out and if HSC cases produce criminal cases beyond the largest names."*
> **Trimegah** (Aldo Perkasa): *"If the execution is good, I think this would be game changer for Indonesia."*
> **Kiwoom** (Liza Camelia): *"The ball is now in the president's court."*
>
> **M5 — Foreign Flow / MSCI Path:** Fernandez softening = prior shift besar. P(reversal) dashboard naik dari ~6% → ~17% (formula conditions-based, belum ada condition MET). Setiap condition yang ter-confirm = +7pp tambahan. Watch `/bs` → MSCI panel untuk live tracker.
>
> **M6 — Narrative Credibility:** Pivot dari retorika *"tidak mau diintimidasi"* ke direct engagement = narrowing rhetoric-action gap. Tapi kondisi konkret (OJK board, criminal cases) belum terpenuhi — Mirae masih standalone base case.
>
> **M12 — Political Risk:** Dalio sebagai broker = level pressure yang tidak ada precedent. JPMorgan + Goldman + Jane Street explicit → ini bukan sinyal pasar biasa, ini institutional investor coalition aktif. Prabowo engagement langsung = positive credibility signal, tapi eksekusi 5 kondisi = ujian sesungguhnya.
>
> **Thesis #15:** Softening ini BUKAN kill switch trigger — P(reversal) naik tapi KS conditions (CDS <75bps, SBN-UST <366bps, IDR vol <5%) masih jauh. Treat sebagai **disconfirmation candidate**, bukan konfirmasi kill. Monitor 5 conditions; jika 3+ MET dalam 60d → reassess.
>
> Sumber: [Bloomberg](https://www.bloomberg.com/news/articles/2026-11-23/msci-discussed-avoiding-indonesia-downgrade-with-prabowo-dalio) · [Mirae Research Note Nov 23] · [Trimegah Research Note Nov 23] · [Kiwoom Research Note Nov 23]

---

## 📈 Pasar Modal & FX [M2+M3+M5+M9]

> Event log kronologis (MSCI blockquote, Hashim, Pandu, Fernandez-Prabowo) ada di [Live Readings](#-live-readings--nov-24-2026) + [Baselines Log](#-baselines-log--okt-nov-2026) di atas. Section ini = analisis terstruktur per sub-topik.

### MSCI Standalone — EM → Standalone [M5]

**Status: konsultasi aktif** (Oct 15 2026, out-of-cycle) → lihat full event record: [🚨 MSCI block di Live Readings](#-msci-standalone-consultation--oct-15-2026-2040-gmt) | [Fernandez-Prabowo Nov 10 call (Bloomberg Nov 23)](#-dalio-brokered-nov-10-call)

| Parameter | Detail |
|-----------|--------|
| **Jenis** | EM → Standalone (bukan Frontier) — pertama di dunia karena governance, bukan geopolitik/capital controls |
| **Timeline** | Consultation → **Apr 30 2027** · Keputusan → **Jun 30 2027** · Impl → **Sep-Dec 2027** |
| **P(reversal)** | **~17%** (formula: base 5% + Fernandez Nov 10 call +5pp + per condition MET +7pp; saat ini 0 condition MET) |
| **Capital at risk** | Goldman **$5.6B passive + >$8B active** · Samuel Sekuritas **$5.8–7.3B** · vs May rebalancing $1.8B = **3–4× lebih besar** |
| **YTD net sell** | **Rp97.92T (~$5.4B)** per OJK/PiQ (YTD Nov 2) |
| **Preseden** | Russia 2022 (geopolitik) · Argentina 2021 (capital controls). Indonesia = **satu-satunya karena governance** |

**5 Reform Conditions (Fernandez → Prabowo, Nov 10 call):**

| # | Kondisi | Status | Env override |
|---|---------|--------|-------------|
| 1 | Remove political affiliates dari DK OJK | 🔴 PENDING | `MSCI_REFORM_OJK_BOARD` |
| 2 | Improve investor communication | 🔴 PENDING | `MSCI_REFORM_INVESTOR_COMMS` |
| 3 | Clearer HSC disclosure rules | 🔴 PENDING | `MSCI_REFORM_HSC_RULES` |
| 4 | Transparent LQ45 criteria/timing | 🔴 PENDING | `MSCI_REFORM_LQ45` |
| 5 | Criminal enforcement beyond largest names | 🔴 PENDING | `MSCI_REFORM_CRIMINAL` |

Update env ke `'partial'` atau `'met'` saat kondisi terpenuhi → P(reversal) auto-naik di dashboard `/bs`.

**Bryant (1980) common knowledge:** Oct 15 = threshold event. Setiap EM fund manager kini tahu bahwa yang lain juga tahu → sell now = rational equilibrium. Bukan panik; koordinasi.

---

### IDX & IHSG [M9]

| Metric | Nov 24 | Threshold | Status |
|--------|--------|-----------|--------|
| IHSG | **5,165 pts** | <5,000 = cascade risk | 🟢 above floor |
| A/D ratio | **2.14** | <0.5 = panic territory | 🟢 recovery kuat |
| P/E | **8.9x** | reversion target 5.5x (P(downgrade)=94%) | 🟡 deep discount |
| P/E vs Thailand | **−33.5%** discount | convergence → rerating | 🟡 |
| YTD return | **−41.52%** | worst major index globally | 🔴 |
| IHSG floor estimate | **3,457** (−34%) | PE reversion: 94%×5.5x + 6%×12x | 🔴 tail risk |

**Catalyst watch:**
- Stop-loss cascade nodes: **5,000** → **4,800** → **4,500** pts (masing-masing +10pts M9 score)
- MSCI Standalone impl Sep-Dec 2027 = zero passive AUM tracking → mechanical forced-sell berlanjut
- IDX reforms: 80 saham high-concentration keluar indeks (efektif Nov 2); buyback tanpa RUPS → Jun 2027
- Circuit breaker Oct 16: −11.25%, flag aktif 30d (expired ~Nov 15)

---

### USDIDR, Cadev & DNDF [M3]

| Metric | Nilai | Konteks |
|--------|-------|---------|
| USDIDR spot | **18,131** (Nov 24) | +10.1% dari APBN Rp16,500 |
| JISDOR | **18,264** (Nov 17) | Rekor terlemah sepanjang sejarah modern |
| Cadev | **$146.8B** | BI Nov |
| DNDF contingent | **$8B** | → effective cadev **$138.8B** |
| Shadow rate implied IDR | **19,623** | 8 bulan ke floor |
| Morris-Shin confidence gate | **VULNERABILITY ZONE** | net DC-AC +14; ATTACK zone >20 |
| SRBI sterilization burden | **38.7% cadev** | quasi-fiscal drag BI |

**⚠️ DNDF 1M Zero Bids Oct 27:** BI tawarkan forward Rp18,199/USD — tidak ada pembeli. NDF offshore 18,210. Forward anchor BI gagal → pasar ekspektasi IDR >18,199 dalam 1 bulan.

Engine: 1st-gen Krugman-FG (shadow exchange rate + months-to-attack) | 2nd-gen Morris-Shin (confidence gate DC vs AC). Env pin: `BI_DNDF_OUTSTANDING_BN`.

---

### CDS & SBN [M2]

| Metric | Nilai | Threshold | Status |
|--------|-------|-----------|--------|
| CDS 5Y | **99.6bps** | >100 = ORANGE | 🟡 −0.4bps |
| SBN 10Y yield | **7.712%** | >7.5% = elevated | 🟠 |
| SBN-UST spread | **2.79pp** | >2.0pp = ORANGE | 🟠 ORANGE |
| Term premium | **1.71%** | >2.0% = ORANGE | 🟡 −29bps |
| S&P interest/revenue | **~20.5%** | >15% = negative watch | 🔴 +5.5pp |
| UIP real carry | **−3.79pp** | negative = outflow bias | 🔴 |
| CAD Q2 | **−3.3% PDB** | >3% = R&R danger zone | 🔴 |

BI abstain pembelian SBN 10Y+. FSAP implied CAR erosion **~1.4pp**. SBN asing ownership **13.05%** (KS#3 threshold: >15% → thesis kill).

---

### Foreign Flow [M5]

- Net equity sell YTD Nov 2: **Rp97.92T (~$5.4B)** — SBN inflow offset sebagian (rotation, bukan exit total)
- SBN asing ownership: **13.05%** (treshold KS#3 >15% = kill switch)
- EIDO ETF: execution-phase forced-sell aktif; Calvo SSVI **4.11pp** (phase: elevated → imminent)
- UIP real carry **−3.79pp** → foreign bond demand structurally muted
- Bifurcation aktif: SBN inflow (carry hunters) vs equity net sell (mandated exit) = klasik pre-crisis rotation

---

## 🛢️ Energi & Komoditas [M4+M11]

### BBM & Subsidi (Module 11)

Module 11 (Domestic Pressure) tracks domestic fuel prices against cost recovery, computing the subsidy gap that drives fiscal stress and political risk.

**Dua jenis BBM bersubsidi — dua mekanisme subsidi berbeda:**

| BBM | Pump Price | Basis Biaya | Mekanisme Subsidi |
|-----|-----------|-------------|-------------------|
| **Pertalite** (RON 90) | Rp10.000/L | Brent crude → kilang → distribusi | Pertamina/pemerintah: selisih cost recovery − pump |
| **Solar Biosolar** (diesel) | Rp6.800/L | MOPS Gasoil + FAME (CPO biodiesel) | **Dua layer**: (1) Pertamina direct gap + (2) BPDPKS insentif (levy CPO ekspor → subsidi FAME premium) |

Solar bersubsidi lebih kompleks karena blending mandatori biodiesel CPO. B50 mandate (Jul 1 2026) berarti 50% komponen FAME — dan FAME dari CPO **lebih mahal** dari MOPS Gasoil, sehingga total subsidi Solar > Pertalite.

**Regulatory basis:**

| Regulasi | Nomor | Tentang |
|----------|-------|---------|
| Kepmen ESDM | [245.K/MG.01/MEM.M/2022](https://jdih.esdm.go.id/dokumen/view?id=2307) | Formula harga dasar BBM umum (amends Kepmen 62.K/12/MEM/2020) |
| Perpres | 191/2014 jo. 43/2018 | Solar = BBM Jenis Tertentu (subsidized), Rp6.800/L |
| Permen ESDM | B50 2026 | Mandatori biodiesel 50% FAME mulai Jul 1 2026 |
| BPDPKS | Peraturan BPDPKS | Insentif biodiesel = selisih harga FAME vs MOPS, dibiayai levy ekspor CPO |

**Subsidy gap per Oct 30, 2026** (Brent $112.0 + USDIDR 18,150 + CPO $1,117/MT):

| Indikator | Nilai | Alert |
|-----------|-------|-------|
| Pertalite cost recovery | Rp17.899/L | — |
| **Pertalite subsidy gap** | **Rp7.899/L** | 🔴 RED |
| Solar B50 cost recovery (MOPS+FAME blended) | Rp22.285/L | — |
| **Solar B50 subsidy gap (total: direct + BPDPKS)** | **Rp15.485/L** | 🔴 RED |

Solar gap **2.7× lebih besar** dari Pertalite — tapi selama ini tidak tertrack karena BPDPKS diperlakukan sebagai subsidi terpisah.

**Harga BBM terkini (Sep 2026):**

| Jenis | Harga | Tipe | Keterangan |
|-------|-------|------|------------|
| Pertalite (RON 90) | IDR 10.000/liter | Bersubsidi | Tidak berubah sejak Sep 2022 — dilindungi komitmen Bahlil |
| Solar / Biosolar (B50) | IDR 6.800/liter | Bersubsidi | Mandate B50 Jul 1 2026; pump price **tidak berubah** tapi cost recovery naik ke Rp20.080/L (gap Rp13.280/L 🔴) |
| Pertamax (RON 92) | IDR 15.950/liter | Non-subsidi | Rollback 1 Agu 2026 dari Rp16.250 (hike Jun 10 dibatalkan) |
| Pertamax Green (RON 95) | IDR 19.150/liter | Non-subsidi | **+Rp2.550 efektif 2 Sep 2026** (dari 16.600); hike nonsubsidi Sep 2026 |
| Pertamax Turbo (RON 98) | IDR 19.600/liter | Non-subsidi | **+Rp650 efektif 1–2 Sep 2026** (dari 20.750 Jun → 19.600 Sep) |
| Dexlite (CN 51) | IDR 23.700/liter | Non-subsidi | **Naik Sep 2026**; solar diesel non-subsidi; sangat sensitif krisis Hormuz |
| Pertamina Dex (CN 53) | IDR 25.200/liter | Non-subsidi | **Naik Sep 2026**; solar diesel premium mesin high-performance |

**Bahlil Statement — Verbatim Record:**


<img width="269" height="354" alt="Screenshot 2026-06-09 at 13 51 24" src="https://github.com/user-attachments/assets/f05302e5-3bd4-4994-8e11-08f5c22003c3" />

> *"Saya sampaikan kepada publik, bahwa insyaallah stok kita di atas standar minimum, baik itu solar, baik itu bensin, maupun LPG. Insyaallah aman, dan sekali lagi saya katakan bahwa kami sudah bersepakat atas arahan Bapak Presiden, bahwa harga BBM untuk subsidi tidak akan dinaikkan sampai dengan akhir tahun."*
>
> *"Doain, ini kan tergantung dengan harga ICP, tapi kalau sampai dengan 100 dolar itu sudah aman BBM. Dan sekarang harga rata-rata ICP Januari sampai dengan sekarang itu tidak lebih dari USD77."*
>
> — Menteri ESDM **Bahlil Lahadalia**, Istana Negara Jakarta, **16 April 2026**
> Sumber: [ESDM.go.id](https://www.esdm.go.id/id/media-center/arsip-berita/menteri-bahlil-harga-bbm-subsidi-tak-naik-hingga-akhir-tahun) | [Tempo.co](https://www.tempo.co/ekonomi/alasan-harga-bbm-subsidi-tidak-naik-hingga-akhir-2026-2129627) | [Tribun Jateng](https://jateng.tribunnews.com/nasional/1253476/ternyata-ini-syarat-agar-harga-bbm-subsidi-dan-elpiji-tidak-naik-bahlil-enggak-gampang)

**Konteks keputusan:** Arahan Presiden Prabowo Subianto pasca kunjungan ke Rusia dan Prancis. Indonesia memiliki production deficit ~1 juta bbl/hari (konsumsi 1,6M bbl/hari vs produksi domestik 600–610k bbl/hari) — sangat rentan terhadap shock harga global.

**Kondisi komitmen (hard clause):**
- ICP ≤ $100/bbl → BBM subsidi **tidak naik**
- ICP > $100/bbl → komitmen **gugur** — hike menjadi keharusan fiskal
- ICP YTD rata-rata Jan–Apr 2026: $77/bbl (saat pernyataan dibuat, margin $23)
- **Per 10 Juni 2026: Brent $92.6 — margin tersisa hanya $7.4/bbl** ⚠️ (BI Rate inter-cycle hike + Pertamax naik 32% dalam satu hari)
- **Per 14 Sep 2026: Brent $108.3 → ICP melewati $100 🔴 THRESHOLD TERLAMPAUI** — komitmen secara fiskal gugur; ICP YTD Jan-Sep rata-rata $85-90/bbl (masih "aman" rata-rata, tapi spot sudah jauh di atas); Bahlil **retoris mempertahankan** komitmen ("tidak naik sampai 31 Des, berapa pun harganya"), tapi beban subsidi+kompensasi semester I sudah Rp233T (52.1% target); Saudi East-West pipeline offline memperparah outlook
- **Per 15 Sep 2026: Brent $106.93** — tetap di atas $100; war risk insurance Hormuz 3–10% hull value; GCC-Iran talks postponed; tekanan fiskal berkelanjutan

---

### 4-Level Belief Stack (Haye Thread — Oil Price Epistemics)

Bahlil bilang $77 (April) → ICP $107 live (Sep 15). APBN pasang $70. Empat angka, satu komoditas — mana yang dipercaya? Framework "Belief Stack" di dashboard `/bs` menyusun empat lapisan **keyakinan yang beda-beda tentang harga minyak yang sama**, dari yang paling dogmatis (angka anggaran) sampai paling struktural (floor Dubai + refining premium). Jarak antar-lapis = ukuran narrative divergence; kalau semua lapis konvergen tinggi = mainstream harus revise turun, kalau semua konvergen rendah = mainstream harus revise naik. Dispersi tinggi = coordination attack risk (Morris-Shin). **Sep 15 2026 status**: L1=$70 vs L3≈$107 → gap $37 (CV% sangat tinggi, HIGH DISPERSION territory) — semua empat lapis konvergen TINGGI; APBN assumption sudah tidak relevan sebagai anchor fiskal realistis.

| Level | Angka | Sumber | Sifat | Alert threshold |
|-------|-------|--------|-------|-----------------|
| **L1 — APBN Official** | $70/bbl | UU APBN 2026 (ICP assumption) | **Static** — patokan legal, tidak berubah tanpa APBN-P | fixed anchor |
| **L2 — Stale Analyst Consensus** | $80/bbl¹ | INDEF-style proxy (bukan riil-time) | **Static anchor** — di-hardcode sebagai "baseline worst-case konsensus lama"; bukan angka live; konsensus riil Sep 2026 sudah >>$100 tapi L2 di sini adalah floor referensi untuk CV% calc | yellow anchor |
| **L3 — ICP Actual (Brent proxy)** | *live* | `brent_price_usd` (Yahoo BZ=F) | **Dynamic** — updated harian | `>80` yellow · `>90` orange · `>100` red |
| **L4 — Structural Floor (Dubai+$20)** | *live* | `dubai_crude_spot_usd + $20` (refining+distribusi premium empiris) | **Dynamic** — updated harian | `>90` yellow · `>110` orange · `>120` red |

**Logika 4 lapis:**
- **L1 vs L3** — narrative divergence pemerintah vs realitas pasar (fiskal). Kalau L3 > L1 sustained → subsidy overrun mekanis; APBN assumption bocor.
- **L1 vs L4** — narrative divergence pemerintah vs realitas fisik. L4 hitung harga *sampai ke pengguna* (Dubai spot + biaya refining). L4 > L3 = crude tersembunyi lebih mahal karena bottleneck kilang / logistik.
- **L2 vs L3/L4** — konsensus analis yang stale vs data live. L2 tidak boleh dipercaya di kondisi Hormuz aktif.
- **Bahlil threshold** $100/bbl bekerja di L3 (ICP). **Sep 2026: L3 sudah $107, L4 (Dubai ~$87+$20=$107) juga melampaui threshold** — semua lapis di atas $100; kondisi sebelumnya "L4 sering menembus duluan" kini irrelevant karena keduanya sudah lampaui. Concern saat ini: apakah L3 bisa turun ke bawah $100 sebelum APBN-P diperlukan.

**Yang dinamis** di panel Belief Stack live:
- **L3, L4**, gap vs L1 (`bGap`, `dGap`), alert kelas (`green→red`)
- **Brent–Dubai spread** (Hormuz proxy) — `<$3` normal · `$3-7` elevated · `$7-10` HIGH · `>$10` EXTREME (Dubai > Brent = Hormuz premium — physical shortage sinyal)
- **Morris-Shin CV%** — koefisien variasi dari L1+L2+L3+L4. `>25%` HIGH DISPERSION (threshold region), `>15%` ELEVATED (coordination risk), `>8%` MODERATE. High CV = signal precision rendah → serangan koordinasi self-fulfilling. Disclosure mendadak → CV collapse → CDS discontinuous jump (Morris & Shin 2004).

**Yang statis** di panel (angka referensi, update manual saat BPS/Kemenkeu rilis baru):
- BPS Impor Migas 2025 = $32.77B (crude 28%, refined+LPG 72%)
- 2026 run-rate = $38.8B (+49% YoY)
- Apr 2026 YoY: +82.5% (crude +67%, refined +88%)
- APBN Subsidi BBM+LPG target = Rp 105.4T; **realisasi Semester I = subsidi Rp116.9T + kompensasi Rp116T = Rp233T total (52.1% of combined subsidi+kompensasi target, laju 2× pro-rata)**; Q1 realisasi lama: Rp118.7T (+266% over pro-rata — sekarang digantikan data Sem-I)

**Kenapa 4 (bukan 3, bukan 5):**
- 3 lapis (APBN/consensus/live) melewatkan **structural floor** — narrative bisa tembus L3 sebelum L4, dan L4 justru anchor yang paling tahan intervensi (Dubai fisik susah di-manipulasi).
- 5 lapis (tambah forward curve atau options-implied) menambah noise tanpa signal — futures Brent 12M lag terlalu jauh untuk kill switch.
- 4 lapis = **2 static anchors + 2 dynamic reads** = cukup untuk CV% jadi meaningful (n≥3 syarat), tidak cukup untuk overweight satu tipe (2:2 balance).

**Interpretasi cepat:**
- L4 < L1: over-anchored, mainstream terlalu bearish — reflasi risiko
- L1 < L3 < L4: normal — market di antara anchor & floor
- L3 > L4 + spread negatif: Hormuz premium — physical shortage
- CV% > 25%: pasar tidak sepakat harga wajar — coordination attack setup

---

### Hormuz 2026 — Situation Report (SitRep) [M4+M10+M11+M12]

*Sumber utama: [Wikipedia: 2026 Strait of Hormuz crisis](https://en.wikipedia.org/wiki/2026_Strait_of_Hormuz_crisis) | [CNBC: Iran vows to completely block Hormuz](https://www.cnbc.com/2026/06/01/iran-us-negotiations-strait-of-hormuz.html) | [Al Jazeera](https://www.aljazeera.com/news/2026/6/5/how-the-us-naval-blockade-has-bled-iran-of-nearly-6bn-in-oil-revenues) | [Britannica](https://www.britannica.com/event/2026-Iran-war)*

| Tanggal | Event |
|---------|-------|
| **28 Feb 2026** | US-Israel luncurkan Operation Epic Fury; serangan terhadap fasilitas militer & nuklir Iran; Khamenei tewas |
| **1–4 Mar 2026** | IRGC mulai blokade; kapal tanker *Skylight* diserang; IRGC klaim kontrol penuh 4 Mar |
| **8 Mar 2026** | Brent tembus **$100/bbl** untuk pertama kali dalam 4 tahun; peak $126/bbl |
| **19 Mar 2026** | Dubai crude record **$166/bbl** — kenaikan bulanan terbesar dalam sejarah |
| **27 Mar 2026** | IRGC umumkan penutupan selat untuk kapal menuju/dari pelabuhan AS, Israel, dan sekutu |
| **8 Apr 2026** | Gencatan senjata sementara; Iran mulai pungut **toll >$1 juta/kapal** |
| **13–29 Apr 2026** | US Navy implementasi counter-blockade pelabuhan Iran |
| **4 Mei 2026** | Operation Project Freedom: US Navy kawal kapal dagang; di-pause 6 Mei |
| **1 Jun 2026** | Iran hentikan negosiasi dengan AS; **vow to completely block Hormuz** |
| **9 Jun 2026** | Status: ~5% traffic normal (~600 tanker tertahan di Teluk Persia, 240+ menunggu di luar) |
| **~Jun–Jul 2026** | US-Iran MoU 60 hari ditandatangani; flow sempat meningkat hampir 3× sebelum deadline |
| **17 Agu 2026** | Traffic Hormuz **jatuh ke single digit** vessel/hari; deadline MoU mendekat |
| **19 Agu 2026** | **MoU 60 hari berakhir** — pasar berhenti menunggu; Kpler: "market stopped waiting for Hormuz" |
| **20 Agu 2026** | Brent **naik ~3%** saat AS perkuat tekanan terhadap Iran pasca-MoU expired; oil surge di The National |
| **22 Agu 2026** | Status: Hormuz effectively closed; Iran kehilangan kontrol signifikan (CNN Agu 18); Brent **$94.4/bbl** |
| **Sep 8 2026** | Brent **$96.3/bbl** — ICP margin ke Bahlil $100 tersisa **$3.7/bbl**; IDR 17,635; Pertalite gap Rp4,951/L 🟠 |
| **Sep 14 2026** | Serangan baru terhadap Arab Saudi & kapal di Teluk Persia; Brent **$108.3/bbl** (naik +2.8% Asia session); ICP **melewati $100** — komitmen Bahlil gugur; Pertalite gap **Rp6,781/L** 🔴; Menkeu Suahasil dilantik; BBM langka Sulsel/Jawa/Sumatra; GCC-Iran talks postponed |
| **Sep 15 2026** | Brent **$106.93/bbl** (turun 1.18% dari $108.3 puncak 14 Sep); Saudi East-West pipeline masih offline; Houthi luncurkan serangan baru ke Arab Saudi; JKM LNG spot **$28+/MMBtu** (tertinggi 2.5 tahun); Bahlil tegaskan ulang komitmen Pertalite+Solar tidak naik 31 Des; APBN data Jul-Agu pending (Suahasil janji ALCo) |
| **Sep mid** | Iran presentasi proposal **7-hari buka kembali Hormuz** pasca interim ceasefire; negosiasi dimulai; pasar belum yakin |
| **Sep 22 2026** | Brent **$96.5/bbl** — aksi ambil untung pasca spike Sep 14; Russia G2G deal redam isu supply; Thesis #14 ARMED |
| **Sep 30 2026** | Brent **$95.7/bbl**; PHK massal 60.000 pekerja dilaporkan; SCD naik ke 47% YELLOW; subsidi energi YTD Rp331.4T (run-rate 457% target APBN) |
| **Oct 1 2026** | Menkeu Suahasil: **"Kalau minyak dunia naik, harga BBM di RI juga meningkat"** — sinyal pertama hike possible (CNN Indonesia) |
| **Oct 4 2026 (minggu)** | **Tanker attacks surge to wartime high**: **11 kapal diserang** dalam 1 minggu — rekor tertinggi selama perang (CNBC Oct 9) |
| **Oct 9 2026** | CNBC: "Tanker attacks in Strait of Hormuz surge to wartime high"; SRBI auction demand **Rp76.23T** (allot Rp30T, bid-cover 2.54) — BI jual lebih banyak demi topang rupiah |
| **Oct 12 2026** | ESDM umumkan **ICP September 2026 = $112.81/bbl** resmi (+$23.38 vs Agustus) — tekanan fiskal subsidi makin akut |
| **Oct 13 2026** | Minyak tembus **$112/bbl**; Bahlil **reaffirm** janji BBM subsidi tidak naik 31 Des 2026; Wamenkeu Juda Agung konfirmasi |
| **Oct 14 2026** | **Prabowo panggil Bahlil ke Istana** bahas BBM langka yang memburuk di Bali |
| **Oct 15 2026** | **Massa gedor Kantor Gubernur Bali** (Aksi Kamisan); ANTARA: harga pangan naik akibat BBM langka; **MSCI meluncurkan Standalone consultation** (EM→Standalone) — Bryant common knowledge event FIRED |
| **Oct 16 2026** | **IHSG −10.41%, circuit breaker** 08:58 WIB (−8% intraday); USDIDR tembus **18,000** → close 18,049; foreign net sell Rp2.92T sesi I; penurunan 1 hari terbesar bertahun-tahun |
| **Oct 17 2026** | **2 kapal kena ranjau** di Hormuz minggu ini (Oct 13–17); emergency oil reserves releases gagal tenangkan pasar; Brent tutup lebih tinggi |
| **Oct 18 2026** | Iran FM Araghchi: proposal 7-hari buka Hormuz **"masih di meja"**; Trump suspend sanksi baru minyak Rusia → minyak turun; Brent slide |
| **Oct 19 2026** | Brent **$107.40** (−2.24%); **IRGC klaim kapal tanker kena ranjau dan terbakar** Hormuz (ANTARA/Kompas); tanker transits **2/hari** (Oct 11 data); Hormuz deal unresolved; US renews warning warganya; **IHSG 4,918** sub-5,000 intraday; IDR 18,040–18,049; SCD 73% 🔴 RED (7/13 cross-confirmed) |
| **Oct 20 2026** | Brent **$110.7/bbl** ($10.7 di atas threshold Bahlil $100); ICP tekanan subsidi berlanjut. |
| **Oct 27–Nov 6 2026** | Brent: **$107–115/bbl** (peak), lalu pullback ke **$100.03** Nov 6 (Hormuz premium partial unwind; IRGC patrols masih aktif; tanker transits <5/hari). Subsidi energi YTD **Rp333.9T** (run-rate **419%** target APBN — via KSSK Nov 3). **Nov 3–4**: pemerintah buka jalur impor Pertalite dari China & India via Pertamina Patra Niaga — lihat bagian [Russia-Indonesia Energy Deal](#russia-indonesia-energy-deal-2026). **Nov 6**: Brent **$100.03** menyentuh ICP threshold tepat → subsidi pressure maximum. |
| **Nov 10 2026** | Brent **$91.6/bbl** — pullback dari peak $112; ICP margin ke threshold $100 kembali ada ($8.4/bbl). Tanker transits Hormuz masih <5/hari; supply disruption belum selesai. |
| **Nov 12 2026** | **ASEAN Joint Oil Stockpile**: Indonesia (PT Interport Mandiri Utama) + Thailand = storage hubs; diprakarsai ERIA (Japan METI). **IRONI**: Dirut Pertamina minta maaf DPR — BBM langka **11 provinsi** (14:23 WIB) di hari yang sama dengan pengumuman ASEAN hub (16:20 WIB). Root cause: Solar B50 gap Rp13,629/L → Pertamina volume overrun. Full analysis: `docs/ASEAN_OIL_STOCKPILE_NOV12_2026.md`. |
| **Nov 14 2026** | PNOC-EC (Filipina) MOU signing di **ASEAN Summit Manila** — Indonesia + Thailand + Filipina = tripartite ASEAN oil stockpile framework; operasional target early 2027. |
| **Nov 16–24 2026** | Brent pullback berlanjut ke **$87.2/bbl** (Nov 24); ICP Oktober resmi **$117.24/bbl** (Kepmen ESDM No.416.K) — rata-rata bulanan TERTINGGI sepanjang krisis, retroactively confirm peak tekanan fiskal Oct-Nov. Hormuz masih disrupted: IRGC patrols aktif, transit **<5 kapal/hari**; Hormuz deal unresolved. Subsidi energi YTD Oktober: **Rp415.8T (83.2% pagu Rp500T)**. ASEAN oil stockpile implementation in progress. |

**Dampak global:**

| Metric | Data |
|--------|------|
| Pra-krisis (baseline) | Brent ~$70–80/bbl |
| Peak Brent | **$126/bbl** (Mar 2026) |
| Peak Dubai crude | **$166/bbl** (19 Mar 2026) |
| Penurunan traffic | 70% dalam 48 jam pertama → ~0% saat ini |
| Ekspor regional turun | 60% (dari 25M ke ~10M bbl/hari) |
| Kapal tertahan | 20.000 pelaut + 2.000 kapal di Teluk Persia (per 21 Apr) |
| LNG Eropa | €30 → €60+/MWh |

Sebelum krisis: **25% seaborne oil** + **20% LNG dunia** melewati Hormuz. Kapasitas pipeline alternatif ~9M bbl/hari — tidak cukup menggantikan 20M bbl/hari via Hormuz.

**Implikasi langsung untuk Indonesia:**

| Skenario | Brent | ICP Proxy | Subsidy Gap/Liter | ICP Alert | Action |
|----------|-------|-----------|-------------------|-----------|--------|
| Baseline APBN | $70 | $70 | ~IDR 0 | 🟢 GREEN | Tidak ada |
| Saat ini (Nov 25) | **$87.2** | **$117.24** (Oct avg) | **IDR 6,676** | 🔴 RED | ICP Oktober resmi $117.24 (Kepmen ESDM No.416.K) — tertinggi selama krisis; Brent $87.2 spot (pullback dari peak ~$115); Pertalite gap Rp6,676/L 🟠; Solar B50 gap Rp13,347/L 🔴; SCD 65% ORANGE (dari 87% Oct 30 peak); Hormuz <5 kapal/hari |
| Threshold Bahlil | $100 | $100 | ~IDR 7.200 | 🔴 RED | Komitmen gugur |
| Peak Mar 2026 | $126 | $126 | ~IDR 12.800 | 🔴 RED | Hike wajib fiskal |
| Eskalasi baru | $110+ | $110+ | ~IDR 9.000+ | 🔴 RED | Hike + social unrest |

**📊 Status Terkini (Nov 25 2026):**
Brent **$87.2/bbl** (pullback dari peak ~$115 Nov 2026); ICP Oktober resmi **$117.24/bbl** (Kepmen ESDM No.416.K) — rata-rata bulanan TERTINGGI sepanjang krisis, retroactively confirm peak tekanan fiskal. Hormuz masih disrupted: IRGC patrols aktif, tanker transit **<5 kapal/hari**; deal unresolved. ASEAN Joint Oil Stockpile (Nov 12 + 14): Indonesia–Thailand–Filipina framework, operasional early 2027.

BBM: Bahlil commitment **Pertalite + Solar tidak naik berlaku sampai 31 Des 2026** — Pertalite gap Rp6,676/L 🟠, Solar B50 gap Rp13,347/L 🔴. Hike risk kembali aktif Jan 2027 jika Brent kembali ke $100+. Subsidi energi YTD Oktober: **Rp415.8T (83.2% pagu Rp500T)**, run-rate masih 419%.

Macro: SCD **65% ORANGE** (dari peak 93% Oct 27); CDS 99.6bps; MSCI Standalone consultation aktif (keputusan Jun 30 2027); FOMC Dec hike odds **82.6%**; defisit outlook **4.23% GDP** — melampaui 3% batas konstitusi. Dua-layer diversifikasi pasokan aktif: Russia ESPO crude (phase 2 berjalan) + China/India refined Pertalite (implementasi bertahap).

**Cost recovery formula:**
```
cost_recovery (IDR/liter) = (Brent_USD / 158.987) × USDIDR × 1.40
```
Faktor 1.40 = crude 100% + kilang 20% + distribusi 10% + margin+pajak 10%

**Alert thresholds (ICP):**
- GREEN: ICP < $80/bbl
- YELLOW: $80–90/bbl (Hormuz risk zone)
- ORANGE: $90–100/bbl (approaching commitment threshold)
- RED: > $100/bbl — **APBN commitment breaking point, hike imminent**

**Alert thresholds (subsidy gap per liter):**
- GREEN: gap < IDR 2.000
- YELLOW: IDR 2.000–4.000 (burden building)
- ORANGE: IDR 4.000–7.000 (analogous to mid-2022 sebelum hike Sep 2022)
- RED: > IDR 7.000 (hike imminent — fiscal tidak tahan)

**Emergency override (tanpa redeploy):**
Jika pemerintah umumkan kenaikan harga BBM, update langsung via env var:
```bash
# .env — BBM price overrides (no redeploy needed)
PERTALITE_PRICE_IDR=10000     # subsidi — tidak berubah per Sep 2026
SOLAR_PRICE_IDR=6800          # subsidi — tidak berubah
PERTAMAX_PRICE_IDR=15950      # RON 92 — rollback 1 Agu 2026 dari Rp16.250
PERTAMAX_GREEN_PRICE_IDR=19150  # RON 95 — naik 2 Sep 2026 dari Rp16.600 (+Rp2.550)

# .env — policy/classification signals (operator-updated qualitative flags)
BI_BUYS_LONG_SBN=false        # Perry Warjiyo statement 10 Jun 2026 — review ulang di era Destry
MSCI_CLASSIFICATION_STATUS=downgrade_risk # Oct 15 2026 Standalone consultation launched; decision Jun 30 2027
MSCI_MAY2026_REBALANCING_OUTFLOW_USD_BN=1.8  # passive outflow rebalancing Mei 2026
MSCI_NOV2026_REBALANCING_OUTFLOW_USD_BN=0.07 # Nov 30 2026 rebal: BRPT full exit + BRMS SmCap + AVIA CTRA MTEL EMTK RAJA WIFI; Rp1.2T (~$68M) Mirae+Maybank
BI_GOVERNOR_VACANT=false      # Destry Damayanti dilantik 2 Sep 2026 (Keppres 92/P/2026)
```
Sistem akan otomatis rekalkulasi subsidy gap, ICP alert, dan foreign flow risk score menggunakan nilai terbaru.

> **Konteks:** Hormuz crisis yang mendorong ICP melampaui $100 adalah tekanan langsung yang memaksa pemerintah mencari alternatif pasokan — Russia G2G deal adalah respons strategis untuk menjaga komitmen Bahlil (BBM tidak naik sampai 31 Des) sambil menahan subsidi gap yang terus melebar akibat krisis yang sama.

### Russia-Indonesia Energy Deal (2026)

*G2G minyak mentah Rusia — diversifikasi pasokan impor di tengah Hormuz crisis + komitmen Bahlil $100/bbl.*

| Tanggal | Event |
|---------|-------|
| **~Apr 2026** | Prabowo kunjungi Moskow — bilateral dengan Putin; energy security masuk agenda utama (konteks: Hormuz krisis sudah aktif sejak 28 Feb, ICP naik ke $77+ YTD) |
| **16 Apr 2026** | Bahlil statement BBM tidak naik — "pasca kunjungan ke Rusia dan Prancis" (verbatim); konfirmasi energy diplomasi sedang berjalan; margin ke $100 saat itu $23/bbl |
| **Mei–Jul 2026** | Bahlil serangkaian kunjungan ke Moskow; negosiasi volume, jalur distribusi, mekanisme pembayaran alternatif (IDR/RUB swap atau barter) |
| **~Jul–Agu 2026** | Framework MoU disepakati: **150 juta barel** crude G2G via **Lemigas** + LPG inclusion. Pricing tidak dipublikasikan. Perpres 26/2026 diterbitkan sebagai dasar hukum pengadaan minyak bumi, BBM, dan LPG untuk ketahanan energi nasional |
| **29 Jun 2026** | **Pengiriman pertama tiba**: 770,000 bbl ESPO crude di **Lawe-Lawe Port, Balikpapan** (Kalimantan Timur). Nilai ~$75M (~$96/bbl efektif). Lemigas sebagai contracting authority, Pertamina sebagai refining partner |
| **5 Agu 2026** | Bahlil konfirmasi resmi: "tahap pertama sudah tiba, tahap kedua dalam proses" |
| **Sep 2026** | Pertemuan bilateral Prabowo-Putin kedua; deal dikonfirmasi. Bahlil: **"jangan tanya harga"** — komersial sensitivity + secondary sanctions concern. ICP resmi Sep $112.81/bbl (+$23.38 MoM, ESDM Oct 12) — gap subsidi makin melebar |
| **11 Sep 2026** | Bahlil: **"tahap kedua sudah mulai jalan"** — volume undisclosed; kontrak jangka panjang sedang disiapkan |
| **1 Okt 2026** | Suahasil Nazara (Menkeu baru, dilantik 14 Sep): **"kalau minyak naik, BBM harus naik"** — divergensi publik dari posisi Bahlil ($100 ceiling). Signal: Kemenkeu internally skeptis deal Russia cukup menutup fiskal gap; defisit trajectory over 3% |
| **13 Okt 2026** | Bahlil **reaffirm BBM subsidi tidak naik sampai 31 Des 2026** meski Brent $112. Explicitly cite G2G Rusia sebagai cushion. Pertalite gap saat itu Rp6.900/L — total subsidi burden sudah Rp331.4T YTD (run-rate 457%) |
| **18 Okt 2026** | Trump suspend new Russia sanctions (executive order) → satu jalur OFAC enforcement lebih sempit. **Tapi**: Lindsey Graham Act of 2026 tetap berlaku — tariff up to 100% pada pembeli utama energi Rusia. Net: risiko sanctions **tidak hilang**, hanya bergeser mekanisme |
| **19 Okt 2026** | Brent $107.40; ESPO discount est. $10–15/bbl = net ~$92–97/bbl. Pertalite gap Rp7.056/L (at $107.40 + USDIDR 18,040) — deal hanya offset Rp485–975/L (~7–14%) |
| **24–27 Okt 2026** | **Perpres 26/2026 direvisi** — scope diperluas dari G2G Russia ke impor minyak **berbagai negara** + BLU (Badan Layanan Umum) dilibatkan di samping Lemigas. Signal implicit: Russia single-source tidak cukup cover gap; kebutuhan legal basis untuk China/India refined product |
| **Nov 2026** | Bloomberg: **[Batam island funnels $1.6B Russian oil](https://www.bloomberg.com/graphics/2026-indonesia-russia-oil-asia-hub/)** — Batam (dekat Singapura) sebagai shadow fleet + STS (ship-to-ship) transfer + blending hub sebelum masuk sistem Pertamina. Volume via Batam jauh melampaui 770k bbl "resmi" Lemigas. Mekanisme ini bypass Pertamina global bond obligation. **Implikasi**: skala akuisisi minyak Rusia aktual jauh di atas official acknowledgment |
| **Nov 14 2026** | APBN KiTa konpers Suahasil Nazara — subsidi+kompensasi energi YTD Oktober **Rp415.8T (83.2% pagu Rp500T)**; ICP Oktober resmi **$117.24/bbl** (Kepmen ESDM No.416.K) = lebih tinggi dari estimasi KSSK Nov 3 ($93 = YTD average). Retroactively confirm: deal Russia offset ~7–13% per liter tapi tidak mencegah peak fiskal — subsidi Oktober per unit run-rate tertinggi selama krisis. Brent kini $87.2 (pullback), tapi fiskal gap akumulatif sudah terkunci di angka Oktober. |

**Deal structure:**

| Parameter | Detail |
|-----------|--------|
| **Crude spec** | ESPO Blend (API 34–36°, sulfur ~0.5–0.6%) |
| **Refinery compatibility** | ✅ Compatible — ESPO API 34° ≈ Minas/Duri (API 34°); Balongan + Cilacap siap proses tanpa upgrade |
| **Vehicle (official)** | Lemigas (Puslitbang Teknologi Minyak & Gas ESDM) — G2G channel, bukan Pertamina langsung. Buffers secondary sanctions risk; Perpres 26/2026 (direvisi Oct 2026) + BLU sebagai dasar hukum |
| **Vehicle (shadow)** | **Batam island hub** (Bloomberg Nov 2026): shadow fleet STS transfers + blending dekat Singapura → masuk sistem Pertamina. Volume $1.6B — jauh di atas 770k bbl official Lemigas. Mekanisme ini memisahkan pencatatan dari actual crude origin |
| **Volume (official)** | 770k bbl terkonfirmasi (Jun 29 delivery); 150 juta barel total framework; phase 2 berjalan Sep 11 (volume undisclosed) |
| **Volume (aktual est.)** | **Jauh lebih besar** — Bloomberg Batam $1.6B ÷ ~$96/bbl = ~16.7 juta bbl via shadow route |
| **LPG** | Included — mengurangi exposure ke LPG Qatar via Hormuz (JKM $28+/MMBtu Sep 2026) |
| **Pricing** | Tidak dipublikasikan. Est. ESPO discount vs Brent: **~$10–15/bbl** (historical Asia ESPO spread). Bahlil refuse to confirm |
| **Payment** | Tidak dikonfirmasi; kemungkinan IDR/RUB swap atau barter (batubara/CPO/nikel) — menghindari USD SWIFT clearing. Pertamina global bond terms = obstacle untuk direct payment |

**Dampak ke engine Dexter:**

| Engine | Dampak | Status engine saat ini |
|--------|--------|------------------------|
| **M11 `computeCostRecovery()`** | Formula Brent-based **overstates subsidi gap** ~Rp358–716/L jika deal 25–50% of supply. Gap **Rp5,316/L** (Nov 13, $95.5 Brent + USDIDR 18,215) — turun dari peak Rp7,056/L (Oct 19); offset ~7–13% dari gap. Jika volume Batam $1.6B terealisasi → offset bisa lebih besar, tapi masih tidak eliminasi gap | Env var `RUSSIA_CRUDE_DISCOUNT_USD` default 0 (conservative — official 770k bbl saja). Set 3.1 (25%) atau 6.25 (50%) saat realisasi terkonfirmasi; Batam volume butuh verifikasi independen sebelum diset |
| **M10 Subsidi run-rate (419%)** | Slight overstate jika Russia discount material; deal offset ~7–13% per liter; aktual mungkin ~400–410% | Terkoreksi otomatis saat `RUSSIA_CRUDE_DISCOUNT_USD` diset |
| **M6 Narrative** | "Jangan tanya harga" = **opacity signal** — pemerintah sadar selisih vs Brent tapi tidak akui. Melemahkan akuntabilitas fiskal → divergence score bertahan | Treated as narrative divergence check #9 amplifier |
| **M12 Geopolitical** | Prabowo-Putin 2× + Lemigas vehicle = Indonesia non-aligned aktif; concern institutional EM investors (EU-aligned + ESG funds) | `geopolitical_risk` sub-signal diperkuat |
| **M5 Foreign Flow** | Russia alignment bisa trigger ESG/sanctions-concern screen dari Western fund; partially offset oleh MSCI EM CONFIRMED Jun 23 | Monitor EIDO autocorrelation (herding cascade signal) pasca-deal announcement |
| **M4 Commodity** | Deal **mengurangi Hormuz exposure** untuk portion crude yang di-supply via ESPO; tapi tidak eliminasi — 50–75% impor sisanya masih exposed | `oil_vulnerability_score` harus dicatat dengan caveat jika ESPO volume material |

**Engine override (update di `.env` saat delivery terkonfirmasi):**

```bash
# G2G Russia ESPO crude discount — blended (accounting for Russia share of total imports)
# ESPO discount vs Brent: ~$10–15/bbl (Asia market historical). Russia supply fraction: 25–50% est.
# Blended impact: 0.25 × $12.5 = ~$3.1/bbl (conservative) → $6.25/bbl (50% aggressive)
# Reduces bbm_subsidy_gap_idr_liter by ~Rp485–975/L at current Brent+USDIDR.
# Default: 0 (no confirmed delivery volume). Update saat Lemigas/ESDM konfirmasi bulk delivery.
# RUSSIA_CRUDE_DISCOUNT_USD=3.1    # blended $/bbl — conservative (25% supply share)
# RUSSIA_CRUDE_DISCOUNT_USD=6.25   # blended $/bbl — aggressive (50% supply share)
```

**⚠️ Caveat:** Deal ini framework MoU — realisasi bergantung pada:
1. **Secondary sanctions — ELEVATED** — Trump suspend new Russia sanctions Oct 18 (satu mekanisme), tapi **Graham Act of 2026 tetap aktif**: tariff up to 100% pada pembeli utama energi Rusia. Indonesia sudah di-flag ($75M import). Buffer: $15B US energy commitment memberikan "diplomatic room" tapi tidak imun. Lemigas + Batam blending = layer ambiguitas untuk OFAC, bukan eliminasi risiko
2. **Shipping/insurance** — ESPO route (Kozmino → Asia) tidak via Hormuz ✅; shadow fleet + Batam STS = war risk premium + P&I club coverage lebih tinggi; dokumentasi origin jadi opaque
3. **Payment mechanism** — USD clearing alternative (IDR/RUB swap, barter batubara/CPO/nikel) masih dalam finalisasi. Pertamina global bond terms mencegah direct Russian crude purchase — Lemigas + Batam route adalah workaround
4. **Volume timeline** — Phase 1: 770k bbl tiba Jun 29 ✅. Phase 2: "sudah mulai jalan" Sep 11 — volume undisclosed. Batam $1.6B shadow route menunjukkan realisasi aktual jauh di atas official acknowledgment. Total 150 juta barel framework hingga akhir 2026 — pace tidak dipublikasi
5. **Fiscal arithmetic** — Subsidi run-rate 419% (Rp333.9T YTD Nov 3). Deal offset hanya ~7–13% per liter di Brent $95. BBM hike masih tabel pilihan Kemenkeu post-31 Des jika Brent kembali ke $100+
6. **Realization pace** — Nov 3–4 2026: jalur impor Pertalite **dari China dan India** dibuka via Pertamina Patra Niaga. Signal: Russia crude belum cukup cepat cover gap BBM siap distribusi. Dua-layer diversifikasi = pengakuan bahwa satu jalur tidak cukup
7. **Batam shadow scale** — Bloomberg $1.6B via Batam = ~16.7 juta bbl jika $96/bbl. Jika valid, ini ~11% dari framework 150 juta barel via satu route saja. Belum ada konfirmasi official; treat sebagai indicative, bukan confirmed volume untuk engine input

**Update Nov 3–4 2026 — Diversifikasi Pertalite ke China & India:**

Bersamaan dengan deal Russia yang masih dalam tahap realisasi, pemerintah membuka jalur impor BBM siap pakai:

| Parameter | Russia (Crude) | China + India (Refined) |
|-----------|----------------|------------------------|
| **Produk** | ESPO Blend crude (input kilang) | Pertalite RON 90 (finished fuel) |
| **Vehicle** | Lemigas — G2G ESDM | Pertamina Patra Niaga |
| **Mekanisme** | Framework MoU | Perpres terbit → Permen finalisasi Nov 2026 |
| **Alasan diversifikasi** | Diskon ESPO ~$10–15/bbl vs Brent | Kurangi ketergantungan Singapura |
| **Hormuz exposure** | ✅ Nihil (ESPO route via Kozmino) | ✅ Nihil (China/India Pacific route) |
| **Status Nov 2026** | Phase 1 ✅ 770k bbl Jun 29. Phase 2 berjalan Sep 11. Perpres direvisi Oct 24–27. Bloomberg: $1.6B via Batam shadow route | Perpres 26/2026 (revisi) berlaku; Permen finalisasi; implementasi bertahap |

Sumber: Dirjen Migas ESDM Laode Sulaeman — [CNN Indonesia 4 Nov 2026](https://www.cnnindonesia.com/ekonomi/20261104103155-92-1423088/indonesia-jajaki-impor-pertalite-dari-china-dan-india) · Kompas 3 Nov 2026.

**Update Nov 25 2026:** Implementasi bertahap dalam proses. Perpres 26/2026 (revisi Oct 24–27) berlaku sebagai dasar hukum; Permen rinci masih finalisasi. Volume impor dari China/India belum dipublikasikan secara resmi. Tekanan berlanjut: ICP Oktober $117.24 (tertinggi cycle) → subsidi energi YTD Oktober Rp415.8T (83.2% pagu Rp500T) → pressure untuk layer 2 (finished fuel China/India) tetap tinggi. Bahlil deadline **31 Des 2026** → jika Brent kembali $100+ pasca-Des, Permen harga baru menjadi kritis.

**Interpretasi dua layer diversifikasi:**
- **Layer 1 (crude)**: Russia ESPO → kilang Balongan/Cilacap → produk BBM. Offset biaya crude ~Rp485–975/L dari formula.
- **Layer 2 (refined)**: China/India RON 90 → langsung ke depot Pertamina Patra Niaga → distribusi. Bypass step kilang.
- Signal utama: Russia crude belum cukup cepat → Indonesia butuh finished fuel dari sumber lain. Kemungkinan: refinery bottleneck (Balongan/Cilacap kapasitas ~1 juta bbl/hari total), atau delivery pace ESPO lebih lambat dari target, atau keduanya.
- Dua layer ini komplementer bukan redundan: Russia mengurangi biaya input, China/India mengurangi ketergantungan pada satu jalur distribusi finished product dan mengamankan volume.

**Implikasi engine:**
- **M6 Narrative**: dua diversifikasi paralel = sinyal implisit bahwa official stance ("Russia deal cukup") tidak sepenuhnya dipercaya internal. Credibility index bias lebih tinggi.
- **M5 Foreign Flow**: China sourcing bisa perkuat screen ESG/Western fund (selain Russia) — tapi magnitude lebih kecil karena finished product, bukan G2G crude.
- **M11 cost recovery**: Jika harga impor Pertalite China/India berbeda dari formula Brent-based, engine perlu adjustment saat Permen rinci mekanisme harga baru.

### Batubara / CPO / Nikel — Commodity Export Cushion [M4]

Ekspor komoditas = **bantalan BoP** Indonesia. Kalau ini menekan — BoP tergerus, IDR exposed, subsidi energi makin berat.

| Komoditas | Posisi Indonesia | Signal M4 | Threshold |
|-----------|-----------------|-----------|-----------|
| **Batubara** | #1 exporter dunia (~$33B/yr) | Coal DMO compliance **50%** (HBA gap ~$55/ton) | DMO <70% = HBA gap melebar → PLN cost pressure → TDL hike risk |
| **CPO** | #1 exporter dunia (~$28B/yr) | B50 mandate Jul 2026: divert CPO ekspor → FAME biodiesel; BPDPKS levy negatif jika CPO > MOPS Gasoil | BPDPKS negatif = subsidi biodiesel off-budget |
| **Nikel** | #1 ore reserve dunia (HPAL) | Ore export ban aktif; HPAL energy-intensive → exposed coal/listrik cost | China PMI <49 sustained = nickel matte oversupply |

#### Batubara — HBA vs DMO

**Harga Batubara Acuan (HBA)** = Indonesian coal price benchmark, ditetapkan Kementerian ESDM bulanan dari rata-rata 4 indeks internasional (Argus/McCloskey/Platts/globalCOAL).

| Metric | Nov 2026 | Threshold M4 |
|--------|----------|-------------|
| HBA (blended) | **~$137/ton** | >$130 = severe PLN gap |
| Coal DMO cap | **$70/ton** (Kepmen ESDM tetap) | DMO = 25% produksi wajib dijual ke PLN harga capped |
| HBA−DMO gap | **~$67/ton** | >$50 = RED; >$70 = M4 max stress |
| DMO compliance | **50%** | <70% = PLN tidak mendapat kuota penuh → beli pasar → biaya naik |

**Mekanisme transmisi ke M10/M12:**
- PLN beli coal di atas DMO cap → EBITDA PLN merah → Kemenkeu subsidi/kompensasi PLN off-plan → tambahan APBN Rp10-30T/kwartal → M10 fiscal stress naik
- Jika PLN tidak dapat subsidi cukup → TDL hike → M12 political risk + M11 domestic pressure

#### CPO & Biodiesel — B50 Interaction

B50 mandate (Jul 1 2026): **50% FAME** dari CPO dicampur ke Solar Biosolar. Implikasinya:

| Aspek | Detail |
|-------|--------|
| **Volume CPO terserap** | ~6-7 juta ton/tahun → berkurang dari ekspor (~2.5% ekspor CPO total) |
| **FAME vs MOPS cost** | FAME dari CPO **lebih mahal** ~$150-200/MT vs MOPS Gasoil equivalen (tergantung CPO spot) |
| **BPDPKS** | Dapat mengumpulkan levy ekspor CPO saat CPO tinggi; jika deficit (CPO rendah + FAME mahal) → pemerintah menanggung selisih |
| **BoP effect** | Ekspor CPO turun (B50 divert) → CA sedikit tertekan; offset sebagian oleh impor minyak lebih rendah (Solar substitution) |

**Signal engine:** `bpdpks_negative_flag` aktif jika (FAME premium > BPDPKS levy reserve). Lihat `src/tools/macro/commodity-engine.ts`.

#### Nikel — EV Demand & China PMI Nexus

Indonesia = **~40% global nickel ore reserve** (USGS). Ore export ban (2020) → dorong HPAL (High-Pressure Acid Leach) refinery domestik untuk nickel matte/MHP → EV battery supply chain.

| Signal | Detail |
|--------|--------|
| **China PMI < 49** sustained | EV demand proxy; nickel matte oversupply → price collapse → royalti turun → PNBP Kemenkeu melemah |
| **HPAL energy cost** | HPAL = energy-intensive; listrik dari batu bara. Jika HBA naik → HPAL cost naik → margin kompresi |
| **LME nickel** | Volatile post-Russia sanctions + LME short-squeeze 2022; hati-hati hedge ratio |

**BoP sensitivity (rough estimate):**
- Batu bara −10% harga: BoP −$3.3B/yr
- CPO −10% harga: BoP −$2.8B/yr
- Nikel −10% harga: BoP −$0.7B/yr (nilai ekspor lebih kecil karena ore ban = refinery margin, bukan raw ore)

### TDL & PLN — Tarif Listrik + Coal DMO [M4+M10+M12]

PLN = SOE terbesar Indonesia by assets (~Rp1.700T). **TDL hike = triple-module trigger** karena menyentuh fiskal (M10), political (M12), dan komoditas (M4) secara bersamaan.

#### Status Nov 2026

| Metric | Nilai | Status |
|--------|-------|--------|
| Tarif rumah tangga dasar | **Rp1.444/kWh** (non-subsidi, terakhir naik Jan 2023) | Frozen — belum ada hike sejak 2023 |
| PLN subsidi/kompensasi YTD | **~Rp165T** (est. Jan-Oct; belum final) | Off-budget risked — Kemenkeu belum konfirmasi |
| HBA coal input (avg blended) | **~$137/ton** | 96% di atas DMO cap $70 |
| DMO compliance | **50%** | PLN dapat ~12.5% produksi nasional; beli sisa di pasar |
| Coal cost share PLN | **~55-60% of COGS** | Sangat exposed ke HBA swing |

#### Mekanisme Transmisi

```
HBA naik → PLN input cost → EBITDA PLN negatif
         ↓                           ↓
  DMO kurang →  beli pasar    → Kemenkeu subsidi/kompensasi PLN
                                      ↓
                               APBN deficit naik (M10 ↑)
                                      ↓
                               Jika tidak disubsidi → TDL hike request
                                      ↓
                               M12 ↑ (political risk) + M11 ↑ (domestic pressure)
```

#### Threshold Hike Analysis

| Trigger | Probabilitas Hike | Dexter flag |
|---------|------------------|-------------|
| PLN EBITDA < 0 selama 2 kuartal berturut | **Tinggi** (Q2-Q3 2026 est. merah) | M10 quasi-fiscal flag |
| Brent sustained >$100 (ICP >$110) | **Tinggi** — subsidi energi total >Rp600T | M4 Brent RED threshold |
| APBN deficit outlook >4% GDP | **Moderate** — Kemenkeu prioritas potong subsidi non-produktif | M10 deficit projection |
| Pemilu / periode politik panas | **Blokir hike** — Prabowo komitmen stabilitas BBM&TDL | M12 political cost dampener |

**Key constraint:** Prabowo secara eksplisit komit *tidak ada kenaikan BBM dan TDL* di awal kepresidenan. Ini membuat TDL hike = **extraordinary event** yang butuh political capital besar — tapi juga berarti PLN quasi-fiskal loss ditanggung APBN. Jika APBN sudah tertekan (defisit >4.5%), kepentingan fiskal vs kepentingan politik akan berbenturan. **Conflict point ~Q1-Q2 2027** jika Brent sustained tinggi.

#### B50 Interaction

B50 mandate menggunakan CPO untuk FAME di Solar Biosolar, **bukan** untuk PLN. Namun interaksi tidak langsung: jika B50 meningkatkan biaya Solar subsidi → Kemenkeu alokasi subsidi energi berkurang untuk PLN → pressure TDL hike naik. Engine model ini via `subsidyBurdenScore` di M10 dan `fuelGapScore` di M11.

---

## 🏦 Banking [M8]

### Status Nov 2026

| Metric | Nilai | Threshold | Source |
|--------|-------|-----------|--------|
| CAR (Capital Adequacy) | **24.1%** | <8% = distress; >12% = OK | OJK SJKPublic Aug 2026 |
| LDR (Loan-to-Deposit) | **88.14%** | >92% = tight liquidity | OJK SJKPublic Aug 2026 |
| NPL gross | ~**2.5%** | >5% = RED | OJK / news fallback |
| IndONIA compounded 30d | **~6.19%** | vs DFR 5.25% → corridor status | BI JIBOR page |
| AT1 secondary (HIMBARA) | **~81.4%** par | <80% = stress threshold | Env pin |
| GWM (reserve ratio) | **7.0%** | dipotong dari 9% Oct 23 2026 | BI press release |
| Deposito share DPK | **~52.5%** | >55% = hot money dominant | BI SEKI TabXXII |
| P2P NPL (fintech) | **5.0%** | >3% = elevated | OJK IKNB Jun 2026 |

**Scoring active flags (Nov 2026):**
- **Brunnermeier-Pedersen liquidity spiral ACTIVE 3/3**: AT1 <85% + SBN z>2.0 + IHSG disc >35% → +15 M8 score
- **Diamond-Dybvig runCoordination**: elevated (tidak critical); LPS fund adequacy ~3.1% (threshold <2%)
- **GWM cut Oct 23**: sinyal BI injeksi likuiditas — M8 direction flag = loosening (relief, bukan panic)
- **HIMBARA AT1 $1.45B** (BNI $700M Apr + Mandiri $750M Sep 2026): FX mismatch on capital base; monitored M8

**Key watch:**
- OJK SJKPublic portal auto-fetch: CAR+LDR dari MetricID=338; DPK split dari MetricID=331 (Playwright XMLA intercept)
- NPL stays news fallback (OJK API tidak ekspos NPL via XMLA)
- PDN (Posisi Devisa Neto) env pin `BANK_PDN_PCT` — OJK WAF blocks scrape

---

## 🌐 External Debt & Sovereign [M2+M13]

### ULN Nov 2026

| Metric | Nilai | Threshold | Source |
|--------|-------|-----------|--------|
| ULN total | **$458.9B** (Q3 2026) | BI SULNI SP 28/251/DKom Nov 16 |
| ULN/GDP (Lapsem basis) | **~31.2%** | >50% = IMF watch; Indonesia structural ~38-40% historical peak | GDP USD denominator Rp17,500 |
| SULNI Tier-1 DSR | **13.31%** (Q3 2026) | >19.5% (calibrated threshold) | BI ZIP auto-fetch Nov 16 |
| Short-term ULN | **15.70%** of total | >20% = rollover risk | SULNI Q3 Nov 16 |
| Greenspan-Guidotti | cadev/ST ULN | threshold <1.0x = RED | M13 engine |
| CAD Q2 2026 | **−3.3% GDP** | >3% = R&R danger zone 🔴 | BI data |

**Engine:** Dual-track scoring — SULNI Tier-1 auto-fetch (sulni-dsr.ts ZIP download) **primary**; World Bank API fallback (12-18 month lag). Env pin `SULNI_DSR_TIER1_PCT` = emergency override when ZIP fails.

**R-g dynamics** (Chatib Basri signal): r − g = 1.0% (BI Rate 6.0% − growth 5.0%) → interest payments compound faster than GDP growth when primary balance deteriorates. Lihat `/rr` page untuk full r-g framework.

---

## 👥 Tekanan Domestik & Politik [M11+M12]

### Domestic Pressure — M11

| Signal | Nilai Nov 2026 | Status |
|--------|---------------|--------|
| Pertalite gap | **Rp6,676/L** | 🟠 ORANGE |
| Solar B50 gap | **Rp13,347/L** | 🔴 RED |
| Subsidi energi run-rate | **419% of APBN baseline** | 🔴 RED |
| ICP vs threshold | $88.3 vs $70 APBN | 🟠 +26% |
| PIHPS food basket | 10 komoditas pangan; minyak goreng + cabai elevated | 🟡 |

**B50 Solar cost mechanics:** FAME dari CPO lebih mahal ~Rp3,000-5,000/L vs MOPS Gasoil equivalen. Dengan B50, blended cost Solar = 50% × MOPS + 50% × FAME + distribusi → gap vs pump price Rp6,800 signifikan lebih lebar dari B40.

### Political Risk — M12

| Signal | Nilai Nov 2026 | Status |
|--------|---------------|--------|
| Prabowo approval | **~63%** (3-month rolling) | 🟡 (threshold <55% = ORANGE) |
| Demo intensity | **61 titik Oct 29** (PHK + MSCI + karhutla) | 🟠 |
| PHK YTD | **~90k pekerja** | 🟠 (threshold >100k = RED) |
| Veto player score | **High** — Gerindra + Golkar + PKB blocking reform | 🟠 |
| Elite narrative breakdown | **Hashim Rp22.000 warning (Oct 29)** | 🔴 signal |

**Key dynamic:** M12 score 88/100 RED. Prabowo approval masih di atas threshold, tapi PHK + demo + MSCI shock terus menekan. Panda exposé + Hashim warning = **narrative credibility collapse** (M6 kreatif, M12 ikut). Jika approval turun ke <55% dan maintained 14 hari → KS#1 kill switch fires (tapi itu buat Thesis berakhir, bukan eskalasi).

---

## 🧮 Analytical Frameworks

### Game Theory — Strategic Behavior Engine

> Ref: [`docs/GAME_THEORY_KAJIAN.md`](docs/GAME_THEORY_KAJIAN.md) — serial 20-tweet + data gap table (snapshot Sep 16 2026; coverage telah naik ke ~100% per Nov 2 2026 seperti peta di bawah).

SCD bukan hanya agregasi statistik — beberapa modul mengimplementasikan **logika strategic behavior** di mana output satu aktor berinteraksi dengan belief/aksi aktor lain. Nov 2 2026: **GT coverage ~100%** (naik dari 35% Sep 14 → 51% Sep 15 → 63% Oct 19 → 65% Oct 20 → 100% Nov 2 dengan B-P Spiral + Calvo Trap + Obstfeld Escape + Impossible Trinity).

#### Peta implementasi (10 konsep, semua ✅)

```
┌─────────────────────────────────────────────────────────────────────┐
│           GAME THEORY COVERAGE — Dexter Nov 2026 (~100%)           │
├────────────────────┬──────────┬──────────┬──────────────────────────┤
│ Konsep             │ Modul    │ Status   │ Output Signal            │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Morris-Shin 2nd-   │ M3 FX    │ ✅ ~85%  │ Confidence Gate:         │
│ gen self-fulfilling│ Defense  │          │ SAFE/VULNERABLE/ATTACK   │
│ crisis             │          │          │ DC vs AC balance         │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Krugman/Flood-     │ M3 FX    │ ✅ ~80%  │ Shadow exchange rate,    │
│ Garber 1st-gen     │ Defense  │          │ months-to-attack counter │
│ (reserve collapse) │          │          │                          │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Barro-Gordon time  │ M10      │ ✅ NEW   │ credibilityIndex 0–100,  │
│ inconsistency      │ Fiscal   │ (Sep 15) │ regime: committed /      │
│ (Barro-Gordon 1983)│          │          │ watch / strained /       │
│                    │          │          │ discretionary; +bump M10 │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Diamond-Dybvig     │ M8       │ ✅ NEW   │ runCoordinationScore,    │
│ bank run           │ Banking  │ (Sep 15) │ 5-condition matrix;      │
│ coordination       │ Stress   │          │ low/watch/elevated/      │
│ (D-D 1983)         │          │          │ critical; +bump M8       │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ De Long/Shleifer   │ M5       │ ✅ NEW   │ EIDO autocorrelation     │
│ herding cascade    │ Foreign  │ (Sep 15) │ (lag-1 Pearson 10d+21d), │
│ (momentum traders) │ Flow     │          │ cascadeScore; MSCI       │
│                    │          │          │ amplifier +15 if review  │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Sobel cheap-talk / │ M6       │ ✅ NEW   │ Bayesian posterior       │
│ Bayesian credibility│ Narrative│ (Sep 15) │ P(BI credible|data),    │
│ (Sobel 1985)       │ Divergence│         │ persisted via DB series  │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ SCD strategic      │ SCD      │ ✅ NEW   │ Convex escalation coeff: │
│ complementarity    │ aggregator│(Sep 15) │ each extra RED module    │
│ (Schelling/Cooper- │          │          │ has increasing marginal  │
│ John)              │          │          │ contribution; cap 1.70×  │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ SSS 3-phase        │ SCD      │ ✅ NEW   │ stable / silent_crisis / │
│ transmission model │ aggregator│(Oct 19) │ active_transmission.     │
│                    │          │          │ Phase flip stable→silent │
│                    │          │          │ →active = thesis confirm  │
│                    │          │          │ sequence. Fixed bug:     │
│                    │          │          │ active_transmission must  │
│                    │          │          │ NOT score lower than     │
│                    │          │          │ silent_crisis (93→32 bug)│
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ 3rd-gen balance    │ M8+M13+  │ 🔵 ROADMAP│ Currency mismatch +     │
│ sheet amplifier    │ M3 unified│         │ FX hedging ratio;        │
│                    │          │          │ butuh SULNI FX-hedging   │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Political economy  │ M12      │ ✅ NEW   │ Veto player (Tsebelis),  │
│ (Drazen/Tabellini/ │ Political │ (Oct 20) │ PolEcon payoff matrix    │
│ Tsebelis)          │ Risk      │          │ Kemenkeu×Masyarakat;     │
│                    │          │          │ pResist + polEconAdj     │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Brunnermeier-      │ M8       │ ✅ NEW   │ liquiditySpiral: AT1<85% │
│ Pedersen funding   │ Banking  │ (Nov 2)  │ + SBN z>2.0 + IHSG      │
│ liquidity spiral   │ Stress   │          │ disc>35%; 3/3 ACTIVE     │
│ (B-P 2009)         │          │          │ today; +15 score bump    │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Calvo sovereign    │ M10      │ ✅ NEW   │ calvoDebtTrap: r−g−pb    │
│ debt trap          │ Fiscal   │ (Nov 2)  │ trap_metric 4.49pp       │
│ (Calvo 1988)       │          │          │ SEVERE today; +15 bump   │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Obstfeld escape    │ M3 FX    │ ✅ NEW   │ escapeClause: fiscal     │
│ clause / govt loss │ Defense  │ (Nov 2)  │ + SRBI + IDR-deviation   │
│ function           │          │          │ pressure 57/100 ELEVATED │
│ (Obstfeld 1994/96) │          │          │ today; +6 score bump     │
├────────────────────┼──────────┼──────────┼──────────────────────────┤
│ Impossible Trinity │ SCD      │ ✅ NEW   │ keyFlag fires when M3    │
│ (Mundell 1963,     │ aggregator│ (Nov 2) │ >45 + M10>65 + M5>60     │
│ Fleming 1962)      │          │          │ simultaneous — one leg   │
│                    │          │          │ must give                │
└────────────────────┴──────────┴──────────┴──────────────────────────┘
```

#### Detail implementasi per konsep

**Morris-Shin Confidence Gate (M3 — ~85% complete)**

Self-fulfilling currency attack model. BI menyerah bukan karena cadangan habis, tapi karena cukup spekulan *percaya* BI akan menyerah → menyerah jadi rasional.

```
DC Index = f(BI rate sacrifice, growth cost, reserve runway)
AC Index = f(ULN dollarisasi shock, inflasi passthrough, credibility loss)

Zone mapping:
  DC − AC > +20  →  ATTACK zone 🔴   (spekulasi rasional)
  DC − AC ±20    →  VULNERABLE 🟠    (multiple equilibria)
  DC − AC < −20  →  SAFE 🟢
```

**Krugman/Flood-Garber Shadow Rate (M3 — ~80% complete)**

1st-gen: serangan terjadi saat cadangan mencapai level kritis — bukan saat habis. Output: `months_to_attack` + implied USDIDR saat collapse.

**Barro-Gordon Time Inconsistency (M10 — implementasi baru Sep 15)**

Post-reshuffle Suahasil Nazara = credibility building dari nol. 4-signal credibility index:

```
credibilityIndex = subsidyPressure×0.35 + deficitBreachRisk×0.25
                 + marketCredibilityCost×0.25 + fiscalSpaceTight×0.15

Regime:
  CI ≥ 70  →  discretionary  (komitmen fiskal tidak dipercaya pasar)
  CI ≥ 50  →  strained
  CI ≥ 30  →  watch
  CI < 30  →  committed

Score bump ke M10: +CI×0.12 (max +12 di CI=100)
Sep 15 2026: CI = 63/100, regime = STRAINED
```

**Diamond-Dybvig Bank Run Coordination (M8 — implementasi baru Sep 15)**

Panic equilibrium jadi rational jika ≥3/5 kondisi terpenuhi:

```
c1: NPL > 3.5%          (saat ini: 2.1% ✗)
c2: LDR > 92%           (saat ini: 84.0% ✗)
c3: IndONIA spread > 40bps
c4: Fintech NPL > 5% AND tumbuh > 10% YoY  (saat ini: 5.0% ⚠)
c5: Implied CAR erosion > 0.8pp (saat ini: ~0.8pp ⚠)

runCoordinationScore: 15/35/60/85 di 1/2/3/4+ conditions
Score bump ke M8: +runCoordinationScore×0.15
Sep 15 2026: 2/5 conditions → watch, skor 35
```

**De Long/Shleifer Herding Cascade (M5 — implementasi baru Sep 15)**

Momentum trader cascade dari EIDO price autocorrelation:

```
autocorr1(EIDO 10d + 21d)  →  cascade risk low/watch/elevated/critical
MSCI under_review/downgrade_risk  →  passive amplifier +15 cascade score
Score bump ke M5: cascadeScore×0.15
```

**Schelling/Cooper-John Strategic Complementarity (SCD — implementasi baru Sep 15)**

SCD amplifier diganti dari step function ke **convex escalation**:

```
Sebelumnya: 5+ modul RED → multiplier 1.40× (flat)
Sekarang:   modul ke-N memberikan kontribusi marginal meningkat
            cap 1.70× di 7+ modul RED
```

Artinya: modul ke-6 RED lebih "berat" dari modul ke-3 RED — mencerminkan bahwa krisis sistemik non-linear (satu krisis trigger krisis lain).

#### Roadmap GT coverage

```
Sep 2026  ██████████░░░░░░░░░░  ~51%  (selesai: MS + KFG + BG + DD + DLS + SCC + Bayesian)
Oct 2026  █████████████░░░░░░░  ~65%  (selesai: + SSS 3-phase + stop-loss cascade + MSCI commitment + PolEcon M12)
Nov 2026  ████████████████████  ~100% (selesai: + B-P Spiral + Calvo Trap + Obstfeld Escape + Impossible Trinity) ← SEKARANG
Jun 2027  ████████████████████  ~100% (target: 3rd-gen balance sheet — SULNI FX-hedging ratio korporasi, optional refinement)
```

**Yang tersisa (refinement only):**
- **3rd-gen balance sheet** (`M8+M13+M3 unified`) — butuh SULNI quarterly FX-hedging ratio per korporasi. Proxy sudah ada via `uln_hedging_compliance_pct`. Full unification est. Jun 2027 (opsional).
- **Bayesian M6 full calibration** — likelihood P(data|credible) vs P(data|not_credible) dari 6 krisis historis (backtest data sudah ada di `backtest/crisis-calendar.ts`). Currently heuristic prior. Est. Sep 2027.

---

## ⚙️ Teknis — Operasional

### Scripts Tambahan

```bash
bun scripts/morning-check.ts              # morning brief semua 13 modul
bun scripts/shock-scenario.ts --list      # lihat semua preset scenario
bun scripts/shock-scenario.ts crisis      # full crisis simulation (1997/2008 analog)
bun scripts/shock-scenario.ts idr-freefall # sudden stop + forced BI hike cycle
bun scripts/seed-banking-baseline.ts      # seed CAR/LDR dari OJK LSPI (quarterly)
bun scripts/refresh-new-indicators.ts     # refresh 13 new indicators: nickel/CDS1Y/IHSG vol/SBN%/FDI/PUAB/BPDPKS/DPR/conflict/press/retail/Gini
bun scripts/refresh-monthly-data.ts       # manual trigger: CPI/GDP/cadev/PMI/ULN/unemployment/subsidi/CPO → DB (cron tgl 8)
bun scripts/brent-alert.ts               # cek Brent vs BRENT_ALERT_THRESHOLD ($99 default) → macOS notif; crontab 4h
bun scripts/scd-alert.ts                 # cek SCD score vs macro_scores DB → notif jika ≥75% atau ≥3 RED; crontab 08:30 WIB
bun scripts/msci-countdown.ts            # countdown MSCI Nov 12 2026 review → notif T-60/T-30/T-7/T-0; crontab 08:00 WIB
bun scripts/health-check.ts              # freshness audit semua indikator; exit 1 jika ada RED-tier gap
bash env-check.sh                        # live ping semua API key di .env
```

**Freshness gates (Dexter Eval Sep 14, 2026):** engine M1/M2/M3/M5/M7/M8/M9/M13 emit `DATA STALE` flag dan `LOW CONFIDENCE` banner otomatis kalau input critical ORANGE/RED-stale — mencegah false-GREEN score dari scraper yang diam-diam gagal. Coverage per modul:

| Modul | Gate indikator | RED threshold |
|---|---|---|
| M1 BoP | `trade_balance_bn`, `current_account_pct_gdp_quarterly`, `imports_bn` | >90d / >180d / >90d |
| M2 Sovereign | `indonesia_cds_5y_bps`, `sbn_10y_yield_pct` | >14d |
| M3 FX Defense | `srbi_bid_cover_ratio` | >30d |
| M5 Foreign Flow | `eido_price`, `sbn_foreign_ownership_pct` | >14d / >60d |
| M7 ASEAN RV | `usdidr_spot`, `ust_10y_yield_pct` | >7d / >14d |
| M8 Banking | `bank_npl_gross_pct`, `bank_ldr_pct`, `bank_car_pct`, `fintech_npl_pct` | >1000d / >240d / >365d / >75d |
| M9 Market | `ihsg_pe_ratio`, `idx_advance_decline_ratio` | >30d / >14d |
| M13 ULN | `indonesia_external_debt_bn`, `uln_dsr_pct`, `uln_shortterm_pct` | >180d / >730d / >730d |

**M1 Trade monitoring:** BPS siaran pers via Exa (primary) + Trading Economics cross-validation guard (prevents period-mismatch artifacts) + `exports_bn` freshness gate + Trade Trend panel di `/rr` dashboard + `trade_balance_bn` di Chart.js.

---

### Dashboard (localhost:6080)

```bash
bun scripts/dashboard.ts   # start server
```

5 halaman:

| Route | Deskripsi |
|-------|-----------|
| `/` | Main dashboard — 13 panel modul, chart time-series, SCD gauge |
| `/rr` | R&R / Greenspan-Guidotti page — **4 panels**: G-G Shield · 7 R&R Frameworks · MSCI Nov 2026 Reform Tracker · **r-g Debt Dynamics** (Blanchard/R&R Ch.13) |
| `/bs` | **Big Short Thesis** — Burry-mode contrarian tracker |
| `/ownership` | **IDX Shareholder Intelligence** — KSEI >1% holders · 8 tabs: By Emiten · By Investor · Foreign Heat · Anomalies · Network Graph · Concentration · Wash Screener · Institutions |
| `/pv` | **📡 Signal Desk** — P-Actor Intelligence Monitor: 7 tabs (Overview · Countdown · Heatmap · Score History · Credibility · War Room · Ownership); P1–P7 focal point calendar + convergence banner + sparklines + thesis archive |
| `/api/strategic-context` | `computeStrategicContext()` JSON — all 7 P-modules unified |

```bash
bun scripts/sync-ksei-ownership.ts           # sync latest 2 months (fzn0x/idx GitHub releases)
bun scripts/sync-ksei-ownership.ts --backfill  # sync all available months (Feb–Oct 2026)
bun scripts/sync-ksei-ownership.ts --dry-run   # print plan only
```

**`/` — Main Dashboard:**

<img src="docs/screenshots/dashboard-main.png" width="100%" alt="Main Dashboard — SCD gauge, 13 module panels, time-series charts">

<table>
<tr>
<td width="50%"><img src="docs/screenshots/dashboard-rr.png" width="100%" alt="R&R Framework Monitor"><br><sub><b>/rr</b> — R&R / Greenspan-Guidotti: 7 live signals</sub></td>
<td width="50%"><img src="docs/screenshots/dashboard-bs.png" width="100%" alt="Big Short Thesis"><br><sub><b>/bs</b> — Big Short Thesis: divergence scanner + thesis tracker</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/screenshots/dashboard-ownership.png" width="100%" alt="IDX Shareholder Intelligence"><br><sub><b>/ownership</b> — KSEI &gt;1% holders · 8 tabs: By Emiten · By Investor · Foreign Heat · Anomalies · Network Graph · Concentration · Wash Screener · Institutions · 64,597 rows · 962 emiten · 5,819 investors</sub></td>
</tr>
</table>

**`/bs` — Panel:**
- **Divergence Scanner** — 5 gap teratas (political vs financial, IDR vs APBN, CDS vs narrative, dll), ranked by magnitude
- **Trigger Monitor** — status live thesis yang sedang ARMED / TRIGGERED
- **Transmission Chain** — 7 node berurutan (M12→M10→M2→M5→M3→M8→terminal), hover untuk keterangan per modul
- **Timeline T+0/3/6/12** — prediksi CDS/IDR/SBN di setiap milestone
- **Kill Switch Status** — 4 kondisi falsifikasi thesis (KS#4 = 3-signal weighted credit-market check)
- **EV Calculator** — P(crisis)×25 + P(stress)×8 + P(base)×(−1.44)
- **Burry Method** — 3-pertanyaan contrarian validation
- **Archive** — semua thesis historis + akurasi walk-forward

**Thesis lifecycle:**
```
armed → triggered (trigger indicator breaches threshold)
      → confirmed (thesis terbukti — T+12 payoff)
      → killed    (kill switch fired)
      → closed    (expired / closed manually)
```

**ARM THESIS — dua cara:**

1. **Via CLI skill** (LLM-powered, recommended): jalankan `big-short-thesis` skill di `bun start` → agent analisis 6 modul → output thesis lengkap → **otomatis call `arm_thesis` tool** → save ke DB → muncul di `/bs`

2. **Via tombol dashboard** (`/bs` → ARM THESIS): compute thesis dari cached module scores (no LLM, template-based) → save ke DB

**Walk-forward backtest otomatis:**

Setiap Senin 07:30 WIB, cron job mengecek semua thesis ARMED/TRIGGERED:
- Apakah sudah T+3 (90d), T+6 (180d), atau T+12 (365d)? (window ±5 hari)
- Bandingkan actual CDS/IDR/SBN vs predicted saat ARM
- Auto-kill jika salah satu kill switch fired:
  - **KS#1** — political_risk_score <55 sustained 14 hari (social stress reda)
  - **KS#3** — SBN foreign ownership >15% (capital return; meaningful re-entry dari depressed levels — current ~13%)
  - **KS#4** — ALL 3 credit signals harus konfirmasi benign (6/6 required): CDS 5Y persist <75bps (w=1) + SBN-UST spread <366bps (w=2) + IDR realized vol 30d ann <5% (w=3). Kill fires hanya jika semua pass (tidak cukup s2+s3 saja). Threshold di-calibrate vs 6 crisis historis (2013-2023)
  - **KS#2** (candidate) — BI coordinated stabilization package terdeteksi (Exa/Tavily); manual confirm before kill
- Hasil akurasi ditulis ke notes thesis → visible di archive `/bs`

**Registrasi cron (run once):**
```bash
bun scripts/add-morning-brief-cron.ts     # 08:00 WIB Mon-Fri — morning brief
bun scripts/add-weekly-deepdive-cron.ts   # 07:00 WIB Senin — weekly deep dive
bun scripts/add-monthly-deepdive-cron.ts  # 08:00 WIB tgl 1 — monthly deep dive
bun scripts/add-thesis-check-cron.ts      # 07:30 WIB Senin — thesis milestone check
bun scripts/add-monthly-refresh-cron.ts   # 09:00 WIB tgl 8 — auto-refresh CPI/GDP/cadev/PMI/ULN ke DB

# Brent ICP threshold alert (crontab — bukan dexter cron)
bun scripts/brent-alert.ts               # manual check: Brent vs $99 threshold → macOS notif jika breach
# Register ke crontab (setiap 4 jam, 12h cooldown anti-spam):
# 0 0,4,8,12,16,20 * * * cd /path/to/dexter && bun scripts/brent-alert.ts >> .dexter/brent-alert.log 2>&1
# Env: BRENT_ALERT_THRESHOLD=99  BRENT_ALERT_COOLDOWN_H=12
```

---

## Arsitektur

### Technical Stack

| Layer | Teknologi | Keterangan |
|-------|-----------|------------|
| **Runtime** | [Bun](https://bun.sh) | JavaScript runtime + package manager + test runner (bukan Node) |
| **Language** | TypeScript 5.9 (ESM strict) | No `any`. Semua types explicit. |
| **Terminal UI** | `@mariozechner/pi-tui` | Reactive TUI — bukan React/Ink |
| **LLM Abstraction** | `@langchain/core` + provider adapters | Multi-provider: OpenAI, Anthropic, Google, xAI, Moonshot, DeepSeek, OpenRouter, Ollama |
| **Database** | `better-sqlite3` | Time-series scores, memory, thesis archive — `.dexter/macro/macro.db` |
| **Web Scraping** | Playwright (Chromium) | BI, OJK, BPS, Trading Economics, WGB — di-install otomatis via `bun install` |
| **Finance Data** | `yahoo-finance2` | USDIDR, IHSG, EIDO ETF, commodity futures (BZ=F, NI=F, dll) |
| **WhatsApp** | `@whiskeysockets/baileys` | Gateway — self-chat mode + group routing |
| **Cron** | `croner` | Scheduled macro jobs, state persisted via SQLite |
| **Search** | `exa-js`, `@langchain/tavily` | Exa neural → Tavily fallback → LangSearch last resort |
| **Validation** | `zod` | Tool input schemas + structured LLM output |
| **Skill parsing** | `gray-matter` | YAML frontmatter untuk SKILL.md files |
| **PDF parsing** | `pdf-parse` | Filing reader (SEC 10-K/10-Q) |
| **HTML parsing** | `linkedom`, `@mozilla/readability` | Browser tool scraping pipeline |

**Provider detection (prefix-based, `src/providers.ts`):**

```
claude-*      → Anthropic
gemini-*      → Google
grok-*        → xAI
kimi-*        → Moonshot
deepseek-*    → DeepSeek
openrouter:*  → OpenRouter
ollama:*      → Ollama
(no prefix)   → OpenAI  ← default: gpt-5.5
```

### Diagram Arsitektur (High-Level)

```
┌─────────────────────────────────────────────────────────────┐
│                       INPUT LAYER                           │
│                                                             │
│   ┌─────────────┐   ┌──────────────┐   ┌───────────────┐  │
│   │  CLI (Bun)  │   │  WhatsApp    │   │   Cron Jobs   │  │
│   │  pi-tui TUI │   │  (Baileys)   │   │   (croner)    │  │
│   └──────┬──────┘   └──────┬───────┘   └───────┬───────┘  │
└──────────┼─────────────────┼───────────────────┼───────────┘
           └─────────────────▼───────────────────┘
                             │
┌────────────────────────────▼────────────────────────────────┐
│                       AGENT LOOP                            │
│   src/agent/agent.ts                                        │
│                                                             │
│   microcompact → strip old thinking → stream LLM            │
│   → execute tools → context threshold check → iterate       │
│                                                             │
│   Context mgmt (3 layer):                                   │
│   microcompact (per-turn) → compaction (LLM summarize)      │
│   → hard truncation (drop oldest rounds)                    │
└────────────────────────────┬────────────────────────────────┘
                             │
              ┌──────────────▼──────────────┐
              │       TOOL REGISTRY         │
              │      src/tools/registry.ts  │
              │                             │
              │  ┌──────────┐ ┌──────────┐  │
              │  │ Finance  │ │  Macro   │  │
              │  │ yahoo-   │ │  M1–M13  │  │
              │  │ finance2 │ │  + SCD   │  │
              │  └──────────┘ └──────────┘  │
              │  ┌──────────┐ ┌──────────┐  │
              │  │  Search  │ │  Skills  │  │
              │  │ Exa →    │ │ SKILL.md │  │
              │  │ Tavily   │ │ workflows│  │
              │  └──────────┘ └──────────┘  │
              └──────────────┬──────────────┘
                             │
              ┌──────────────▼──────────────┐
              │        DATA SOURCES         │
              │                             │
              │  Yahoo Finance  BI website  │
              │  Trading Econ   OJK / DJPPR │
              │  BPS API        Kemenkeu    │
              │  WGB Playwright IMF Data API│
              │  Exa / Tavily   X API v2    │
              │  Bloomberg†     Refinitiv†  │
              │  († premium, optional)      │
              └──────────────┬──────────────┘
                             │
              ┌──────────────▼──────────────┐
              │      PERSISTENCE LAYER      │
              │                             │
              │  .dexter/macro/macro.db     │
              │  ├── macro_scores           │
              │  ├── macro_theses           │
              │  └── macro_indicators       │
              │  .dexter/memory/            │
              │      SQLite + BM25/vector   │
              │  .dexter/cron/jobs.json     │
              └──────────────┬──────────────┘
                             │
              ┌──────────────▼──────────────┐
              │   DASHBOARD  localhost:6080  │
              │                             │
              │  /    Main — 13 panels, SCD │
              │  /rr  R&R / Greenspan-Guidotti│
              │  /bs  Big Short thesis      │
              │  /pv  Signal Desk P1-P7     │
              └─────────────────────────────┘
```

**Alur data makro (M1–M13 → SCD):**

```
External sources
      │
      ▼
macro sources (src/tools/macro/sources/)   ← Playwright scrape / API / Yahoo
      │
      ▼
time-series-db.ts                          ← saveIndicator() ke macro.db
      │
      ├── Module engines (M1–M13)          ← baca DB + sumber live, score 0–100
      │
      ▼
silent_crisis_detector                     ← weighted sum, non-linear amplifier
      │
      ├── Dashboard panels                 ← GET / via bun scripts/dashboard.ts
      └── Morning brief output             ← bun scripts/morning-check.ts
```

---

## Prerequisites

**Runtime:**
- [Bun](https://bun.sh) v1.0+ (`curl -fsSL https://bun.sh/install | bash`)
- Playwright Chromium — di-install otomatis via `bun install` (postinstall hook)
- SQLite — built into Bun, tidak perlu install terpisah

**API Keys — Required (minimal 1 LLM):**

| Key | Provider | Catatan |
|-----|----------|---------|
| `ANTHROPIC_API_KEY` | [Anthropic](https://console.anthropic.com) | Recommended — default model `claude-sonnet-4-6` |
| `OPENAI_API_KEY` | [OpenAI](https://platform.openai.com) | Alternatif — default model `gpt-5.5` |
| `GOOGLE_API_KEY` | [Google AI Studio](https://aistudio.google.com) | Alternatif — `gemini-2.5-pro` |
| `EXASEARCH_API_KEY` | [Exa](https://exa.ai) | **Required** untuk M12 Political Risk news sentiment + SRBI auction data |

**API Keys — Recommended (data kualitas lebih baik):**

| Key | Provider | Digunakan di |
|-----|----------|-------------|
| `TAVILY_API_KEY` | [Tavily](https://tavily.com) | M12 fallback — Indonesian portal coverage (Detik, Kompas, Tempo) |
| `EODHD_API_KEY` | [EODHD](https://eodhd.com) | USDIDR tertiary fallback + IHSG price (IDR.FOREX, JKSE.INDX) |
| `BPS_API_KEY` | [BPS WebAPI](https://webapi.bps.go.id) | M12 BPS unemployment rate (gratis, daftar di webapi.bps.go.id) |
| `X_BEARER_TOKEN` | [X Developer](https://developer.twitter.com) | M12 real-time social unrest feed (Basic plan $100/mo, 20 tweets/call) |

**API Keys — Optional (premium/institutional data):**

| Key | Provider | Digunakan di |
|-----|----------|-------------|
| `BLOOMBERG_API_URL` + `BLOOMBERG_API_KEY` | Bloomberg B-PIPE REST proxy | CDS 5Y, SBN yield akurat (tier 1 source) |
| `REFINITIV_APP_KEY` + `REFINITIV_USERNAME` + `REFINITIV_PASSWORD` | LSEG/Refinitiv | EMBI spread, fallback sovereign data |
| `FINANCIAL_DATASETS_API_KEY` | [Financial Datasets](https://financialdatasets.ai) | US equity fundamentals (DCF skill) |
| `OPENROUTER_API_KEY` | [OpenRouter](https://openrouter.ai) | Multi-model routing |
| `XAI_API_KEY` | [xAI](https://console.x.ai) | Grok models |

**BBM Price Overrides (update tanpa redeploy):**
```bash
PERTALITE_PRICE_IDR=10000        # subsidi — tidak berubah per Sep 2026
SOLAR_PRICE_IDR=6800             # subsidi — tidak berubah (pump price, bukan cost)
PERTAMAX_PRICE_IDR=15950         # RON 92 — rollback 1 Agu 2026 dari Rp16.250
PERTAMAX_GREEN_PRICE_IDR=19150   # RON 95 — naik 2 Sep 2026 (+Rp2.550)
```

**Solar Biodiesel Blend Override (update saat ESDM/APROBI announce realisasi):**
```bash
# B50 mandate Jul 1 2026 (Permen ESDM). Industry realisasi: kemungkinan B45-50.
# Setiap perubahan blend ratio mengubah Solar cost recovery dan subsidy gap di M11.
# FAME dari CPO ($1,117/MT) lebih mahal dari MOPS Gasoil → B50 gap > B40 gap.
SOLAR_BLEND_RATIO=0.50   # 0.40=B40, 0.45=B45 (de-facto), 0.50=B50 full mandate
```

**Policy/Classification Flags (operator-updated):**
```bash
BI_BUYS_LONG_SBN=false                       # Perry Warjiyo statement 10 Jun 2026; review di era Destry
MSCI_CLASSIFICATION_STATUS=downgrade_risk    # Oct 15 2026 Standalone consultation; decision Jun 30 2027 — 'confirmed' | 'under_review' | 'downgrade_risk'
MSCI_MAY2026_REBALANCING_OUTFLOW_USD_BN=1.8  # passive outflow rebalancing Mei 2026
MSCI_NOV2026_REBALANCING_OUTFLOW_USD_BN=0.07 # Nov 30 2026 rebal: BRPT full exit + BRMS SmCap + AVIA CTRA MTEL EMTK RAJA WIFI; Rp1.2T (~$68M) Mirae+Maybank
BI_GOVERNOR_VACANT=false                     # Destry dilantik 2 Sep 2026 (Keppres 92/P/2026)
BI_DNDF_OUTSTANDING_BN=8                     # update tahunan dari BI LKT (Mar/Apr setiap tahun)
BI_HEDGING_COMPLIANCE_PCT=88.5               # update dari SULNI quarterly release
```

## Install

```bash
git clone https://github.com/uradn/dex_indonesia.git
cd dex_indonesia
bun install
cp env.example .env
# edit .env, isi API keys
```

## Run

```bash
bun start                          # interactive CLI
bun dev                            # watch mode
bun scripts/morning-check.ts       # morning brief langsung
bun scripts/health-check.ts        # freshness audit + env gap check (authoritative)
bash health-check.sh --verbose     # infrastructure-only check (Playwright/SQLite)
bash env-check.sh --verbose        # API key validation
```

## Health Checks

```bash
# Macro data freshness + env var audit (authoritative — checks all 47 indicators)
bun scripts/health-check.ts              # exit 1 if any RED-tier gaps
bun scripts/health-check.ts --all        # also list every fresh indicator

# Infrastructure only (Playwright, SQLite, scrapers — lighter check)
bash health-check.sh
bash health-check.sh --verbose
bash health-check.sh --timeout 60

# API keys (.env validation + live ping)
bash env-check.sh
bash env-check.sh --verbose
```

## WhatsApp Gateway

```bash
bun run gateway:login   # scan QR, link HP
bun run gateway         # start gateway
```

Kirim pesan ke chat sendiri di WhatsApp → Dexter jawab. Bisa tanya "run big short analysis" langsung dari HP.

---

## ⚠️ Disclaimer

Proyek ini untuk tujuan **edukasi dan riset** saja. Bukan saran investasi, keuangan, pajak, atau hukum. Output bisa salah, tidak lengkap, atau tidak up-to-date. Gunakan dengan risiko sendiri. Konsultasikan keputusan investasi dengan advisor berlisensi.

---

## License

MIT — sama dengan upstream [virattt/dexter](https://github.com/virattt/dexter).
