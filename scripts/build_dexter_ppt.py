"""
Build Dexter Intel Brief PPT — Dec 2026  (v2)
Slides: Cover · ExecSummary · Methodology · Framework · CurrentState · Dashboard ·
        FOMC · BI RDG · Q1 2027 · Thesis15 · MSCI ·
        Appendix-Danantara · Appendix-Dividend · Appendix-GameTheory · Appendix-Scenarios · BackCover
"""
import io, math, textwrap, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN

# ── Colour palette ─────────────────────────────────────────────────────────
C_BG      = RGBColor(0x0D, 0x1B, 0x2A)
C_ACCENT  = RGBColor(0xE8, 0x3A, 0x3A)
C_GOLD    = RGBColor(0xF5, 0xC5, 0x18)
C_GREEN   = RGBColor(0x2E, 0xCC, 0x71)
C_ORANGE  = RGBColor(0xF3, 0x9C, 0x12)
C_WHITE   = RGBColor(0xFF, 0xFF, 0xFF)
C_LGRAY   = RGBColor(0xCC, 0xCC, 0xCC)
C_PANEL   = RGBColor(0x17, 0x2B, 0x40)

W, H = Inches(13.33), Inches(7.5)
BG_HEX    = "#0D1B2A"
PANEL_HEX = "#172B40"

SCREENSHOTS = "docs/screenshots"
ASSETS      = "docs/assets"

# ── Helpers ─────────────────────────────────────────────────────────────────
def add_slide(prs, layout_idx=6):
    layout = prs.slide_layouts[layout_idx]
    slide  = prs.slides.add_slide(layout)
    for ph in list(slide.placeholders):
        ph._element.getparent().remove(ph._element)
    bg = slide.background; fill = bg.fill
    fill.solid(); fill.fore_color.rgb = C_BG
    return slide

def add_textbox(slide, text, l, t, w, h,
                font_size=18, bold=False, color=C_WHITE,
                align=PP_ALIGN.LEFT, wrap=True):
    txb = slide.shapes.add_textbox(Inches(l), Inches(t), Inches(w), Inches(h))
    tf  = txb.text_frame; tf.word_wrap = wrap
    p   = tf.paragraphs[0]; p.alignment = align
    run = p.add_run(); run.text = text
    run.font.size = Pt(font_size); run.font.bold = bold
    run.font.color.rgb = color
    return txb

def add_rect(slide, l, t, w, h, fill_color, line_color=None):
    shape = slide.shapes.add_shape(1, Inches(l), Inches(t), Inches(w), Inches(h))
    shape.fill.solid(); shape.fill.fore_color.rgb = fill_color
    if line_color:
        shape.line.color.rgb = line_color; shape.line.width = Pt(0.5)
    else:
        shape.line.fill.background()
    return shape

def fig_to_image(fig):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=150, bbox_inches="tight",
                facecolor=fig.get_facecolor())
    buf.seek(0); return buf

def add_slide_number(slide, num, total):
    add_textbox(slide, f"{num} / {total}", 12.5, 7.1, 0.8, 0.3,
                font_size=9, color=C_LGRAY, align=PP_ALIGN.RIGHT)

def add_header_bar(slide, title, subtitle=""):
    add_rect(slide, 0, 0, 13.33, 0.9, C_ACCENT)
    add_textbox(slide, "DEXTER INTEL", 0.2, 0.05, 2.5, 0.4, font_size=10, bold=True)
    add_textbox(slide, title, 0.2, 0.42, 9, 0.5, font_size=22, bold=True)
    if subtitle:
        add_textbox(slide, subtitle, 9.5, 0.55, 3.5, 0.35,
                    font_size=11, color=C_GOLD, align=PP_ALIGN.RIGHT)

def add_footer(slide, text="4 Desember 2026 | Sadasa Research"):
    add_textbox(slide, text, 0.2, 7.1, 9, 0.3, font_size=9, color=C_LGRAY)

def add_notes(slide, text):
    """Add speaker notes to slide."""
    notes_slide = slide.notes_slide
    tf = notes_slide.notes_text_frame
    tf.text = text

def add_image_safe(slide, path, l, t, w, h):
    """Add image if file exists; otherwise draw placeholder."""
    if os.path.exists(path):
        slide.shapes.add_picture(path, Inches(l), Inches(t), Inches(w), Inches(h))
    else:
        add_rect(slide, l, t, w, h, C_PANEL, C_LGRAY)
        add_textbox(slide, f"[IMG: {os.path.basename(path)}]",
                    l+0.1, t+h/2-0.2, w-0.2, 0.4,
                    font_size=9, color=C_LGRAY, align=PP_ALIGN.CENTER)

# ── Chart helpers ────────────────────────────────────────────────────────────
def mk_module_bar(scores):
    labels = ["M1 BoP","M2 Sovereign","M3 FX Defense","M4 Commodity",
              "M5 Foreign Flow","M6 Narrative","M7 ASEAN RV","M8 Banking",
              "M9 Mkt Stress","M10 Fiscal","M11 Dom Pressure","M12 Polrisk","M13 ULN"]
    vals = [scores[k] for k in ["m1","m2","m3","m4","m5","m6","m7","m8","m9","m10","m11","m12","m13"]]
    colors = ["#E83A3A" if v>=65 else "#F39C12" if v>=45 else "#F5C518" if v>=25 else "#2ECC71"
              for v in vals]
    fig, ax = plt.subplots(figsize=(7, 4.5), facecolor=BG_HEX)
    ax.set_facecolor(BG_HEX)
    y = range(len(labels))
    bars = ax.barh(list(y), vals, color=colors, height=0.6, zorder=3)
    ax.set_yticks(list(y)); ax.set_yticklabels(labels, fontsize=8, color="white")
    ax.set_xlim(0, 110); ax.set_xlabel("Score (0–100)", color="white", fontsize=8)
    ax.tick_params(colors="white", labelsize=7)
    ax.axvline(65, color="#E83A3A", ls="--", lw=0.8, alpha=0.6, label="RED threshold")
    ax.axvline(45, color="#F39C12", ls="--", lw=0.8, alpha=0.6, label="ORANGE threshold")
    for i, (bar, v) in enumerate(zip(bars, vals)):
        ax.text(v+1.5, i, str(v), va="center", fontsize=7.5, color="white", fontweight="bold")
    ax.invert_yaxis()
    for sp in ['top','right']: ax.spines[sp].set_visible(False)
    for sp in ['bottom','left']: ax.spines[sp].set_color('#444')
    ax.set_title("Module Scores — Dec 3 2026", color="white", fontsize=10, pad=8)
    ax.legend(fontsize=7, facecolor=PANEL_HEX, labelcolor="white", loc="lower right")
    fig.tight_layout(pad=0.5); return fig

def mk_scd_gauge(scd_pct):
    fig, ax = plt.subplots(figsize=(4, 2.3), facecolor=BG_HEX,
                           subplot_kw=dict(aspect="equal"))
    ax.set_facecolor(BG_HEX)
    zones = [25, 20, 20, 20, 15]
    zone_colors = ["#2ECC71","#F5C518","#F39C12","#E83A3A","#8B0000"]
    start = 180
    for z, c in zip(zones, zone_colors):
        ax.add_patch(mpatches.Wedge((0,0), 1, start, start-z*1.8,
                                    facecolor=c, edgecolor=BG_HEX, lw=1.5))
        start -= z * 1.8
    angle_deg = 180 - scd_pct * 1.8
    angle_rad = math.radians(angle_deg)
    ax.annotate("", xy=(0.75*math.cos(angle_rad), 0.75*math.sin(angle_rad)),
                xytext=(0,0), arrowprops=dict(arrowstyle="-|>", color="white", lw=2))
    ax.set_xlim(-1.1,1.1); ax.set_ylim(-0.15,1.1); ax.axis("off")
    ax.text(0, -0.1, f"{scd_pct}%", ha="center", va="bottom",
            fontsize=20, fontweight="bold", color="#E83A3A")
    ax.text(0, 0.55, "SCD", ha="center", va="bottom", fontsize=10, color="white", alpha=0.7)
    fig.tight_layout(pad=0); return fig

def mk_fomc_dots():
    fig, ax = plt.subplots(figsize=(7.5, 3.8), facecolor=BG_HEX)
    ax.set_facecolor(PANEL_HEX)
    quarters = ["Mar\n'26","Jun\n'26","Sep\n'26","Nov\n'26","Dec\n'26*",
                "Jan\n'27","Mar\n'27","Jun\n'27","Sep\n'27","Dec\n'27"]
    rates    = [3.75, 3.75, 3.75, 3.75, 4.00, 4.25, 4.50, 4.75, 4.75, 4.75]
    actual_end = 5
    ax.step(range(actual_end), rates[:actual_end], where="post",
            color="#2ECC71", lw=2.5, label="Actual", zorder=5)
    ax.step(range(actual_end-1, len(quarters)), rates[actual_end-1:], where="post",
            color="#F5C518", lw=2.5, ls="--", label="Expected (Mirae base)", zorder=5)
    ax.scatter(range(len(quarters)), rates, color="white", s=40, zorder=6)
    ax.fill_between([5,9], [4.0,4.0], [5.0,5.0], alpha=0.15, color="#F5C518",
                    label="Dot plot range 2027")
    ax.set_xticks(range(len(quarters))); ax.set_xticklabels(quarters, fontsize=8, color="white")
    ax.set_ylim(3.0, 5.5)
    ax.set_yticks([3.0,3.5,4.0,4.5,5.0,5.5])
    ax.set_yticklabels([f"{x:.1f}%" for x in [3.0,3.5,4.0,4.5,5.0,5.5]], color="white", fontsize=8)
    ax.axvline(actual_end-0.5, color="#E83A3A", ls=":", lw=1, alpha=0.8)
    ax.text(actual_end-0.4, 5.3, "FOMC Dec 9", color="#E83A3A", fontsize=7.5)
    ax.set_title("Fed Funds Rate Path — Actual vs Expected 2027", color="white", fontsize=10, pad=6)
    ax.legend(fontsize=8, facecolor=BG_HEX, labelcolor="white", loc="lower right")
    for sp in ['top','right']: ax.spines[sp].set_visible(False)
    for sp in ['bottom','left']: ax.spines[sp].set_color('#555')
    ax.tick_params(colors="white"); ax.grid(axis="y", alpha=0.2, color="#888")
    fig.tight_layout(pad=0.5); return fig

def mk_bi_rate():
    months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec",
              "Jan\n'27","Feb\n'27","Mar\n'27"]
    rates  = [4.75,4.75,4.75,4.75,5.25,5.50,5.50,5.50,5.75,5.75,6.00,6.00,6.00,6.25,6.25]
    actual_n = 12
    fig, ax = plt.subplots(figsize=(7.5, 3.8), facecolor=BG_HEX)
    ax.set_facecolor(PANEL_HEX)
    ax.step(range(actual_n), rates[:actual_n], where="post",
            color="#2ECC71", lw=2.5, label="Actual 2026", zorder=5)
    ax.step(range(actual_n-1, len(months)), rates[actual_n-1:], where="post",
            color="#F5C518", lw=2.5, ls="--", label="Projected Q1 2027 (Mirae)", zorder=5)
    ax.scatter(range(len(months)), rates, color="white", s=35, zorder=6)
    ax2 = ax.twinx()
    idr = [15800,15900,16100,16200,16600,17200,17400,18032,17642,17800,18200,18410,18500,18800,19000]
    ax2.plot(range(len(idr)), idr, color="#E83A3A", lw=1.5, ls="-.", alpha=0.8, label="USD/IDR")
    ax2.set_ylim(14000, 22000); ax2.set_ylabel("USD/IDR", color="#E83A3A", fontsize=8)
    ax2.tick_params(colors="#E83A3A", labelsize=8); ax2.spines['right'].set_color('#E83A3A')
    ax.set_xticks(range(len(months))); ax.set_xticklabels(months, fontsize=8, color="white")
    ax.set_ylim(4.0, 7.5)
    ax.set_yticks([4.0,4.5,5.0,5.5,6.0,6.5,7.0])
    ax.set_yticklabels([f"{x:.2f}%" for x in [4.0,4.5,5.0,5.5,6.0,6.5,7.0]], color="white", fontsize=8)
    ax.axvline(actual_n-0.5, color="#F5C518", ls=":", lw=1, alpha=0.8)
    ax.text(actual_n-0.3, 7.2, "Q1 2027 →", color="#F5C518", fontsize=7.5)
    ax.set_title("BI Rate 2026 + Q1 2027 Projection vs IDR", color="white", fontsize=10, pad=6)
    lines1, lbl1 = ax.get_legend_handles_labels()
    lines2, lbl2 = ax2.get_legend_handles_labels()
    ax.legend(lines1+lines2, lbl1+lbl2, fontsize=7.5, facecolor=BG_HEX, labelcolor="white", loc="upper left")
    for sp in ['top']: ax.spines[sp].set_visible(False)
    for sp in ['bottom','left']: ax.spines[sp].set_color('#555')
    ax.tick_params(colors="white"); ax.grid(axis="y", alpha=0.2, color="#888")
    fig.tight_layout(pad=0.5); return fig

def mk_q1_scenario():
    fig, ax = plt.subplots(figsize=(7.5, 3.5), facecolor=BG_HEX)
    ax.set_facecolor(PANEL_HEX)
    scenarios = {
        "Relief\n(~15%)":   (8.00, 18600, 60),
        "Base\n(~55%)":     (8.75, 19500, 110),
        "Squeeze\n(~30%)":  (9.70, 20500, 90),
    }
    colors = ["#2ECC71","#F5C518","#E83A3A"]
    for (name, (sbn, idr, sz)), col in zip(scenarios.items(), colors):
        ax.scatter(idr, sbn, s=sz*12, color=col, alpha=0.85, zorder=5)
        ax.annotate(name, (idr, sbn), textcoords="offset points",
                    xytext=(10,-5), fontsize=8.5, color=col, fontweight="bold")
    ax.set_xlabel("USD/IDR (end-2027)", color="white", fontsize=9)
    ax.set_ylabel("SBN 10Y Yield %", color="white", fontsize=9)
    ax.set_xlim(17000, 22000); ax.set_ylim(7.5, 10.5)
    ax.tick_params(colors="white", labelsize=8)
    for sp in ['top','right']: ax.spines[sp].set_visible(False)
    for sp in ['bottom','left']: ax.spines[sp].set_color('#555')
    ax.set_title("Q1–Q4 2027 Scenarios: SBN Yield vs IDR", color="white", fontsize=10, pad=6)
    ax.grid(alpha=0.2, color="#888")
    ax.scatter(18410, 7.786, s=120, color="white", marker="*", zorder=6)
    ax.text(18500, 7.65, "Dec 3\n2026", color="white", fontsize=7.5)
    fig.tight_layout(pad=0.5); return fig

def mk_danantara_waterfall():
    fig, ax = plt.subplots(figsize=(7.5, 3.5), facecolor=BG_HEX)
    ax.set_facecolor(PANEL_HEX)
    labels  = ["BUMN\n→ DAM","DAM\n→ BPI","BPI\n→ DIM\n(modal)","BPI\nnet","→ APBN"]
    vals    = [131.4, 79.99, -70, 9.99, 0]
    colors  = ["#2ECC71","#2ECC71","#E83A3A","#F5C518","#888888"]
    bottoms = [0, 0, 79.99, 0, 0]
    for i, (l, v, c, b) in enumerate(zip(labels, vals, colors, bottoms)):
        ax.bar(i, abs(v), bottom=b if v>0 else b+v, color=c, width=0.6, zorder=4)
        ax.text(i, (b+abs(v)/2) if v>0 else (b+v/2),
                f"Rp{abs(v):.1f}T", ha="center", va="center",
                fontsize=9, color="white", fontweight="bold")
    ax.set_xticks(range(len(labels))); ax.set_xticklabels(labels, fontsize=9, color="white")
    ax.set_ylabel("IDR Triliun", color="white", fontsize=8); ax.set_ylim(0,160)
    ax.tick_params(colors="white", labelsize=8)
    for sp in ['top','right']: ax.spines[sp].set_visible(False)
    for sp in ['bottom','left']: ax.spines[sp].set_color('#555')
    ax.set_title("Alur Dividen Danantara 2025 — Rp0 ke APBN", color="white", fontsize=10, pad=6)
    ax.axhline(0, color="#555", lw=0.8); ax.grid(axis="y", alpha=0.2, color="#888")
    ax.text(4, 10, "Rp0", ha="center", fontsize=14, color="#E83A3A", fontweight="bold")
    fig.tight_layout(pad=0.5); return fig

def mk_dim_portfolio_pie():
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(7.5, 3.3), facecolor=BG_HEX)
    for ax in [ax1, ax2]: ax.set_facecolor(BG_HEX)
    geo_labels = ["USA\n39.6%","Indonesia\n13.3%","Japan\n7.6%","UK\n2.4%","China\n2.0%","Others\n35.1%"]
    geo_vals   = [39.6, 13.3, 7.6, 2.4, 2.0, 35.1]
    geo_colors = ["#1565C0","#E83A3A","#F39C12","#9C27B0","#F44336","#607D8B"]
    wedges, texts, autotexts = ax1.pie(geo_vals, labels=None, colors=geo_colors,
                                        autopct="%1.0f%%", startangle=90,
                                        pctdistance=0.75,
                                        wedgeprops=dict(width=0.6, edgecolor=BG_HEX, lw=1.5))
    for t in autotexts: t.set_fontsize(7.5); t.set_color("white")
    ax1.set_title("Geografis Portfolio DIM", color="white", fontsize=9, pad=8)
    ax1.legend(geo_labels, fontsize=6.5, facecolor=PANEL_HEX, labelcolor="white",
               loc="lower center", ncol=2, bbox_to_anchor=(0.5,-0.25))
    ax2.pie([13.3, 86.7], labels=["Indonesia\n13.3%","Offshore\n86.7%"],
            colors=["#E83A3A","#2d6a4f"], autopct="%1.0f%%", startangle=90,
            pctdistance=0.65, wedgeprops=dict(width=0.65, edgecolor=BG_HEX, lw=2))
    for t in ax2.texts: t.set_fontsize(9); t.set_color("white"); t.set_fontweight("bold")
    ax2.set_title("Onshore vs Offshore", color="white", fontsize=9, pad=8)
    fig.suptitle("DIM Portfolio (Okt 2026, Rp60.6T publik)", color="white", fontsize=10, y=1.0)
    fig.tight_layout(pad=0.3); return fig

def mk_thesis_trajectory():
    fig, axes = plt.subplots(1, 3, figsize=(10, 3.2), facecolor=BG_HEX)
    for ax in axes: ax.set_facecolor(PANEL_HEX)
    t  = [0,  5, 10, 17, 30, 60, 90]
    cd = [91, 95, 98, 104, 130, 160, 192]
    axes[0].plot(t[:4], cd[:4], "o-", color="#2ECC71", lw=2.5, ms=6)
    axes[0].plot(t[3:], cd[3:], "o--", color="#F5C518", lw=2, ms=5, alpha=0.85)
    axes[0].axhline(192, color="#E83A3A", ls=":", lw=1.5, label="Target 192bps")
    axes[0].set_title("CDS 5Y (bps)", color="white", fontsize=9)
    axes[0].set_xlabel("Days from arm", color="white", fontsize=8)
    axes[0].legend(fontsize=7, facecolor=BG_HEX, labelcolor="white")
    ir = [17529, 17800, 18100, 18410, 18900, 19600, 20327]
    axes[1].plot(t[:4], ir[:4], "o-", color="#2ECC71", lw=2.5, ms=6)
    axes[1].plot(t[3:], ir[3:], "o--", color="#F5C518", lw=2, ms=5, alpha=0.85)
    axes[1].axhline(20327, color="#E83A3A", ls=":", lw=1.5, label="Target 20,327")
    axes[1].set_title("USD/IDR", color="white", fontsize=9)
    axes[1].set_xlabel("Days from arm", color="white", fontsize=8)
    axes[1].legend(fontsize=7, facecolor=BG_HEX, labelcolor="white")
    sb = [7.112, 7.300, 7.500, 7.786, 8.100, 8.600, 9.110]
    axes[2].plot(t[:4], sb[:4], "o-", color="#2ECC71", lw=2.5, ms=6)
    axes[2].plot(t[3:], sb[3:], "o--", color="#F5C518", lw=2, ms=5, alpha=0.85)
    axes[2].axhline(9.11, color="#E83A3A", ls=":", lw=1.5, label="Target 9.11%")
    axes[2].set_title("SBN 10Y (%)", color="white", fontsize=9)
    axes[2].set_xlabel("Days from arm", color="white", fontsize=8)
    axes[2].legend(fontsize=7, facecolor=BG_HEX, labelcolor="white")
    for ax in axes:
        ax.tick_params(colors="white", labelsize=7.5)
        for sp in ['top','right']: ax.spines[sp].set_visible(False)
        for sp in ['bottom','left']: ax.spines[sp].set_color('#555')
        ax.grid(alpha=0.2, color="#888")
    fig.suptitle("Thesis #15 — Trajectory (Day 17 TRIGGERED, T+90=Feb 14 2027)",
                 color="white", fontsize=10, y=1.02)
    fig.tight_layout(pad=0.3); return fig

def mk_methodology_diagram():
    """Research methodology flow diagram."""
    fig, ax = plt.subplots(figsize=(11, 4.0), facecolor=BG_HEX)
    ax.set_facecolor(BG_HEX); ax.axis("off")
    ax.set_xlim(0, 11); ax.set_ylim(0, 4)

    # Layer 1: Sources (left)
    sources = ["BI (JIBOR/SRBI/DNDF)","BPS (CPI/GDP/trade)","DJPPR (SBN/ownership)",
               "IDX (IHSG/flow/F-sell)","BPK / Kemenkeu (APBN)","Exa/Tavily (news/conf)"]
    ax.text(0.9, 3.7, "DATA SOURCES", color="#F5C518", fontsize=8.5, fontweight="bold", ha="center")
    for i, s in enumerate(sources):
        y = 3.1 - i*0.48
        rect = plt.Rectangle((0.0, y-0.18), 1.8, 0.35, facecolor=PANEL_HEX,
                              edgecolor="#555", linewidth=0.8)
        ax.add_patch(rect)
        ax.text(0.9, y+0.0, s, color="white", fontsize=6.8, ha="center", va="center")

    # Arrow 1
    ax.annotate("", xy=(2.2, 1.9), xytext=(1.8, 1.9),
                arrowprops=dict(arrowstyle="->", color="#F5C518", lw=1.5))

    # Layer 2: 13 engines
    ax.text(3.2, 3.7, "13 ENGINE MODULES", color="#F5C518", fontsize=8.5, fontweight="bold", ha="center")
    mods = ["M1 BoP","M2 Sovereign","M3 FX (Morris-Shin)","M4 Commodity","M5 Flow (D-LS)",
            "M6 Narrative (Bayesian)","M7 ASEAN RV","M8 Banking (D-D)","M9 Mkt Stress",
            "M10 Fiscal (Calvo/B-G)","M11 Dom Pressure","M12 Polrisk (PolEcon)","M13 ULN"]
    colors_m = ["#2ECC71" if i not in [2,3,9,10,11] else "#E83A3A" for i in range(13)]
    for i, (m, c) in enumerate(zip(mods, colors_m)):
        col_i = i // 7; row_i = i % 7
        x0 = 2.2 + col_i * 1.1
        y0 = 3.1 - row_i * 0.44
        rect = plt.Rectangle((x0, y0-0.17), 1.0, 0.33, facecolor=c+"33",
                              edgecolor=c, linewidth=0.7)
        ax.add_patch(rect)
        ax.text(x0+0.5, y0, m, color="white", fontsize=6.0, ha="center", va="center")

    # Arrow 2
    ax.annotate("", xy=(4.6, 1.9), xytext=(4.3, 1.9),
                arrowprops=dict(arrowstyle="->", color="#F5C518", lw=1.5))

    # Layer 3: SCD aggregator
    ax.text(5.6, 3.7, "SCD AGGREGATOR", color="#F5C518", fontsize=8.5, fontweight="bold", ha="center")
    rect = plt.Rectangle((4.6, 1.0), 2.0, 1.8, facecolor=PANEL_HEX, edgecolor="#E83A3A", linewidth=1.5)
    ax.add_patch(rect)
    ax.text(5.6, 2.65, "Weighted Sum", color="white", fontsize=8, ha="center", fontweight="bold")
    ax.text(5.6, 2.3, "w: 0.04–0.16", color="#F5C518", fontsize=7.5, ha="center")
    ax.text(5.6, 1.95, "+ Convex amplifier", color="#CCCCCC", fontsize=7, ha="center")
    ax.text(5.6, 1.6, "(Schelling complement.)", color="#CCCCCC", fontsize=7, ha="center")
    ax.text(5.6, 1.25, "+ Impossible Trinity", color="#CCCCCC", fontsize=7, ha="center")

    # Arrow 3
    ax.annotate("", xy=(7.1, 1.9), xytext=(6.6, 1.9),
                arrowprops=dict(arrowstyle="->", color="#F5C518", lw=1.5))

    # Layer 4: Output
    ax.text(8.4, 3.7, "OUTPUTS", color="#F5C518", fontsize=8.5, fontweight="bold", ha="center")
    outputs = [("SCD %  RED/ORANGE/YLW","#E83A3A"),
               ("Thesis ARM/TRIGGER","#F5C518"),
               ("Kill switch monitor","#2ECC71"),
               ("T+3/6/12 backtest","#2ECC71"),
               ("Morning brief (auto)","#CCCCCC"),
               ("Dashboard /bs /rr","#CCCCCC")]
    for i, (o, c) in enumerate(outputs):
        y = 3.1 - i*0.44
        rect = plt.Rectangle((7.1, y-0.17), 2.6, 0.33, facecolor=PANEL_HEX,
                              edgecolor=c, linewidth=0.8)
        ax.add_patch(rect)
        ax.text(8.4, y, o, color="white", fontsize=7, ha="center", va="center")

    # Backtest feedback arrow
    ax.annotate("", xy=(5.6, 0.9), xytext=(8.4, 0.9),
                arrowprops=dict(arrowstyle="->", color="#2ECC71", lw=1.2, connectionstyle="arc3,rad=0"))
    ax.text(7.0, 0.6, "Walk-forward backtest\n(100% 6/6 crises, 173d avg lead)", color="#2ECC71",
            fontsize=7, ha="center")

    fig.tight_layout(pad=0.3); return fig

def mk_gt_coverage():
    """Game Theory coverage diagram."""
    fig, ax = plt.subplots(figsize=(12, 4.5), facecolor=BG_HEX)
    ax.set_facecolor(BG_HEX); ax.axis("off")
    ax.set_xlim(0, 12); ax.set_ylim(0, 4.5)

    gt_items = [
        # (concept, module, status, signal, color)
        ("Morris-Shin\n2nd-gen self-fulfilling crisis", "M3 FX", "✅ ~85%",
         "ATTACK/VULNERABLE/SAFE\nDC vs AC balance", "#E83A3A"),
        ("Krugman/Flood-Garber\n1st-gen reserve collapse", "M3 FX", "✅ ~80%",
         "Shadow rate, months-to-attack\ncounter", "#F39C12"),
        ("Barro-Gordon\ntime inconsistency", "M10 Fiscal", "✅ NEW",
         "credibilityIndex 0–100\ncommitted/strained/discretionary", "#F5C518"),
        ("Diamond-Dybvig\nbank run coordination", "M8 Banking", "✅ NEW",
         "runCoordinationScore 5-cond\nlow/watch/elevated/critical", "#2ECC71"),
        ("De Long/Shleifer\nherding cascade", "M5 Flow", "✅ NEW",
         "EIDO autocorr + MSCI\namplifier cascade score", "#2ECC71"),
        ("Sobel cheap-talk /\nBayesian credibility", "M6 Narrative", "✅ NEW",
         "Bayesian posterior P(credible)\nBI/Kemenkeu institution-specific", "#9C27B0"),
        ("Schelling / Cooper-John\nStrategic complementarity", "SCD", "✅ NEW",
         "Convex escalation, cap 1.70×\neach extra RED has ↑ marginal wt", "#1565C0"),
        ("SSS 3-phase\ntransmission model", "SCD", "✅ NEW",
         "stable→silent_crisis→\nactive_transmission phase flip", "#2196F3"),
        ("Brunnermeier-Pedersen\nfunding liquidity spiral", "M8 Banking", "✅ Nov2",
         "AT1<85% + SBN z>2 + IHSG\ndisc>35% → spiral active", "#E83A3A"),
        ("Calvo (1988)\nself-fulfilling debt trap", "M10 Fiscal", "✅ Nov2",
         "r−g−pb trap_metric 4.49pp\nSEVERE today; +15 score bump", "#F39C12"),
        ("Obstfeld (1994/96)\nescape clause / govt loss fn", "M3 FX", "✅ Nov2",
         "escapePressure 57/100\nELEVATED; +6 score bump", "#F5C518"),
        ("Mundell-Fleming\nImpossible Trinity", "SCD", "✅ Nov2",
         "M3>45 + M10>65 + M5>60\nsimultaneous → one leg must give", "#2ECC71"),
        ("Drazen/Tabellini/Tsebelis\nPolitical Economy", "M12 Polrisk", "✅ Oct20",
         "Veto player, PolEcon payoff\npResist + polEconAdj", "#FF9800"),
    ]

    # 2 rows, 7 cols layout
    cols = 7
    for idx, (concept, module, status, signal, color) in enumerate(gt_items):
        row = idx // cols
        col = idx % cols
        x0 = col * 1.72 + 0.02
        y0 = 3.9 - row * 2.2
        w, h = 1.68, 2.0

        rect = plt.Rectangle((x0, y0-h+0.1), w, h, facecolor=color+"22",
                              edgecolor=color, linewidth=1.0, zorder=2)
        ax.add_patch(rect)
        ax.text(x0 + w/2, y0 - 0.1, concept, color="white", fontsize=6.2,
                ha="center", va="top", fontweight="bold", multialignment="center")
        ax.text(x0 + w/2, y0 - 0.6, f"[{module}]", color=color, fontsize=6.0,
                ha="center", va="top", multialignment="center")
        ax.text(x0 + w/2, y0 - 0.9, status.replace("✅","[OK]"), color="#2ECC71", fontsize=5.8,
                ha="center", va="top")
        ax.text(x0 + w/2, y0 - 1.2, signal, color="#CCCCCC", fontsize=5.4,
                ha="center", va="top", multialignment="center")

    ax.text(6.0, 4.4, "GAME THEORY COVERAGE — Dexter Nov 2026 (~100%)",
            color="#F5C518", fontsize=11, ha="center", fontweight="bold")
    fig.tight_layout(pad=0.2); return fig

# ════════════════════════════════════════════════════════════════════════════
#  BUILD PRESENTATION
# ════════════════════════════════════════════════════════════════════════════
prs = Presentation()
prs.slide_width  = Inches(13.33)
prs.slide_height = Inches(7.5)
TOTAL = 16

# ── SLIDE 1: Cover ───────────────────────────────────────────────────────────
s = add_slide(prs)
add_rect(s, 0, 0, 13.33, 1.4, C_ACCENT)
add_textbox(s, "DEXTER INTEL BRIEF", 0.5, 0.1, 10, 0.55,
            font_size=36, bold=True, align=PP_ALIGN.LEFT)
add_textbox(s, "Indonesia Sovereign Stress Monitor | 4 Desember 2026",
            0.5, 0.75, 10, 0.5, font_size=16)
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
    col = C_WHITE if i not in (0,1) else C_GOLD if i==0 else RGBColor(0xFF,0xAA,0xAA)
    add_textbox(s, b, 0.5, 2.6+i*0.57, 10, 0.5, font_size=13, color=col)
fig_g = mk_scd_gauge(72); img_g = fig_to_image(fig_g); plt.close(fig_g)
s.shapes.add_picture(img_g, Inches(10.0), Inches(1.9), Inches(3.1), Inches(1.8))
add_textbox(s, "Sadasa Research  •  github.com/uradn/dex_indonesia",
            0.5, 7.1, 8, 0.3, font_size=9, color=C_LGRAY)
add_slide_number(s, 1, TOTAL)
add_notes(s, """COVER — Dec 4 2026
SCD 72% RED = 5/13 cross-confirmed. Thesis #15 triggered Day 17 (armed Sep 22, triggered ~Nov 17).
Key alert: FOMC Dec 9 +25bps is a done deal (CME 95%). BI already pre-empted with Nov +25bps (6.00%).
Danantara Annual Report confirmed 86.7% offshore — this is a new M6 transmission channel.
Pandu Sjahrir mundur efektif Nov 30 — removes primary MSCI engagement champion, bias P(rev) down from 12% to 8-10%.""")

# ── SLIDE 2: Executive Summary ───────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Executive Summary", "Dec 3 2026 Morning Check")
add_footer(s); add_slide_number(s, 2, TOTAL)
kpis = [
    ("SCD Score","72%","RED","M: 10·11·12·3·4 ≥ RED/ORANGE"),
    ("CDS 5Y","104 bps","↑ from 91 (Sep)","Target: 192bps | +88bps remaining"),
    ("USD/IDR","18,410","Record high","Target: 20,327 | +10.4%"),
    ("SBN 10Y","7.786%","↑ from 7.112 (Jan)","Target: 9.11% | +132bps"),
]
for i, (title, val, change, detail) in enumerate(kpis):
    x = 0.3 + i*3.2
    add_rect(s, x, 1.0, 2.9, 2.2, C_PANEL, C_ACCENT)
    add_textbox(s, title, x+0.1, 1.05, 2.7, 0.35, font_size=10, color=C_LGRAY)
    add_textbox(s, val,   x+0.1, 1.45, 2.7, 0.55, font_size=22, bold=True, color=C_ACCENT)
    add_textbox(s, change,x+0.1, 1.95, 2.7, 0.3,  font_size=10, color=C_GOLD)
    add_textbox(s, detail,x+0.1, 2.3,  2.7, 0.75, font_size=8.5, color=C_LGRAY)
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
    add_textbox(s, ev, 0.3, 3.4+i*0.47, 12.5, 0.42, font_size=10, color=col)
add_notes(s, """EXECUTIVE SUMMARY
4 KPIs at top show Thesis #15 tracking: CDS +13bps since Sep arm, IDR +881 from baseline, SBN +67bps.
5 RED/ORANGE modules: M3 FX (Morris-Shin ATTACK ZONE active, DC−AC = +31), M10 Fiscal (100/100 subsidi blow-through),
M11 (B50 mandate + 7 pangan items), M12 (Pandu exit + PHK 90k), M4 Commodity (Brent $91.8 near $100 threshold).
Dec 3 morning check: 51 fresh indicators, 0 critical stale.""")

# ── SLIDE 3: Research Methodology ────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Dexter: Research Methodology & Data Architecture",
               "13 engines · 50+ indicators · 6-crisis backtest · Daily auto-brief")
add_footer(s); add_slide_number(s, 3, TOTAL)

fig_meth = mk_methodology_diagram()
img_meth = fig_to_image(fig_meth); plt.close(fig_meth)
s.shapes.add_picture(img_meth, Inches(0.2), Inches(1.0), Inches(12.9), Inches(4.2))

# Bottom row: key methodology principles
principles = [
    ("MULTI-SOURCE\nFRESHNESS GATE", "Data staleness scoring per source (1d/7d/30d TTL). Engine emits LOW CONFIDENCE banner if any tier-1 source >threshold stale."),
    ("WALK-FORWARD\nBACKTEST", "6 historical crisis events (2013–2023). No lookahead bias. Z-scores computed from data only up to date t. 100% hit rate, 173d avg YELLOW lead."),
    ("ENV OVERRIDE\nPATTERN", "When auto-fetch fails (BI firewall, OJK WAF, IDX Cloudflare), env var always-wins: BI_DNDF, SBN_FOREIGN_OWNERSHIP_PCT, MSCI_CLASSIFICATION_STATUS, etc."),
    ("CRON AUTO-\nDELIVERY", "daily 08:00 WIB (morning brief), Mon 07:00 (weekly deep dive), 1st month 08:00 (monthly + backtest). Thesis check Mon 07:30 for T+3/6/12 milestones."),
]
for i, (title, desc) in enumerate(principles):
    x = 0.2 + i*3.3
    add_rect(s, x, 5.3, 3.1, 2.1, C_PANEL, C_GOLD)
    add_textbox(s, title, x+0.1, 5.35, 2.9, 0.5, font_size=9, bold=True, color=C_GOLD)
    add_textbox(s, desc,  x+0.1, 5.85, 2.9, 1.4, font_size=7.5, color=C_LGRAY)
add_notes(s, """RESEARCH METHODOLOGY
Data pipeline: 6 primary sources → 13 independent engine modules → weighted SCD aggregation.
Key design decisions:
1. Each module runs independently with its own data freshness gate.
2. Game theory logic (Morris-Shin, Calvo, D-D) adds non-linear stress amplification.
3. Backtest on 6 Indonesian crises validates that signal fires 173 days BEFORE peak — not coincident.
4. Walk-forward means no data snooping: each historical signal uses only past data at that date.
5. Env override pattern used for 12+ indicators where government firewalls block auto-scrape.
6. Daily cron delivers WhatsApp brief via Baileys gateway — no manual intervention needed.""")

# ── SLIDE 4: Framework ───────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Dexter Framework: 13-Module SCD Architecture",
               "4 Desember 2026 | Sadasa Research")
add_footer(s); add_slide_number(s, 4, TOTAL)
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
cols = [(0.2,1.0),(4.5,1.0),(8.8,1.0)]
for i, (code, name, desc) in enumerate(modules):
    col_idx = i//5; row_idx = i%5
    if col_idx >= len(cols): col_idx=2; row_idx=i-10
    cx, cy = cols[col_idx]
    y = cy + row_idx*1.1
    add_rect(s, cx, y, 4.0, 0.95, C_PANEL, C_LGRAY)
    add_textbox(s, f"{code}: {name}", cx+0.1, y+0.05, 3.8, 0.35, font_size=11, bold=True, color=C_GOLD)
    add_textbox(s, desc, cx+0.1, y+0.42, 3.8, 0.45, font_size=7.5, color=C_LGRAY)
    add_textbox(s, f"wt {weights[i]:.0%}", cx+3.3, y+0.05, 0.7, 0.3, font_size=8,
                color=C_ACCENT, align=PP_ALIGN.RIGHT)
add_notes(s, """FRAMEWORK — 13 MODULES
SCD = Σ(module_score × weight), weights sum to 1.00. FX Defense heaviest at 0.16 (systemic spillover).
Key non-linearity: Schelling amplifier fires if 5+ RED modules → convex escalation, cap 1.70×.
Impossible Trinity flag: M3>45 + M10>65 + M5>60 simultaneously = one leg must break.
SSS 3-phase: stable → silent_crisis → active_transmission. Thesis #14 and #15 both confirmed active_transmission.
M3 FX heaviest weight because: Indonesia 2013/2018/2020/2023 crises all manifested via FX channel first.""")

# ── SLIDE 5: Current State ───────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Current State — Dec 3 2026", "SCD 72% RED | 5/13 modules cross-confirmed")
add_footer(s); add_slide_number(s, 5, TOTAL)
scores = dict(m1=25,m2=36,m3=77,m4=73,m5=37,m6=48,m7=17,m8=45,m9=10,m10=100,m11=100,m12=91,m13=5)
fig_m = mk_module_bar(scores); img_m = fig_to_image(fig_m); plt.close(fig_m)
s.shapes.add_picture(img_m, Inches(0.2), Inches(1.0), Inches(7.0), Inches(5.5))
fig_g2 = mk_scd_gauge(72); img_g2 = fig_to_image(fig_g2); plt.close(fig_g2)
s.shapes.add_picture(img_g2, Inches(7.5), Inches(1.0), Inches(2.8), Inches(1.6))
kv = [("IHSG","5,413","A/D 1.00"),("Brent","$91.8/bbl","Hormuz 8%"),
      ("Reserves","$146.8B","eff $138.8B"),("Inflation","3.23% Oct","VF 5.81%")]
for i, (k, v, sub) in enumerate(kv):
    x = 7.5 + (i%2)*2.7; y = 2.8 + (i//2)*1.5
    add_rect(s, x, y, 2.5, 1.3, C_PANEL, C_LGRAY)
    add_textbox(s, k, x+0.1, y+0.07, 2.3, 0.3, font_size=9, color=C_LGRAY)
    add_textbox(s, v, x+0.1, y+0.4,  2.3, 0.4, font_size=16, bold=True)
    add_textbox(s, sub, x+0.1, y+0.9, 2.3, 0.3, font_size=8, color=C_GOLD)
add_notes(s, """CURRENT STATE — Dec 3 2026 Morning Check
RED modules (≥65): M3 FX 77, M4 Commodity 73, M10 Fiscal 100, M11 Dom Pressure 100, M12 Polrisk 91
ORANGE modules (45–64): M8 Banking 45
YELLOW modules (25–44): M2 Sovereign 36, M5 Foreign Flow 37, M6 Narrative 48
GREEN modules (<25): M1 BoP 25, M7 ASEAN RV 17, M9 Mkt Stress 10, M13 ULN 5

5/13 cross-confirmed = transmission underway.
SCD 72% = Schelling amplifier active (5 RED modules), cap 1.70× partially engaged.
Compare: Oct 27 peak was 93%. Dec 3 at 72% — relief from Brent $110→$91.8 and CDS $119→$104.""")

# ── SLIDE 6: Dashboard Live View ─────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Dashboard — Live View (localhost:6080)",
               "Main · Big Short · R&R · Ownership panels")
add_footer(s); add_slide_number(s, 6, TOTAL)

# 4 screenshots in 2×2 grid
screenshots = [
    (f"{SCREENSHOTS}/dashboard-main.png", "Main Dashboard (/)", 0.2, 1.0, 6.4, 3.1),
    (f"{SCREENSHOTS}/dashboard-bs.png",   "Big Short /bs",      6.7, 1.0, 6.4, 3.1),
    (f"{SCREENSHOTS}/dashboard-rr.png",   "R&R / G-G /rr",      0.2, 4.2, 6.4, 3.1),
    (f"{SCREENSHOTS}/dashboard-ownership.png","MSCI Ownership /ownership", 6.7, 4.2, 6.4, 3.1),
]
for path, label, l, t, w, h in screenshots:
    add_image_safe(s, path, l, t, w, h)
    add_rect(s, l, t, w, 0.28, RGBColor(0x0,0x0,0x0))
    add_textbox(s, label, l+0.1, t+0.03, w-0.2, 0.22, font_size=8.5, bold=True, color=C_GOLD)
add_notes(s, """DASHBOARD — 4 PANELS
localhost:6080 serves 4 primary views:

/ (Main): 13-module panels, charts, SCD gauge. Each module shows real engine score from macro_scores DB table.
  Scores written by saveModuleScore() after every morning-check run. Not proxied — actual engine outputs.

/bs (Big Short): Bursy-mode contrarian tracker. Shows:
  - Divergence scanner (5 ranked gaps from current thesis divergences)
  - Trigger monitor (ARMED/TRIGGERED/KILLED status)
  - Transmission chain (7 nodes colored by module stress)
  - EV calculator, historical analog, kill switch status

/rr (R&R / Greenspan-Guidotti): IMF reserve adequacy framework.
  - 7 R&R signals live
  - G-G ratio = effective reserves / 12-mo external debt service

/ownership: MSCI ownership panel. Shows MSCI reform condition status chips.
  5 Fernandez conditions (OJK Board / Investor Comms / HSC Rules / LQ45 / Criminal).
  All currently PENDING as of Dec 3 2026.""")

# ── SLIDE 7: FOMC ────────────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "FOMC Analysis — December 9, 2026 Meeting",
               "Fed Chair: Kevin Warsh | PCE 3.4% | Jobs +165k")
add_footer(s); add_slide_number(s, 7, TOTAL)
fig_f = mk_fomc_dots(); img_f = fig_to_image(fig_f); plt.close(fig_f)
s.shapes.add_picture(img_f, Inches(0.2), Inches(1.05), Inches(7.5), Inches(3.9))
fomc_pts = [
    ("KEPUTUSAN DEC 9",  "+25bps → 4.00–4.25%", C_ACCENT),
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
    y = 1.5 + i*0.65
    add_textbox(s, f"• {k}:", 8.0, y, 2.5, 0.55, font_size=9, bold=True, color=C_LGRAY)
    add_textbox(s, v, 10.0, y, 3.0, 0.55, font_size=9, color=col)
add_notes(s, """FOMC DEC 9 2026
Chair Warsh replaced Powell (Sep 2025 nomination, confirmed Jan 2026). More hawkish on inflation.
PCE 3.4% = still 140bps above 2% target. Services inflation sticky. Fed can't cut until 2027 H2 at earliest.
Mirae base: 3 more hikes in 2027 (Jan, Mar, Apr) → 4.75% by end-Q2 2027.
Key for Indonesia:
1. BI-Fed spread narrows each hike → carry advantage shrinks → IDR pressure
2. SRBI was marketed to foreign investors partly on yield premium. If spread narrows to <100bps, rolloff accelerates.
3. Dot plot revision up = signal that "higher for longer" is now consensus, not Waller outlier.""")

# ── SLIDE 8: BI RDG ─────────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Bank Indonesia RDG — 2026 Cycle & Q1 2027 Outlook",
               "Gov. Destry Damayanti | +125bps cumulative 2026 | BI Rate 6.00%")
add_footer(s); add_slide_number(s, 8, TOTAL)
fig_b = mk_bi_rate(); img_b = fig_to_image(fig_b); plt.close(fig_b)
s.shapes.add_picture(img_b, Inches(0.2), Inches(1.05), Inches(7.5), Inches(3.9))
bi_pts = [
    ("Hike terakhir","Nov 17-18: +25bps → 6.00%", C_ACCENT),
    ("Total 2026","+125bps (May 25bps off-cycle + Jun + Nov + 2×lain)", C_GOLD),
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
    y = 1.5 + i*0.60
    add_textbox(s, f"• {k}:", 8.0, y, 2.6, 0.5, font_size=8.5, bold=True, color=C_LGRAY)
    add_textbox(s, v, 10.0, y, 3.1, 0.5, font_size=8.5, color=col)
add_notes(s, """BI RDG CYCLE 2026
Destry Damayanti dilantik 2 Sep 2026 (Keppres 92/P/2026) setelah Perry Warjiyo mundur Agustus.
+125bps kumulatif 2026 = strongest tightening cycle since 2013 taper tantrum (+175bps).
CRITICAL: RATBI 2027 mengasumsikan IDR 17,800-18,200. Per Dec 3, IDR sudah 18,410 = di atas asumsi.
Ini artinya jika IDR tidak reverting, BI akan revise RATBI asumsi saat Februari RDG.
CCR (Cross Currency Repo) adalah instrumen baru: bank bisa repo aset dalam IDR dan terima USD.
Desain untuk mengurangi USD scarcity di domestik tanpa menguras cadev langsung.
Term premium saat ini: market ~1.71% (SBN 7.712% − BI 6.00%) vs APBN assumption 0.90% — 81bps above plan.""")

# ── SLIDE 9: Q1 2027 Outlook ─────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Q1 2027 Outlook — 3 Scenarios", "Mirae Asset + Kuartal Capital + BNP Paribas")
add_footer(s); add_slide_number(s, 9, TOTAL)
fig_q = mk_q1_scenario(); img_q = fig_to_image(fig_q); plt.close(fig_q)
s.shapes.add_picture(img_q, Inches(0.2), Inches(1.05), Inches(7.3), Inches(3.6))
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
    y = 1.45 + i*1.08
    add_rect(s, 7.6, y, 0.55, 0.9, C_ACCENT)
    add_textbox(s, m, 7.65, y+0.2, 0.45, 0.4, font_size=12, bold=True, align=PP_ALIGN.CENTER)
    add_textbox(s, f"◆ {e1}", 8.2, y+0.03, 4.8, 0.4, font_size=8, color=C_WHITE)
    add_textbox(s, f"◇ {e2}", 8.2, y+0.47, 4.8, 0.37, font_size=8, color=C_LGRAY)
add_rect(s, 0.2, 4.75, 7.3, 2.6, C_PANEL, C_LGRAY)
sc_data = [
    ("RELIEF (15%)","Fed stops 4.25%","BI holds 6.00%","IDR ~18,600","SBN 8.00%","Unlikely MSCI confirm","#2ECC71"),
    ("BASE (55%)",  "Fed → 4.75%",    "BI → 6.50%",    "IDR ~19,500","SBN 8.75%","Fitch −1 notch",      "#F5C518"),
    ("SQUEEZE (30%)","Fed → 5.00%+", "BI → 7.00%",    "IDR 20,500+","SBN 9.70%","2 agencies downgrade","#E83A3A"),
]
hdrs = ["Scenario","Fed","BI","IDR","SBN 10Y","Rating"]
add_textbox(s, "  |  ".join(hdrs), 0.3, 4.82, 7.1, 0.3, font_size=8, bold=True, color=C_GOLD)
for i, row in enumerate(sc_data):
    *cells, col = row
    y = 5.2 + i*0.7
    for j, cell in enumerate(cells):
        x = 0.3 + j*1.15
        add_textbox(s, cell, x, y, 1.1, 0.6, font_size=8,
                    color=RGBColor(*bytes.fromhex(col.lstrip("#"))))
add_notes(s, """Q1 2027 OUTLOOK
Key convergence risk in Q1: Fitch downgrade (March) + FOMC hike (March) + BI response (March RDG) happening in same week.
Squeeze scenario (30%): requires 3-shock simultaneous hit — feasible but not base case.
SRBI rolloff: approximately Rp154.5T in foreign holdings mature Apr-Jul. BI would need to offer new issuance at higher coupon to retain.
If BI raises SRBI coupon to retain → fiscal cost increases. If BI lets rolloff → USD outflow of ~$8.4B in 4 months.
Fitch watch: Indonesia BBB/Stable (pre-2026). +125bps BI Rate + IDR depreciation + deficit above 3% threshold = 3 of 4 Fitch downgrade criteria met.
Only defense: GDP still >5% and primary balance not deeply negative.""")

# ── SLIDE 10: Thesis #15 ─────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Thesis #15 — Day 17 TRIGGERED",
               "Armed Sep 22 · Triggered ~Nov 17 · T+90=Feb 14 2027")
add_footer(s); add_slide_number(s, 10, TOTAL)
fig_th = mk_thesis_trajectory(); img_th = fig_to_image(fig_th); plt.close(fig_th)
s.shapes.add_picture(img_th, Inches(0.2), Inches(1.05), Inches(10.0), Inches(3.2))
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
    add_textbox(s, k,    x+0.1, 4.9,  2.7, 0.3, font_size=11, bold=True, color=C_GOLD)
    add_textbox(s, crit, x+0.1, 5.2,  2.7, 0.35, font_size=7.5, color=C_LGRAY)
    add_textbox(s, status, x+0.1, 5.6, 2.7, 0.25, font_size=8, bold=True, color=col)
add_rect(s, 0.2, 6.1, 12.9, 0.85, RGBColor(0x20,0x20,0x10), C_GOLD)
add_textbox(s,
    "⚡ REVALIDASI Des 2026: DIM 86.7% offshore (+USD7.65B state capital tidak masuk IDN) = transmission channel baru. "
    "USDIDR target: 20,327–20,500 range; CDS base 192bps + bear 220–240bps jika Fitch downgrade; SBN 9.11% unchanged.",
    0.3, 6.15, 12.5, 0.75, font_size=9, color=C_GOLD)
add_notes(s, """THESIS #15 — REVALIDATED Dec 4 2026
Armed Sep 22 2026 (SCD 43% YELLOW, pre-trigger).
Triggered ~Nov 17 2026 (SCD crossed 65% threshold, Day 17 from arm).
T+90 = Feb 14 2027 (first formal milestone check).

NEW TRANSMISSION CHANNEL (DIM offshore):
- USD7.65B = 1.4× annual IDX foreign net sell
- State capital (100% sovereign-owned) placed 86.7% offshore DURING worst IHSG year in history
- Confidence channel: "negara sendiri tidak percaya IDX" → risk premium widening
- Fitch DIM BBB/Negative: "virtually certain" government support → contingent liability ~Rp30-70T equiv
- East Asia Forum "Impossible Trinity": 3 incompatible DIM mandates

Kill switches all inactive. KS#4 (3-signal): CDS 104bps fails s1 threshold (must be <75bps).""")

# ── SLIDE 11: MSCI ───────────────────────────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "MSCI Standalone Consultation — Timeline & Signals",
               "P(downgrade)=88% | P(reversal)=12% | Decision Jun 30 2027")
add_footer(s); add_slide_number(s, 11, TOTAL)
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
    x = 0.3 + pct*12.5
    col = C_GREEN if pct<=0.30 else (C_GOLD if pct<=0.65 else C_ACCENT)
    add_rect(s, x-0.07, 1.06, 0.14, 0.18, col)
    y_off = 1.3 if milestones.index((label,event,pct))%2==0 else 0.3
    add_textbox(s, label+"\n"+event, x-0.5, y_off if y_off>1 else 0.3, 1.0, 0.75,
                font_size=7, color=col, align=PP_ALIGN.CENTER)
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
    y = 2.55 + i*0.47
    add_rect(s, 0.2, y, 0.3, 0.38, C_LGRAY)
    add_textbox(s, str(i+1), 0.25, y+0.07, 0.2, 0.25, font_size=10, bold=True, color=C_PANEL, align=PP_ALIGN.CENTER)
    add_textbox(s, desc, 0.6, y+0.05, 5.4, 0.3, font_size=8.5, color=C_WHITE)
    col_s = C_GREEN if status=="MET" else (C_GOLD if status=="PARTIAL" else C_LGRAY)
    add_textbox(s, f"[{status}]", 5.7, y+0.05, 0.6, 0.3, font_size=8, bold=True, color=col_s)
add_rect(s, 6.5, 2.1, 6.6, 3.1, C_PANEL, C_GOLD)
add_textbox(s, "P(reversal) FORMULA", 6.6, 2.15, 6.3, 0.3, font_size=10, bold=True, color=C_GOLD)
p_lines = [
    "base = 1 − (0.85 + 0.10 × consultationProgress)",
    "consultProgress = 25% → base ≈ 12.5%",
    "+ met×7pp + partial×3pp + 5pp(Fernandez Nov10)",
    "Current: 0 met, 0 partial → P(rev) = 12% auto",
    "",
    "⚠ PANDU MUNDUR BIAS:",
    "Pandu = primary MSCI engagement champion",
    "• Bertemu Fernandez NY Sep 2026",
    "• Bangkok roundtable Oct 13 2026",
    "Departure → engagement gap → 8–10%",
    "",
    "Nov 30 Rebalancing (ACTUAL):",
    "• BRPT+BRMS deleted Standard Index",
    "• 6 SmCap deleted (AVIA CTRA MTEL etc)",
    "• Outflow: ~$0.07B Rp1.2T",
]
for i, line in enumerate(p_lines):
    col = C_WHITE if not line.startswith("⚠") else C_ACCENT
    col = C_GOLD if line.startswith("Nov 30") else col
    add_textbox(s, line, 6.6, 2.5+i*0.3, 6.2, 0.28, font_size=8, color=col)
add_notes(s, """MSCI STANDALONE CONSULTATION
MSCI launched out-of-cycle Standalone consultation Oct 15 2026 — unprecedented speed (usually annual cycle).
Trigger: free-float exclusions + HSC controversies + multiple major stocks suspended/manipulated.

5 Reform conditions dari Fernandez-Prabowo call (Ray Dalio brokered, Nov 10 2026):
1. DK OJK political affiliates removed
2. Better foreign investor communication
3. Clearer HSC disclosure rules
4. Transparent LQ45 criteria
5. Criminal cases beyond largest names

None confirmed as of Dec 3 2026. Each MET = +7pp to P(reversal) formula.
Pandu mundur impact: he was the only Danantara leader actively dialoging with MSCI.
Timeline: consultation closes Apr 30 → decision Jun 30 → implementation Sep-Dec 2027 (if downgrade).""")

# ── SLIDE 12: APPENDIX A — Danantara 3-Layer ─────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Appendix A: Danantara — 3-Layer Structure & LK Analysis",
               "Annual Report 2025 | BPK LKPP kepatuhan | Fitch BBB/Neg")
add_footer(s); add_slide_number(s, 12, TOTAL)
layers = [
    ("LAYER 1 — BPI DANANTARA","Badan (bukan PT) · Didirikan 24 Feb 2025 · Pemilik 100% DAM+DIM\nPengarah strategis · Menerima dividen: Rp79.99T dari DAM",0,"#1565C0"),
    ("LAYER 2a — PT DAM (Holding Operasional)","ex-PT BKI · Didirikan 23 Mei 2025 · Restrukturisasi/streamlining BUMN\n~50 BUMN induk → 1,074 total entitas · Terima dividen BUMN Rp131.4T",1,"#2d6a4f"),
    ("LAYER 2b — PT DIM (Holding Investasi)","Didirikan 28 Jul 2025 · Active investment publik+privat · AUM Rp162T\n86.7% offshore (US 39.6%, IDN 13.3%) · Fitch BBB/Negative",1,"#7B1FA2"),
    ("LAYER 3 — ~1,074 BUMN/Entitas","844 induk (Apr 2025) → ~1,074 inc. anak cucu · Target: 250-300\nAset total Rp11,607T (after eliminasi transaksi inter-entitas)",2,"#5D4037"),
]
for i, (title, desc, indent, col) in enumerate(layers):
    x = 0.2 + indent*0.7; y = 1.05 + i*1.5
    rgb = tuple(bytes.fromhex(col.lstrip("#")))
    add_rect(s, x, y, 6.3-indent*0.5, 1.3, RGBColor(*rgb), C_WHITE)
    add_textbox(s, title, x+0.1, y+0.07, 6.1-indent*0.5, 0.35, font_size=9.5, bold=True)
    add_textbox(s, desc,  x+0.1, y+0.5,  6.1-indent*0.5, 0.65, font_size=8, color=C_LGRAY)
fig_p = mk_dim_portfolio_pie(); img_p = fig_to_image(fig_p); plt.close(fig_p)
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
    col = C_ACCENT if ("BPK" in line or "PP 15" in line) else C_WHITE
    add_textbox(s, line, 6.9, 4.95+i*0.37, 6.1, 0.33, font_size=8, color=col)
add_notes(s, """DANANTARA 3-LAYER STRUCTURE
Legal basis:
- BPI Danantara: UU 16/2025, bukan PT — tidak wajib RUPS, tidak wajib publish LK seperti Tbk.
- PT DAM: PP 15/2025 (ex-PT BKI Persero). Menerima pengalihan saham dari Kementerian BUMN.
- PT DIM: PP 16/2025. Fungsi investasi aktif, satu-satunya entitas yang bisa utang.

BPK LKPP 2025 kepatuhan finding (hal. 128-132):
- "Cucu" issue: UU mensyaratkan BPI pegang langsung 99% saham Seri B BUMN.
  Realita: BUMN-BUMN dipegang oleh PT DAM (anak), bukan BPI (induk).
  PP 15/2025 tidak selaras dengan UU 16/2025.
- Pengalihan saham: DIM (22 Des 2025) dan DAM (5 Jan 2026) dialihkan via perjanjian/kontrak,
  bukan via PP sebagaimana UU 16/2025 Pasal 4A ayat 2 mensyaratkan.

Annual Report 2025 PDF: https://d19ypesdspgr78.cloudfront.net/1020/Laporan-Tahunan-2025-Danantara-Indonesia.pdf
Full LK+CALK tidak dipublikasikan sebagai dokumen terpisah (berbeda dari Annual Report).""")

# ── SLIDE 13: APPENDIX A (cont) — Dividend Flow ──────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Appendix A (cont): Danantara Dividen → APBN = Rp0",
               "Suahasil Oct 8 2026: 'tidak ada dividen Danantara di APBN 2026 dan 2027'")
add_footer(s); add_slide_number(s, 13, TOTAL)
fig_wf = mk_danantara_waterfall(); img_wf = fig_to_image(fig_wf); plt.close(fig_wf)
s.shapes.add_picture(img_wf, Inches(0.2), Inches(1.05), Inches(7.2), Inches(3.6))
div_pts = [
    ("Alur aktual 2025","BUMN → DAM: Rp131,4T | DAM → BPI: Rp79,99T",C_WHITE),
    ("Modal ke DIM","BPI → DIM: Rp70T (capital injection, bukan dividen)",C_GOLD),
    ("Net di BPI","Hanya ~Rp10T — tidak cukup untuk setorkan ke negara",C_LGRAY),
    ("→ APBN","Rp0 — dikonfirmasi Suahasil (8 Okt 2026, Kempinski)",C_ACCENT),
    ("Purbaya claim","Rp120T ke APBN — DITOLAK Danantara, dibantah Suahasil",C_LGRAY),
    ("PP Pasal 3H ayat 4","Belum terbit — mekanisme hukum setorkan ke negara TIDAK ADA",C_ACCENT),
    ("LKPP 2025 (BPK)","Pre-UU 16: dividen mengalir lewat DAM, bukan BPI langsung",C_GOLD),
    ("2026–2027","APBN tidak mencatat dividen Danantara — bukan masalah baru",C_WHITE),
]
add_rect(s, 7.6, 1.0, 5.5, 0.35, C_ACCENT)
add_textbox(s, "DIVIDEN TIMELINE", 7.7, 1.05, 5.3, 0.25, font_size=10, bold=True)
for i, (k, v, col) in enumerate(div_pts):
    y = 1.5 + i*0.63
    add_textbox(s, f"• {k}:", 7.7, y, 2.3, 0.55, font_size=8.5, bold=True, color=C_LGRAY)
    add_textbox(s, v, 9.6, y, 3.4, 0.55, font_size=8.5, color=col)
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
    row_y = 5.1 + i*0.3
    bg_col = C_PANEL if i%2==0 else C_BG
    add_rect(s, 0.2, row_y, 7.2, 0.28, bg_col)
    add_textbox(s, k,    0.3, row_y+0.03, 2.5, 0.22, font_size=7.5, color=C_LGRAY)
    add_textbox(s, v,    2.9, row_y+0.03, 2.2, 0.22, font_size=8,   bold=True)
    add_textbox(s, note, 5.1, row_y+0.03, 2.1, 0.22, font_size=7,   color=C_LGRAY)
add_notes(s, """DANANTARA DIVIDEN → APBN = Rp0
Controversy: Purbaya Yudho Sadewa (mantan Ketua LPS) klaim Danantara akan setorkan Rp120T ke APBN.
Dibantah langsung oleh Suahasil Nazara (Oct 8 2026, Kempinski): "tidak ada".
Dibantah juga oleh Danantara sendiri (rilis resmi).

Alasan struktural mengapa Rp0:
1. BPI menerima Rp79.99T dari DAM — tapi langsung inject Rp70T ke DIM sebagai modal.
2. Net BPI = ~Rp10T — tidak cukup untuk dividend ke negara.
3. PP Pasal 3H ayat 4 (mekanisme setorkan ke negara) belum terbit per Des 2026.
4. APBN 2026 dan APBN 2027 tidak mencatat pos dividen dari Danantara.

Ini berdampak ke M10 Fiscal: revenue shortfall risk. Purbaya assumption Rp120T dipakai beberapa analis
sebagai "off-budget revenue." Jika tidak terealisasi, fiskus tertekan lebih.""")

# ── SLIDE 14: APPENDIX C — Game Theory ───────────────────────────────────────
s = add_slide(prs)
add_header_bar(s, "Appendix C: Game Theory — Strategic Behavior Engine (~100%)",
               "13 konsep implementasi Nov 2026 | M3·M5·M6·M8·M10·M12·SCD")
add_footer(s); add_slide_number(s, 14, TOTAL)

fig_gt = mk_gt_coverage(); img_gt = fig_to_image(fig_gt); plt.close(fig_gt)
s.shapes.add_picture(img_gt, Inches(0.1), Inches(0.95), Inches(13.1), Inches(5.0))

add_textbox(s,
    "GT Coverage: Sep 2026 ~51% → Oct ~65% → Nov 2 ~100% | Remaining: 3rd-gen balance sheet (SULNI FX-hedging, Jun 2027)",
    0.2, 6.1, 12.9, 0.4, font_size=8.5, color=C_LGRAY)
add_notes(s, """GAME THEORY IMPLEMENTATION — 13 CONCEPTS
SCD is NOT just a statistical aggregation — it embeds strategic behavior logic where one actor's output
affects another's beliefs and actions (Schelling 1960 / Cooper-John 1988 strategic complementarity).

Key non-linearities implemented:
1. Morris-Shin: BI doesn't capitulate because reserves run out — it capitulates when enough speculators
   BELIEVE it will capitulate. DC vs AC balance tracks this coordination failure.
2. Diamond-Dybvig: bank run equilibrium can be rational even without fundamental insolvency.
   5 conditions matrix; ≥3/5 = run coordination elevated.
3. Calvo debt trap: when r−g > primary balance, self-fulfilling rollover crisis becomes rational.
   Current trap_metric = 4.49pp SEVERE.
4. Bayesian credibility (Sobel cheap-talk): BI and Kemenkeu credibility updated from announcement outcomes DB.
   27 historical outcomes seeded. Prior P(BI credible) ~50% based on last 4 announcements.
5. Schelling convex amplifier: 6th RED module contributes MORE than 3rd RED module.
   Reflects non-linear systemic contagion — one crisis triggers next.
6. Impossible Trinity: when M3+M10+M5 all stressed simultaneously, one leg MUST give (Mundell-Fleming).

Ref: docs/GAME_THEORY_KAJIAN.md""")

# ── SLIDE 15: APPENDIX B — Q1 2027 Scenario Detail ───────────────────────────
s = add_slide(prs)
add_header_bar(s, "Appendix B: Q1 2027 Scenario Detail",
               "Sources: Mirae Asset Macro Outlook 2027 | Kuartal Capital | BNP Paribas")
add_footer(s); add_slide_number(s, 15, TOTAL)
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
      "MSCI + 2 agency downgrades + faster SRBI outflows converge",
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
    x = 0.2 + i*4.35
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
        add_textbox(s, f"▶ {o}", x+0.1, 4.5+j*0.47, 3.9, 0.42, font_size=7.5, color=RGBColor(*rgb))
add_notes(s, """Q1 2027 SCENARIO DETAIL — Key Assumptions
RELIEF (15%): Requires US economy to slow enough that Fed pauses. Biden-era soft landing narrative.
  Key signal to watch: US unemployment crossing 4.5% threshold → Fed recalibrates.
  For Indonesia: MSCI reversal requires all 5 Fernandez conditions met before Apr 30 consultation closes.
  Current status: 0/5 met. Very unlikely for relief to fully materialize.

BASE (55%): Fed hiking + MSCI downgrade + Fitch −1 = three independent pressures that all have
  > 50% probability individually. Correlation between them increases joint probability.
  SRBI rolloff = Rp154.5T in roughly 4 months = forced dollar demand. BI has 3 tools:
  (a) Issue new SRBI at higher coupon (fiscal cost), (b) Let IDR depreciate, (c) Sell FX reserves.

SQUEEZE (30%): Requires simultaneous multi-shock. Historically: Indonesia 2018 came close (~-15.8% IDR).
  2026-2027 fundamentals are weaker than 2018: deficit higher, reserves lower (eff.), MSCI headwind new.
  Tail: Fitch + Moody's both downgrade (possible if deficit >4% GDP).""")

# ── SLIDE 16: Back Cover ──────────────────────────────────────────────────────
s = add_slide(prs)
add_rect(s, 0, 0, 13.33, 7.5, C_ACCENT)
add_textbox(s, "DEXTER INTEL", 0.5, 2.0, 12.0, 1.0, font_size=48, bold=True,
            align=PP_ALIGN.CENTER)
add_textbox(s, "Indonesia Sovereign Stress Monitor", 0.5, 3.1, 12.0, 0.6,
            font_size=22, align=PP_ALIGN.CENTER)
add_textbox(s, "4 Desember 2026  |  SCD 72% RED  |  Sadasa Research",
            0.5, 3.8, 12.0, 0.4, font_size=14, align=PP_ALIGN.CENTER,
            color=RGBColor(0xFF,0xAA,0xAA))
add_textbox(s, "github.com/uradn/dex_indonesia", 0.5, 6.8, 12.0, 0.4,
            font_size=11, align=PP_ALIGN.CENTER, color=RGBColor(0xFF,0xAA,0xAA))
add_notes(s, """BACK COVER
Contact: victor@sadasa.id
Repository: github.com/uradn/dex_indonesia (private fork of virattt/dexter)
Data freshness: 51 fresh indicators, 0 critical stale as of Dec 3 2026 morning check.
Next milestone: Thesis #15 T+90 = Feb 14 2027 (CDS/IDR/SBN actuals vs targets).
Next event: FOMC Dec 9 2026 (+25bps consensus) → BI response Jan 2027 RDG.""")

# ── SAVE ─────────────────────────────────────────────────────────────────────
out = "docs/Dexter_Intel_Brief_Dec2026.pptx"
prs.save(out)
print(f"Saved: {out}")
size = os.path.getsize(out)
print(f"Size: {size/1024:.0f} KB | Slides: {len(prs.slides)}")
