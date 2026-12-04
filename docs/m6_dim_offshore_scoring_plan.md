# M6 DIM Policy-Action Gap — Rencana Scoring Input

**Tanggal:** 4 Desember 2026  
**Status:** RENCANA — belum diimplementasi ke engine  
**Tujuan:** Dokumentasi proposal penambahan "SWF Policy-Action Gap" sebagai input M6 Narrative Divergence, berdasarkan data DIM Annual Report 2025

---

## 1. Latar Belakang

### 1.1 M6 Narrative Divergence — Existing Framework

M6 (Narrative Divergence) mengukur gap antara narasi resmi pemerintah/BI dengan sinyal fundamental pasar. Existing inputs meliputi:
- Central bank communication vs. market rates
- Government fiscal statements vs. realisasi APBN
- Rating agency signals vs. market CDS
- Morris-Shin ATTACK ZONE (kurs intervention claim vs. depletion rate)

### 1.2 Gap yang Ditemukan

Setelah rilis Annual Report BPI Danantara (25 Nov 2026), ditemukan data terukur yang belum masuk M6:

**Narasi resmi vs. aksi nyata DIM:**

| Klaim | Sumber Klaim | Tanggal | Realisasi | Gap |
|---|---|---|---|---|
| "Danantara beli IHSG di saat koreksi" | Rosan Roeslani, konpers | Multiple 2026 | IDX allocation 9,1% dari portfolio | 86,7% offshore |
| "Market stabilizer" | Jeffrey Hendrik BEI, Rosan | Multiple | IHSG -39,36% YTD per Nov 2026 | Tidak efektif |
| "Aktif investasi domestik" | DIM strategy page, Prabowo visi | 2025–2026 | 13,3% Indonesia dari Rp60,6T | 86,7% di US/JP/UK/China |
| "Diversifikasi ikuti komposisi indeks global" | Pandu Sjahrir, 25 Nov 2026 | 25 Nov 2026 | MSCI World: ~65% US, Indo ~0,2% | DIM 39,6% US = 2× global index |

Sumber utama: Katadata 27 Nov 2026[^1]; CNBC Indonesia 2 Des 2026[^2]; Laporan Tahunan 2025 Danantara[^3]

---

## 2. Metodologi Scoring

### 2.1 Baseline Komparatif SWF

Untuk mengkalibrasi "policy-action gap," perlu baseline dari SWF sebanding:

| SWF | Home Market Allocation | Mandate |
|---|---|---|
| Temasek (Singapura) | ~27% Singapore | Maximize returns + national development |
| PIF (Saudi Arabia) | ~40% Saudi domestic | Visi 2030 domestik + global |
| GIC (Singapura) | ~8% Singapore | Pure return; explicitly diversified |
| KWAP (Malaysia) | ~65% Malaysia | Pension; heavily domestic by mandate |
| **DIM (Indonesia)** | **13,3%** Indonesia | "Mendukung perekonomian + max returns" |

**Pembanding paling relevan:** PIF (similar developmental SWF mandate, similar sovereign context) → 40% domestic.

**Gap DIM vs PIF baseline:**
```
Expected (developmental SWF baseline): 30–40%
Actual DIM:                            13,3%
Policy-Action Gap:                     16,7–26,7pp
```

### 2.2 Kriteria Scoring (Proposal)

**Prinsip:** Scoring harus:
1. Terukur dari data publik (annual report, press conference)
2. Proporsional terhadap magnitude gap
3. Tidak overlap dengan M5 (foreign flow dari data BEI/BI)
4. Distingsi dari noise: legitimate diversification ≠ policy-action gap

**Proposal input baru: `swfPolicyActionGap`**

```typescript
// Komponen baru M6 — "swfPolicyActionGap"
// Sumber data: Annual Report DIM (yearly) + press conference quarterly
// Update: Annual (saat Laporan Tahunan rilis, biasanya Nov–Des)

interface SwfPolicyActionGapInput {
  dimDomesticAllocPct: number;    // % dari public portfolio; sumber: Annual Report
  dimClaimedStabilizer: boolean;  // apakah ada explicit klaim market stabilizer YTD
  ihsgYtdPct: number;             // IHSG return YTD untuk konteks severity
  date: string;                   // tanggal data
}

function scoreSwfPolicyActionGap(input: SwfPolicyActionGapInput): number {
  const { dimDomesticAllocPct, dimClaimedStabilizer, ihsgYtdPct } = input;
  
  // Baseline developmental SWF: 30% domestic
  const baseline = 30;
  const gap = baseline - dimDomesticAllocPct;
  
  // Gap scoring (skala 0–15)
  let gapScore = 0;
  if (gap < 5) gapScore = 0;        // normal diversifikasi
  else if (gap < 10) gapScore = 3;  // moderate gap
  else if (gap < 20) gapScore = 7;  // significant gap
  else gapScore = 12;               // severe gap (>20pp)
  
  // Bonus jika ada explicit stabilizer claim + pasar turun parah
  // (penalizes hypocrisy lebih berat di krisis)
  const claimBonus = (dimClaimedStabilizer && ihsgYtdPct < -20) ? 5 : 0;
  
  return Math.min(gapScore + claimBonus, 15);
}

// Aplikasi Des 2026:
// gap = 30 - 13.3 = 16.7pp → gapScore = 7
// claimedStabilizer = true + IHSG -39.36% → claimBonus = 5
// TOTAL: 12/15
```

### 2.3 Integrasi ke M6 Engine

**Current M6 max score:** ~100 (dari berbagai komponen)

**Proposal penambahan:**
- `swfPolicyActionGap` = sub-komponen baru, max +15
- Tidak replace komponen existing; purely additive
- Bobot di M6 total: ~10–12% dari total score
- Update frequency: Annual + quarterly jika press conf update alokasi

**Kapan aktif:**
- Hanya aktif jika DIM Annual Report tersedia (data fresh ≤12 bulan)
- Auto-disable jika `dimDomesticAllocPct` tidak ada di DB → tidak memperburuk M6 secara artifisial

---

## 3. Santiago Principles Gap (Transparansi)

**Kontan "Menguji Transparansi" (4 Des 2026)** menguji Laporan Tahunan Danantara vs **Santiago Principles** (pedoman SWF internasional, 24 prinsip).[^4]

**Gap spesifik yang ditemukan:**

| Santiago Principle | Requirement | Status Danantara |
|---|---|---|
| SP 11 | Annual report with audited accounts | Annual Report publik ✓; tapi full LK+CALK tidak terpisah ⚠ |
| SP 12 | Timely disclosure | Rilis Nov 25, 9 bulan setelah tahun buku berakhir — lambat vs. Temasek (Jul) |
| SP 15 | Investment policy disclosed | DIM strategy page ada tapi tidak detail benchmark/hurdle rate |
| SP 19 | Risk management framework | Manual Risiko ada dalam Annual Report tapi tidak detail |
| SP 22 | Conduct of operations | 86,7% offshore sambil klaim market stabilizer = misalignment dengan SP 22 governance |

**M6 implikasi:** Santiago Principles gap = quantifiable opacity measure yang bisa dijadikan checklist scoring tambahan.

---

## 4. BPK LKPP 2025 Kepatuhan — M6 Signal Tambahan

BPK menemukan 2 temuan kepatuhan material (LHP SPI/Kepatuhan LKPP 2025, hal. 128–132):[^5]

### Temuan 1: "Cucu" vs "Anak" Perusahaan

UU 16/2025 Pasal 2 ayat (3) mensyaratkan BPI Danantara memegang **langsung** 99% saham BUMN. Realita: BUMN adalah "cucu" (lewat PT DAM), bukan anak langsung. Ini menyebabkan:
- Konsolidasi LK dilakukan oleh PT DAM — bukan BPI Danantara secara langsung
- Kontrol strategis BUMN secara substansi ada di BPI Danantara, tapi secara hukum di PT DAM

### Temuan 2: Pengalihan Saham via Perjanjian, bukan PP

Pengalihan 1% saham DIM (22 Des 2025) dan DAM (5 Jan 2026) dari BP BUMN ke BPI Danantara dilakukan via **perjanjian/kontrak** — padahal UU 16/2025 Pasal 4A ayat (2) mensyaratkan **Peraturan Pemerintah**.

**M6 signal:** BPK = external validator terpercaya yang mengkonfirmasi structural governance gap. Ini lebih kuat dari klaim media — verbatim dari dokumen hukum resmi negara.

**Scoring proposal:**
```typescript
// BPK kepatuhan finding = signal M6 tambahan
// Hanya aktif jika ada BPK finding formal di LKPP atau LHP Danantara
// +5 to M6 jika ada finding kepatuhan material (seperti "cucu" issue)
// +3 jika ada rekomendasi (tidak sampai finding)
// Decay: -1 per kuartal jika finding tidak ada di tahun berikutnya (resolved)
```

---

## 5. Rencana Implementasi (Bertahap)

**Phase 1 (Q1 2027) — Documented Only:**
- Simpan data DIM domestic allocation ke DB table: `dim_portfolio_allocation`
  - Kolom: `date`, `domestic_pct`, `offshore_pct`, `total_aum_idr_t`, `source`, `source_url`
- Tambah env override: `DIM_DOMESTIC_ALLOC_PCT` untuk update saat Annual Report baru

**Phase 2 (Q2 2027) — Engine Integration:**
- Implementasi `scoreSwfPolicyActionGap()` di `src/tools/macro/narrative-divergence-engine.ts`
- Update: `fetchDimPortfolio()` di DB reader
- Cap: max +15 ke M6 (tidak boleh single component dominate)
- Test: backtest Q4 2025–Q4 2026 untuk validasi scoring

**Phase 3 (Q3 2027) — Calibration:**
- Cross-validate dengan historical episodes (1MDB Malaysia 2015, NPS Korea 2008)
- Adjust baseline jika Annual Report 2026 menunjukkan alokasi berubah signifikan
- Peer review dengan santiago-principles-checklist.ts (modul belum ada, bisa dibuat)

---

## 6. Open Questions untuk Keputusan

1. **Baseline domestic allocation:** 30% (PIF) atau 25% (rata-rata Asia developmental SWF)? Atau dynamic baseline yang disesuaikan mandate DIM?
2. **Data update path:** Annual Report rilis ~Nov. Bagaimana jika DIM quarterly press conf update alokasi? Apakah update DB interim atau tunggu annual?
3. **Interaction dengan M5:** DIM offshore beli IDX = M5 inflow; DIM offshore buy US = M5 outflow proxy. Apakah double-count jika M5 dan M6 keduanya score DIM offshore?
4. **Timing issue:** Annual Report 2025 = data hingga Okt 2026. Data ini akan outdated saat Annual Report 2026 rilis (~Nov 2027). Apakah M6 should use lagged data?

---

## 7. Catatan Kaki & Sumber

[^1]: Katadata, "Menimbang Pilihan Investasi Danantara di Tengah Gejolak Ekonomi RI dan Dunia," 27 November 2026. [katadata.co.id](https://katadata.co.id/finansial/bursa/6b08c965a7efe/menimbang-pilihan-investasi-danantara-di-tengah-gejolak-ekonomi-ri-dan-dunia)

[^2]: CNBC Indonesia, "Portofolio Investasi Danantara (DIM) Era Pandu Sjahrir, 86% di Luar RI," 2 Desember 2026. [cnbcindonesia.com](https://www.cnbcindonesia.com/market/20261202151902-17-790529/portofolio-investasi-danantara--dim--era-pandu-sjahrir-86-di-luar-ri)

[^3]: BPI Danantara, *Laporan Tahunan 2025*, dirilis 25 November 2026. PDF publik: [d19ypesdspgr78.cloudfront.net/1020/Laporan-Tahunan-2025-Danantara-Indonesia.pdf](https://d19ypesdspgr78.cloudfront.net/1020/Laporan-Tahunan-2025-Danantara-Indonesia.pdf)

[^4]: Kontan, "Menguji Transparansi Laporan Tahunan Danantara," 4 Desember 2026 (Setyo Wijayanto, Pengamat Pasar Modal). [insight.kontan.co.id](https://insight.kontan.co.id/news/menguji-transparansi-laporan-tahunan-danantara)

[^5]: BPK, *LHP SPI dan Kepatuhan LKPP Tahun 2025*, hal. 128–132. URL resmi: [bpk.go.id/assets/files/lkpp/2025/lkpp_2025_1784077397.pdf](https://www.bpk.go.id/assets/files/lkpp/2025/lkpp_2025_1784077397.pdf)

[^6]: Fitch Ratings, "Fitch Affirms Danantara Investment Management at 'BBB'; Outlook Negative," 20 September 2026. [fitchratings.com](https://www.fitchratings.com/research/international-public-finance/fitch-affirms-danantara-investment-management-at-bbb-outlook-negative-20-09-2026)

[^7]: East Asia Forum, "Indonesia's sovereign wealth fund faces an impossible trinity," 27 Agustus 2026. [eastasiaforum.org](https://eastasiaforum.org/2026/08/27/indonesias-sovereign-wealth-fund-faces-an-impossible-trinity/)

[^8]: Setyo Wijayanto (Pengamat Pasar Modal), dikutip dalam Kontan 4 Des 2026 — Santiago Principles framework untuk SWF transparency assessment.
