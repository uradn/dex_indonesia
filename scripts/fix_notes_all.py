"""
Fix all notes issues identified in pre-presentation audit.
Issues: S11 spread inconsistency, S22 IndONIA error, S16/S17 unverified specifics,
S14 ambiguous annotation, S22 KLR academic detail.
"""
from pptx import Presentation
from lxml import etree

P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'

PPTX_PATH = "docs/Dexter_Intel_Brief_Dec2026.pptx"


def set_notes(slide, text):
    ns = slide.notes_slide
    ntf = ns.notes_text_frame
    assert ntf is not None, f"notes_text_frame is None — wrong slide?"
    txBody = ntf._txBody
    # Remove all existing <a:p> paragraphs
    for p in list(txBody.findall(f'{{{A}}}p')):
        txBody.remove(p)
    # Add one <a:p> per line
    for line in text.split('\n'):
        p_new = etree.SubElement(txBody, f'{{{A}}}p')
        if line:
            r_new = etree.SubElement(p_new, f'{{{A}}}r')
            t_new = etree.SubElement(r_new, f'{{{A}}}t')
            t_new.text = line


# ── S11 (index 10) — FOMC ────────────────────────────────────────────────────
# Fix: 175bps → 150bps (consistent with 6.00-4.50=1.50pp=150bps)
S11_NOTES = """FOMC
Chair Warsh replaced Powell (confirmed Jan 2026). More hawkish on inflation.
PCE 3.4% = still 140bps above 2% target. Services inflation sticky.
Key for Indonesia: BI-Fed spread 150bps narrowing (BI Rate 6.00% − Fed 4.50%).
SRBI marketed partly on yield premium. If spread falls to <100bps, foreign SRBI rolloff accelerates.
~$8.4B USD outflow risk Apr-Jul 2027 (SRBI foreign-held portion estimated)."""

# ── S14 (index 13) — Thesis #15 ──────────────────────────────────────────────
# Fix: "(Day 17)" ambiguous → clarify Day 56 since armed / Day 17 since trigger
S14_NOTES = """THESIS #15
Armed Sep 22 2026 (SCD 43% YELLOW). Triggered ~Nov 17 2026 (Day 56 sejak armed; Day 17 sejak trigger per Dec 3).
NEW CHANNEL: DIM offshore USD7.65B = 1.4× annual IDX foreign net sell. This is STATE capital.
Confidence channel: 'negara sendiri tidak percaya IDX' → risk premium widens.
Fitch DIM BBB/Negative: 'virtually certain' govt support → contingent liability.
Kill switches: all 4 inactive. KS#4: CDS 104bps fails s1 threshold (<75bps required)."""

# ── S16 (index 15) — Danantara 3-Layer ──────────────────────────────────────
# Fix: remove unverified "~1,074", soften PP 15/2025 reference
S16_NOTES = """DANANTARA 3-LAYER STRUCTURE
BPI (Badan, not PT) → PT DAM (Holding ops) + PT DIM (Holding investasi) → ratusan BUMN dan anak-cucu perusahaan.
BPK finding: BUMN are 'cucu' (grandchildren via DAM), not 'anak' (children) of BPI directly.
UU 16/2025 Pasal 2(3) requires BPI to hold directly 99% Seri B shares of BUMN.
PP implementasi UU 16/2025 — struktur di mana DAM yang hold BUMN menimbulkan konflik struktural, belum resolved per Des 2026.
Annual Report PDF: https://d19ypesdspgr78.cloudfront.net/1020/Laporan-Tahunan-2025-Danantara-Indonesia.pdf"""

# ── S17 (index 16) — Danantara Dividen ──────────────────────────────────────
# Fix: soften Purbaya claim, PP Pasal 3H specifics, inject Rp70T claim
S17_NOTES = """DANANTARA DIVIDEN
Rencana dividen Danantara ke negara — angka Rp120T disebut media, dibantah Kemenkeu/Danantara per Des 2026.
PP mekanisme setoran dividen BPI ke negara belum terbit per Des 2026 — legal gap yang belum terselesaikan.
DIM issued Patriot Bonds Rp68.4T (subordinated) — ini adalah instrumen utang, bukan modal ekuitas langsung.
Net kapasitas dividen BPI terbatas karena sebagian besar aset terikat di struktur holding + obligasi.
Impact M10 Fiscal: beberapa analis gunakan asumsi dividen Danantara sebagai 'off-budget revenue.'
Jika tidak terealisasi → revenue shortfall risk tambahan di 2027."""

# ── S22 (index 21) — Appendix D ──────────────────────────────────────────────
# Fix: IndONIA ≠ JIBOR, KLR "76 crises" (currency-only), "21 sinyal" qualifier
S22_NOTES = """APPENDIX D — 4 ADDITIONAL RESEARCH FRAMEWORKS

Slide ini menjelaskan 4 framework akademis yang aktif berjalan di dalam engine Dexter setiap pagi — bukan referensi pustaka, tapi kode yang menghitung sinyal nyata.

════════════════════════════════════════
1. KLR EWS — Kaminsky-Reinhart-Lizondo (1998)
════════════════════════════════════════

APA INI?
  Paper seminal untuk Early Warning System (EWS) krisis di Emerging Markets. Ditulis setelah menganalisis ~76 currency crisis episodes di 20 negara 1970–1995 (dataset terpisah untuk banking crises). Jadi "kitab suci" deteksi krisis EM sejak IMF adopsi.

CARA KERJANYA — 21 sinyal binary threshold-based (expanded dari 15 original KLR paper; versi Dexter):
  CURRENCY SIGNALS (12):
    1. Kurs riil — deviasi dari trend jangka panjang
    2. Cadangan devisa — penurunan tajam (threshold: −15% 3-bulan)
    3. M2/Cadangan — monetisasi defisit (threshold: rasio >3)
    4. Ekspor — penurunan tajam (threshold: −15% 12-bulan)
    5. Current account/GDP — defisit berlebih (threshold: <−4%)
    6. Real interest rate — jauh di atas peers (threshold: z>2 vs EM median)
    7. Output gap — GDP di bawah potential (threshold: <−2%)
    8. Inflasi — jauh di atas target (threshold: >2× target bank sentral)
    9. Terms of trade — deteriorasi komoditi andalan
    10. Equity — penurunan tajam pasar modal (threshold: −20% 12-bulan)
    11. Lending rate − deposit rate spread — credit crunch signal
    12. M2 multiplier — ekspansi kredit berlebih

  BANKING SIGNALS (9):
    13. Kredit sektor swasta/GDP — booming credit (threshold: +10pp/yr)
    14. NPL gross — non-performing loans (threshold: >5%)
    15. Deposit gap — penarikan besar (threshold: −10% 3-bulan)
    16. Bank lending spread — spread naik drastis
    17. Liabilitas bank eksternal/cadangan devisa
    18. Central bank net domestic assets — monetisasi
    19. M1 growth — velocity spike
    20. M2 growth — broad money surge
    21. Real deposit rate — negatif (financial repression)

CARA BACA OUTPUT:
  LOW (0–3 sinyal menyala) → aman, kondisi normal
  MODERATE (4–7 sinyal)   → waspada, risiko meningkat
  HIGH (8–12 sinyal)      → siaga, transmisi mungkin terjadi
  CRITICAL (13+ sinyal)   → ambil posisi defensif, krisis probable

ANALOGI AWAM:
  Bayangkan gedung punya 21 detektor asap di berbagai ruangan.
  Kalau >12 berbunyi = keluar gedung, jangan tunggu api kelihatan.

DI DEXTER:
  Sub-sinyal KLR aktif di M8 Banking (NPL, deposit gap, spread) dan M13 ULN (kredit/GDP ratio, M2/cadangan).
  Skill `klr-ews` jalankan matrix penuh 21 sinyal dengan output LOW/MODERATE/HIGH/CRITICAL.
  Data Indonesia Des 2026: M2/cadangan 3.1× (mendekati threshold); NPL bank 2.1% (aman); kredit swasta tumbuh 10.8% YoY (batas atas threshold).

════════════════════════════════════════
2. IMF FSAP — Sovereign-Bank Nexus / Doom Loop
════════════════════════════════════════

APA INI?
  FSAP = Financial Sector Assessment Program — program stress test perbankan bilateral antara IMF dan negara anggota. Indonesia terakhir FSAP 2017; 2026 dijadwalkan tapi belum konfirmasi. Formula "doom loop" ini adalah metodologi standar FSAP yang dipakai Dexter.

DOOM LOOP ADALAH:
  Spiral berbahaya antara sovereign credit risk dan perbankan:
  Yield SBN naik → nilai portofolio SBN bank turun → CAR bank turun
  → bank jual SBN untuk menutup kerugian → yield SBN naik lagi
  → spiral mempercepat dirinya sendiri = doom loop

FORMULA TEKNIS:
  CAR erosion = (SBN_10y − 6.5% baseline) × 6yr duration × 20% SBN/assets
              = delta_yield × 1.20

  Komponen:
  - 6.5% baseline = SBN 10Y "normal" pre-crisis (2019–2021 average)
  - 6yr duration = modified duration rata-rata portofolio SBN bank Indonesia
  - 20% SBN/assets = rata-rata persentase SBN di aset bank Indonesia (OJK data)
  - Hasil: setiap +100bps yield → CAR turun 1.2 percentage point

HITUNGAN DES 2026:
  SBN 10Y saat ini: 7.786%
  Delta dari baseline: 7.786% − 6.5% = +1.286pp
  CAR erosion: 1.286 × 1.20 = 1.54pp (MELEWATI threshold 1.5pp = doom loop signal!)

  Artinya: sistem perbankan Indonesia secara implied sudah kehilangan ~1.5pp CAR
  dari "normal" akibat elevated SBN yield — tepat di ambang doom loop.

THRESHOLD:
  Doom loop signal aktif: CAR erosion > 1.5pp
  Des 2026: 1.54pp → STATUS: DOOM LOOP THRESHOLD TERLAMPAUI

ANALOGI AWAM:
  Bank Indonesia rata-rata taruh 20% asetnya di obligasi pemerintah (SBN).
  Kalau bunga SBN naik 1%, nilai obligasi itu turun (harga dan yield berkebalikan).
  Bank rugi di kertas → modal bank (CAR) menyusut → bank jual SBN untuk cover
  → supply SBN bertambah → bunga naik lagi. Lingkaran setan.

DI DEXTER:
  Formula ini aktif sebagai sub-komponen scoring di M8 Banking.
  Threshold doom loop = 1.5pp CAR erosion. Status saat ini: TERLAMPAUI (1.54pp).

════════════════════════════════════════
3. BI Interest Rate Corridor (IndONIA vs DFR/LF Rate)
════════════════════════════════════════

APA INI?
  Koridor suku bunga adalah batas atas-bawah operasi pasar uang overnight yang ditetapkan Bank Indonesia. Ini adalah "suhu badan normal" sistem perbankan — kalau IndONIA keluar koridor, BI harus intervensi = sinyal stres likuiditas.

TIGA INSTRUMEN:
  BI Rate (BI-7DRR):       6.00% (saat ini, setelah +25bps Nov 18 2026)
  DFR — Deposit Facility Rate:  BI Rate − 100bps = 5.00% (FLOOR koridor)
  LF  — Lending Facility Rate:  BI Rate + 75bps = 6.75% (CEILING koridor)
  IndONIA: Indonesia Overnight Index Average — berbasis transaksi aktual antar bank, bukan kuotasi.
           (Catatan: IndONIA BUKAN JIBOR. IndONIA menggantikan JIBOR overnight tenor sebagai
            OIS reference rate sejak 2021 — instrumen berbeda: transaction-weighted vs quote-based.)

CARA BACA:
  IndONIA dalam koridor (5.00%–6.75%) → likuiditas normal
  IndONIA mendekati DFR (floor) → kelebihan likuiditas, BI absorb
  IndONIA mendekati LF (ceiling) → kekurangan likuiditas, BI inject

SIGNAL THRESHOLDS DI DEXTER:
  Spread IndONIA vs BI Rate:
  |spread| ≤ 30bps → GREEN (normal koridor)
  31–50bps         → YELLOW (watch)
  51–75bps         → ORANGE (stres awal, BI mulai aktif)
  >75bps           → RED (stres akut, intervensi wajib)

DATA DES 2026:
  IndONIA compounded 30d: ~6.187% (env pin: BI_INDONIA_COMPOUNDED_30D_PCT)
  Spread vs BI Rate 6.00%: +18.7bps → GREEN (dalam koridor, aman)

KENAPA PENTING?
  Jika IndONIA keluar koridor, BI harus inject (repo) atau absorb (SDF/SRBI).
  Inject → likuiditas longgar → IDR mungkin tertekan
  Absorb → likuiditas ketat → perlu naikkan SRBI rate → quasi-fiscal cost (M10)
  Ini adalah real-time signal likuiditas yang tidak bisa di-spin narasi resmi.

ANALOGI AWAM:
  Bayangkan suhu badan normal 36–37°C. Termometer = IndONIA.
  Kalau demam (IndONIA > LF) → BI harus kasih "obat" (inject likuiditas).
  Kalau hipotermia (IndONIA < DFR) → sistem kelebihan "cairan" (absorb likuiditas).
  Dokternya = Bank Indonesia. Pasiennya = sistem perbankan.

DI DEXTER:
  Aktif di M8 Banking scoring. Data dari env pin BI_INDONIA_COMPOUNDED_30D_PCT
  atau Playwright scrape bi.go.id. TTL cache 1 hari (freshness kritis, harian).

════════════════════════════════════════
4. Rivera-Batiz & Rivera-Batiz (R&R) — 9 Frameworks Makro Terbuka
════════════════════════════════════════

APA INI?
  "International Finance" oleh Luis A. Rivera-Batiz & Maria-Angela Rivera-Batiz — textbook standar ekonomi internasional yang dipakai Dexter sebagai backbone teoritis. Bukan heuristic atau rule-of-thumb — setiap sinyal punya derivasi teori eksplisit dari buku teks.

MENGAPA BUKU TEKS?
  Kebanyakan sistem monitoring macro pakai "kalau X naik, Y turun" tanpa landasan teori.
  Dexter wajibkan setiap sinyal harus bisa ditelusuri ke model ekonomi formal —
  sehingga ketika sinyal menyala, bisa dijelaskan MENGAPA secara kausal, bukan hanya korelasi.

9 FRAMEWORKS AKTIF:

  1. PPP — Purchasing Power Parity
     Teori: IDR fair value = P_ID/P_US × spot_base. Deviasi = overvalued/undervalued.
     Di Dexter: M6 Narrative Divergence — gap IDR spot vs PPP fair value.
     Des 2026: IDR 18,410 vs PPP fair value ~16,200 → IDR undervalued 13.6%.
     Signal: undervaluation ekstrem = imported inflation + CA deterioration risk.

  2. UIP — Uncovered Interest Parity
     Teori: carry return = (r_ID − r_US) − E[depreciation_IDR].
     Di Dexter: M7 ASEAN RV — carry attractiveness score.
     Des 2026: BI Rate 6.00% − Fed 4.50% = +1.50pp carry (150bps spread), tapi IDR depreciation YTD −5.2% → net carry −3.7pp UNATTRACTIVE.
     Signal: negatif UIP carry = capital outflow risk; leads M5 foreign flow 2–3 minggu.

  3. Mundell-Fleming
     Teori: open economy trilemma under capital mobility. Fiscal multiplier tergantung kurs regime.
     Di Dexter: Stress Simulator — MBG fiscal shock propagation. Kalau Prabowo naik belanja Rp93T (free univ), multiplier di floating kurs <1.0 (crowding out via IDR appreciation drain reversed).
     Signal: fiscal expansion besar bukan free lunch di rezim kurs fleksibel + capital mobility tinggi.

  4. Dornbusch Overshooting
     Teori: dalam short run, nominal kurs overshoot long-run equilibrium karena harga sticky.
     Di Dexter: M3 FX Defense — jika IDR depreciate >15% dari fair value → auto-note "Dornbusch overshoot territory".
     Des 2026: IDR 18,410 / fair value ~16,200 = +13.6% — mendekati threshold.
     Signal: overshoot zone = reversion expected but violent path.

  5. Trilemma / Sterilization Cost
     Teori: impossible trinity — open capital account + fixed kurs + independent monetary policy.
     Di Dexter: M10 Fiscal — SRBI quasi-fiscal drag. BI sterilisasi inflow via SRBI → bayar bunga tinggi → beban neraca BI → quasi-fiscal cost.
     Des 2026: SRBI outstanding ~Rp900T, bunga 6.5% = Rp58T/tahun quasi-fiscal drag.
     Signal: semakin besar SRBI stack → semakin besar tekanan fiskal tersembunyi.

  6. r−g Debt Dynamics (Domar Condition)
     Teori: debt/GDP stable jika r < g (bunga utang < pertumbuhan ekonomi). Jika r > g → debt ratio expand secara mekanis tanpa primary surplus.
     Di Dexter: M13 ULN — r−g gap.
     Des 2026: SBN 10Y 7.786% − GDP growth 5.29% = r−g = +2.49pp ADVERSE.
     Signal: r−g positif → Indonesia butuh primary surplus >2.49% GDP untuk stabilkan debt/GDP. Realisasi primary balance 2026: negatif → debt spiral risk.

  7. 1st-Gen Crisis — Krugman Shadow Rate
     Teori: krisis balance of payments terjadi ketika fundamental fiscal incompatible dengan pegged exchange rate — speculator attack saat shadow rate melewati official rate.
     Di Dexter: M3 FX Defense — shadow exchange rate calculation.
     Formula: shadow_rate = M0 / net_foreign_assets_BI.
     Des 2026: shadow rate IDR 19,623 vs spot 18,410 → premium 6.6% → "attack" pressure measurable.
     Signal: semakin besar shadow rate vs spot → semakin besar tekanan spekulatif potensial.

  8. 2nd-Gen Self-Fulfilling — Morris-Shin
     Teori: krisis bisa terjadi bukan karena fundamental buruk tapi karena ekspektasi self-fulfilling. Morris-Shin 1998: ada "Attack Zone" di mana outcome bergantung pada koordinasi belief investor.
     Di Dexter: M3 FX Defense — ATTACK ZONE detection.
     Kondisi ATTACK ZONE: θ_low < fundamental < θ_high (zona ambiguitas koordinasi).
     Des 2026: Indonesia di Attack Zone karena fundamental mixed (cadangan cukup tapi r−g adverse + MSCI consultation).
     Signal: di Attack Zone, berita buruk kecil bisa trigger koordinasi sell secara masif.

  9. Sudden Stop — Calvo (1998)
     Teori: capital inflow bisa berhenti mendadak (sudden stop) tanpa deteriorasi fundamental — cukup koordinasi belief investor berubah.
     Di Dexter: M5 Foreign Flow — SSVI (Sudden Stop Vulnerability Index).
     SSVI komponen: SBN cliff (asing >15% → reversal risk), UIP carry negatif, EIDO trend, Greenspan-Guidotti ratio.
     Des 2026: SSVI elevated karena UIP carry −3.7pp + MSCI consultation active.
     Signal: SSVI tinggi = Indonesia rentan capital flow reversal mendadak.

════════════════════════════════════════
RINGKASAN UNTUK AWAM
════════════════════════════════════════

Bayangkan Dexter sebagai pesawat dengan panel instrumen:
  KLR EWS     = 21 lampu merah di cockpit — kalau >12 menyala, pilot harus action
  FSAP Nexus  = sistem peringatan overheat mesin — bank dan SBN saling memanas
  BI Corridor = termometer badan sistem — suhu normal 36-37°C (IndONIA 5.00-6.75%)
  R&R 9 fx    = manual penerbangan — teori fisika udara yang menjelaskan MENGAPA pesawat terbang/jatuh

Semua 4 framework aktif di kode Dexter setiap pagi, bukan dipajang di showcase.
Data Des 2026 yang masuk ke masing-masing framework sudah disematkan di tiap panel chart."""


# ── Apply all fixes ───────────────────────────────────────────────────────────
prs = Presentation(PPTX_PATH)

fixes = {
    10: ("S11 FOMC — BI-Fed spread 175→150bps",           S11_NOTES),
    13: ("S14 Thesis#15 — Day 17 clarified",              S14_NOTES),
    15: ("S16 Danantara 3-layer — 1074 + PP ref softened", S16_NOTES),
    16: ("S17 Danantara dividen — Rp120T + Rp70T softened",S17_NOTES),
    21: ("S22 Appendix D — IndONIA fix + KLR + UIP 150bps",S22_NOTES),
}

for idx, (desc, notes_text) in fixes.items():
    set_notes(prs.slides[idx], notes_text)
    print(f"✓ {desc}")

import os
prs.save(PPTX_PATH)
print(f"\nSaved: {PPTX_PATH} ({os.path.getsize(PPTX_PATH)/1024:.0f} KB)")

# Verify spot-checks
prs2 = Presentation(PPTX_PATH)
checks = [
    (10, "150bps",       "S11 spread fix"),
    (10, "175bps",       "S11 old spread gone"),
    (13, "Day 56",       "S14 Day 56 annotation"),
    (15, "ratusan BUMN", "S16 removed 1074"),
    (16, "Patriot Bonds","S17 removed Rp70T inject"),
    (21, "BUKAN JIBOR",  "S22 IndONIA fix"),
    (21, "150bps spread","S22 UIP consistent"),
    (21, "15 original",  "S22 KLR 21-signal qualifier"),
]
print("\n--- Spot checks ---")
for idx, pattern, label in checks:
    text = prs2.slides[idx].notes_slide.notes_text_frame.text
    present = pattern in text
    if label == "S11 old spread gone":
        present = pattern not in text  # should be absent
    status = "✓" if present else "✗ FAIL"
    print(f"  {status} {label}: '{pattern}'")
