"""
Build Dexter Intel Brief PPT — Dec 2026
Slides: Cover · ExecSummary · Framework · Current State · FOMC · BI RDG · Q1 2027 ·
        Thesis15 · MSCI · Appendix Danantara · Appendix Scenarios
"""
import io, math, textwrap
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from matplotlib.patches import FancyArrowPatch
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor

# ── Colour palette ─────────────────────────────────────────────────────────
C_BG      = RGBColor(0x0D, 0x1B, 0x2A)   # dark navy
C_ACCENT  = RGBColor(0xE8, 0x3A, 0x3A)   # dexter red
C_GOLD    = RGBColor(0xF5, 0xC5, 0x18)   # amber warning
C_GREEN   = RGBColor(0x2E, 0xCC, 0x71)   # green
C_ORANGE  = RGBColor(0xF3, 0x9C, 0x12)   # orange
C_WHITE   = RGBColor(0xFF, 0xFF, 0xFF)
C_LGRAY   = RGBColor(0xCC, 0xCC, 0xCC)
C_PANEL   = RGBColor(0x17, 0x2B, 0x40)   # slightly lighter navy panel

W, H = Inches(13.33), Inches(7.5)        # 16:9 widescreen

# ── Helper: add slide with dark bg ─────────────────────────────────────────
def add_slide(prs, layout_idx=6):
    layout = prs.slide_layouts[layout_idx]
    slide  = prs.slides.add_slide(layout)
    # Remove any placeholder shapes
    for ph in list(slide.placeholders):
        sp = ph._element
        sp.getparent().remove(sp)
    # Dark background
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = C_BG
    return slide

def rgb_hex(r, g, b):
    return RGBColor(r, g, b)

def add_textbox(slide, text, l, t, w, h,
                font_size=18, bold=False, color=C_WHITE,
                align=PP_ALIGN.LEFT, wrap=True):
    txb = slide.shapes.add_textbox(Inches(l), Inches(t), Inches(w), Inches(h))
    tf  = txb.text_frame
    tf.word_wrap = wrap
    p   = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.size = Pt(font_size)
    run.font.bold = bold
    run.font.color.rgb = color
    return txb

def add_rect(slide, l, t, w, h, fill_color, line_color=None):
    shape = slide.shapes.add_shape(
        1,  # MSO_SHAPE_TYPE.RECTANGLE
        Inches(l), Inches(t), Inches(w), Inches(h)
    )
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill_color
    if line_color:
        shape.line.color.rgb = line_color
        shape.line.width = Pt(0.5)
    else:
        shape.line.fill.background()
    return shape

def fig_to_image(fig):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=150, bbox_inches="tight",
                facecolor=fig.get_facecolor())
    buf.seek(0)
    return buf

def add_slide_number(slide, num, total):
    add_textbox(slide, f"{num} / {total}", 12.5, 7.1, 0.8, 0.3,
                font_size=9, color=C_LGRAY, align=PP_ALIGN.RIGHT)

def add_header_bar(slide, title, subtitle=""):
    add_rect(slide, 0, 0, 13.33, 0.9, C_ACCENT)
    add_textbox(slide, "DEXTER INTEL", 0.2, 0.05, 2.5, 0.4,
                font_size=10, bold=True, color=C_WHITE)
    add_textbox(slide, title, 0.2, 0.42, 9, 0.5,
                font_size=22, bold=True, color=C_WHITE)
    if subtitle:
        add_textbox(slide, subtitle, 9.5, 0.55, 3.5, 0.35,
                    font_size=11, color=C_GOLD, align=PP_ALIGN.RIGHT)

def add_footer(slide, text="4 Desember 2026 | Sadasa Research"):
    add_textbox(slide, text, 0.2, 7.1, 9, 0.3, font_size=9, color=C_LGRAY)

# ── Chart helpers ───────────────────────────────────────────────────────────
BG_HEX = "#0D1B2A"
PANEL_HEX = "#172B40"

def mk_module_bar(scores):
    """Horizontal bar chart of 13 module scores."""
    labels = ["M1 BoP","M2 Sovereign","M3 FX Defense","M4 Commodity",
              "M5 Foreign Flow","M6 Narrative","M7 ASEAN RV","M8 Banking",
              "M9 Mkt Stress","M10 Fiscal","M11 Dom Pressure","M12 Polrisk","M13 ULN"]
    vals = [scores[k] for k in ["m1","m2","m3","m4","m5","m6","m7","m8","m9","m10","m11","m12","m13"]]
    colors = []
    for v in vals:
        if v >= 65: colors.append("#E83A3A")
        elif v >= 45: colors.append("#F39C12")
        elif v >= 25: colors.append("#F5C518")
        else: colors.append("#2ECC71")

    fig, ax = plt.subplots(figsize=(7, 4.5), facecolor=BG_HEX)
    ax.set_facecolor(BG_HEX)
    y = range(len(labels))
    bars = ax.barh(list(y), vals, color=colors, height=0.6, zorder=3)
    ax.set_yticks(list(y))
    ax.set_yticklabels(labels, fontsize=8, color="white")
    ax.set_xlim(0, 110)
    ax.set_xlabel("Score (0–100)", color="white", fontsize=8)
    ax.tick_params(colors="white", labelsize=7)
    ax.axvline(65, color="#E83A3A", ls="--", lw=0.8, alpha=0.6, label="RED threshold")
    ax.axvline(45, color="#F39C12", ls="--", lw=0.8, alpha=0.6, label="ORANGE threshold")
    for i, (bar, v) in enumerate(zip(bars, vals)):
        ax.text(v+1.5, i, str(v), va="center", fontsize=7.5, color="white", fontweight="bold")
    ax.invert_yaxis()
    ax.spines['bottom'].set_color('#444')
    ax.spines['top'].set_visible(False)
    ax.spines['right'].set_visible(False)
    ax.spines['left'].set_color('#444')
    ax.set_title("Module Scores — Dec 3 2026", color="white", fontsize=10, pad=8)
    ax.legend(fontsize=7, facecolor=PANEL_HEX, labelcolor="white", loc="lower right")
    fig.tight_layout(pad=0.5)
    return fig

def mk_scd_gauge(scd_pct):
    """Half-pie SCD gauge."""
    fig, ax = plt.subplots(figsize=(4, 2.3), facecolor=BG_HEX,
                           subplot_kw=dict(aspect="equal"))
    ax.set_facecolor(BG_HEX)
    zones = [25, 20, 20, 20, 15]  # GREEN/YELLOW/ORANGE/RED/DARKRED
    zone_colors = ["#2ECC71","#F5C518","#F39C12","#E83A3A","#8B0000"]
    start = 180
    for z, c in zip(zones, zone_colors):
        ax.add_patch(mpatches.Wedge((0,0), 1, start, start-z*1.8,
                                     facecolor=c, edgecolor=BG_HEX, lw=1.5))
        start -= z * 1.8

    # Needle
    angle_deg = 180 - scd_pct * 1.8
    angle_rad = math.radians(angle_deg)
    ax.annotate("", xy=(0.75*math.cos(angle_rad), 0.75*math.sin(angle_rad)),
                xytext=(0,0),
                arrowprops=dict(arrowstyle="-|>", color="white", lw=2))
    ax.set_xlim(-1.1,1.1); ax.set_ylim(-0.15,1.1)
    ax.axis("off")
    ax.text(0, -0.1, f"{scd_pct}%", ha="center", va="bottom",
            fontsize=20, fontweight="bold", color="#E83A3A")
    ax.text(0, 0.55, "SCD", ha="center", va="bottom",
            fontsize=10, color="white", alpha=0.7)
    fig.tight_layout(pad=0)
    return fig

def mk_fomc_dots():
    """FOMC dot plot + expected path."""
    fig, ax = plt.subplots(figsize=(7.5, 3.8), facecolor=BG_HEX)
    ax.set_facecolor(PANEL_HEX)

    # Fed funds path: actual + expected
    quarters = ["Mar\n'26","Jun\n'26","Sep\n'26","Nov\n'26","Dec\n'26*",
                "Jan\n'27","Mar\n'27","Jun\n'27","Sep\n'27","Dec\n'27"]
    rates = [3.75, 3.75, 3.75, 3.75, 4.00, 4.25, 4.50, 4.75, 4.75, 4.75]
    actual_end = 5  # first 5 are actual

    ax.step(range(actual_end), rates[:actual_end], where="post",
            color="#2ECC71", lw=2.5, label="Actual", zorder=5)
    ax.step(range(actual_end-1, len(quarters)), rates[actual_end-1:], where="post",
            color="#F5C518", lw=2.5, ls="--", label="Expected (Mirae base)", zorder=5)
    ax.scatter(range(len(quarters)), rates, color="white", s=40, zorder=6)

    # Dot plot range shading for 2027
    ax.fill_between([5,9], [4.0, 4.0], [5.0, 5.0], alpha=0.15, color="#F5C518",
                    label="Dot plot range 2027")

    ax.set_xticks(range(len(quarters)))
    ax.set_xticklabels(quarters, fontsize=8, color="white")
    ax.set_ylim(3.0, 5.5)
    ax.set_yticks([3.0, 3.5, 4.0, 4.5, 5.0, 5.5])
    ax.set_yticklabels([f"{x:.1f}%" for x in [3.0,3.5,4.0,4.5,5.0,5.5]], color="white", fontsize=8)
    ax.axvline(actual_end-0.5, color="#E83A3A", ls=":", lw=1, alpha=0.8)
    ax.text(actual_end-0.4, 5.3, "FOMC Dec 9", color="#E83A3A", fontsize=7.5)
    ax.set_title("Fed Funds Rate Path — Actual vs Expected 2027", color="white", fontsize=10, pad=6)
    ax.legend(fontsize=8, facecolor=BG_HEX, labelcolor="white", loc="lower right")
    ax.spines['bottom'].set_color('#555')
    ax.spines['left'].set_color('#555')
    ax.spines['top'].set_visible(False)
    ax.spines['right'].set_visible(False)
    ax.tick_params(colors="white")
    ax.grid(axis="y", alpha=0.2, color="#888")
    fig.tight_layout(pad=0.5)
    return fig

def mk_bi_rate():
    """BI Rate history 2026 + Q1 2027 projection."""
    months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec",
              "Jan\n'27","Feb\n'27","Mar\n'27"]
    rates  = [4.75, 4.75, 4.75, 4.75, 5.25, 5.50, 5.50, 5.50, 5.75, 5.75, 6.00, 6.00,
              6.00, 6.25, 6.25]
    actual_n = 12  # through Dec 2026

    fig, ax = plt.subplots(figsize=(7.5, 3.8), facecolor=BG_HEX)
    ax.set_facecolor(PANEL_HEX)
    ax.step(range(actual_n), rates[:actual_n], where="post",
            color="#2ECC71", lw=2.5, label="Actual 2026 (BI official)", zorder=5)
    ax.step(range(actual_n-1, len(months)), rates[actual_n-1:], where="post",
            color="#F5C518", lw=2.5, ls="--", label="Projected Q1 2027 (Mirae base)", zorder=5)
    ax.scatter(range(len(months)), rates, color="white", s=35, zorder=6)

    # IDR secondary axis (approximate)
    ax2 = ax.twinx()
    idr = [15800,15900,16100,16200,16600,17200,17400,18032,17642,17800,18200,18410,
           18500,18800,19000]
    ax2.plot(range(len(idr)), idr, color="#E83A3A", lw=1.5, ls="-.", alpha=0.8,
             label="USD/IDR (approx)", zorder=3)
    ax2.set_ylim(14000, 22000)
    ax2.set_ylabel("USD/IDR", color="#E83A3A", fontsize=8)
    ax2.tick_params(colors="#E83A3A", labelsize=8)
    ax2.spines['right'].set_color('#E83A3A')

    ax.set_xticks(range(len(months)))
    ax.set_xticklabels(months, fontsize=8, color="white")
    ax.set_ylim(4.0, 7.5)
    ax.set_yticks([4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0])
    ax.set_yticklabels([f"{x:.2f}%" for x in [4.0,4.5,5.0,5.5,6.0,6.5,7.0]], color="white", fontsize=8)
    ax.axvline(actual_n-0.5, color="#F5C518", ls=":", lw=1, alpha=0.8)
    ax.text(actual_n-0.3, 7.2, "Q1 2027 →", color="#F5C518", fontsize=7.5)
    ax.set_title("BI Rate 2026 + Q1 2027 Projection vs IDR", color="white", fontsize=10, pad=6)
    lines1, labels1 = ax.get_legend_handles_labels()
    lines2, labels2 = ax2.get_legend_handles_labels()
    ax.legend(lines1+lines2, labels1+labels2, fontsize=7.5, facecolor=BG_HEX,
              labelcolor="white", loc="upper left")
    ax.spines['bottom'].set_color('#555')
    ax.spines['left'].set_color('#555')
    ax.spines['top'].set_visible(False)
    ax.tick_params(colors="white")
    ax.grid(axis="y", alpha=0.2, color="#888")
    fig.tight_layout(pad=0.5)
    return fig

def mk_q1_scenario():
    """Q1 2027 scenario bubble chart."""
    fig, ax = plt.subplots(figsize=(7.5, 3.5), facecolor=BG_HEX)
    ax.set_facecolor(PANEL_HEX)

    scenarios = {
        "Relief\n(Unlikely\n~15%)":   (8.00, 18600, 60),
        "Base\n(~55%)":               (8.75, 19500, 110),
        "Squeeze\n(~30%)":            (9.70, 20500, 90),
    }
    colors = ["#2ECC71", "#F5C518", "#E83A3A"]
    for (name, (sbn, idr, sz)), col in zip(scenarios.items(), colors):
        ax.scatter(idr, sbn, s=sz*12, color=col, alpha=0.85, zorder=5)
        ax.annotate(name, (idr, sbn), textcoords="offset points",
                    xytext=(10, -5), fontsize=8.5, color=col,
                    fontweight="bold")

    ax.set_xlabel("USD/IDR (end-2027)", color="white", fontsize=9)
    ax.set_ylabel("SBN 10Y Yield %", color="white", fontsize=9)
    ax.set_xlim(17000, 22000)
    ax.set_ylim(7.5, 10.5)
    ax.tick_params(colors="white", labelsize=8)
    ax.spines['bottom'].set_color('#555')
    ax.spines['left'].set_color('#555')
    ax.spines['top'].set_visible(False)
    ax.spines['right'].set_visible(False)
    ax.set_title("Q1–Q4 2027 Scenarios: SBN Yield vs IDR", color="white", fontsize=10, pad=6)
    ax.grid(alpha=0.2, color="#888")

    # Current Dec 3 marker
    ax.scatter(18410, 7.786, s=120, color="white", marker="*", zorder=6)
    ax.text(18500, 7.65, "Dec 3\n2026", color="white", fontsize=7.5)
    fig.tight_layout(pad=0.5)
    return fig

def mk_danantara_waterfall():
    """Danantara dividend flow waterfall."""
    fig, ax = plt.subplots(figsize=(7.5, 3.5), facecolor=BG_HEX)
    ax.set_facecolor(PANEL_HEX)

    labels = ["BUMN\n→ DAM", "DAM\n→ BPI", "BPI\n→ DIM\n(modal)", "BPI\nnet", "→ APBN"]
    vals   = [131.4, 79.99, -70, 9.99, 0]
    colors = ["#2ECC71","#2ECC71","#E83A3A","#F5C518","#888888"]
    bottoms = [0, 0, 79.99, 0, 0]

    for i, (l, v, c, b) in enumerate(zip(labels, vals, colors, bottoms)):
        ax.bar(i, abs(v), bottom=b if v > 0 else b+v, color=c, width=0.6, zorder=4)
        ax.text(i, (b + abs(v)/2) if v > 0 else (b + v/2),
                f"Rp{abs(v):.1f}T", ha="center", va="center",
                fontsize=9, color="white", fontweight="bold")

    ax.set_xticks(range(len(labels)))
    ax.set_xticklabels(labels, fontsize=9, color="white")
    ax.set_ylabel("IDR Triliun", color="white", fontsize=8)
    ax.set_ylim(0, 160)
    ax.tick_params(colors="white", labelsize=8)
    ax.spines['bottom'].set_color('#555')
    ax.spines['left'].set_color('#555')
    ax.spines['top'].set_visible(False)
    ax.spines['right'].set_visible(False)
    ax.set_title("Alur Dividen Danantara 2025 — Rp0 ke APBN", color="white", fontsize=10, pad=6)
    ax.axhline(0, color="#555", lw=0.8)
    ax.grid(axis="y", alpha=0.2, color="#888")
    ax.text(4, 10, "Rp0", ha="center", fontsize=14, color="#E83A3A", fontweight="bold")
    fig.tight_layout(pad=0.5)
    return fig

def mk_dim_portfolio_pie():
    """DIM portfolio offshore vs domestic pie."""
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(7.5, 3.3), facecolor=BG_HEX)
    for ax in [ax1, ax2]:
        ax.set_facecolor(BG_HEX)

    # Pie 1: Geographic
    geo_labels = ["USA\n39.6%","Indonesia\n13.3%","Japan\n7.6%","UK\n2.4%","China\n2.0%","Others\n35.1%"]
    geo_vals   = [39.6, 13.3, 7.6, 2.4, 2.0, 35.1]
    geo_colors = ["#1565C0","#E83A3A","#F39C12","#9C27B0","#F44336","#607D8B"]
    wedges, texts, autotexts = ax1.pie(geo_vals, labels=None, colors=geo_colors,
                                        autopct="%1.0f%%", startangle=90,
                                        pctdistance=0.75,
                                        wedgeprops=dict(width=0.6, edgecolor=BG_HEX, lw=1.5))
    for t in autotexts:
        t.set_fontsize(7.5)
        t.set_color("white")
    ax1.set_title("Geografis Portfolio DIM", color="white", fontsize=9, pad=8)
    ax1.legend(geo_labels, fontsize=6.5, facecolor=PANEL_HEX, labelcolor="white",
               loc="lower center", ncol=2, bbox_to_anchor=(0.5,-0.25))

    # Pie 2: Onshore vs offshore
    ax2.pie([13.3, 86.7], labels=["Indonesia\n13.3%","Offshore\n86.7%"],
            colors=["#E83A3A","#2d6a4f"],
            autopct="%1.0f%%", startangle=90,
            pctdistance=0.65,
            wedgeprops=dict(width=0.65, edgecolor=BG_HEX, lw=2))
    for t in ax2.texts:
        t.set_fontsize(9)
        t.set_color("white")
        t.set_fontweight("bold")
    ax2.set_title("Onshore vs Offshore", color="white", fontsize=9, pad=8)

    fig.suptitle("DIM Portfolio (Okt 2026, Rp60.6T publik)", color="white",
                 fontsize=10, y=1.0)
    fig.tight_layout(pad=0.3)
    return fig

def mk_thesis_trajectory():
    """Thesis #15 CDS trajectory."""
    fig, axes = plt.subplots(1, 3, figsize=(10, 3.2), facecolor=BG_HEX)
    for ax in axes:
        ax.set_facecolor(PANEL_HEX)

    # CDS
    t  = [0,  5, 10, 17, 30, 60, 90]
    cd = [91, 95, 98, 104, 130, 160, 192]
    axes[0].plot(t[:4], cd[:4], "o-", color="#2ECC71", lw=2.5, ms=6)
    axes[0].plot(t[3:], cd[3:], "o--", color="#F5C518", lw=2, ms=5, alpha=0.85)
    axes[0].axhline(192, color="#E83A3A", ls=":", lw=1.5, label="Target 192bps")
    axes[0].set_title("CDS 5Y (bps)", color="white", fontsize=9)
    axes[0].set_xlabel("Days from arm", color="white", fontsize=8)
    axes[0].legend(fontsize=7, facecolor=BG_HEX, labelcolor="white")

    # IDR
    ir = [17529, 17800, 18100, 18410, 18900, 19600, 20327]
    axes[1].plot(t[:4], ir[:4], "o-", color="#2ECC71", lw=2.5, ms=6)
    axes[1].plot(t[3:], ir[3:], "o--", color="#F5C518", lw=2, ms=5, alpha=0.85)
    axes[1].axhline(20327, color="#E83A3A", ls=":", lw=1.5, label="Target 20,327")
    axes[1].set_title("USD/IDR", color="white", fontsize=9)
    axes[1].set_xlabel("Days from arm", color="white", fontsize=8)
    axes[1].legend(fontsize=7, facecolor=BG_HEX, labelcolor="white")

    # SBN
    sb = [7.112, 7.300, 7.500, 7.786, 8.100, 8.600, 9.110]
    axes[2].plot(t[:4], sb[:4], "o-", color="#2ECC71", lw=2.5, ms=6)
    axes[2].plot(t[3:], sb[3:], "o--", color="#F5C518", lw=2, ms=5, alpha=0.85)
    axes[2].axhline(9.11, color="#E83A3A", ls=":", lw=1.5, label="Target 9.11%")
    axes[2].set_title("SBN 10Y (%)", color="white", fontsize=9)
    axes[2].set_xlabel("Days from arm", color="white", fontsize=8)
    axes[2].legend(fontsize=7, facecolor=BG_HEX, labelcolor="white")

    for ax in axes:
        ax.tick_params(colors="white", labelsize=7.5)
        ax.spines['bottom'].set_color('#555')
        ax.spines['left'].set_color('#555')
        ax.spines['top'].set_visible(False)
        ax.spines['right'].set_visible(False)
        ax.grid(alpha=0.2, color="#888")

    fig.suptitle("Thesis #15 — Trajectory (Day 17 TRIGGERED, T+90=Feb 14 2027)",
                 color="white", fontsize=10, y=1.02)
    fig.tight_layout(pad=0.3)
    return fig

# ════════════════════════════════════════════════════════════════════════════
#  BUILD PRESENTATION
# ════════════════════════════════════════════════════════════════════════════
prs = Presentation()
prs.slide_width  = Inches(13.33)
prs.slide_height = Inches(7.5)
TOTAL = 13

# ── SLIDE 1: Cover ───────────────────────────────────────────────────────────
s = add_slide(prs)
# Full-width red banner top
add_rect(s, 0, 0, 13.33, 1.4, C_ACCENT)
add_textbox(s, "DEXTER INTEL BRIEF", 0.5, 0.1, 10, 0.55,
            font_size=36, bold=True, color=C_WHITE, align=PP_ALIGN.LEFT)
add_textbox(s, "Indonesia Sovereign Stress Monitor | 4 Desember 2026",
            0.5, 0.75, 10, 0.5, font_size=16, color=C_WHITE)

add_textbox(s, "SILENT CRISIS DETECTOR", 0.5, 1.8, 7, 0.6,
            font_size=28, bold=True, color=C_GOLD)

bullets = [
    "▶  SCD  72% 🔴 RED  |  5 / 13 modules cross-confirmed",
    "▶  Thesis #15  Day 17  TRIGGERED  |  T+90 = 14 Feb 2027",
    "▶  FOMC Dec 9: +25bps → 4.00–4.25%  |  3 more hikes projected in 2027",
    "▶  BI Rate 6.00%  |  Destry: hold + stability bias for 2027",
    "▶  Danantara: DIM 86.7% offshore  |  BPK LKPP irregularity confirmed",
    "▶  MSCI Standalone consultation 25% complete  |  Decision Jun 30 2027",
    "▶  Q1 2027: Fitch review Mar, SRBI rolloff Apr–Jul, APBN execution stress",
]
for i, b in enumerate(bullets):
    col = C_WHITE if i not in (0,1) else C_GOLD if i == 0 else RGBColor(0xFF,0xAA,0xAA)
    add_textbox(s, b, 0.5, 2.6 + i*0.57, 10, 0.5, font_size=13, color=col)

# SCD gauge mini
fig_g = mk_scd_gauge(72)
img_g = fig_to_image(fig_g)
plt.close(fig_g)
s.shapes.add_picture(img_g, Inches(10.0), Inches(1.9), Inches(3.1), Inches(1.8))

add_textbox(s, "Sadasa Research  •  github.com/uradn/dex_indonesia",
            0.5, 7.1, 8, 0.3, font_size=9, color=C_LGRAY)
add_slide_number(s, 1, TOTAL)

# ── SLIDE 2: Executive Summary ───────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Executive Summary", "Dec 3 2026 Morning Check")
add_footer(s)
add_slide_number(s, 2, TOTAL)

# 4 KPI boxes
kpis = [
    ("SCD Score","72%","RED","M: 10·11·12·3·4 ≥ RED/ORANGE"),
    ("CDS 5Y","104 bps","↑ from 91 (Sep)","Target: 192bps | +88bps remaining"),
    ("USD/IDR","18,410","Record high","Target: 20,327 | +10.4%"),
    ("SBN 10Y","7.786%","↑ from 7.112 (Jan)","Target: 9.11% | +132bps"),
]
for i, (title, val, change, detail) in enumerate(kpis):
    x = 0.3 + i * 3.2
    add_rect(s, x, 1.0, 2.9, 2.2, C_PANEL, C_ACCENT)
    add_textbox(s, title, x+0.1, 1.05, 2.7, 0.35, font_size=10, color=C_LGRAY)
    add_textbox(s, val,   x+0.1, 1.45, 2.7, 0.55, font_size=22, bold=True, color=C_ACCENT)
    add_textbox(s, change,x+0.1, 1.95, 2.7, 0.3,  font_size=10, color=C_GOLD)
    add_textbox(s, detail,x+0.1, 2.3,  2.7, 0.75, font_size=8.5, color=C_LGRAY)

# Key events list
events = [
    "🔴 M3 FX → RED 77: ATTACK ZONE DC+31  |  IDR vol z=3.42 extreme",
    "🔴 M10 Fiscal 100  |  Subsidi run-rate 521% (target Rp500T, used 93%)",
    "🔴 M11 Dom Pressure 100  |  7 pangan spike + Nataru + B50 gap RED",
    "🔴 M12 Polrisk 91  |  PHK 90k YTD + demo + Pandu mundur DIM",
    "🟡 M5 Foreign Flow 37  |  IDX net sell Rp101T YTD — MSCI consultation 25%",
    "🟡 M6 Narrative 48  |  DIM 86.7% offshore + BPK LKPP irregularity baru",
    "⚫ FOMC Dec 9: +25bps → 4.00%  |  Dot plot: 3 more hikes in 2027 (→4.75%)",
    "⚫ BI Rate 6.00%  |  Destry: hold 2027, IDR target 17,800–18,200 (vs actual 18,410)",
]
for i, ev in enumerate(events):
    col = C_ACCENT if "🔴" in ev else (C_GOLD if "🟡" in ev else C_LGRAY)
    add_textbox(s, ev, 0.3, 3.4 + i*0.47, 12.5, 0.42, font_size=10, color=col)

# ── SLIDE 3: Framework ───────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Dexter Framework: 13-Module SCD Architecture")
add_footer(s)
add_slide_number(s, 3, TOTAL)

modules = [
    ("M1","BoP","Balance of Payments: current account, FDI, sudden stop"),
    ("M2","Sovereign Risk","CDS 5Y, SBN-UST spread, rating outlooks"),
    ("M3","FX Defense","Cadev, DNDF, SRBI bid-cover, Morris-Shin ATTACK ZONE"),
    ("M4","Commodity","Brent/ICP, coal/CPO/nickel, Hormuz traffic"),
    ("M5","Foreign Flow","MSCI classification, IDX net sell, EIDO ETF, Bryant phase"),
    ("M6","Narrative","APBN assumption divergence, DIM policy-action gap, BPS credibility"),
    ("M7","ASEAN RV","IDR vs MYR/THB/PHP — idiosyncratic premium"),
    ("M8","Banking","NPL, LDR, CAR, IndONIA, GWM, D-D depositor concentration"),
    ("M9","Market Stress","IHSG P/E, breadth, stop-loss cascade (5000/4800/4500)"),
    ("M10","Fiscal","APBN deficit pace, MBG, subsidi, Danantara dividend Rp0"),
    ("M11","Dom Pressure","10 pangan + BBM gap + B50 biodiesel mandate"),
    ("M12","Polrisk","Prabowo approval, PHK, demo, institutional exits"),
    ("M13","ULN","DSR, Greenspan-Guidotti, SULNI Tier-1 auto-fetch"),
]
weights = [0.07,0.10,0.16,0.08,0.09,0.07,0.04,0.09,0.08,0.09,0.07,0.09,0.07]

cols = [(0.2, 1.0), (4.5, 1.0), (8.8, 1.0)]
for i, (code, name, desc) in enumerate(modules):
    col_idx = i // 5
    row_idx = i % 5
    if col_idx >= len(cols):
        col_idx = 2; row_idx = i - 10
    cx, cy = cols[col_idx]
    y = cy + row_idx * 1.1
    add_rect(s, cx, y, 4.0, 0.95, C_PANEL, C_LGRAY)
    add_textbox(s, f"{code}: {name}", cx+0.1, y+0.05, 3.8, 0.35,
                font_size=11, bold=True, color=C_GOLD)
    add_textbox(s, desc, cx+0.1, y+0.42, 3.8, 0.45, font_size=7.5, color=C_LGRAY)
    w = weights[i]
    add_textbox(s, f"wt {w:.0%}", cx+3.3, y+0.05, 0.7, 0.3, font_size=8,
                color=C_ACCENT, align=PP_ALIGN.RIGHT)

# ── SLIDE 4: Current State ───────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Current State — Dec 3 2026", "SCD 72% RED | 5/13 modules cross-confirmed")
add_footer(s)
add_slide_number(s, 4, TOTAL)

scores = dict(m1=25,m2=36,m3=77,m4=73,m5=37,m6=48,m7=17,m8=45,m9=10,m10=100,m11=100,m12=91,m13=5)
fig_m = mk_module_bar(scores)
img_m = fig_to_image(fig_m)
plt.close(fig_m)
s.shapes.add_picture(img_m, Inches(0.2), Inches(1.0), Inches(7.0), Inches(5.5))

fig_g2 = mk_scd_gauge(72)
img_g2 = fig_to_image(fig_g2)
plt.close(fig_g2)
s.shapes.add_picture(img_g2, Inches(7.5), Inches(1.0), Inches(2.8), Inches(1.6))

# Key numbers
kv = [
    ("IHSG","5,413","A/D 1.00"),
    ("Brent","$91.8/bbl","Hormuz 8%"),
    ("Reserves","$146.8B","eff $138.8B"),
    ("Inflation","3.23% Oct","VF 5.81%"),
]
for i, (k, v, sub) in enumerate(kv):
    x = 7.5 + (i%2)*2.7
    y = 2.8 + (i//2)*1.5
    add_rect(s, x, y, 2.5, 1.3, C_PANEL, C_LGRAY)
    add_textbox(s, k, x+0.1, y+0.07, 2.3, 0.3, font_size=9, color=C_LGRAY)
    add_textbox(s, v, x+0.1, y+0.4, 2.3, 0.4, font_size=16, bold=True, color=C_WHITE)
    add_textbox(s, sub, x+0.1, y+0.9, 2.3, 0.3, font_size=8, color=C_GOLD)

# ── SLIDE 5: FOMC ────────────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "FOMC Analysis — December 9, 2026 Meeting", "Fed Chair: Kevin Warsh | PCE 3.4% | Jobs +165k")
add_footer(s)
add_slide_number(s, 5, TOTAL)

fig_f = mk_fomc_dots()
img_f = fig_to_image(fig_f)
plt.close(fig_f)
s.shapes.add_picture(img_f, Inches(0.2), Inches(1.05), Inches(7.5), Inches(3.9))

fomc_pts = [
    ("KEPUTUSAN DEC 9", "+25bps → 4.00–4.25%", C_ACCENT),
    ("Sep Dot Plot Median","4.1% end-2026, 4.1% end-2027", C_GOLD),
    ("Dec Dot Plot Expected","Median 2027 naik ke 4.25–4.75%", C_GOLD),
    ("Mirae Base Case 2027","3 hikes lagi: Jan+Mar+Apr → 4.75% peak", C_WHITE),
    ("Tail Risk","Waller: 50bps Dec → sinyal lebih hawkish", C_LGRAY),
    ("Impact ke IDN","Higher-for-longer Fed = IDR pressure + BI tertahan", C_ACCENT),
    ("BI-Fed Spread","6.00% − 4.25% = 175bps (narrowing dari 200bps)", C_WHITE),
    ("SRBI Rolloff Risk","Foreign SRBI mature Apr–Jul 2027 → USD outflow", C_GOLD),
]
add_rect(s, 7.9, 1.0, 5.2, 0.4, C_ACCENT)
add_textbox(s, "FOMC KEY POINTS", 8.0, 1.05, 5.0, 0.3, font_size=11, bold=True)
for i, (k, v, col) in enumerate(fomc_pts):
    y = 1.5 + i * 0.65
    add_textbox(s, f"• {k}:", 8.0, y, 2.5, 0.55, font_size=9, bold=True, color=C_LGRAY)
    add_textbox(s, v, 10.0, y, 3.0, 0.55, font_size=9, color=col)

# ── SLIDE 6: BI RDG ─────────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Bank Indonesia RDG — 2026 Cycle & Q1 2027 Outlook",
               "Gov. Destry Damayanti | +125bps cumulative 2026 | BI Rate 6.00%")
add_footer(s)
add_slide_number(s, 6, TOTAL)

fig_b = mk_bi_rate()
img_b = fig_to_image(fig_b)
plt.close(fig_b)
s.shapes.add_picture(img_b, Inches(0.2), Inches(1.05), Inches(7.5), Inches(3.9))

bi_pts = [
    ("Hike terakhir","Nov 17-18: +25bps → 6.00%", C_ACCENT),
    ("Total 2026","+125bps (May 25bps off-cycle + Jun 25bps + Nov 25bps +2×lain)", C_GOLD),
    ("Alasan hike","Stabilisasi IDR + pre-emptive inflasi 2026-27", C_WHITE),
    ("RATBI 2027 asumsi","BI Rate 6.00%, IDR 17,800–18,200", C_GOLD),
    ("Realita Dec 3","IDR 18,410 — SUDAH DI ATAS ASUMSI 2027", C_ACCENT),
    ("Q1 2027 — RDG jadwal","Jan, Feb, Mar (biasanya minggu ke-3)", C_LGRAY),
    ("Proyeksi Mirae","BI naik ke 6.50% jika IDR >19,000 / Fed ke 4.75%", C_WHITE),
    ("Destry forward guidance","Data dependent; stability first; IDR = anchor", C_LGRAY),
    ("CCR (Cross Currency Repo)","Berlaku paling lambat Maret 2027 — likuiditas bank", C_GOLD),
]
add_rect(s, 7.9, 1.0, 5.2, 0.4, C_ACCENT)
add_textbox(s, "BI RDG KEY POINTS", 8.0, 1.05, 5.0, 0.3, font_size=11, bold=True)
for i, (k, v, col) in enumerate(bi_pts):
    y = 1.5 + i * 0.60
    add_textbox(s, f"• {k}:", 8.0, y, 2.6, 0.5, font_size=8.5, bold=True, color=C_LGRAY)
    add_textbox(s, v, 10.0, y, 3.1, 0.5, font_size=8.5, color=col)

# ── SLIDE 7: Q1 2027 Outlook ─────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Q1 2027 Outlook — 3 Scenarios", "Mirae Asset + Kuartal Capital + BNP Paribas")
add_footer(s)
add_slide_number(s, 7, TOTAL)

fig_q = mk_q1_scenario()
img_q = fig_to_image(fig_q)
plt.close(fig_q)
s.shapes.add_picture(img_q, Inches(0.2), Inches(1.05), Inches(7.3), Inches(3.6))

# Timeline Q1 events
add_rect(s, 7.6, 1.0, 5.5, 0.35, C_PANEL, C_GOLD)
add_textbox(s, "Q1 2027 KEY EVENTS CALENDAR", 7.7, 1.05, 5.3, 0.25,
            font_size=10, bold=True, color=C_GOLD)
timeline = [
    ("Jan","FOMC Jan 2027 → +25bps ke 4.25% (Mirae base)","RDG BI Jan (data-dep)"),
    ("Feb","Thesis #15 T+90 milestone → check CDS/IDR/SBN actuals","Prabowo approval survey"),
    ("Mar","Fitch annual review → 1-notch downgrade (Mirae: likely)","FOMC Mar → +25bps ke 4.50%"),
    ("Mar","RDG BI Mar — Destry assess IDR + hike decision","APBN Q1 realisasi rilis"),
    ("Apr","SRBI foreign rolloff MULAI (Apr–Jul Rp~154.5T)","MSCI consultation closes Apr 30"),
]
for i, (m, e1, e2) in enumerate(timeline):
    y = 1.45 + i * 1.08
    add_rect(s, 7.6, y, 0.55, 0.9, C_ACCENT)
    add_textbox(s, m, 7.65, y+0.2, 0.45, 0.4, font_size=12, bold=True, align=PP_ALIGN.CENTER)
    add_textbox(s, f"◆ {e1}", 8.2, y+0.03, 4.8, 0.4, font_size=8, color=C_WHITE)
    add_textbox(s, f"◇ {e2}", 8.2, y+0.47, 4.8, 0.37, font_size=8, color=C_LGRAY)

# Scenario summary
add_rect(s, 0.2, 4.75, 7.3, 2.6, C_PANEL, C_LGRAY)
sc_data = [
    ("RELIEF (15%)","Fed stops 4.25%","BI holds 6.00%","IDR ~18,600","SBN 8.00%","Unlikely MSCI confirm","#2ECC71"),
    ("BASE (55%)",  "Fed → 4.75%",    "BI → 6.50%",    "IDR ~19,500","SBN 8.75%","Fitch −1 notch",      "#F5C518"),
    ("SQUEEZE (30%)","Fed → 5.00%+", "BI → 7.00%",    "IDR 20,500+","SBN 9.70%","2 agencies downgrade","#E83A3A"),
]
hdrs = ["Scenario","Fed","BI","IDR","SBN 10Y","Rating",""]
add_textbox(s, "  |  ".join(hdrs[:6]), 0.3, 4.82, 7.1, 0.3, font_size=8, bold=True, color=C_GOLD)
for i, row in enumerate(sc_data):
    *cells, col = row
    y = 5.2 + i * 0.7
    for j, cell in enumerate(cells):
        x = 0.3 + j * 1.15
        add_textbox(s, cell, x, y, 1.1, 0.6, font_size=8,
                    color=RGBColor(*bytes.fromhex(col.lstrip("#"))))

# ── SLIDE 8: Thesis #15 ──────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Thesis #15 — Day 17 TRIGGERED", "Armed Sep 22 · Triggered ~Nov 17 · T+90=Feb 14 2027")
add_footer(s)
add_slide_number(s, 8, TOTAL)

fig_th = mk_thesis_trajectory()
img_th = fig_to_image(fig_th)
plt.close(fig_th)
s.shapes.add_picture(img_th, Inches(0.2), Inches(1.05), Inches(10.0), Inches(3.2))

# KS status
add_rect(s, 0.2, 4.4, 12.9, 0.35, C_PANEL, C_GOLD)
add_textbox(s, "KILL SWITCH STATUS", 0.3, 4.45, 5, 0.25, font_size=10, bold=True, color=C_GOLD)
ks = [
    ("KS#1","polrisk <55 sustained 14d","INACTIVE (polrisk 91)"),
    ("KS#2","BI coordinated stabilization","INACTIVE (rate hike ≠ package)"),
    ("KS#3","SBN foreign >15%","INACTIVE (~14% — just below threshold)"),
    ("KS#4","3-signal weighted credit benign","INACTIVE (CDS 104 >75bps fails s1)"),
]
for i, (k, crit, status) in enumerate(ks):
    x = 0.3 + i*3.2
    col = C_GREEN if "ACTIVE" in status else C_LGRAY
    add_rect(s, x, 4.85, 2.9, 1.1, C_PANEL, col)
    add_textbox(s, k, x+0.1, 4.9, 2.7, 0.3, font_size=11, bold=True, color=C_GOLD)
    add_textbox(s, crit, x+0.1, 5.2, 2.7, 0.35, font_size=7.5, color=C_LGRAY)
    add_textbox(s, status, x+0.1, 5.6, 2.7, 0.25, font_size=8, bold=True, color=col)

# DIM REVISED note
add_rect(s, 0.2, 6.1, 12.9, 0.85, RGBColor(0x20,0x20,0x10), C_GOLD)
add_textbox(s,
    "⚡ REVALIDASI Des 2026: DIM 86.7% offshore (+USD7.65B state capital tidak masuk IDN) = transmission channel baru. "
    "Target revised: USDIDR 20,327→20,327–20,500 range; CDS 192bps + bear case 220–240bps jika Fitch downgrade; SBN 9.11% unchanged.",
    0.3, 6.15, 12.5, 0.75, font_size=9, color=C_GOLD)

# ── SLIDE 9: MSCI ────────────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "MSCI Standalone Consultation — Timeline & Signals",
               "P(downgrade)=88% | P(reversal)=12% | Decision Jun 30 2027")
add_footer(s)
add_slide_number(s, 9, TOTAL)

# Timeline bar
milestones = [
    ("Oct 15\n2026","Consultation\nlaunched",0.0),
    ("Nov 12\n2026","MSCI Nov\nIndex Review",0.25),
    ("Nov 30\n2026","Nov Rebal\nefektif",0.30),
    ("Apr 30\n2027","Consultation\ncloses",0.65),
    ("Jun 30\n2027","Final\nDecision",0.90),
    ("Sep–Dec\n2027","Implementation\n(if downgrade)",1.0),
]
add_rect(s, 0.3, 1.1, 12.5, 0.08, C_LGRAY)
for label, event, pct in milestones:
    x = 0.3 + pct * 12.5
    col = C_GREEN if pct <= 0.30 else (C_GOLD if pct <= 0.65 else C_ACCENT)
    add_rect(s, x-0.07, 1.06, 0.14, 0.18, col)
    y_off = 1.3 if milestones.index((label,event,pct)) % 2 == 0 else 0.3
    add_textbox(s, label+"\n"+event, x-0.5, y_off if y_off>1 else 0.3, 1.0, 0.75,
                font_size=7, color=col, align=PP_ALIGN.CENTER)

# 5 Reform conditions
add_rect(s, 0.2, 2.1, 6.1, 0.35, C_PANEL, C_LGRAY)
add_textbox(s, "5 FERNANDEZ CONDITIONS (Prabowo call Nov 10)", 0.3, 2.15, 5.9, 0.25,
            font_size=9.5, bold=True, color=C_GOLD)
conditions = [
    ("MSCI_REFORM_OJK_BOARD","Remove political affiliates from DK OJK","PENDING"),
    ("MSCI_REFORM_INVESTOR_COMMS","Improve investor comms with foreign institutions","PENDING"),
    ("MSCI_REFORM_HSC_RULES","Clearer HSC disclosure rules","PENDING"),
    ("MSCI_REFORM_LQ45","Transparent LQ45 criteria/timing","PENDING"),
    ("MSCI_REFORM_CRIMINAL","Criminal cases beyond largest names","PENDING"),
]
for i, (env, desc, status) in enumerate(conditions):
    y = 2.55 + i * 0.47
    add_rect(s, 0.2, y, 0.3, 0.38, C_LGRAY)
    add_textbox(s, str(i+1), 0.25, y+0.07, 0.2, 0.25, font_size=10, bold=True, color=C_PANEL, align=PP_ALIGN.CENTER)
    add_textbox(s, desc, 0.6, y+0.05, 5.4, 0.3, font_size=8.5, color=C_WHITE)
    col_s = C_GREEN if status=="MET" else (C_GOLD if status=="PARTIAL" else C_LGRAY)
    add_textbox(s, f"[{status}]", 5.7, y+0.05, 0.6, 0.3, font_size=8, bold=True, color=col_s)

# P formula + Pandu impact
add_rect(s, 6.5, 2.1, 6.6, 3.1, C_PANEL, C_GOLD)
add_textbox(s, "P(reversal) FORMULA", 6.6, 2.15, 6.3, 0.3, font_size=10, bold=True, color=C_GOLD)
p_lines = [
    "base = 1 − (0.85 + 0.10 × consultationProgress)",
    "consultationProgress = 25% → base ≈ 12.5%",
    "+ met×7pp + partial×3pp + 5pp(Fernandez Nov10 confirmed)",
    "Saat ini: 0 met, 0 partial → P(rev) = 12% auto-formula",
    "",
    "⚠ PANDU MUNDUR BIAS:",
    "Pandu = primary MSCI engagement champion",
    "• Bertemu Fernandez NY Sep 2026",
    "• Bangkok roundtable Oct 13 2026",
    "Departure → engagement gap → bias turun ke 8–10%",
    "",
    "Nov 30 Rebalancing (ACTUAL):",
    "• BRPT+BRMS deleted dari Standard Index",
    "• 6 SmCap deleted (AVIA CTRA MTEL EMTK RAJA WIFI)",
    "• Outflow: ~$0.07B Rp1.2T",
]
for i, line in enumerate(p_lines):
    col = C_WHITE if not line.startswith("⚠") else C_ACCENT
    col = C_GOLD if line.startswith("Nov 30") else col
    add_textbox(s, line, 6.6, 2.5 + i*0.3, 6.2, 0.28, font_size=8, color=col)

# ── SLIDE 10: APPENDIX — Danantara 3-Layer ──────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Appendix A: Danantara — 3-Layer Structure & LK Analysis",
               "Annual Report 2025 | BPK LKPP kepatuhan | Fitch BBB/Neg")
add_footer(s)
add_slide_number(s, 10, TOTAL)

# 3-layer diagram
layers = [
    ("LAYER 1 — BPI DANANTARA","Badan (bukan PT) · Didirikan 24 Feb 2025 · Pemilik 100% DAM+DIM\nPengarah strategis · Menerima dividen: Rp79.99T dari DAM",0,"#1565C0"),
    ("LAYER 2a — PT DAM (Holding Operasional)","ex-PT BKI · Didirikan 23 Mei 2025 · Restrukturisasi/streamlining BUMN\n~50 BUMN induk → 1,074 total entitas · Terima dividen BUMN Rp131.4T",1,"#2d6a4f"),
    ("LAYER 2b — PT DIM (Holding Investasi)","Didirikan 28 Jul 2025 · Active investment publik+privat · AUM Rp162T\n86.7% offshore (US 39.6%, IDN 13.3%) · Fitch BBB/Negative",1,"#7B1FA2"),
    ("LAYER 3 — ~1,074 BUMN/Entitas","844 induk (Apr 2025) → ~1,074 inc. anak cucu · Target: 250-300\nAset total Rp11,607T (after eliminasi transaksi inter-entitas)",2,"#5D4037"),
]
for i, (title, desc, indent, col) in enumerate(layers):
    x = 0.2 + indent * 0.7
    y = 1.05 + i * 1.5
    rgb = tuple(bytes.fromhex(col.lstrip("#")))
    add_rect(s, x, y, 6.3 - indent*0.5, 1.3, RGBColor(*rgb), C_WHITE)
    add_textbox(s, title, x+0.1, y+0.07, 6.1-indent*0.5, 0.35, font_size=9.5, bold=True, color=C_WHITE)
    add_textbox(s, desc, x+0.1, y+0.5, 6.1-indent*0.5, 0.65, font_size=8, color=C_LGRAY)

# Right: BPK finding + DIM pie
fig_p = mk_dim_portfolio_pie()
img_p = fig_to_image(fig_p)
plt.close(fig_p)
s.shapes.add_picture(img_p, Inches(6.8), Inches(1.05), Inches(6.3), Inches(3.3))

add_rect(s, 6.8, 4.5, 6.3, 0.35, C_PANEL, C_ACCENT)
add_textbox(s, "BPK LKPP 2025 KEPATUHAN — IRREGULARITY", 6.9, 4.55, 6.1, 0.25,
            font_size=9, bold=True, color=C_ACCENT)
bpk_lines = [
    '• BUMN jadi "cucu" (via DAM) bukan "anak" langsung BPI Danantara',
    "• UU 16/2025 Pasal 2(3): BPI harus pegang langsung 99% saham Seri B",
    "• PP 15/2025 conflict dengan UU 16/2025 — belum diresolusi",
    "• Saham DIM dialihkan via perjanjian, bukan PP (Pasal 4A ayat 2)",
    "• BUMN listed BEI (BBRI/BMRI/TLKM dll.): 99% oleh BPI sulit dilaksanakan",
    "• Sumber: BPK LHP SPI/Kepatuhan LKPP 2025 hal. 128–132",
]
for i, line in enumerate(bpk_lines):
    col = C_ACCENT if "BPK" in line or "PP 15" in line else C_WHITE
    add_textbox(s, line, 6.9, 4.95 + i*0.37, 6.1, 0.33, font_size=8, color=col)

# ── SLIDE 11: APPENDIX — Danantara Dividend Flow ─────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Appendix A (cont): Danantara Dividen → APBN = Rp0",
               "Suahasil Oct 8 2026: 'tidak ada dividen Danantara di APBN 2026 dan 2027'")
add_footer(s)
add_slide_number(s, 11, TOTAL)

fig_wf = mk_danantara_waterfall()
img_wf = fig_to_image(fig_wf)
plt.close(fig_wf)
s.shapes.add_picture(img_wf, Inches(0.2), Inches(1.05), Inches(7.2), Inches(3.6))

div_pts = [
    ("Alur aktual 2025","BUMN → DAM: Rp131,4T | DAM → BPI: Rp79,99T",C_WHITE),
    ("Modal ke DIM","BPI → DIM: Rp70T (capital injection, bukan dividen)",C_GOLD),
    ("Net di BPI","Hanya ~Rp10T — tidak cukup untuk setorkan ke negara",C_LGRAY),
    ("→ APBN","Rp0 — dikonfirmasi Suahasil (8 Okt 2026, Kempinski)",C_ACCENT),
    ("Purbaya claim","Rp120T ke APBN — DITOLAK Danantara, dibantah Suahasil",C_LGRAY),
    ("PP Pasal 3H ayat 4","Belum terbit — mekanisme hukum setorkan ke negara TIDAK ADA",C_ACCENT),
    ("LKPP 2025 (BPK)","Pre-UU 16: dividen mengalir lewat DAM, bukan BPI langsung",C_GOLD),
    ("2026–2027","APBN tidak mencatat dividen Danantara — BUKAN karena masalah baru",C_WHITE),
]
add_rect(s, 7.6, 1.0, 5.5, 0.35, C_ACCENT)
add_textbox(s, "DIVIDEN TIMELINE", 7.7, 1.05, 5.3, 0.25, font_size=10, bold=True)
for i, (k, v, col) in enumerate(div_pts):
    y = 1.5 + i * 0.63
    add_textbox(s, f"• {k}:", 7.7, y, 2.3, 0.55, font_size=8.5, bold=True, color=C_LGRAY)
    add_textbox(s, v, 9.6, y, 3.4, 0.55, font_size=8.5, color=col)

# LK summary table
add_rect(s, 0.2, 4.75, 7.2, 0.3, C_ACCENT)
add_textbox(s, "LK 2025 KEY NUMBERS (9-bulan audited + 12-bulan pro forma)", 0.3, 4.78, 7.0, 0.25,
            font_size=9, bold=True)
lk = [
    ("Pendapatan usaha","Rp2.385,2T","9bln actual"),
    ("Laba bersih","Rp203,4T","9bln actual (Apr-Des)"),
    ("Laba pro forma 12bln","Rp259,6T","Annualized — tidak diaudit"),
    ("ROE","8,7%","Pro forma — Rosan: 'basis SWF lazim'"),
    ("Total aset","Rp11.607T","31 Des 2025 — after eliminasi"),
    ("Total ekuitas","Rp2.980T","+5.6% dari Mar 2025 baseline"),
    ("DER","0,54×","Conservative untuk SWF scale"),
    ("BPK opini","WTP ✓","+ rekomendasi tata kelola"),
]
for i, (k, v, note) in enumerate(lk):
    row_y = 5.1 + i * 0.3
    col = i % 2
    bg_col = C_PANEL if col == 0 else RGBColor(0x0D, 0x1B, 0x2A)
    add_rect(s, 0.2, row_y, 7.2, 0.28, bg_col)
    add_textbox(s, k,    0.3,   row_y+0.03, 2.5, 0.22, font_size=7.5, color=C_LGRAY)
    add_textbox(s, v,    2.9,   row_y+0.03, 2.2, 0.22, font_size=8,   bold=True, color=C_WHITE)
    add_textbox(s, note, 5.1,   row_y+0.03, 2.1, 0.22, font_size=7,   color=C_LGRAY)

# ── SLIDE 12: APPENDIX B — Q1 2027 Scenario Detail ──────────────────────────
s = add_slide(prs)
add_header_bar(s, "Appendix B: Q1 2027 Scenario Detail",
               "Sources: Mirae Asset Macro Outlook 2027 | Kuartal Capital | BNP Paribas")
add_footer(s)
add_slide_number(s, 12, TOTAL)

scenario_detail = [
    ("RELIEF (~15%)",
     ["Fed stops at 4.25-4.50% (US unemployment ↑ faster than expected)",
      "Indonesia free-float reforms satisfy MSCI → proposal dropped/deferred",
      "Moody's + Fitch return outlooks to Stable",
      "SRBI foreign investors roll over part of holdings",
      "BI holds at 6.00-6.25%, first cut Q4 2027"],
     ["IDR end-2027: ~18,600",
      "SBN 10Y: ~8.00%",
      "Reserves: ~$130B",
      "CPI Dec: 2.3%",
      "GDP: 5.4%"],
     "#2ECC71"),

    ("BASE (~55%)",
     ["Fed to 4.75% by mid-2027 (Jan+Mar+Apr hikes)",
      "MSCI moves Indonesia to Standalone (Jun 30 decision)",
      "Fitch −1 notch (March 2027 review, most likely window)",
      "SRBI rolloff Apr-Jul (~Rp154.5T foreign holdings)",
      "BI to 6.50%; IDR weakens gradually"],
     ["IDR end-2027: ~19,500",
      "SBN 10Y peak: 8.85% (Q3 2027)",
      "Reserves: ~$114B",
      "CPI Dec: 2.50%",
      "GDP: 5.25%"],
     "#F5C518"),

    ("SQUEEZE (~30%)",
     ["Sticky US inflation → Fed to 5.00%+",
      "MSCI, 2 agency downgrades + faster SRBI outflows converge same quarter",
      "Commodity prices −10% (oil price shock reverses)",
      "Reserves fall below $110B; BI forced to 7.00%",
      "IDR 20,500-21,000; spending cuts ~Rp220T needed"],
     ["IDR end-2027: 20,500-21,000",
      "SBN 10Y: 9.5-9.8%",
      "Reserves: <$110B",
      "CPI Dec: ~3.2%",
      "GDP: ~4.9%"],
     "#E83A3A"),
]

for i, (title, risks, outcomes, col) in enumerate(scenario_detail):
    x = 0.2 + i * 4.35
    rgb = tuple(bytes.fromhex(col.lstrip("#")))
    add_rect(s, x, 1.0, 4.1, 0.4, RGBColor(*rgb))
    add_textbox(s, title, x+0.1, 1.05, 3.9, 0.3, font_size=11, bold=True)

    add_rect(s, x, 1.45, 4.1, 0.25, C_PANEL, RGBColor(*rgb))
    add_textbox(s, "DRIVERS / RISKS", x+0.1, 1.5, 3.9, 0.2, font_size=8, bold=True, color=RGBColor(*rgb))
    for j, r in enumerate(risks):
        add_textbox(s, f"• {r}", x+0.1, 1.75+j*0.47, 3.9, 0.42, font_size=7.5, color=C_WHITE)

    add_rect(s, x, 4.2, 4.1, 0.25, C_PANEL, RGBColor(*rgb))
    add_textbox(s, "OUTCOMES", x+0.1, 4.25, 3.9, 0.2, font_size=8, bold=True, color=RGBColor(*rgb))
    for j, o in enumerate(outcomes):
        add_textbox(s, f"▶ {o}", x+0.1, 4.5+j*0.47, 3.9, 0.42, font_size=7.5,
                    color=RGBColor(*rgb))

# ── SLIDE 13: Back Cover ──────────────────────────────────────────────────────
s = add_slide(prs)
add_rect(s, 0, 0, 13.33, 7.5, C_ACCENT)
add_textbox(s, "DEXTER INTEL", 0.5, 2.0, 12.0, 1.0, font_size=48, bold=True,
            align=PP_ALIGN.CENTER)
add_textbox(s, "Indonesia Sovereign Stress Monitor", 0.5, 3.1, 12.0, 0.6,
            font_size=22, align=PP_ALIGN.CENTER)
add_textbox(s, "4 Desember 2026  |  SCD 72% RED  |  Sadasa Research", 0.5, 3.8, 12.0, 0.4,
            font_size=14, align=PP_ALIGN.CENTER, color=RGBColor(0xFF,0xAA,0xAA))
add_textbox(s, "github.com/uradn/dex_indonesia", 0.5, 6.8, 12.0, 0.4,
            font_size=11, align=PP_ALIGN.CENTER, color=RGBColor(0xFF,0xAA,0xAA))

# ── SAVE ─────────────────────────────────────────────────────────────────────
out = "docs/Dexter_Intel_Brief_Dec2026.pptx"
prs.save(out)
print(f"Saved: {out}")
import os
size = os.path.getsize(out)
print(f"Size: {size/1024:.0f} KB | Slides: {len(prs.slides)}")
