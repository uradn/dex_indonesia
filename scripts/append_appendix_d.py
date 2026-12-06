"""
Append Appendix D (slide 22) to existing PPTX — does NOT regenerate other slides.
Preserves all manual edits made directly to the .pptx file.

Usage: python3 scripts/append_appendix_d.py
"""
import io, os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN

# ── Palette (same as build_dexter_ppt.py) ────────────────────────────────────
C_BG   = RGBColor(0x0D, 0x1B, 0x2A)
C_RED  = RGBColor(0xE8, 0x3A, 0x3A)
C_GOLD = RGBColor(0xF5, 0xC5, 0x18)
C_GRN  = RGBColor(0x2E, 0xCC, 0x71)
C_ORG  = RGBColor(0xF3, 0x9C, 0x12)
C_WHT  = RGBColor(0xFF, 0xFF, 0xFF)
C_GRY  = RGBColor(0xCC, 0xCC, 0xCC)
C_PNL  = RGBColor(0x17, 0x2B, 0x40)
BG_HEX = "#0D1B2A"

def new_slide(prs):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    for ph in list(s.placeholders):
        ph._element.getparent().remove(ph._element)
    bg = s.background; bg.fill.solid(); bg.fill.fore_color.rgb = C_BG
    return s

def box(s, l, t, w, h, fill, border=None, border_pt=0.5):
    sh = s.shapes.add_shape(1, Inches(l), Inches(t), Inches(w), Inches(h))
    sh.fill.solid(); sh.fill.fore_color.rgb = fill
    if border: sh.line.color.rgb = border; sh.line.width = Pt(border_pt)
    else: sh.line.fill.background()
    return sh

def txt(s, text, l, t, w, h, sz=11, bold=False, color=C_WHT,
        align=PP_ALIGN.LEFT, wrap=True):
    tb = s.shapes.add_textbox(Inches(l), Inches(t), Inches(w), Inches(h))
    tf = tb.text_frame; tf.word_wrap = wrap
    p = tf.paragraphs[0]; p.alignment = align
    r = p.add_run(); r.text = text
    r.font.size = Pt(sz); r.font.bold = bold; r.font.color.rgb = color
    return tb

def hdr(s, title, sub=""):
    box(s, 0, 0, 13.33, 0.85, C_RED)
    txt(s, "DEXTER INTEL", 0.25, 0.03, 2.5, 0.28, sz=9, bold=True)
    if sub:
        txt(s, sub, 2.9, 0.03, 10.18, 0.28, sz=8.5, color=C_GOLD, align=PP_ALIGN.RIGHT)
    txt(s, title, 0.25, 0.40, 12.8, 0.42, sz=19, bold=True)

def ftr(s, text="4 Desember 2026 | Sadasa Research"):
    txt(s, text, 0.25, 7.15, 9, 0.28, sz=8, color=C_GRY)

def num(s, n, total):
    txt(s, f"{n}/{total}", 12.6, 7.15, 0.65, 0.28, sz=8, color=C_GRY, align=PP_ALIGN.RIGHT)

def notes(s, text):
    from lxml import etree
    ns = s.notes_slide
    # notes_text_frame may be None if layout lacks notes placeholder — write via XML
    if ns.notes_text_frame is not None:
        ns.notes_text_frame.text = text
    else:
        # Find or create txBody in notes placeholder (sp with idx=1)
        nsmap = {'p': 'http://schemas.openxmlformats.org/presentationml/2006/main',
                 'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'}
        spTree = ns.element.find('.//{http://schemas.openxmlformats.org/presentationml/2006/main}cSld'
                                  '/{http://schemas.openxmlformats.org/drawingml/2006/main}spTree')
        if spTree is None:
            return  # graceful skip
        # Build a minimal text paragraph element
        A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
        P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
        sp = etree.SubElement(spTree, f'{{{P}}}sp')
        nvSpPr = etree.SubElement(sp, f'{{{P}}}nvSpPr')
        cNvPr = etree.SubElement(nvSpPr, f'{{{P}}}cNvPr', id='2', name='Notes Placeholder 1')
        cNvSpPr = etree.SubElement(nvSpPr, f'{{{P}}}cNvSpPr')
        ph = etree.SubElement(cNvSpPr, f'{{{P}}}ph', type='body', idx='1')
        nvPr = etree.SubElement(nvSpPr, f'{{{P}}}nvPr')
        spPr = etree.SubElement(sp, f'{{{P}}}spPr')
        txBody = etree.SubElement(sp, f'{{{P}}}txBody')
        bodyPr = etree.SubElement(txBody, f'{{{A}}}bodyPr')
        para = etree.SubElement(txBody, f'{{{A}}}p')
        run = etree.SubElement(para, f'{{{A}}}r')
        t = etree.SubElement(run, f'{{{A}}}t')
        t.text = text

def fig2buf(fig):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=150, bbox_inches="tight",
                facecolor=fig.get_facecolor())
    buf.seek(0); return buf

# ── Appendix D chart: 2×2 grid, 4 frameworks ─────────────────────────────────
def chart_appendix_d():
    fig, axes = plt.subplots(2, 2, figsize=(12.5, 4.8), facecolor=BG_HEX)
    fig.set_facecolor(BG_HEX)

    fws = [
        {
            "name": "KLR EWS\n(Kaminsky-Reinhart-Lizondo 1998)",
            "color": "#E83A3A",
            "rule": "21-indicator dual crisis signal matrix — threshold-based, dikalibrasi untuk EM",
            "how": (
                "12 sinyal currency (kurs, cadangan, ekspor, M2/reserves, real interest rate...) +\n"
                "9 sinyal banking (NPL, kredit swasta, deposit gap, spread suku bunga...).\n"
                "Tiap indikator: lampu merah jika melampaui threshold historis krisis EM.\n"
                "Di Dexter: M13 ULN + M8 Banking pakai sub-sinyal KLR. Skill `klr-ews` jalankan matrix penuh."
            ),
            "signal": (
                "LOW (0–3 sinyal) · MODERATE (4–7) · HIGH (8–12) · CRITICAL (13+)\n"
                "Analogi: detektor asap 21 sensor — kalau >12 berbunyi = keluar gedung"
            ),
        },
        {
            "name": "IMF FSAP\nSovereign-Bank Nexus",
            "color": "#F39C12",
            "rule": "SBN yield shock → implied bank CAR erosion → doom loop signal",
            "how": (
                "Formula: (SBN_10y − 6.5% baseline) × 6yr duration × 20% SBN/assets\n"
                "= implied CAR erosion per 100bps yield shock.\n"
                "+100bps SBN yield → bank kehilangan 1.2pp Capital Adequacy Ratio.\n"
                "Di Dexter: M8 Banking gunakan formula ini langsung sebagai sub-komponen scoring."
            ),
            "signal": (
                "Doom loop signal: CAR erosion >1.5pp (Des 2026: ~1.4pp — mendekati threshold)\n"
                "Analogi: bunga obligasi naik 1% → modal bank menyusut 1.2% → bank jual SBN → bunga naik lagi"
            ),
        },
        {
            "name": "BI Interest Rate Corridor\n(IndONIA vs DFR/LF)",
            "color": "#2ECC71",
            "rule": "IndONIA harus stay dalam corridor DFR (−100bps) sampai LF Rate (+75bps)",
            "how": (
                "DFR = Deposit Facility Rate = BI Rate − 100bps (saat ini 5.00%)\n"
                "LF = Lending Facility Rate = BI Rate + 75bps (saat ini 6.75%)\n"
                "IndONIA = overnight rate aktual antar bank. Harus stay di dalam 5.00–6.75%.\n"
                "Kalau IndONIA keluar corridor → BI terpaksa inject/absorb likuiditas = sinyal stres."
            ),
            "signal": (
                "Spread >30bps = YELLOW · >50bps = ORANGE · >75bps = RED\n"
                "Analogi: suhu badan normal 36–37°C. Keluar koridor = BI harus 'obati' sistem"
            ),
        },
        {
            "name": "Rivera-Batiz & Rivera-Batiz (R&R)\nInternational Finance Framework",
            "color": "#9C27B0",
            "rule": "9 framework teori makro terbuka diimplementasi sebagai kode aktif",
            "how": (
                "PPP (fair value IDR) → M6 Narrative  |  UIP carry → M7 ASEAN RV\n"
                "r−g debt dynamics → M13 ULN  |  Sudden Stop (Calvo) → M5 Foreign Flow\n"
                "Mundell-Fleming → stress simulator  |  Dornbusch overshoot → M3 FX\n"
                "1st-gen crisis (Krugman shadow rate) + 2nd-gen (Morris-Shin) → M3 FX Defense\n"
                "Bukan heuristic — setiap sinyal punya derivasi teori eksplisit dari buku teks."
            ),
            "signal": (
                "r−g = SBN 7.786% − GDP 5.29% = +2.49pp ADVERSE (Des 2026, M13)\n"
                "UIP carry = −3.79pp UNATTRACTIVE (M7) · Shadow rate IDR: 19,623 (M3)"
            ),
        },
    ]

    for ax, fw in zip(axes.flat, fws):
        col = fw["color"]
        ax.set_facecolor(col + "12")
        for sp in ax.spines.values():
            sp.set_color(col); sp.set_linewidth(1.5)
        ax.tick_params(left=False, bottom=False, labelleft=False, labelbottom=False)

        ax.text(0.03, 0.97, fw["name"], transform=ax.transAxes,
                fontsize=9.5, fontweight="bold", color=col,
                va="top", ha="left", linespacing=1.2)
        ax.text(0.03, 0.75, fw["rule"], transform=ax.transAxes,
                fontsize=8, color="#F5C518", va="top", ha="left", style="italic")
        ax.text(0.03, 0.59, fw["how"], transform=ax.transAxes,
                fontsize=7.0, color="white", va="top", ha="left", linespacing=1.35)
        ax.text(0.03, 0.08, fw["signal"], transform=ax.transAxes,
                fontsize=6.5, color=col, va="bottom", ha="left",
                fontweight="bold", clip_on=False,
                bbox=dict(facecolor=col + "20", edgecolor=col,
                          boxstyle="round,pad=0.3", lw=0.8))

    fig.suptitle(
        "Appendix D — Additional Research Frameworks: KLR · FSAP · BI Corridor · R&R",
        color="white", fontsize=11, fontweight="bold", y=1.01
    )
    fig.tight_layout(pad=0.5)
    return fig

# ── Main: append to existing PPTX ────────────────────────────────────────────
PPTX_PATH = "docs/Dexter_Intel_Brief_Dec2026.pptx"

prs = Presentation(PPTX_PATH)
existing = len(prs.slides)
print(f"Existing slides: {existing}")

TOTAL = existing + 1   # 22
SLIDE_NUM = TOTAL

s = new_slide(prs)
hdr(s, "Appendix D: Additional Research Frameworks",
    "KLR EWS · IMF FSAP · BI Corridor · Rivera-Batiz R&R")
ftr(s); num(s, SLIDE_NUM, TOTAL)

fig_d = chart_appendix_d(); buf_d = fig2buf(fig_d); plt.close(fig_d)
s.shapes.add_picture(buf_d, Inches(0.1), Inches(0.92), Inches(13.1), Inches(5.3))

txt(s, "Semua 4 framework di atas aktif di engine Dexter — bukan referensi akademis, tapi kode yang berjalan tiap pagi.",
    0.3, 6.32, 12.7, 0.3, sz=8, color=C_GRY)

notes(s, """APPENDIX D — 4 ADDITIONAL RESEARCH FRAMEWORKS

KLR EWS (Kaminsky-Reinhart-Lizondo 1998):
  Paper seminal untuk Early Warning System krisis EM. 21 sinyal binary threshold-based.
  12 currency signals: kurs, M2/reserves, real interest rate, ekspor, current account, dsb.
  9 banking signals: kredit swasta, NPL, deposit gap, bank lending spread, dsb.
  Di Dexter: sub-sinyal KLR aktif di M8 Banking dan M13 ULN.
  Skill `klr-ews` jalankan matrix penuh 21 sinyal dengan output LOW/MODERATE/HIGH/CRITICAL.

IMF FSAP Sovereign-Bank Nexus:
  FSAP = Financial Sector Assessment Program (IMF) — kerangka stress test perbankan standar.
  Formula doom loop: (SBN_10y - 6.5%) × 6yr duration × 20% SBN/assets = CAR erosion.
  Des 2026: SBN 7.786% → delta +1.286pp → erosion ~0.26 × 1.286 = 1.4pp (mendekati threshold 1.5pp).
  Aktif di M8 Banking scoring sebagai sub-komponen implied bank stress.

BI Interest Rate Corridor:
  Koridor standar operasional moneter BI: DFR (floor) dan LF Rate (ceiling).
  IndONIA = Overnight Index Average berbasis transaksi aktual, bukan kebijakan.
  Jika IndONIA keluar koridor: pasar uang overnight kelebihan/kekurangan likuiditas → BI inject/absorb.
  Aktif di M8 Banking. env pin: BI_INDONIA_COMPOUNDED_30D_PCT.

R&R (Rivera-Batiz) — 9 frameworks:
  PPP → M6 (Narrative Divergence: USDIDR vs fair value)
  UIP → M7 (ASEAN RV: carry attractiveness, leads M5 flow 2-3 minggu)
  Mundell-Fleming → Stress Simulator (MBG fiscal shock propagation)
  Dornbusch Overshooting → M3 FX (IDR overshoot >15% → auto-note)
  Trilemma sterilization cost → M10 (quasi-fiscal drag SRBI)
  r-g Debt Dynamics → M13 (debt/GDP expansion mechanical jika r-g positif tanpa primary surplus)
  1st-gen Krugman → M3 (shadow rate + months-to-attack)
  2nd-gen Self-fulfilling → M3 (Morris-Shin Confidence Gate DC vs AC)
  Sudden Stop (Calvo) → M5 (SSVI index: SBN cliff + UIP carry + EIDO trend + GG ratio)
""")

prs.save(PPTX_PATH)
print(f"Saved: {PPTX_PATH}")
print(f"Total slides: {len(prs.slides)} | Size: {os.path.getsize(PPTX_PATH)/1024:.0f} KB")
