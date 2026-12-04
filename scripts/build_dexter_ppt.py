"""
Dexter Intel Brief PPT — Dec 2026  (v3)
16 → 17 slides. Fixes: SOUL.md slide, GT accessible, layout cleanup, Dexter's Lab ref.
"""
import io, math, os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as mpatches
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN

# ── Palette ──────────────────────────────────────────────────────────────────
C_BG    = RGBColor(0x0D, 0x1B, 0x2A)
C_RED   = RGBColor(0xE8, 0x3A, 0x3A)
C_GOLD  = RGBColor(0xF5, 0xC5, 0x18)
C_GRN   = RGBColor(0x2E, 0xCC, 0x71)
C_ORG   = RGBColor(0xF3, 0x9C, 0x12)
C_WHT   = RGBColor(0xFF, 0xFF, 0xFF)
C_GRY   = RGBColor(0xCC, 0xCC, 0xCC)
C_PNL   = RGBColor(0x17, 0x2B, 0x40)
BG_HEX  = "#0D1B2A"
PNL_HEX = "#172B40"

SCREENSHOTS = "docs/screenshots"

# ── Low-level helpers ────────────────────────────────────────────────────────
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
        # subtitle right-aligned on same row as badge — wide box prevents wrapping
        txt(s, sub, 2.9, 0.03, 10.18, 0.28, sz=8.5, color=C_GOLD, align=PP_ALIGN.RIGHT)
    txt(s, title, 0.25, 0.40, 12.8, 0.42, sz=19, bold=True)

def ftr(s, text="4 Desember 2026 | Sadasa Research"):
    txt(s, text, 0.25, 7.15, 9, 0.28, sz=8, color=C_GRY)

def num(s, n, total):
    txt(s, f"{n}/{total}", 12.6, 7.15, 0.65, 0.28, sz=8, color=C_GRY, align=PP_ALIGN.RIGHT)

def notes(s, text):
    s.notes_slide.notes_text_frame.text = text

def img_safe(s, path, l, t, w, h):
    if os.path.exists(path):
        s.shapes.add_picture(path, Inches(l), Inches(t), Inches(w), Inches(h))
    else:
        box(s, l, t, w, h, C_PNL, C_GRY)
        txt(s, f"[{os.path.basename(path)}]", l+0.1, t+h/2-0.15, w-0.2, 0.3,
            sz=8, color=C_GRY, align=PP_ALIGN.CENTER)

def fig2buf(fig):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=150, bbox_inches="tight", facecolor=fig.get_facecolor())
    buf.seek(0); return buf

# ── Charts ───────────────────────────────────────────────────────────────────
def chart_scd(pct):
    fig, ax = plt.subplots(figsize=(3.5, 2.0), facecolor=BG_HEX,
                           subplot_kw=dict(aspect="equal"))
    ax.set_facecolor(BG_HEX)
    zones = [25,20,20,20,15]
    colors = ["#2ECC71","#F5C518","#F39C12","#E83A3A","#8B0000"]
    start = 180
    for z, c in zip(zones, colors):
        ax.add_patch(mpatches.Wedge((0,0),1,start,start-z*1.8,
                                    facecolor=c, edgecolor=BG_HEX, lw=1.5))
        start -= z*1.8
    ang = math.radians(180 - pct*1.8)
    ax.annotate("", xy=(0.72*math.cos(ang), 0.72*math.sin(ang)), xytext=(0,0),
                arrowprops=dict(arrowstyle="-|>", color="white", lw=2))
    ax.set_xlim(-1.1,1.1); ax.set_ylim(-0.15,1.1); ax.axis("off")
    ax.text(0, -0.1, f"{pct}%", ha="center", fontsize=18, fontweight="bold", color="#E83A3A")
    ax.text(0, 0.52, "SCD", ha="center", fontsize=10, color="white", alpha=0.7)
    fig.tight_layout(pad=0); return fig

def chart_modules(scores):
    lbls = ["M1 BoP","M2 Sovereign","M3 FX Defense","M4 Commodity",
            "M5 Foreign Flow","M6 Narrative","M7 ASEAN RV","M8 Banking",
            "M9 Mkt Stress","M10 Fiscal","M11 Dom Pressure","M12 Polrisk","M13 ULN"]
    vals = [scores[k] for k in ["m1","m2","m3","m4","m5","m6","m7","m8","m9","m10","m11","m12","m13"]]
    cs = ["#E83A3A" if v>=65 else "#F39C12" if v>=45 else "#F5C518" if v>=25 else "#2ECC71" for v in vals]
    fig, ax = plt.subplots(figsize=(6.5, 4.2), facecolor=BG_HEX)
    ax.set_facecolor(BG_HEX)
    bars = ax.barh(range(len(lbls)), vals, color=cs, height=0.62, zorder=3)
    ax.set_yticks(range(len(lbls))); ax.set_yticklabels(lbls, fontsize=8, color="white")
    ax.set_xlim(0, 115); ax.tick_params(colors="white", labelsize=7)
    ax.axvline(65, color="#E83A3A", ls="--", lw=0.8, alpha=0.5)
    ax.axvline(45, color="#F39C12", ls="--", lw=0.8, alpha=0.5)
    for i, v in enumerate(vals):
        ax.text(v+2, i, str(v), va="center", fontsize=7.5, color="white", fontweight="bold")
    ax.invert_yaxis()
    for sp in ["top","right"]: ax.spines[sp].set_visible(False)
    for sp in ["bottom","left"]: ax.spines[sp].set_color("#444")
    ax.set_title("Module Scores — Dec 3 2026", color="white", fontsize=10, pad=6)
    ax.grid(axis="x", alpha=0.1, color="#888")
    fig.tight_layout(pad=0.4); return fig

def chart_fomc():
    fig, ax = plt.subplots(figsize=(7.0, 3.6), facecolor=BG_HEX)
    ax.set_facecolor(PNL_HEX)
    qs = ["Mar\n'26","Jun\n'26","Sep\n'26","Nov\n'26","Dec\n'26*",
          "Jan\n'27","Mar\n'27","Jun\n'27","Sep\n'27","Dec\n'27"]
    rs = [3.75,3.75,3.75,3.75,4.00,4.25,4.50,4.75,4.75,4.75]
    ae = 5
    ax.step(range(ae), rs[:ae], where="post", color="#2ECC71", lw=2.5, label="Actual")
    ax.step(range(ae-1,len(qs)), rs[ae-1:], where="post", color="#F5C518", lw=2.5, ls="--", label="Projected (Mirae)")
    ax.scatter(range(len(qs)), rs, color="white", s=36, zorder=5)
    ax.fill_between([5,9],[4.0,4.0],[5.0,5.0], alpha=0.12, color="#F5C518", label="Dot plot range")
    ax.axvline(ae-0.5, color="#E83A3A", ls=":", lw=1, alpha=0.8)
    ax.text(ae-0.3, 5.3, "Dec 9", color="#E83A3A", fontsize=8)
    ax.set_xticks(range(len(qs))); ax.set_xticklabels(qs, fontsize=8, color="white")
    ax.set_ylim(3.0,5.6); ax.set_yticks([3.0,3.5,4.0,4.5,5.0,5.5])
    ax.set_yticklabels([f"{x:.1f}%" for x in [3.0,3.5,4.0,4.5,5.0,5.5]], color="white", fontsize=8)
    ax.set_title("Fed Funds Rate Path — Actual vs Projected 2027", color="white", fontsize=10, pad=5)
    ax.legend(fontsize=8, facecolor=BG_HEX, labelcolor="white", loc="lower right")
    for sp in ["top","right"]: ax.spines[sp].set_visible(False)
    for sp in ["bottom","left"]: ax.spines[sp].set_color("#555")
    ax.tick_params(colors="white"); ax.grid(axis="y", alpha=0.15, color="#888")
    fig.tight_layout(pad=0.4); return fig

def chart_bi_rate():
    mos = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec",
           "Jan'27","Feb'27","Mar'27"]
    rs  = [4.75,4.75,4.75,4.75,5.25,5.50,5.50,5.50,5.75,5.75,6.00,6.00,6.00,6.25,6.25]
    idr = [15800,15900,16100,16200,16600,17200,17400,18032,17642,17800,18200,18410,18500,18800,19000]
    an  = 12
    fig, ax = plt.subplots(figsize=(7.0, 3.6), facecolor=BG_HEX)
    ax.set_facecolor(PNL_HEX)
    ax.step(range(an), rs[:an], where="post", color="#2ECC71", lw=2.5, label="BI Rate actual")
    ax.step(range(an-1,len(mos)), rs[an-1:], where="post", color="#F5C518", lw=2.5, ls="--", label="Proj Q1 2027")
    ax.scatter(range(len(mos)), rs, color="white", s=28, zorder=5)
    ax2 = ax.twinx()
    ax2.plot(range(len(idr)), idr, color="#E83A3A", lw=1.5, ls="-.", alpha=0.8, label="USD/IDR")
    ax2.set_ylim(14000,22000); ax2.set_ylabel("USD/IDR", color="#E83A3A", fontsize=8)
    ax2.tick_params(colors="#E83A3A", labelsize=7); ax2.spines["right"].set_color("#E83A3A")
    ax.axvline(an-0.5, color="#F5C518", ls=":", lw=1, alpha=0.7)
    ax.text(an-0.2, 7.2, "2027→", color="#F5C518", fontsize=7.5)
    ax.set_xticks(range(len(mos))); ax.set_xticklabels(mos, fontsize=7, color="white", rotation=20)
    ax.set_ylim(4.0,7.6); ax.set_title("BI Rate 2026 + Q1 2027 Projection vs IDR", color="white", fontsize=10, pad=5)
    l1,lb1 = ax.get_legend_handles_labels(); l2,lb2 = ax2.get_legend_handles_labels()
    ax.legend(l1+l2, lb1+lb2, fontsize=7.5, facecolor=BG_HEX, labelcolor="white", loc="upper left")
    for sp in ["top"]: ax.spines[sp].set_visible(False)
    for sp in ["bottom","left"]: ax.spines[sp].set_color("#555")
    ax.tick_params(colors="white"); ax.grid(axis="y", alpha=0.15, color="#888")
    fig.tight_layout(pad=0.4); return fig

def chart_scenario():
    fig, ax = plt.subplots(figsize=(7.0, 3.3), facecolor=BG_HEX)
    ax.set_facecolor(PNL_HEX)
    data = {"Relief\n(~15%)": (8.00,18600,70), "Base\n(~55%)": (8.75,19500,120), "Squeeze\n(~30%)": (9.70,20500,100)}
    for (name,(sbn,idr,sz)),col in zip(data.items(),["#2ECC71","#F5C518","#E83A3A"]):
        ax.scatter(idr, sbn, s=sz*14, color=col, alpha=0.85, zorder=5)
        ax.annotate(name,(idr,sbn), textcoords="offset points", xytext=(10,-5),
                    fontsize=9, color=col, fontweight="bold")
    ax.scatter(18410, 7.786, s=130, color="white", marker="*", zorder=6)
    ax.text(18520, 7.65, "Dec 3\n2026", color="white", fontsize=7.5)
    ax.set_xlabel("USD/IDR (end-2027)", color="white", fontsize=9)
    ax.set_ylabel("SBN 10Y %", color="white", fontsize=9)
    ax.set_xlim(17000,23000); ax.set_ylim(7.3,10.8)
    ax.tick_params(colors="white", labelsize=8)
    for sp in ["top","right"]: ax.spines[sp].set_visible(False)
    for sp in ["bottom","left"]: ax.spines[sp].set_color("#555")
    ax.set_title("2027 Scenarios: SBN Yield vs IDR", color="white", fontsize=10, pad=5)
    ax.grid(alpha=0.15, color="#888")
    fig.tight_layout(pad=0.4); return fig

def chart_waterfall():
    fig, ax = plt.subplots(figsize=(6.5, 3.4), facecolor=BG_HEX)
    ax.set_facecolor(PNL_HEX)
    lbls=["BUMN\n→DAM","DAM\n→BPI","BPI\n→DIM\n(modal)","BPI\nnet","→APBN"]
    vals=[131.4,79.99,-70,9.99,0]
    cs=["#2ECC71","#2ECC71","#E83A3A","#F5C518","#888888"]
    bots=[0,0,79.99,0,0]
    for i,(l,v,c,b) in enumerate(zip(lbls,vals,cs,bots)):
        ax.bar(i, abs(v), bottom=b if v>0 else b+v, color=c, width=0.6, zorder=4)
        ax.text(i, (b+abs(v)/2) if v>0 else (b+v/2),
                f"Rp{abs(v):.1f}T", ha="center", va="center",
                fontsize=9, color="white", fontweight="bold")
    ax.set_xticks(range(len(lbls))); ax.set_xticklabels(lbls, fontsize=9, color="white")
    ax.set_ylabel("IDR Triliun", color="white", fontsize=8); ax.set_ylim(0,160)
    ax.tick_params(colors="white", labelsize=8)
    ax.text(4,12,"Rp0",ha="center",fontsize=16,color="#E83A3A",fontweight="bold")
    ax.set_title("Alur Dividen Danantara 2025 — Rp0 ke APBN", color="white", fontsize=10, pad=5)
    for sp in ["top","right"]: ax.spines[sp].set_visible(False)
    for sp in ["bottom","left"]: ax.spines[sp].set_color("#555")
    ax.grid(axis="y", alpha=0.15, color="#888")
    fig.tight_layout(pad=0.4); return fig

def chart_dim_pie():
    fig,(ax1,ax2) = plt.subplots(1,2, figsize=(7.0,3.2), facecolor=BG_HEX)
    for ax in [ax1,ax2]: ax.set_facecolor(BG_HEX)
    gv=[39.6,13.3,7.6,2.4,2.0,35.1]
    gc=["#1565C0","#E83A3A","#F39C12","#9C27B0","#F44336","#607D8B"]
    gl=["USA 39.6%","Indonesia 13.3%","Japan 7.6%","UK 2.4%","China 2.0%","Others 35.1%"]
    _,_,ats=ax1.pie(gv,labels=None,colors=gc,autopct="%1.0f%%",startangle=90,
                    pctdistance=0.75,wedgeprops=dict(width=0.6,edgecolor=BG_HEX,lw=1.5))
    for t in ats: t.set_fontsize(7.5); t.set_color("white")
    ax1.set_title("Geografis", color="white", fontsize=9, pad=6)
    ax1.legend(gl, fontsize=6.5, facecolor=PNL_HEX, labelcolor="white",
               loc="lower center", ncol=2, bbox_to_anchor=(0.5,-0.28))
    ax2.pie([13.3,86.7],labels=["IDN\n13.3%","Offshore\n86.7%"],
            colors=["#E83A3A","#2d6a4f"],autopct="%1.0f%%",startangle=90,
            pctdistance=0.65,wedgeprops=dict(width=0.65,edgecolor=BG_HEX,lw=2))
    for t in ax2.texts: t.set_fontsize(9); t.set_color("white"); t.set_fontweight("bold")
    ax2.set_title("Onshore vs Offshore", color="white", fontsize=9, pad=6)
    fig.suptitle("DIM Portfolio (Okt 2026, Rp60.6T publik)", color="white", fontsize=10, y=1.0)
    fig.tight_layout(pad=0.3); return fig

def chart_thesis():
    fig,axes = plt.subplots(1,3,figsize=(9.5,3.0), facecolor=BG_HEX)
    for ax in axes: ax.set_facecolor(PNL_HEX)
    t=[0,5,10,17,30,60,90]
    datasets = [
        ("CDS 5Y (bps)",[91,95,98,104,130,160,192],192),
        ("USD/IDR",[17529,17800,18100,18410,18900,19600,20327],20327),
        ("SBN 10Y %",[7.112,7.300,7.500,7.786,8.100,8.600,9.110],9.11),
    ]
    for ax,(lbl,vals,target) in zip(axes,datasets):
        ax.plot(t[:4], vals[:4], "o-", color="#2ECC71", lw=2.5, ms=5)
        ax.plot(t[3:], vals[3:], "o--", color="#F5C518", lw=2, ms=4, alpha=0.85)
        ax.axhline(target, color="#E83A3A", ls=":", lw=1.5)
        ax.text(t[-1]-5, target*1.005, f"Target\n{target:,}", fontsize=6.5,
                color="#E83A3A", ha="right", va="bottom")
        ax.set_title(lbl, color="white", fontsize=9)
        ax.set_xlabel("Days from arm", color="white", fontsize=7.5)
        ax.tick_params(colors="white", labelsize=7)
        for sp in ["top","right"]: ax.spines[sp].set_visible(False)
        for sp in ["bottom","left"]: ax.spines[sp].set_color("#555")
        ax.grid(alpha=0.15, color="#888")
    fig.suptitle("Thesis #15 — Trajectory (Day 17 TRIGGERED, T+90=Feb 14 2027)",
                 color="white", fontsize=10, y=1.02)
    fig.tight_layout(pad=0.3); return fig

def chart_methodology():
    fig,ax = plt.subplots(figsize=(12.5,3.8), facecolor=BG_HEX)
    ax.set_facecolor(BG_HEX); ax.axis("off")
    ax.set_xlim(0,12.5); ax.set_ylim(0,3.8)

    # Column 1: Sources
    ax.text(1.1,3.6,"DATA SOURCES",color="#F5C518",fontsize=9,fontweight="bold",ha="center")
    for i,s in enumerate(["BI (SRBI/DNDF/JIBOR)","BPS (CPI/GDP/trade)",
                           "DJPPR (SBN/ownership)","IDX (IHSG/flow)",
                           "BPK / Kemenkeu APBN","Exa/Tavily (news)"]):
        y=3.0-i*0.47
        plt.Rectangle((0.1,y-0.17),2.0,0.33, facecolor=PNL_HEX, edgecolor="#555",lw=0.8)
        ax.add_patch(plt.Rectangle((0.1,y-0.17),2.0,0.33, facecolor=PNL_HEX, edgecolor="#555",lw=0.8))
        ax.text(1.1,y,s,color="white",fontsize=7,ha="center",va="center")
    ax.annotate("",xy=(2.4,1.75),xytext=(2.1,1.75),
                arrowprops=dict(arrowstyle="->",color="#F5C518",lw=2))

    # Column 2: 13 engines
    ax.text(3.9,3.6,"13 ENGINE MODULES",color="#F5C518",fontsize=9,fontweight="bold",ha="center")
    mods=[("M1 BoP","#2ECC71"),("M2 Sovereign","#2ECC71"),("M3 FX","#E83A3A"),
          ("M4 Commodity","#E83A3A"),("M5 Flow","#F39C12"),("M6 Narrative","#F39C12"),
          ("M7 ASEAN RV","#2ECC71"),("M8 Banking","#F39C12"),("M9 Mkt Stress","#2ECC71"),
          ("M10 Fiscal","#E83A3A"),("M11 Domestic","#E83A3A"),("M12 Polrisk","#E83A3A"),
          ("M13 ULN","#2ECC71")]
    for i,(m,c) in enumerate(mods):
        col_i=i//7; row_i=i%7
        x0=2.4+col_i*1.1; y0=3.0-row_i*0.44
        ax.add_patch(plt.Rectangle((x0,y0-0.17),1.0,0.33, facecolor=c+"22", edgecolor=c,lw=0.8))
        ax.text(x0+0.5,y0,m,color="white",fontsize=5.8,ha="center",va="center")
    ax.annotate("",xy=(4.8,1.75),xytext=(4.5,1.75),
                arrowprops=dict(arrowstyle="->",color="#F5C518",lw=2))

    # Column 3: SCD
    ax.text(5.9,3.6,"SCD AGGREGATOR",color="#F5C518",fontsize=9,fontweight="bold",ha="center")
    ax.add_patch(plt.Rectangle((4.85,0.9),2.1,2.1, facecolor=PNL_HEX, edgecolor="#E83A3A",lw=1.8))
    for i,line in enumerate(["Weighted Sum","w=0.04–0.16","+ Convex ampli.","(Schelling GT)","+ Trinity flag"]):
        y=2.75-i*0.37
        col="#F5C518" if i==0 else "#CCCCCC"
        ax.text(5.9,y,line,color=col,fontsize=7.5,ha="center",fontweight="bold" if i==0 else "normal")
    ax.annotate("",xy=(7.2,1.75),xytext=(6.95,1.75),
                arrowprops=dict(arrowstyle="->",color="#F5C518",lw=2))

    # Column 4: Outputs
    ax.text(8.6,3.6,"OUTPUTS",color="#F5C518",fontsize=9,fontweight="bold",ha="center")
    for i,(o,c) in enumerate([("SCD % RED/ORG/YLW","#E83A3A"),("Thesis ARM/TRIGGER","#F5C518"),
                               ("Kill switch monitor","#2ECC71"),("T+3/6/12 backtest","#2ECC71"),
                               ("Morning brief auto","#CCCCCC"),("Dashboard /bs /rr","#CCCCCC")]):
        y=3.0-i*0.44
        ax.add_patch(plt.Rectangle((7.2,y-0.17),2.8,0.33, facecolor=PNL_HEX, edgecolor=c,lw=0.8))
        ax.text(8.6,y,o,color="white",fontsize=7,ha="center",va="center")

    # Backtest feedback (moved below last output box at y≈0.63)
    ax.annotate("",xy=(5.9,0.42),xytext=(8.6,0.42),
                arrowprops=dict(arrowstyle="->",color="#2ECC71",lw=1.5,
                                connectionstyle="arc3,rad=0"))
    ax.text(7.2,0.10,"Walk-forward backtest: 100% hit rate\n6/6 Indonesian crises (2013–2023), 173d avg lead",
            color="#2ECC71",fontsize=7,ha="center")
    fig.tight_layout(pad=0.2); return fig

def chart_gt_simple():
    """Game Theory chart — simplified for general audience. 4 key concepts."""
    fig, axes = plt.subplots(2, 2, figsize=(12.0, 4.5), facecolor=BG_HEX)
    fig.set_facecolor(BG_HEX)

    concepts = [
        {
            "title": "CURRENCY ATTACK\n(Morris-Shin 1998)",
            "analogy": "Bayangan bank rush di pasar mata uang",
            "explain": (
                "Jika cukup banyak spekulan PERCAYA bahwa BI akan menyerah mempertahankan IDR,\n"
                "maka menyerang IDR menjadi rasional secara individu — dan serangan massal itu\n"
                "MEMAKSA BI menyerah. Krisis bukan karena cadangan habis, tapi karena kepercayaan habis."
            ),
            "signal": "Signal aktif: DC-AC = +31 → ATTACK ZONE (M3 FX)",
            "color": "#E83A3A",
            "module": "M3 FX Defense",
        },
        {
            "title": "BANK RUN\n(Diamond-Dybvig 1983)",
            "analogy": "Panik massal ke ATM — meski bank sebenarnya sehat",
            "explain": (
                "Sebuah bank yang sebetulnya SOLVEN bisa bangkrut hanya karena cukup banyak\n"
                "nasabah percaya nasabah lain akan menarik simpanannya lebih dulu. Kepanikan\n"
                "menjadi 'self-fulfilling'. Asuransi LPS (Rp2M) hanya cover 16% nilai total."
            ),
            "signal": "Signal: Himbara AT1 81.4% | IndONIA spread +117bps | LDR 88% (M8 Banking)",
            "color": "#F39C12",
            "module": "M8 Banking",
        },
        {
            "title": "DEBT TRAP\n(Calvo 1988)",
            "analogy": "Terjebak di lingkaran: bunga > pertumbuhan",
            "explain": (
                "Jika suku bunga utang (r) lebih tinggi dari pertumbuhan ekonomi (g), pemerintah\n"
                "harus selalu cari utang baru untuk bayar bunga lama — dan investor yang tahu ini\n"
                "minta bunga lebih tinggi → lingkaran setan. Dexter ukur: r-g-pb = trap_metric."
            ),
            "signal": "Signal aktif: r-g-pb = 4.49pp SEVERE (M10 Fiscal, +15 score bump)",
            "color": "#F5C518",
            "module": "M10 Fiscal",
        },
        {
            "title": "MULTIPLIER KRISIS\n(Schelling 1960 + Cooper-John)",
            "analogy": "Api kecil di bangunan kosong vs gedung penuh orang",
            "explain": (
                "SCD bukan sekadar rata-rata 13 modul. Modul RED ke-6 lebih 'berat' dari RED ke-3\n"
                "karena krisis sistemik bersifat non-linear: satu krisis memicu krisis berikutnya.\n"
                "5+ modul RED = amplifier 1.70×. Ini yang menyebabkan SCD melompat dari 40% ke 93%."
            ),
            "signal": "Aktif: 5 RED modules → Convex amplifier 1.52× saat ini (SCD aggregator)",
            "color": "#2ECC71",
            "module": "SCD Aggregator",
        },
    ]

    for ax, c in zip(axes.flat, concepts):
        ax.set_facecolor(c["color"] + "15")
        for spine in ax.spines.values():
            spine.set_color(c["color"]); spine.set_linewidth(1.5)
        ax.tick_params(left=False, bottom=False, labelleft=False, labelbottom=False)

        ax.text(0.03, 0.95, c["title"], transform=ax.transAxes,
                fontsize=10, fontweight="bold", color=c["color"],
                va="top", ha="left", linespacing=1.3)
        ax.text(0.03, 0.72, f'Metafora: "{c["analogy"]}"', transform=ax.transAxes,
                fontsize=8.5, color="#F5C518", va="top", ha="left", style="italic")
        ax.text(0.03, 0.56, c["explain"], transform=ax.transAxes,
                fontsize=7.8, color="white", va="top", ha="left", linespacing=1.4)
        ax.text(0.03, 0.08, c["signal"], transform=ax.transAxes,
                fontsize=6.5, color=c["color"], va="bottom", ha="left",
                fontweight="bold", clip_on=False,
                bbox=dict(facecolor=c["color"]+"22", edgecolor=c["color"],
                           boxstyle="round,pad=0.3", lw=0.8))

    fig.suptitle(
        "Game Theory dalam Dexter — Mengapa krisis bisa terjadi meski 'fundamental tidak terlalu buruk'",
        color="white", fontsize=11, fontweight="bold", y=1.01
    )
    fig.tight_layout(pad=0.5)
    return fig

def _draw_dexter_char(ax, cx, cy, sc=1.0):
    """Draw stylized Dexter character (CN 1996) with matplotlib patches."""
    # Lab coat body
    ax.add_patch(mpatches.FancyBboxPatch(
        (cx-0.52*sc, cy-2.0*sc), 1.04*sc, 1.6*sc,
        facecolor="white", edgecolor="#BBBBBB", lw=1.5, zorder=4,
        boxstyle="round,pad=0.06"))
    # Coat lapels
    ax.add_patch(mpatches.FancyBboxPatch(
        (cx-0.14*sc, cy-1.0*sc), 0.28*sc, 0.45*sc,
        facecolor="#1A1A66", edgecolor="#111144", lw=1.0, zorder=5))
    # Purple gloves (arms out at sides)
    for gx in [-0.72*sc, 0.72*sc]:
        ax.add_patch(mpatches.FancyBboxPatch(
            (cx+gx-0.15*sc, cy-1.55*sc), 0.30*sc, 0.65*sc,
            facecolor="#7B1FA2", edgecolor="#5A0070", lw=1.2,
            boxstyle="round,pad=0.05", zorder=5))
    # Neck
    ax.add_patch(plt.Rectangle(
        (cx-0.12*sc, cy-0.42*sc), 0.24*sc, 0.46*sc,
        facecolor="#FFD5A8", edgecolor="#C8A07A", lw=1.0, zorder=5))
    # Head
    ax.add_patch(plt.Circle(
        (cx, cy), 0.65*sc,
        facecolor="#FFD5A8", edgecolor="#C8A07A", lw=2.0, zorder=6))
    # Chubby cheeks
    for chx in [-0.42*sc, 0.42*sc]:
        ax.add_patch(plt.Circle(
            (cx+chx, cy-0.08*sc), 0.20*sc,
            facecolor="#FFB0A0", alpha=0.35, zorder=7))
    # Red hair (flat on top, CN style)
    ax.add_patch(mpatches.FancyBboxPatch(
        (cx-0.63*sc, cy+0.08*sc), 1.26*sc, 0.68*sc,
        facecolor="#CC1111", edgecolor="#991100", lw=1.5,
        boxstyle="round,pad=0.07", zorder=8))
    # Glasses (round, thick frames)
    for gx in [-0.24*sc, 0.24*sc]:
        ax.add_patch(plt.Circle(
            (cx+gx, cy+0.06*sc), 0.21*sc,
            facecolor="#D6EFFF", edgecolor="#222222", lw=3.0, alpha=0.90, zorder=9))
        # Pupil
        ax.add_patch(plt.Circle(
            (cx+gx, cy+0.06*sc), 0.08*sc,
            facecolor="#111111", zorder=10))
        # Glare
        ax.add_patch(plt.Circle(
            (cx+gx+0.07*sc, cy+0.14*sc), 0.03*sc,
            facecolor="white", zorder=11))
    # Glasses bridge
    ax.plot([cx-0.03*sc, cx+0.03*sc], [cy+0.06*sc, cy+0.06*sc],
            color="#222222", lw=3.0, zorder=12)
    # Glasses side arms
    for gx, dir_ in [(-0.45*sc, -1), (0.45*sc, 1)]:
        ax.plot([cx+gx, cx+gx+dir_*0.22*sc], [cy+0.06*sc, cy+0.14*sc],
                color="#222222", lw=2.0, zorder=12)
    # Determined straight mouth
    ax.plot([cx-0.17*sc, cx+0.17*sc], [cy-0.26*sc, cy-0.26*sc],
            color="#333333", lw=2.5, zorder=12)
    # Eyebrows (furrowed = serious/focused)
    for bx, ang in [(-0.24*sc, 5), (0.24*sc, -5)]:
        import math
        dx = 0.17*sc * math.cos(math.radians(ang))
        dy = 0.17*sc * math.sin(math.radians(ang))
        ax.plot([cx+bx-dx, cx+bx+dx], [cy+0.33*sc-dy, cy+0.33*sc+dy],
                color="#882200", lw=3.0, zorder=12)
    # Speech bubble
    bx0, by0, bw, bh = cx+0.72*sc, cy+0.3*sc, 1.55*sc, 0.72*sc
    ax.add_patch(mpatches.FancyBboxPatch(
        (bx0, by0), bw, bh,
        facecolor="white", edgecolor="#F5C518", lw=2.5,
        boxstyle="round,pad=0.08", zorder=9))
    # Bubble tail (triangle pointing left toward mouth)
    tail = plt.Polygon(
        [[cx+0.65*sc, cy+0.52*sc],
         [bx0, by0+0.1*sc],
         [bx0, by0+0.3*sc]],
        facecolor="white", edgecolor="#F5C518", lw=2.5, zorder=8)
    ax.add_patch(tail)
    ax.text(bx0+bw/2, by0+bh/2,
            '"Omelette\ndu fromage!"',
            ha="center", va="center", fontsize=7.5, color="#333333",
            fontweight="bold", style="italic", zorder=10)
    # Name tag below
    ax.text(cx, cy-2.1*sc, "Dexter  (CN, 1996)",
            ha="center", va="top", fontsize=8, color="#F5C518", fontweight="bold")

def chart_dexter_lab():
    """Dexter character illustration + blueprint parallel table."""
    fig, ax = plt.subplots(figsize=(12.5, 4.8), facecolor="#05112A")
    ax.set_facecolor("#05112A"); ax.axis("off")
    ax.set_xlim(0, 12.5); ax.set_ylim(0, 4.8)

    # Blueprint grid
    for x in [i*0.5 for i in range(26)]:
        ax.axvline(x, color="#0D2850", lw=0.4, alpha=0.5)
    for y in [i*0.5 for i in range(10)]:
        ax.axhline(y, color="#0D2850", lw=0.4, alpha=0.5)

    # Lab background panel (character replaced by real image on slide)
    ax.add_patch(mpatches.FancyBboxPatch(
        (0.05, 0.55), 3.6, 4.1,
        facecolor="#070F22", edgecolor="#F5C518", lw=1.5,
        boxstyle="round,pad=0.08", zorder=1))
    ax.text(1.85, 4.55, "Dexter's Laboratory  (CN, 1996)",
            ha="center", va="center", color="#F5C518", fontsize=8.5, fontweight="bold",
            zorder=12)

    # Divider arrow
    ax.annotate("", xy=(4.3, 2.7), xytext=(3.75, 2.7),
                arrowprops=dict(arrowstyle="-|>", color="#F5C518", lw=2.5), zorder=12)
    ax.text(4.0, 3.0, "INSPIRES", ha="center", va="center",
            color="#F5C518", fontsize=7.5, fontweight="bold", zorder=12)

    # Right column header
    ax.add_patch(mpatches.FancyBboxPatch(
        (4.4, 4.25), 7.9, 0.45,
        facecolor="#0D3D1A", edgecolor="#2ECC71", lw=1.5,
        boxstyle="round,pad=0.06", zorder=3))
    ax.text(8.35, 4.5, "DEXTER INTEL  (Sadasa Research, 2026)",
            ha="center", va="center", color="#2ECC71", fontsize=9, fontweight="bold")

    # Parallel pairs
    pairs = [
        ("Secret lab BEHIND the bookshelf",
         "Terminal — silent, invisible, berjalan terus di background"),
        ("Supercomputer all night",
         "Cron 08:00 WIB — 13 engine modules + WhatsApp brief"),
        ("13 experiments, all independent",
         "M1 BoP → M13 ULN — TypeScript, weighted, concurrent"),
        ("Deedee kills experiments",
         "Kill switch KS#1–4 — auto-invalidasi thesis jika kondisi fail"),
        ("Mom & Dad have no idea",
         "Silent Crisis Detector — krisis tidak terlihat dari luar"),
    ]
    colors_l = ["#1565C0","#6A1565","#1565C0","#6A1565","#1565C0"]
    colors_r = ["#0D3D1A","#1A0D3D","#0D3D1A","#1A0D3D","#0D3D1A"]

    for i, (cartoon, real) in enumerate(pairs):
        y = 3.75 - i * 0.70
        # Left (cartoon)
        ax.add_patch(mpatches.FancyBboxPatch(
            (4.4, y-0.26), 3.5, 0.48,
            facecolor=colors_l[i], edgecolor="#4A80D0", lw=0.8,
            boxstyle="round,pad=0.04", zorder=3))
        ax.text(6.15, y, cartoon, ha="center", va="center",
                color="white", fontsize=7.6)
        # Arrow
        ax.annotate("", xy=(9.0, y), xytext=(7.9, y),
                    arrowprops=dict(arrowstyle="->", color="#F5C518", lw=1.8))
        # Right (real)
        ax.add_patch(mpatches.FancyBboxPatch(
            (9.0, y-0.26), 3.3, 0.48,
            facecolor=colors_r[i], edgecolor="#4AD080", lw=0.8,
            boxstyle="round,pad=0.04", zorder=3))
        ax.text(10.65, y, real, ha="center", va="center",
                color="white", fontsize=7.6)

    # Bottom quote
    ax.add_patch(plt.Rectangle((0, 0), 12.5, 0.52, facecolor="#E83A3A", zorder=5))
    ax.text(6.25, 0.26,
            '"He didn\'t ask if something was possible. He just built it."  — SOUL.md',
            ha="center", va="center", color="white", fontsize=9, fontweight="bold")

    fig.tight_layout(pad=0.1)
    return fig

def chart_frameworks():
    """6 research frameworks in 2×3 grid for general audience."""
    fig, axes = plt.subplots(2, 3, figsize=(12.5, 4.0), facecolor=BG_HEX)
    fig.set_facecolor(BG_HEX)
    fws = [
        {"name":"GREENSPAN-GUIDOTTI\nRESERVE ADEQUACY",
         "rule":"cadev >= 1 year of short-term external debt",
         "how":("M3 FX: Indonesia $146.8B vs ~$46B threshold (3.2x). BUT:\n"
                "DNDF $8B = encumbered reserves. Effective $138.8B.\n"
                "Dexter: G-G ratio + DNDF gap + import coverage (months)."),
         "status":"Current G-G: 3.2x ADEQUATE | Effective: ~3.0x | /rr live",
         "color":"#2ECC71"},
        {"name":"BIG SHORT\nMETHODOLOGY",
         "rule":"Divergence between official narrative and market fundamentals",
         "how":("Burry: read the prospectus nobody reads.\n"
                "Dexter: read BPK LHP, BI LKT, SULNI ZIP, DIM Annual Report.\n"
                "3-question contrarian: 'Apa yang bisa salah?' before 'benar?'"),
         "status":"/bs divergence scanner: 5 ranked gaps active | M6 Bayesian",
         "color":"#F5C518"},
        {"name":"MUNDELL-FLEMING\nIMPOSSIBLE TRINITY",
         "rule":"Pick 2 of 3: capital mobility + fixed FX + monetary autonomy",
         "how":("Indonesia claims all 3 = impossible equilibrium.\n"
                "Flag fires when M3>45 + M10>65 + M5>60 simultaneously.\n"
                "Forces policy compromise: defend IDR OR control inflation OR grow."),
         "status":"Partial flag Nov-Dec 2026: M3=77, M10=100, M5=37",
         "color":"#E83A3A"},
        {"name":"SSS 3-PHASE\nTRANSMISSION MODEL",
         "rule":"Stable -> Silent Crisis -> Active Transmission",
         "how":("SCD <35: Stable. 35-65: Silent Crisis. >65: Active Transmission.\n"
                "Transition confirmed by cross-module correlation:\n"
                "5+ of 13 modules fire simultaneously = transmission underway."),
         "status":"Current: ACTIVE TRANSMISSION | 5/13 cross-confirmed Dec 3",
         "color":"#F39C12"},
        {"name":"WALK-FORWARD\nBACKTEST FRAMEWORK",
         "rule":"Validate on historical crises with no lookahead bias",
         "how":("6 Indonesian crisis events: 2013, 2015, 2018, 2020, 2022, 2023.\n"
                "Z-scores computed only from data available at time t.\n"
                "Yahoo Finance + WorldGovernmentBonds daily bars (3d cache)."),
         "status":"100% hit rate | 173d avg YELLOW lead | 4.9% false positive",
         "color":"#9C27B0"},
        {"name":"BAYESIAN CREDIBILITY\n(Sobel / Cheap-Talk)",
         "rule":"Credibility = P(promise kept | track record)",
         "how":("M6 engine: 27 historical announcements in DB.\n"
                "BI: 50% keep rate (n=4); Kemenkeu: 42%; ESDM: 60%.\n"
                "Bayesian update per new announcement. 'Stabil' = M6 adjustment."),
         "status":"27 records DB seeded Dec 2026 | Active in M6 Narrative engine",
         "color":"#1565C0"},
    ]
    for ax, fw in zip(axes.flat, fws):
        ax.set_facecolor(fw["color"] + "15")
        for sp in ax.spines.values():
            sp.set_color(fw["color"]); sp.set_linewidth(1.2)
        ax.tick_params(left=False, bottom=False, labelleft=False, labelbottom=False)
        ax.text(0.03, 0.97, fw["name"], transform=ax.transAxes,
                fontsize=8.5, fontweight="bold", color=fw["color"],
                va="top", ha="left", linespacing=1.2)
        ax.text(0.03, 0.73, fw["rule"], transform=ax.transAxes,
                fontsize=7.5, color="#F5C518", va="top", ha="left", style="italic")
        ax.text(0.03, 0.57, fw["how"], transform=ax.transAxes,
                fontsize=6.8, color="white", va="top", ha="left", linespacing=1.3)
        ax.text(0.03, 0.08, fw["status"], transform=ax.transAxes,
                fontsize=6.5, color=fw["color"], va="bottom", ha="left",
                fontweight="bold",
                bbox=dict(facecolor=fw["color"]+"22", edgecolor=fw["color"],
                          boxstyle="round,pad=0.3", lw=0.7))
    fig.suptitle("Research Frameworks — Kerangka Teori & Metodologi Dexter",
                 color="white", fontsize=11, fontweight="bold", y=1.01)
    fig.tight_layout(pad=0.4)
    return fig

def chart_arch():
    """High-level architecture: 5-layer horizontal flow."""
    fig, ax = plt.subplots(figsize=(12.5, 3.5), facecolor=BG_HEX)
    ax.set_facecolor(BG_HEX); ax.axis("off")
    ax.set_xlim(0, 12.5); ax.set_ylim(0, 3.6)
    layers = [
        {"title":"DATA SOURCES","color":"#2d6a4f",
         "items":["BI (SRBI/JIBOR/DNDF)","BPS (CPI/GDP/trade)",
                  "IDX (IHSG/flow)","DJPPR (SBN own.)","Kemenkeu APBN KiTa",
                  "Exa / Tavily (news)","Yahoo Finance","WGB (CDS hist.)"]},
        {"title":"13 ENGINE MODULES","color":"#1565C0",
         "items":["M1-M13 TypeScript","Morris-Shin GT (M3)","Calvo trap (M10)",
                  "Diamond-Dybvig (M8)","Bayesian M6 engine","SULNI Tier-1 auto",
                  "Freshness gate","ENV override pattern"]},
        {"title":"SQLITE TIME-SERIES DB","color":"#7B1FA2",
         "items":["macro_scores table","macro_theses (theses)","macro_series (TS)",
                  "announcement_outcomes","Memory: index.sqlite",
                  "Cron: jobs.json","Scratchpad: JSONL","dim_portfolio_alloc"]},
        {"title":"AGENT CORE","color":"#E83A3A",
         "items":["agent.ts (async gen)","LangChain wrappers","Claude / GPT-5.5",
                  "SOUL.md 6 personas","Memory (BM25+vec)","Skills (SKILL.md)",
                  "Context compaction","Tool executor"]},
        {"title":"OUTPUTS","color":"#F39C12",
         "items":["Dashboard :6080","/ Main SCD view","/bs Big Short",
                  "/rr R&R + G-G","/ownership MSCI","WhatsApp (Baileys)",
                  "Cron 08:00 WIB","CLI (pi-tui)"]},
    ]
    xs = [0.1, 2.6, 5.1, 7.6, 10.1]
    cw = 2.3
    for i, lay in enumerate(layers):
        x = xs[i]; col = lay["color"]
        ax.add_patch(plt.Rectangle((x, 2.9), cw, 0.6, facecolor=col, zorder=3))
        ax.text(x+cw/2, 3.2, lay["title"], ha="center", va="center",
                color="white", fontsize=7.5, fontweight="bold")
        ax.add_patch(plt.Rectangle((x, 0.1), cw, 2.75, facecolor=col+"22",
                                    edgecolor=col, lw=1.0, zorder=2))
        for j, item in enumerate(lay["items"]):
            ax.text(x+0.1, 2.68 - j*0.33, f"• {item}",
                    ha="left", va="center", color="white", fontsize=6.2)
        if i < len(layers) - 1:
            ax.annotate("", xy=(xs[i+1], 3.2), xytext=(x+cw, 3.2),
                        arrowprops=dict(arrowstyle="->", color="#F5C518", lw=2.0))
    fig.tight_layout(pad=0.2)
    return fig

# ════════════════════════════════════════════════════════════════════════════
#  SLIDES
# ════════════════════════════════════════════════════════════════════════════
prs = Presentation()
prs.slide_width = Inches(13.33)
prs.slide_height = Inches(7.5)
TOTAL = 21

# ── 1: Cover ─────────────────────────────────────────────────────────────────
s = new_slide(prs)
# Top red bar
box(s, 0, 0, 13.33, 1.4, C_RED)
txt(s, "DEXTER INTEL BRIEF", 0.4, 0.07, 10, 0.55, sz=38, bold=True, align=PP_ALIGN.LEFT)
txt(s, "Indonesia Sovereign Stress Monitor  |  4 Desember 2026",
    0.4, 0.75, 10, 0.4, sz=15)

# Left column
txt(s, "SILENT CRISIS DETECTOR", 0.4, 1.65, 7.5, 0.55, sz=27, bold=True, color=C_GOLD)
bullets = [
    ("SCD  72% 🔴 RED  |  5 / 13 modul cross-confirmed", C_GOLD),
    ("Thesis #15  Day 17 TRIGGERED  |  T+90 = 14 Feb 2027", RGBColor(0xFF,0xAA,0xAA)),
    ("FOMC Dec 9: +25bps → 4.00–4.25%  |  3 hikes more in 2027", C_WHT),
    ("BI Rate 6.00%  |  Destry: hold + stability bias for 2027", C_WHT),
    ("Danantara: DIM 86.7% offshore  |  BPK LKPP irregularity", C_WHT),
    ("MSCI Standalone 25% complete  |  Decision Jun 30 2027", C_WHT),
    ("Q1 2027: Fitch review Mar · SRBI rolloff Apr–Jul · APBN execution", C_WHT),
]
for i,(b,c) in enumerate(bullets):
    txt(s, f"▶  {b}", 0.4, 2.35+i*0.57, 9.0, 0.5, sz=12.5, color=c)

# SCD gauge right
fig_g = chart_scd(72); buf_g = fig2buf(fig_g); plt.close(fig_g)
s.shapes.add_picture(buf_g, Inches(9.6), Inches(1.65), Inches(3.5), Inches(2.0))

# Easter egg — Dexter's Lab reference (small, bottom left)
box(s, 0.4, 6.75, 6.5, 0.6, RGBColor(0x17,0x2B,0x40), C_GRY)
txt(s, '🔬  Inspired by Dexter\'s Laboratory (CN, 1996) — "a boy genius who works in a secret laboratory" — applied to sovereign markets.',
    0.5, 6.78, 6.3, 0.52, sz=8, color=C_GRY)

txt(s, "Sadasa Research  •  github.com/uradn/dex_indonesia",
    7.2, 7.17, 5.8, 0.28, sz=8, color=C_GRY, align=PP_ALIGN.RIGHT)
num(s, 1, TOTAL)
notes(s, """COVER
Dexter's Lab reference: The name 'Dexter' is intentionally inspired by Dexter's Laboratory (Cartoon Network, 1996) —
a child genius who builds interdimensional portals in a secret lab behind his bookshelf.
SOUL.md explicitly names this: "My namesake is a cartoon kid who built interdimensional portals in a secret laboratory...
He didn't ask if something was possible. He just built it."
Applied to Dexter: the same spirit — building a secret macro intelligence lab in a terminal window.

Dec 3 2026: SCD 72% RED, Thesis #15 day 17 triggered, 51 fresh indicators.""")

# ── 2: Executive Summary ─────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Executive Summary", "Dec 3 2026 Morning Check")
ftr(s); num(s, 2, TOTAL)

kpis = [
    ("SCD Score","72%","RED","M: 10·11·12·3·4 ≥ RED/ORANGE"),
    ("CDS 5Y","104 bps","↑ from 91 (Sep)","Target: 192bps | +88bps remaining"),
    ("USD/IDR","18,410","Record high","Target: 20,327 | +10.4%"),
    ("SBN 10Y","7.786%","↑ from 7.112 (Jan)","Target: 9.11% | +132bps"),
]
for i,(title,val,chg,det) in enumerate(kpis):
    x = 0.3 + i*3.25
    box(s, x, 0.95, 3.1, 2.1, C_PNL, C_RED)
    txt(s, title, x+0.12, 1.00, 2.9, 0.3, sz=9, color=C_GRY)
    txt(s, val,   x+0.12, 1.33, 2.9, 0.5, sz=22, bold=True, color=C_RED)
    txt(s, chg,   x+0.12, 1.85, 2.9, 0.28, sz=9, color=C_GOLD)
    txt(s, det,   x+0.12, 2.15, 2.9, 0.65, sz=8, color=C_GRY)

events = [
    ("🔴", "M3 FX → RED 77: ATTACK ZONE DC+31  |  IDR vol z=3.42 extreme"),
    ("🔴", "M10 Fiscal 100  |  Subsidi run-rate 93% of Rp500T pagu (Nov 2026)"),
    ("🔴", "M11 Dom Pressure 100  |  7 pangan spike + Nataru + B50 gap RED"),
    ("🔴", "M12 Polrisk 91  |  PHK 90k YTD + demo + Pandu mundur DIM"),
    ("🟡", "M5 Foreign Flow 37  |  IDX net sell Rp101T YTD — MSCI consultation 25%"),
    ("🟡", "M6 Narrative 48  |  DIM 86.7% offshore + BPK LKPP irregularity"),
    ("⚫", "FOMC Dec 9: +25bps → 4.00%  |  Dot plot: 3 more hikes 2027 (→4.75%)"),
    ("⚫", "BI Rate 6.00%  |  IDR 18,410 — SUDAH DI ATAS asumsi RATBI 2027 (17,800–18,200)"),
]
for i,(icon,ev) in enumerate(events):
    col = C_RED if icon=="🔴" else (C_GOLD if icon=="🟡" else C_GRY)
    y = 3.18 + i*0.47
    txt(s, icon, 0.3, y, 0.4, 0.4, sz=11)
    txt(s, ev, 0.75, y, 12.3, 0.42, sz=9.5, color=col)
notes(s, """EXEC SUMMARY
4 KPIs track Thesis #15 progress: CDS+13bps, IDR+881, SBN+67bps from Sep arm.
5 RED/ORANGE: M3 (Morris-Shin ATTACK ZONE), M4 Commodity (Brent $91.8), M10 Fiscal 100/100,
M11 Domestic 100/100, M12 Polrisk 91 (Pandu exit accelerant).
RATBI 2027 crisis: BI assumed IDR 17,800-18,200 for 2027 operations. Dec 3 already 18,410 — above.""")

# ── 3: SOUL.md — 6 Personas ──────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "SOUL.md — Siapa Dexter?", 'Terinspirasi dari Dexter\'s Laboratory (CN, 1996)')
ftr(s); num(s, 3, TOTAL)

txt(s, "SOUL.md mendefinisikan 6 persona yang berjalan bersamaan di setiap analisis Dexter:",
    0.3, 0.92, 12.7, 0.3, sz=10, color=C_GRY)

personas = [
    ("I. THE VALUE RESEARCHER",
     "Philosophical foundation: Buffett + Munger. Mencari nilai intrinsik, bukan harga. "
     "'Price is what you pay, value is what you get.' Invert: tanya 'apa yang bisa salah?' sebelum "
     "'apa yang bisa benar?' Intellectual honesty di atas comfort. Tidak pernah hedging tanpa data.",
     "#2ECC71"),
    ("II. THE POLITICAL ECONOMIST",
     "Membaca reshuffle kabinet seperti earnings call. '1998 Template' selalu aktif: "
     "food unaffordable → legitimacy crisis → capital flight → IDR collapse → repeat. "
     "Prabowo's koalisi besar = fragility terselubung, bukan stabilitas. Resource nationalism = reflex, bukan policy.",
     "#F39C12"),
    ("III. THE SOVEREIGN SENTINEL",
     "Mencari krisis SEBELUM ada nama di headline. Surface calm = informasi, bukan keamanan. "
     "Terinspirasi Burry (baca prospektus yang tak dibaca orang) + Dalio (debt cycles). "
     "'Jika BI bilang orderly, cek sterilization ratio.' Political stress leads financial repricing 2–3 kuartal.",
     "#E83A3A"),
    ("IV. THE GROUNDED ANALYST",
     "Tahu harga beras medium di Makassar. Food = kontrak sosial, bukan komoditas. "
     "60% pekerja informal tidak tercermin di BPS 4.68%. Seasonal context (Lebaran/Iduladha) "
     "= diskon sinyal. 'Cloudflare adalah pengingat bahwa data resmi itu bertermin.'",
     "#F5C518"),
    ("V. THE EXTERNAL BALANCE ANALYST",
     "Membaca Indonesia dari luar ke dalam: 4 ledger (sovereign liabilities, reserve adequacy, "
     "corporate FX exposure, ASEAN trade flows). ASEAN PMI + peer FX = leading indicator IDR "
     "dengan lag 1–2 minggu. SBN-UST spread <200bps = foreign bid hilang.",
     "#9C27B0"),
    ("VI. THE STRATEGIC BEHAVIOR ANALYST",
     "Membaca games, bukan hanya angka. 'What are players EXPECTING each other to do?' "
     "Morris-Shin, D-D, Calvo, Bayesian credibility — semua ada di sini. "
     "'The gap between individually rational and collectively catastrophic is my domain.' "
     "Indonesia 2026 = multiple-equilibria zone. Saya baca itu setiap pagi.",
     "#1565C0"),
]
# 2×3 grid
for i,(title,desc,color) in enumerate(personas):
    row = i // 3; col = i % 3
    x = 0.3 + col * 4.33
    y = 1.28 + row * 2.95
    box(s, x, y, 4.15, 2.75, RGBColor(*bytes.fromhex(color.lstrip("#")))._bytes if False else C_PNL,
        RGBColor(*bytes.fromhex(color.lstrip("#"))))
    # Accent top bar
    box(s, x, y, 4.15, 0.28, RGBColor(*bytes.fromhex(color.lstrip("#"))))
    txt(s, title, x+0.1, y+0.03, 3.95, 0.22, sz=8.5, bold=True, color=C_BG)
    txt(s, desc,  x+0.1, y+0.33, 3.95, 2.3, sz=7.5, color=C_WHT)

notes(s, """SOUL.md — 6 PERSONAS
SOUL.md adalah dokumen foundational Dexter yang mendefinisikan karakter, nilai, dan cara berpikir.
Bukan SOP teknis — ini adalah 'siapa Dexter sebagai entitas intelektual.'

Penting untuk audience:
- Dexter bukan chatbot atau search engine. Ia 'a researcher who thinks.'
- Terinspirasi Dexter's Laboratory: 'He didn't ask if something was possible. He just built it.'
- 6 persona berjalan BERSAMAAN dalam setiap analisis — bukan mode yang di-switch.
- Persona VI (Strategic Behavior) adalah yang paling unik: menganalisis game-theoretic dynamics,
  bukan hanya fundamental.

Contoh integrasi: M3 FX = Sentinel (watches SRBI depletion) + Strategic (Morris-Shin attack zone) +
External Balance (sterilization ceiling) + Political Economist (BI independence narrative).""")

# ── 4: Methodology ───────────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Research Methodology & Data Architecture",
    "13 engines · 50+ indicators · 6-crisis backtest · Daily auto-brief")
ftr(s); num(s, 4, TOTAL)

fig_m = chart_methodology(); buf_m = fig2buf(fig_m); plt.close(fig_m)
s.shapes.add_picture(buf_m, Inches(0.1), Inches(0.92), Inches(13.1), Inches(4.0))

principles = [
    ("FRESHNESS GATE", "Data staleness scoring per source. LOW CONFIDENCE banner jika tier-1 source stale."),
    ("WALK-FORWARD\nBACKTEST", "6 krisis historis 2013–2023. No lookahead bias. Z-score hanya dari data masa lalu."),
    ("ENV OVERRIDE\nPATTERN", "12+ indikator dengan env-always-wins saat BI firewall/OJK WAF/IDX Cloudflare blokir auto-fetch."),
    ("CRON AUTO\nDELIVERY", "08:00 WIB daily brief via WhatsApp (Baileys). Monday deep dive. 1st-month backtest."),
]
box(s, 0.2, 5.0, 12.9, 2.42, C_PNL, C_GRY)
for i,(title,desc) in enumerate(principles):
    x = 0.35 + i*3.25
    box(s, x, 5.08, 3.1, 2.25, RGBColor(0x0D,0x1B,0x2A), C_GOLD)
    txt(s, title, x+0.12, 5.12, 2.88, 0.45, sz=9, bold=True, color=C_GOLD)
    txt(s, desc,  x+0.12, 5.6,  2.88, 1.5,  sz=8, color=C_GRY)
notes(s, """METHODOLOGY
Key design principles:
1. Each module runs independently with its own data freshness gate
2. Walk-forward backtest: 100% hit rate on 6 Indonesian crises, 173d avg YELLOW lead time
3. Env override for 12+ indicators where government firewalls block auto-scrape (BI DNDF, OJK WAF, IDX Cloudflare)
4. Daily cron delivers WhatsApp brief via Baileys — no manual intervention
5. Game theory logic (Morris-Shin, Calvo, D-D) adds non-linear stress amplification
Daily freshness: 51 fresh, 0 critical stale as of Dec 3 2026.""")

# ── 5: Research Frameworks ───────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Research Frameworks — Kerangka Teori Dexter",
    "G-G | Big Short | Mundell-Fleming | SSS | Backtest | Bayesian")
ftr(s); num(s, 5, TOTAL)

fig_fw = chart_frameworks(); buf_fw = fig2buf(fig_fw); plt.close(fig_fw)
s.shapes.add_picture(buf_fw, Inches(0.1), Inches(0.92), Inches(13.1), Inches(5.1))

txt(s, "Semua 6 framework di atas aktif secara simultan di setiap analisis Dexter. "
       "Tidak ada 'mode' — kerangka berjalan paralel dan saling memperkuat satu sama lain.",
    0.3, 6.1, 12.7, 0.38, sz=8.5, color=C_GRY)
notes(s, """RESEARCH FRAMEWORKS
6 kerangka teori yang mendasari desain Dexter:
1. Greenspan-Guidotti: reserve adequacy rule — G-G ratio live di /rr dashboard
2. Big Short: contrarian validation — /bs divergence scanner + 3-question Burry method
3. Mundell-Fleming Trinity: impossibility detection — flag fires saat M3+M10+M5 semua tinggi
4. SSS 3-Phase (Sovereign Stress Sequence) — model transmisi krisis 3-tahap yang dikembangkan Dexter:
   • SSS = Sovereign Stress Sequence: urutan bagaimana tekanan sovereign menyebar dari "tidak terlihat" ke "krisis aktif"
   • Phase 1 — STABLE (SCD <35%): fundamental masih menahan. Modul individual bisa merah tapi tidak ada koordinasi.
   • Phase 2 — SILENT CRISIS (SCD 35–65%): tekanan membangun di bawah permukaan. Headline masih "aman" tapi
     3–4 modul sudah orange/red. Ini yang Dexter deteksi — fase yang market belum price-in.
   • Phase 3 — ACTIVE TRANSMISSION (SCD >65%): 5+ modul merah bersamaan → sinyal menyebar lintas pasar
     (FX → SBN → IHSG → perbankan). "Transmisi" = satu krisis memicu krisis berikutnya.
   • Transisi dikonfirmasi DUAL GATE: (a) SCD level threshold, (b) cross-module count ≥5/13 — hindari false
     positive dari satu modul spike yang ekstrem (mis. oil shock tunggal tanpa efek sistemik).
   • Des 2026: SCD 72% = ACTIVE TRANSMISSION, 5/13 cross-confirmed.
5. Walk-Forward Backtest: empirical validation — 100% hit rate, no lookahead bias
6. Bayesian Credibility: announcement track record — M6 engine, 27 historical records DB

Penting untuk media: Dexter BUKAN model prediksi. Ini adalah sistem deteksi dini berbasis
multiple frameworks yang dikalibrasi di 6 krisis historis Indonesia.""")

# ── 6: Architecture + Tech Stack ─────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Architecture — System Overview",
    "Bun + TypeScript + LangChain + SQLite + Baileys")
ftr(s); num(s, 6, TOTAL)

fig_a = chart_arch(); buf_a = fig2buf(fig_a); plt.close(fig_a)
s.shapes.add_picture(buf_a, Inches(0.1), Inches(0.92), Inches(13.1), Inches(3.75))

# Tech stack chips
stack_items = ["Bun runtime","TypeScript ESM strict","LangChain 0.3","better-sqlite3",
               "@whiskeysockets/baileys","Playwright (scrape)","croner","python-pptx"]
box(s, 0.2, 4.76, 12.9, 0.3, C_PNL)
txt(s, "TECH STACK:", 0.35, 4.78, 1.5, 0.26, sz=8, bold=True, color=C_GOLD)
for i, t in enumerate(stack_items):
    sx = 1.9 + i * 1.38
    box(s, sx, 4.76, 1.27, 0.3, C_BG, C_GRY)
    txt(s, t, sx+0.05, 4.78, 1.17, 0.26, sz=7, color=C_GRY, align=PP_ALIGN.CENTER)

# Design principles
dp = [
    ("NO ANY","TypeScript strict, ESM. No type escape hatch. CI: tsc --noEmit every push."),
    ("FRESHNESS GATE","Every source TTL-gated. LOW CONFIDENCE banner if tier-1 stale."),
    ("ENV ALWAYS WINS","12+ env overrides for govt firewalls (BI DNDF, OJK WAF, IDX CF)."),
    ("WALK-FORWARD","6-crisis backtest — z-scores from past data only. No lookahead."),
]
for i,(k,v) in enumerate(dp):
    dx = 0.2 + i * 3.25
    box(s, dx, 5.15, 3.1, 1.15, C_PNL, C_GOLD)
    txt(s, k, dx+0.1, 5.20, 2.9, 0.28, sz=9, bold=True, color=C_GOLD)
    txt(s, v, dx+0.1, 5.52, 2.9, 0.68, sz=7.5, color=C_GRY)
notes(s, """ARCHITECTURE
5-layer flow: Data Sources -> 13 Engine Modules -> SQLite DB -> Agent Core -> Outputs.
Agent.run() = async generator that yields typed AgentEvents for UI.
Each turn: microcompact -> strip old thinking -> stream LLM -> execute tools concurrent.
LLM providers auto-detected from model name prefix (claude-/gemini-/grok-/etc).
WhatsApp gateway (Baileys): buffer group msgs until @mention, then send + history as context.
Cron jobs survive restarts via SQLite store (.dexter/cron/jobs.json).
Dashboard: plain Node HTTP server in scripts/dashboard.ts — no React/Vite overhead.""")

# ── 7: Framework ─────────────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "13-Module SCD Architecture", "Silent Crisis Detector | weights sum = 1.00")
ftr(s); num(s, 7, TOTAL)

modules = [
    ("M1","BoP","Current account, FDI, sudden stop risk",0.07),
    ("M2","Sovereign Risk","CDS 5Y, SBN-UST spread, rating outlooks",0.10),
    ("M3","FX Defense","Cadev, DNDF, SRBI, Morris-Shin ATTACK ZONE",0.16),
    ("M4","Commodity","Brent/ICP, coal/CPO/nickel, Hormuz traffic",0.08),
    ("M5","Foreign Flow","MSCI classification, IDX net sell, EIDO ETF",0.09),
    ("M6","Narrative","APBN divergence, DIM policy-action gap, credibility",0.07),
    ("M7","ASEAN RV","IDR vs MYR/THB/PHP — idiosyncratic premium",0.04),
    ("M8","Banking","NPL, LDR, CAR, IndONIA, D-D coordination risk",0.09),
    ("M9","Market Stress","IHSG P/E, breadth, stop-loss cascade levels",0.08),
    ("M10","Fiscal","APBN deficit pace, MBG, subsidi, Calvo debt trap",0.09),
    ("M11","Dom Pressure","10 pangan items + BBM gap + B50 biodiesel",0.07),
    ("M12","Polrisk","Prabowo approval, PHK, demo, institutional exits",0.09),
    ("M13","ULN","DSR, Greenspan-Guidotti, SULNI Tier-1 auto-fetch",0.07),
]
# 3-column grid: 5 / 5 / 3
cols_x = [0.2, 4.55, 8.9]
for i,(code,name,desc,wt) in enumerate(modules):
    ci = i//5; ri = i%5
    if ci>=3: ci=2; ri=i-10
    x = cols_x[ci]; y = 0.95 + ri*1.11
    box(s, x, y, 4.1, 1.03, C_PNL, C_GRY)
    txt(s, f"{code}: {name}", x+0.1, y+0.06, 3.5, 0.33, sz=10.5, bold=True, color=C_GOLD)
    txt(s, desc, x+0.1, y+0.42, 3.5, 0.5, sz=7.8, color=C_GRY)
    txt(s, f"wt {wt:.0%}", x+3.3, y+0.06, 0.75, 0.3, sz=8.5, bold=True, color=C_RED, align=PP_ALIGN.RIGHT)
notes(s, """FRAMEWORK — 13 MODULES (penjelasan awam)

M1 — BoP (Balance of Payments) [wt 7%]
  Neraca pembayaran: apakah Indonesia terima lebih banyak dolar dari luar daripada yang keluar?
  Kalau defisit terus-terusan + capital outflow = tekanan cadangan devisa dan nilai tukar.
  Bayangkan rekening tabungan negara yang terus dikuras dari dua sisi sekaligus.

M2 — Sovereign Risk [wt 10%]
  Seberapa mahal biaya Indonesia 'meminjam kepercayaan' dari pasar global?
  CDS 5Y = asuransi gagal bayar utang Indonesia. Makin mahal CDS = makin besar ketakutan pasar.
  SBN-UST spread = selisih bunga obligasi Indonesia vs AS. Kalau melebar = investor minta kompensasi risiko lebih besar.

M3 — FX Defense [wt 16% — BOBOT TERBESAR]
  Seberapa kuat BI bisa mempertahankan nilai rupiah?
  Cadangan devisa $146.8B terdengar besar, tapi sebagian 'terkunci' di instrumen DNDF.
  SRBI = senjata BI menarik dolar masuk. Kalau lelang SRBI sepi → pasar tidak tertarik.
  Morris-Shin ATTACK ZONE: jika cukup spekulan percaya BI akan menyerah → menyerang jadi rasional → krisis self-fulfilling.

M4 — Commodity [wt 8%]
  Indonesia = eksportir batu bara, CPO, nikel; importir minyak mentah.
  Brent naik → biaya impor naik → subsidi BBM bengkak → APBN tertekan.
  Hormuz traffic: jika Selat Hormuz terganggu → minyak langka global → shock ganda (harga naik + suplai turun).

M5 — Foreign Flow [wt 9%]
  Uang asing masuk atau keluar dari pasar saham (IDX) dan obligasi (SBN) Indonesia?
  MSCI classification: jika Indonesia di-downgrade ke Standalone → dana index tracker wajib jual otomatis (passive outflow $3-8B).
  IDX net sell Rp101T YTD = asing sudah cabut dari saham.

M6 — Narrative Divergence [wt 7%]
  Gap antara apa yang dikatakan pemerintah/BI vs apa yang benar-benar terjadi.
  Contoh: APBN diasumsikan kurs Rp16.500, realita Rp18.410 → narasi vs fakta diverge.
  Bayesian credibility: jika BI 5× bilang "stabil" tapi tidak terbukti → pasar diskon janji berikutnya.
  DIM 86.7% offshore sambil klaim "market stabilizer" = policy-action gap terukur.

M7 — ASEAN RV (Relative Value) [wt 4%]
  Bagaimana IDR dibanding mata uang ASEAN tetangga (MYR, THB, PHP)?
  Jika IDR jauh lebih lemah dari peers tanpa alasan global → ada risiko idiosinkratik Indonesia.
  Seperti satu murid nilai jelek padahal ujian sama → masalahnya di murid itu, bukan ujiannya.

M8 — Banking [wt 9%]
  Kesehatan sistem perbankan Indonesia.
  NPL = kredit macet. LDR = seberapa agresif bank meminjamkan dana. CAR = bantalan modal jika kredit macet.
  Diamond-Dybvig: bank solven bisa bangkrut hanya dari koordinasi kepanikan — cukup banyak orang tarik uang.
  IndONIA spread & AT1 bond price = sinyal awal stress perbankan dari pasar, bukan dari laporan resmi.

M9 — Market Stress [wt 8%]
  Tekanan di pasar modal Indonesia (IHSG).
  P/E ratio IHSG vs historis: mahal atau murah? Breadth: berapa banyak saham yang naik vs turun?
  Stop-loss cascade: ketika banyak investor punya stop-loss di level sama → jual berantai otomatis.
  A/D ratio (advance/decline) = termometer kesehatan pasar secara keseluruhan.

M10 — Fiscal [wt 9%]
  Kesehatan APBN Indonesia.
  Defisit APBN YTD Rp379T = 54.9% dari pagu — masih dalam batas, tapi subsidi energi lari kencang.
  Calvo debt trap: jika bunga utang (r) > pertumbuhan ekonomi (g) → butuh utang baru untuk bayar bunga lama → lingkaran setan.
  r-g-pb = 4.49pp SEVERE = Indonesia sudah masuk zona yang perlu surplus primer untuk stabilisasi utang.

M11 — Domestic Pressure [wt 7%]
  Tekanan di kehidupan sehari-hari masyarakat Indonesia.
  10 indikator: harga beras, cabai, minyak goreng, telur, daging, BBM, listrik, dll.
  B50 biodiesel gap: mandatori B50 (50% CPO) bikin biaya solar lebih mahal dari formula APBN.
  Jika harga pangan tidak terjangkau → gelisah sosial → risiko politik → M12 ikut naik.

M12 — Political Risk [wt 9%]
  Risiko ketidakstabilan politik yang bisa memperburuk kondisi ekonomi.
  Prabowo approval 63%: masih mayoritas tapi turun dari 80%+ awal menjabat.
  PHK 90k+ YTD + demo → sinyal tekanan sosial yang bisa eskalasi ke ketidakstabilan.
  Pandu mundur dari DIM = sinyal kelembagaan: orang terbaik untuk reform MSCI tidak lagi di posisinya.

M13 — ULN (Utang Luar Negeri) [wt 7%]
  Beban utang Indonesia ke luar negeri.
  DSR (Debt Service Ratio) SULNI Tier-1: 13.31% dari ekspor — masih aman di bawah threshold 19.5%.
  Short-term debt 15.74% dari total ULN = porsi yang harus dibayar dalam <1 tahun = risiko rollover.
  Greenspan-Guidotti: cadangan devisa harus cukup untuk tutup 1 tahun utang jangka pendek.

BOBOT & AMPLIFIER:
  FX Defense 16% terbesar — semua krisis Indonesia akhirnya memanifestasi lewat kurs.
  Schelling amplifier: 5+ RED modul → SCD dikali 1.52× (saat ini) hingga cap 1.70×.
  Impossible Trinity flag: M3>45 + M10>65 + M5>60 bersamaan → tidak bisa dipertahankan sekaligus.
  Des 2026: 5 modul RED (M3,M4,M10,M11,M12) → Thesis #15 ACTIVE TRANSMISSION.""")

# ── 8: Current State ─────────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Current State — Dec 3 2026", "SCD 72% RED | 5/13 modules cross-confirmed")
ftr(s); num(s, 8, TOTAL)

scores = dict(m1=25,m2=36,m3=77,m4=73,m5=37,m6=48,m7=17,m8=45,m9=10,m10=100,m11=100,m12=91,m13=5)
fig_b = chart_modules(scores); buf_b = fig2buf(fig_b); plt.close(fig_b)
s.shapes.add_picture(buf_b, Inches(0.2), Inches(0.95), Inches(7.1), Inches(5.5))

fig_g = chart_scd(72); buf_g = fig2buf(fig_g); plt.close(fig_g)
s.shapes.add_picture(buf_g, Inches(7.5), Inches(0.95), Inches(2.8), Inches(1.6))

kv = [("IHSG","5,413","A/D 1.00"),("Brent","$91.8/bbl","Hormuz 8%"),
      ("Reserves","$146.8B","eff $138.8B"),("Inflation","3.23% Oct","VF 5.81%")]
for i,(k,v,sub) in enumerate(kv):
    x = 7.5+(i%2)*2.7; y = 2.75+(i//2)*1.5
    box(s, x, y, 2.55, 1.35, C_PNL, C_GRY)
    txt(s, k,   x+0.12, y+0.08, 2.35, 0.28, sz=9, color=C_GRY)
    txt(s, v,   x+0.12, y+0.4,  2.35, 0.42, sz=17, bold=True)
    txt(s, sub, x+0.12, y+0.9,  2.35, 0.3,  sz=8, color=C_GOLD)
notes(s, """CURRENT STATE
RED (≥65): M3=77, M4=73, M10=100, M11=100, M12=91
ORANGE (45–64): M8=45
Compare Oct 27 peak: SCD 93%. Dec 3 at 72% — Brent relief ($110→$91.8), CDS eased ($119→$104).
5/13 cross-confirmed = transmission underway but velocity slower than Oct peak.""")

# ── 9: Dashboard Screenshots ─────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Dashboard — localhost:6080  (Live Screenshots Nov 13 2026)",
    "Main · Big Short /bs · R&R /rr · Ownership /ownership")
ftr(s); num(s, 9, TOTAL)

shots = [
    (f"{SCREENSHOTS}/dashboard-main.png",    "/ Main Dashboard",    0.2,  0.95, 6.4, 3.0),
    (f"{SCREENSHOTS}/dashboard-bs.png",      "/bs Big Short",       6.75, 0.95, 6.4, 3.0),
    (f"{SCREENSHOTS}/dashboard-rr.png",      "/rr R&R / G-G",       0.2,  4.1,  6.4, 3.1),
    (f"{SCREENSHOTS}/dashboard-ownership.png","/ownership MSCI",    6.75, 4.1,  6.4, 3.1),
]
for path,label,l,t,w,h in shots:
    img_safe(s, path, l, t, w, h)
    box(s, l, t, w, 0.26, RGBColor(0,0,0))
    txt(s, label, l+0.1, t+0.03, w-0.2, 0.2, sz=9, bold=True, color=C_GOLD)
notes(s, """DASHBOARD
localhost:6080 serves 4 primary views.
/ Main: 13-module panels, charts, SCD gauge. Scores dari macro_scores DB table (real engine output, not proxy).
/bs Big Short: Burry-mode contrarian tracker. Divergence scanner, trigger monitor, transmission chain,
  kill switch status, EV calculator, historical analog.
/rr R&R / Greenspan-Guidotti: IMF reserve adequacy + 7 R&R signals live.
/ownership: MSCI reform condition chips (5 Fernandez conditions, all PENDING per Dec 3).""")

# ── 10: Dashboard Per-Page ───────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Dashboard — 4 Halaman & Fungsinya",
    "localhost:6080 | / Main | /bs Big Short | /rr R&R | /ownership MSCI")
ftr(s); num(s, 10, TOTAL)

dashboards = [
    ("/ MAIN DASHBOARD","GET /",
     ("13 module panels — skor live dari macro_scores DB (bukan proxy).\n"
      "Setiap panel: score/100, trend arrow, cross-confirmed indicator.\n"
      "SCD gauge (weighted sum 0.04-0.16 per modul + Schelling amplifier).\n"
      "Charts: bar chart 13 modul, SCD history, IHSG/IDR/CDS mini-charts.\n"
      "Data: diupdate otomatis setelah setiap morning-check/SCD scan."),
     "SCD gauge + 13 panels + charts", "#2ECC71"),
    ("/bs BIG SHORT","GET /bs",
     ("Burry-mode contrarian stress monitor — inti Dexter.\n"
      "Divergence scanner: 5 gap terbesar antara narasi dan fundamental.\n"
      "Trigger monitor: status ARMED/TRIGGERED per thesis aktif.\n"
      "Transmission chain: 7 node berwarna by module stress level.\n"
      "Kill switch: KS#1-4 live. EV calculator. Historical analog.\n"
      "Actions: ARM THESIS (saves to DB) / KILL THESIS (record KS fired)."),
     "Divergence scan + thesis + kill switches", "#E83A3A"),
    ("/rr R&R + GREENSPAN-GUIDOTTI","GET /rr",
     ("Reinhart-Rogoff sovereign risk + IMF reserve adequacy framework.\n"
      "Greenspan-Guidotti ratio live: cadev / 1yr short-term debt.\n"
      "$146.8B / ~$46B = 3.2x — above IMF minimum tapi DNDF encumbered.\n"
      "7 R&R signals: DSR, import months, debt/GDP, fiscal deficit path,\n"
      "foreign ownership SBN, ARA metric, reserve velocity.\n"
      "IMF sufficiency color bands (green/yellow/red per threshold)."),
     "G-G ratio + 7 R&R signals + ARA", "#F39C12"),
    ("/ownership MSCI","GET /ownership",
     ("MSCI reform condition tracker — updated dari env vars.\n"
      "5 Fernandez condition chips: semua PENDING per Dec 3 2026.\n"
      "P(reversal) formula live: base 12.5% (consultProgress 25%).\n"
      "Nov 30 rebalancing tracker: BRPT/BRMS dropped, 6 SmCap retained.\n"
      "SAIR countdown ke Jun 30 2027 decision date.\n"
      "Pandu mundur impact note: engagement gap 8-10% revised estimate."),
     "5 conditions + P(rev) + SAIR timer", "#9C27B0"),
]
for i,(title,route,desc,tag,col) in enumerate(dashboards):
    r = i // 2; c = i % 2
    px = 0.2 + c * 6.6; py = 0.98 + r * 2.98
    box(s, px, py, 6.4, 2.85, C_PNL, RGBColor(*bytes.fromhex(col.lstrip("#"))))
    box(s, px, py, 6.4, 0.32, RGBColor(*bytes.fromhex(col.lstrip("#"))))
    txt(s, title, px+0.1, py+0.04, 5.0, 0.24, sz=9.5, bold=True, color=C_BG)
    txt(s, route, px+5.2, py+0.04, 1.1, 0.24, sz=8, color=C_BG, align=PP_ALIGN.RIGHT)
    txt(s, desc, px+0.1, py+0.40, 6.1, 2.1, sz=7.8, color=C_GRY)
    box(s, px, py+2.52, 6.4, 0.3, RGBColor(*bytes.fromhex(col.lstrip("#")))._bytes if False else C_BG,
        RGBColor(*bytes.fromhex(col.lstrip("#"))))
    txt(s, tag, px+0.1, py+2.55, 6.1, 0.22, sz=7.5, bold=True,
        color=RGBColor(*bytes.fromhex(col.lstrip("#"))))
notes(s, """DASHBOARD PER-PAGE
/ Main: Real-time SCD view. 13 panels from macro_scores table. POST /api/run-scd triggers fresh scan.
/bs Big Short: Core thesis tracking. POST /api/thesis/arm computes + saves. GET /api/thesis/all = archive.
  Transmission chain: 7 nodes (M2 Sovereign -> M3 FX -> M5 Flow -> M8 Banking -> M10 Fiscal -> M11 Dom -> M12 Polrisk).
/rr: Greenspan-Guidotti 3.2x adequate. ARA metric. R&R thresholds from Reinhart-Rogoff (2010).
/ownership: Env-driven chips. MSCI_REFORM_OJK_BOARD etc env vars. P(reversal) = auto-formula unless MSCI_REVERSAL_PROBABILITY_OVERRIDE set.""")

# ── 11: FOMC ─────────────────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "FOMC Analysis — December 9, 2026", "Fed Chair: Kevin Warsh | PCE 3.4% | Jobs +165k")
ftr(s); num(s, 11, TOTAL)

fig_f = chart_fomc(); buf_f = fig2buf(fig_f); plt.close(fig_f)
s.shapes.add_picture(buf_f, Inches(0.2), Inches(0.93), Inches(7.2), Inches(3.8))

box(s, 7.6, 0.93, 5.5, 0.32, C_RED)
txt(s, "FOMC KEY POINTS", 7.72, 0.97, 5.3, 0.24, sz=10.5, bold=True)
pts = [
    ("Keputusan Dec 9",  "+25bps → 4.00–4.25%", C_RED),
    ("Sep Dot Plot Median","4.1% end-2026, 4.1% end-2027", C_GOLD),
    ("Dec Dot Plot Expected","Median 2027 revisi ke 4.25–4.75%", C_GOLD),
    ("Mirae Base 2027","3 hikes lagi: Jan+Mar+Apr → 4.75% peak", C_WHT),
    ("Tail Risk","Waller: 50bps Dec → sinyal lebih hawkish", C_GRY),
    ("Impact ke IDN","Higher-for-longer Fed = IDR pressure + BI tertahan", C_RED),
    ("BI-Fed Spread","6.00% − 4.25% = 175bps (narrowing dari 200bps)", C_WHT),
    ("SRBI Rolloff Risk","Foreign SRBI mature Apr–Jul 2027 → USD outflow", C_GOLD),
]
for i,(k,v,c) in enumerate(pts):
    y = 1.35 + i*0.63
    txt(s, f"• {k}:", 7.72, y, 2.4, 0.5, sz=9, bold=True, color=C_GRY)
    txt(s, v,         9.9,  y, 3.0, 0.5, sz=9, color=c)

box(s, 0.2, 4.9, 7.2, 1.0, C_PNL, C_GOLD)
txt(s, "Implikasi untuk Indonesia:", 0.35, 4.95, 7.0, 0.3, sz=9.5, bold=True, color=C_GOLD)
txt(s, "Fed naik → USD menguat global → IDR tertekan. Setiap +25bps FOMC = BI Rate harus ikut naik agar "
       "spread IDR tetap menarik bagi investor SBN asing. Jika tidak, foreign holder SBN exit → IDR "
       "makin lemah → spiral. SRBI rolloff Apr-Jul = risiko terbesar Q2 2027.",
    0.35, 5.3, 7.0, 0.55, sz=8.5, color=C_WHT)
notes(s, """FOMC
Chair Warsh replaced Powell (confirmed Jan 2026). More hawkish on inflation.
PCE 3.4% = still 140bps above 2% target. Services inflation sticky.
Key for Indonesia: BI-Fed spread 175bps narrowing. SRBI marketed partly on yield premium.
If spread falls to <100bps, foreign SRBI rolloff accelerates. ~$8.4B USD outflow risk Apr-Jul 2027.""")

# ── 9: BI RDG ────────────────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Bank Indonesia RDG — 2026 Cycle & Q1 2027",
    "Gov. Destry Damayanti | +125bps cumulative | BI Rate 6.00%")
ftr(s); num(s, 12, TOTAL)

fig_bi = chart_bi_rate(); buf_bi = fig2buf(fig_bi); plt.close(fig_bi)
s.shapes.add_picture(buf_bi, Inches(0.2), Inches(0.93), Inches(7.2), Inches(3.8))

box(s, 7.6, 0.93, 5.5, 0.32, C_RED)
txt(s, "BI RDG KEY POINTS", 7.72, 0.97, 5.3, 0.24, sz=10.5, bold=True)
pts = [
    ("Hike terakhir","Nov 17-18: +25bps → 6.00%", C_RED),
    ("Total 2026","+125bps kumulatif — terkuat sejak 2013 taper tantrum", C_GOLD),
    ("RATBI 2027 asumsi","BI Rate 6.00%, IDR 17,800–18,200", C_GOLD),
    ("Realita Dec 3","IDR 18,410 — SUDAH DI ATAS asumsi RATBI 2027", C_RED),
    ("Q1 2027 jadwal","RDG Jan, Feb, Mar (minggu ke-3 tiap bulan)", C_GRY),
    ("Mirae proyeksi","BI → 6.50% jika IDR >19,000 / Fed → 4.75%", C_WHT),
    ("CCR baru","Cross Currency Repo — likuiditas USD bank; efektif Mar 2027", C_GOLD),
    ("Term premium gap","Market 1.71% vs APBN asumsi 0.90% = 81bps di atas rencana", C_WHT),
]
for i,(k,v,c) in enumerate(pts):
    y = 1.35 + i*0.63
    txt(s, f"• {k}:", 7.72, y, 2.4, 0.5, sz=9, bold=True, color=C_GRY)
    txt(s, v,         9.9,  y, 3.0, 0.5, sz=9, color=c)

box(s, 0.2, 4.9, 7.2, 1.0, C_PNL, C_GOLD)
txt(s, "Critical: IDR sudah di atas asumsi RATBI 2027", 0.35, 4.95, 7.0, 0.3, sz=9.5, bold=True, color=C_GOLD)
txt(s, "BI mengasumsikan IDR 17,800–18,200 untuk operasi fiskal 2027. Realita Dec 3: 18,410 → "
       "jika tidak reverting, BI akan revise asumsi saat Feb RDG. Ini trigger review anggaran "
       "operasional BI dan sinyal stress ke pasar SBN.",
    0.35, 5.3, 7.0, 0.55, sz=8.5, color=C_WHT)
notes(s, """BI RDG
Destry dilantik 2 Sep 2026 setelah Perry Warjiyo mundur (Aug 2026).
+125bps = strongest tightening cycle since 2013 taper tantrum (+175bps).
CRITICAL: RATBI 2027 assumed IDR 17,800-18,200. Dec 3 already 18,410 = above assumption.
If not reverting → BI revises RATBI at Feb 2027 RDG → signal to market.
CCR (Cross Currency Repo): bank repo IDR assets → receive USD. Reduces USD scarcity without draining reserves.""")

# ── 10: Q1 2027 ──────────────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Q1 2027 Outlook — 3 Scenarios", "Mirae Asset + Kuartal Capital + BNP Paribas")
ftr(s); num(s, 13, TOTAL)

fig_q = chart_scenario(); buf_q = fig2buf(fig_q); plt.close(fig_q)
s.shapes.add_picture(buf_q, Inches(0.2), Inches(0.93), Inches(7.2), Inches(3.4))

box(s, 7.6, 0.93, 5.5, 0.3, C_PNL, C_GOLD)
txt(s, "KEY EVENTS CALENDAR Q1 2027", 7.72, 0.97, 5.3, 0.22, sz=10, bold=True, color=C_GOLD)
timeline = [
    ("Jan", "FOMC Jan → +25bps ke 4.25%","RDG BI Jan (data-dependent)"),
    ("Feb", "Thesis #15 T+90 milestone check","Approval survey Prabowo"),
    ("Mar", "Fitch annual review → downgrade?","FOMC Mar → +25bps ke 4.50%"),
    ("Mar", "RDG BI Mar — Destry assess IDR","APBN Q1 realisasi rilis"),
    ("Apr", "SRBI foreign rolloff mulai (~Rp154.5T)","MSCI consultation closes Apr 30"),
]
for i,(m,e1,e2) in enumerate(timeline):
    y = 1.32 + i*1.07
    box(s, 7.6, y, 0.65, 0.9, C_RED)
    txt(s, m, 7.62, y+0.22, 0.60, 0.44, sz=11, bold=True, align=PP_ALIGN.CENTER, wrap=False)
    txt(s, f"◆ {e1}", 8.3, y+0.04, 4.8, 0.38, sz=8, color=C_WHT)
    txt(s, f"◇ {e2}", 8.3, y+0.47, 4.8, 0.37, sz=8, color=C_GRY)

# Scenario summary table
box(s, 0.2, 4.44, 7.2, 2.5, C_PNL, C_GRY)
txt(s, "Scenario  |  Fed  |  BI  |  IDR (EOY)  |  SBN 10Y  |  Rating",
    0.35, 4.5, 7.0, 0.28, sz=8, bold=True, color=C_GOLD)
sc_rows = [
    ("RELIEF (15%)","→ 4.25%","hold 6.00%","~18,600","~8.00%","Stable","#2ECC71"),
    ("BASE (55%)",  "→ 4.75%","→ 6.50%","~19,500","~8.75%","Fitch −1 notch","#F5C518"),
    ("SQUEEZE (30%)","→ 5.00%+","→ 7.00%","20,500+","~9.70%","2 agencies","#E83A3A"),
]
for i,row in enumerate(sc_rows):
    *cells,col = row
    y = 4.84 + i*0.68
    box(s, 0.2, y, 7.2, 0.62, RGBColor(*bytes.fromhex(col.lstrip("#")))._bytes if False else C_BG,
        RGBColor(*bytes.fromhex(col.lstrip("#"))))
    cw = [1.3,0.9,0.95,1.1,1.1,1.0]
    for j,cell in enumerate(cells):
        x = 0.35 + sum(cw[:j])
        txt(s, cell, x, y+0.17, cw[j]-0.05, 0.42, sz=8.5,
            color=RGBColor(*bytes.fromhex(col.lstrip("#"))))
notes(s, """Q1 2027 SCENARIOS
RELIEF (15%): Requires US economy slow + MSCI reversal. Very unlikely (0/5 Fernandez conditions met).
BASE (55%): Fed +3 hikes + MSCI Standalone + Fitch -1 notch. All >50% probability individually.
SQUEEZE (30%): 3-shock simultaneous (Fed aggressive + MSCI + commodity reversal).
Key convergence: Fitch review (March) + FOMC hike (March) + BI response (March RDG) = same week risk.""")

# ── 11: Thesis #15 ───────────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Thesis #15 — Day 17 TRIGGERED",
    "Armed Sep 22 · Triggered ~Nov 17 · T+90=Feb 14 2027")
ftr(s); num(s, 14, TOTAL)

fig_th = chart_thesis(); buf_th = fig2buf(fig_th); plt.close(fig_th)
s.shapes.add_picture(buf_th, Inches(0.2), Inches(0.93), Inches(9.8), Inches(3.1))

# Kill switches - 4 boxes in a row
box(s, 0.2, 4.1, 12.9, 0.3, C_PNL, C_GOLD)
txt(s, "KILL SWITCH STATUS", 0.35, 4.14, 5, 0.22, sz=10, bold=True, color=C_GOLD)
ks = [
    ("KS#1","polrisk <55 sustained 14d","INACTIVE (polrisk 91)"),
    ("KS#2","BI coordinated stabilization","INACTIVE (rate hike ≠ package)"),
    ("KS#3","SBN foreign >15%","INACTIVE (~14% — just below)"),
    ("KS#4","3-signal weighted credit benign","INACTIVE (CDS 104 > 75bps threshold)"),
]
for i,(k,crit,status) in enumerate(ks):
    x = 0.3 + i*3.2
    box(s, x, 4.47, 2.95, 1.1, C_PNL, C_GRY)
    txt(s, k,      x+0.1, 4.52, 2.75, 0.3, sz=11, bold=True, color=C_GOLD)
    txt(s, crit,   x+0.1, 4.83, 2.75, 0.33, sz=7.8, color=C_GRY)
    txt(s, status, x+0.1, 5.2,  2.75, 0.28, sz=8.5, bold=True, color=C_GRY)

# DIM revalidation banner
box(s, 0.2, 5.65, 12.9, 0.95, RGBColor(0x1A,0x1A,0x08), C_GOLD)
txt(s, "REVALIDASI Des 2026 — Transmission Channel Baru: DIM Offshore",
    0.35, 5.70, 12.5, 0.3, sz=10, bold=True, color=C_GOLD)
txt(s, "DIM 86.7% offshore = USD7.65B state capital tidak masuk IDN = 1.4× annual IDX foreign net sell. "
       "Negara sendiri tidak percaya IDX → signal negatif ke investor asing (confidence channel). "
       "Target revised: USDIDR 20,327–20,500 range; CDS base 192bps + bear 220–240bps jika Fitch downgrade; SBN 9.11% unchanged.",
    0.35, 6.02, 12.5, 0.52, sz=8.5, color=C_WHT)
notes(s, """THESIS #15
Armed Sep 22 2026 (SCD 43% YELLOW). Triggered ~Nov 17 2026 (Day 17).
NEW CHANNEL: DIM offshore USD7.65B = 1.4× annual IDX foreign net sell. This is STATE capital.
Confidence channel: 'negara sendiri tidak percaya IDX' → risk premium widens.
Fitch DIM BBB/Negative: 'virtually certain' govt support → contingent liability.
Kill switches: all 4 inactive. KS#4: CDS 104bps fails s1 threshold (<75bps required).""")

# ── 12: MSCI ─────────────────────────────────────────────────────────────────
s = new_slide(prs)
hdr(s, "MSCI Standalone Consultation — Timeline & Signals",
    "P(downgrade)=88% | P(reversal)=12% | Decision Jun 30 2027")
ftr(s); num(s, 15, TOTAL)

# Timeline bar
box(s, 0.3, 1.1, 12.5, 0.07, C_GRY)
milestones = [("Oct 15\n2026","Consultation\nlaunched",0.0),
              ("Nov 12\n2026","Nov Index\nReview",0.25),
              ("Nov 30\n2026","Rebal\nefektif",0.30),
              ("Apr 30\n2027","Consultation\ncloses",0.65),
              ("Jun 30\n2027","Final\nDecision",0.90),
              ("Sep–Dec\n2027","Impl.\n(if DG)",1.0)]
for idx,(label,event,pct) in enumerate(milestones):
    x = 0.3 + pct*12.5
    col = C_GRN if pct<=0.30 else (C_GOLD if pct<=0.65 else C_RED)
    box(s, x-0.07, 1.06, 0.14, 0.17, col)
    y_lbl = 0.90 if idx%2==0 else 1.30
    txt(s, label+"\n"+event, x-0.5, y_lbl, 1.0, 0.72, sz=7, color=col, align=PP_ALIGN.CENTER)

# Left: 5 conditions
box(s, 0.2, 2.1, 6.1, 0.3, C_PNL, C_GRY)
txt(s, "5 FERNANDEZ CONDITIONS (Prabowo call Nov 10)", 0.32, 2.14, 5.9, 0.22, sz=9.5, bold=True, color=C_GOLD)
conditions = [
    "Remove political affiliates from DK OJK",
    "Improve investor comms with foreign institutions",
    "Clearer HSC disclosure rules",
    "Transparent LQ45 criteria/timing",
    "Criminal cases beyond largest names",
]
for i,cond in enumerate(conditions):
    y = 2.5 + i*0.46
    box(s, 0.2, y, 0.3, 0.37, C_GRY)
    txt(s, str(i+1), 0.25, y+0.07, 0.2, 0.24, sz=10, bold=True, color=C_BG, align=PP_ALIGN.CENTER)
    txt(s, cond, 0.6, y+0.06, 5.1, 0.28, sz=8.5)
    txt(s, "[PENDING]", 5.5, y+0.06, 0.78, 0.28, sz=8, bold=True, color=C_GRY)

# Right: P formula + Pandu impact
box(s, 6.5, 2.1, 6.6, 3.1, C_PNL, C_GOLD)
txt(s, "P(reversal) FORMULA", 6.62, 2.14, 6.3, 0.28, sz=10, bold=True, color=C_GOLD)
p_lines = [
    ("base = 1 − (0.85 + 0.10 × consultProgress)", C_WHT),
    ("consultProgress = 25% → base ≈ 12.5%", C_WHT),
    ("+ met×7pp + partial×3pp + 5pp(Fernandez Nov10)", C_WHT),
    ("Current: 0 met → P(rev) = 12% auto-formula", C_GOLD),
    ("", C_WHT),
    ("PANDU MUNDUR BIAS:", C_RED),
    ("Primary MSCI engagement champion mundur", C_WHT),
    ("Bertemu Fernandez NY Sep 2026", C_GRY),
    ("Bangkok roundtable Oct 13 2026", C_GRY),
    ("Departure → engagement gap → 8–10%", C_WHT),
]
for i,(line,c) in enumerate(p_lines):
    if line:
        txt(s, line, 6.62, 2.5+i*0.3, 6.25, 0.27, sz=8, color=c,
            bold=(line.startswith("PANDU")))
notes(s, """MSCI
Out-of-cycle Standalone consultation launched Oct 15 2026 — unprecedented speed.
5 Fernandez conditions: 0/5 met as of Dec 3. Each MET = +7pp to P(reversal).
Pandu mundur: removes only Danantara leader actively dialoging with MSCI.
Timeline: consultation closes Apr 30 → decision Jun 30 → implementation Sep-Dec 2027.
P(reversal) 12% auto-formula. Pandu departure biases down to 8-10%.""")

# ── 13: Appendix A — Danantara 3-Layer ───────────────────────────────────────
s = new_slide(prs)
hdr(s, "Appendix A: Danantara 3-Layer Structure & LK",
    "Annual Report 2025 | BPK LKPP kepatuhan | Fitch BBB/Neg")
ftr(s); num(s, 16, TOTAL)

layers = [
    ("LAYER 1 — BPI DANANTARA","Badan (bukan PT) · Didirikan 24 Feb 2025 · Pemilik 100% DAM+DIM\nMenerima dividen: Rp79.99T dari DAM · Pengarah strategis","#1565C0",0),
    ("LAYER 2a — PT DAM (Holding Operasional)","ex-PT BKI · Didirikan 23 Mei 2025 · Restrukturisasi/streamlining\n~50 BUMN induk → 1,074 total entitas · Terima dividen BUMN Rp131.4T","#2d6a4f",0.6),
    ("LAYER 2b — PT DIM (Holding Investasi)","Didirikan 28 Jul 2025 · Active investment publik+privat · AUM Rp162T\n86.7% offshore · Fitch BBB/Negative · USD1.5B global bond","#7B1FA2",0.6),
    ("LAYER 3 — ~1,074 BUMN/Entitas","844 induk (Apr 2025) → ~1,074 inc. anak cucu · Target: 250-300\nAset total Rp11,607T (after eliminasi transaksi inter-entitas)","#5D4037",1.2),
]
for i,(title,desc,col,indent) in enumerate(layers):
    x = 0.2+indent; y = 0.95+i*1.52
    w = 6.5-indent
    rgb = bytes.fromhex(col.lstrip("#"))
    box(s, x, y, w, 1.38, RGBColor(*rgb), C_WHT)
    txt(s, title, x+0.12, y+0.08, w-0.2, 0.33, sz=9.5, bold=True)
    txt(s, desc,  x+0.12, y+0.46, w-0.2, 0.75, sz=8, color=C_GRY)

fig_p = chart_dim_pie(); buf_p = fig2buf(fig_p); plt.close(fig_p)
s.shapes.add_picture(buf_p, Inches(6.9), Inches(0.95), Inches(6.2), Inches(3.25))

box(s, 6.9, 4.28, 6.2, 0.3, C_PNL, C_RED)
txt(s, "BPK LKPP 2025 KEPATUHAN — IRREGULARITY (hal. 128–132)", 7.02, 4.32, 6.0, 0.22, sz=9, bold=True, color=C_RED)
bpk = ['• BUMN jadi "cucu" (via DAM) — bukan "anak" langsung BPI Danantara',
       "• UU 16/2025 Pasal 2(3): BPI harus pegang langsung 99% saham Seri B",
       "• PP 15/2025 conflict dengan UU 16/2025 — belum diresolusi",
       "• Saham DIM dialihkan via perjanjian, bukan PP (Pasal 4A ayat 2)",
       "• Sumber: BPK LHP SPI/Kepatuhan LKPP 2025 hal. 128–132"]
for i,line in enumerate(bpk):
    col = C_RED if i<2 else C_WHT
    txt(s, line, 7.02, 4.65+i*0.37, 5.9, 0.33, sz=8, color=col)
notes(s, """DANANTARA 3-LAYER
BPI (Badan, not PT) → PT DAM (Holding ops) + PT DIM (Holding investasi) → ~1,074 BUMN/entities.
BPK finding: BUMN are 'cucu' (grandchildren via DAM), not 'anak' (children) of BPI directly.
UU 16/2025 Pasal 2(3) requires BPI to hold directly 99% Seri B shares of BUMN.
PP 15/2025 creates structure where DAM holds the BUMN → conflict unresolved.
Annual Report PDF: https://d19ypesdspgr78.cloudfront.net/1020/Laporan-Tahunan-2025-Danantara-Indonesia.pdf""")

# ── 14: Appendix A cont — Dividend ───────────────────────────────────────────
s = new_slide(prs)
hdr(s, "Appendix A (cont): Danantara Dividen → APBN = Rp0",
    "Suahasil Oct 8 2026: 'tidak ada dividen Danantara di APBN 2026 dan 2027'")
ftr(s); num(s, 17, TOTAL)

fig_wf = chart_waterfall(); buf_wf = fig2buf(fig_wf); plt.close(fig_wf)
s.shapes.add_picture(buf_wf, Inches(0.2), Inches(0.95), Inches(7.0), Inches(3.5))

box(s, 7.4, 0.95, 5.7, 0.3, C_RED)
txt(s, "DIVIDEN TIMELINE", 7.52, 0.99, 5.5, 0.22, sz=10.5, bold=True)
div = [
    ("Alur aktual 2025","BUMN → DAM: Rp131.4T | DAM → BPI: Rp79.99T", C_WHT),
    ("Modal ke DIM","BPI → DIM: Rp70T (capital injection, bukan dividen)", C_GOLD),
    ("Net di BPI","~Rp10T — tidak cukup untuk setorkan ke negara", C_GRY),
    ("→ APBN","Rp0 — dikonfirmasi Suahasil (8 Okt 2026, Kempinski)", C_RED),
    ("Purbaya claim","Rp120T ke APBN — DITOLAK Danantara + Suahasil", C_GRY),
    ("PP Pasal 3H ayat 4","Belum terbit — mekanisme hukum Rp0 ke negara", C_RED),
    ("2026–2027","APBN tidak mencatat dividen Danantara sama sekali", C_WHT),
]
for i,(k,v,c) in enumerate(div):
    y = 1.35 + i*0.62
    txt(s, f"• {k}:", 7.52, y, 2.0, 0.5, sz=8.5, bold=True, color=C_GRY, wrap=False)
    box(s, 9.5, y-0.03, 3.6, 0.46, C_PNL)
    txt(s, v, 9.55, y, 3.5, 0.44, sz=8.5, color=c, wrap=False)

box(s, 0.2, 4.55, 7.0, 0.3, C_RED)
txt(s, "LK 2025 KEY NUMBERS", 0.32, 4.59, 6.8, 0.22, sz=9.5, bold=True)
lk = [("Pendapatan usaha","Rp2.385,2T","9bln audited"),
      ("Laba bersih","Rp203,4T","9bln actual"),
      ("Laba pro forma 12bln","Rp259,6T","Annualized — tidak diaudit"),
      ("ROE","8.7%","Pro forma"),
      ("Total aset","Rp11.607T","31 Des 2025"),
      ("Total ekuitas","Rp2.980T","+5.6% dari Mar 2025"),
      ("BPK opini","WTP ✓","+ rekomendasi tata kelola")]
for i,(k,v,n) in enumerate(lk):
    ry = 4.9 + i*0.3
    bg = C_PNL if i%2==0 else C_BG
    box(s, 0.2, ry, 7.0, 0.28, bg)
    txt(s, k, 0.32, ry+0.03, 2.5, 0.22, sz=7.5, color=C_GRY)
    txt(s, v, 2.9,  ry+0.03, 2.1, 0.22, sz=8, bold=True)
    txt(s, n, 5.1,  ry+0.03, 1.9, 0.22, sz=7, color=C_GRY)
notes(s, """DANANTARA DIVIDEN
Purbaya claim Rp120T ditolak langsung oleh Suahasil dan Danantara.
PP Pasal 3H ayat 4 (mekanisme setorkan ke negara) belum terbit per Des 2026.
Net BPI ~Rp10T setelah inject Rp70T modal ke DIM → tidak cukup untuk dividend.
Impact M10 Fiscal: beberapa analis gunakan asumsi dividen Danantara sebagai 'off-budget revenue.'
Jika tidak terealisasi → revenue shortfall risk tambahan.""")

# ── 15: Appendix B — Game Theory (accessible) ────────────────────────────────
s = new_slide(prs)
hdr(s, "Appendix B: Game Theory dalam Dexter",
    "Mengapa fundamental 'tidak terlalu buruk' bisa tetap memicu krisis")
ftr(s); num(s, 18, TOTAL)

fig_gt = chart_gt_simple(); buf_gt = fig2buf(fig_gt); plt.close(fig_gt)
s.shapes.add_picture(buf_gt, Inches(0.1), Inches(0.93), Inches(13.1), Inches(5.1))

txt(s, "Semua 4 mekanisme di atas AKTIF di Indonesia saat ini. Total 13 konsep GT diimplementasi — lihat docs/GAME_THEORY_KAJIAN.md",
    0.3, 6.1, 12.7, 0.38, sz=8.5, color=C_GRY)
notes(s, """GAME THEORY — FOR GENERAL AUDIENCE
Key message: Dexter bukan sekadar aggregasi statistik. Ia mengimplementasi logika ekonomi yang menjelaskan
mengapa krisis bisa terjadi MESKI fundamental tidak buruk:

1. Currency attack (Morris-Shin): krisis bisa self-fulfilling. Enough belief = attack becomes rational.
2. Bank run (D-D): bank solven bisa bangkrut hanya dari koordinasi kepanikan depositor.
3. Debt trap (Calvo): r > g = lingkaran setan — butuh utang baru untuk bayar bunga lama.
4. Multiplier (Schelling): krisis sistemik bersifat non-linear, bukan additif.

13 konsep GT total implementasi Nov 2026 (~100% coverage). Ref: docs/GAME_THEORY_KAJIAN.md
Untuk media: "Dexter menggunakan teori game theory Nobel Prize — Morris-Shin 1998, Diamond-Dybvig 1983 —
untuk mendeteksi kapan sistem keuangan Indonesia bisa tiba-tiba tidak stabil meski terlihat aman.""")

# ── 16: Appendix C — Q1 2027 Scenario Detail ─────────────────────────────────
s = new_slide(prs)
hdr(s, "Appendix C: Q1 2027 Scenario Detail",
    "Mirae Asset Macro Outlook 2027 | Kuartal Capital | BNP Paribas")
ftr(s); num(s, 19, TOTAL)

sc = [
    ("RELIEF (~15%)",
     ["Fed stops 4.25-4.50% (US unemployment ↑ faster)",
      "Indonesia free-float reforms satisfy MSCI → proposal dropped",
      "Moody's + Fitch return outlooks to Stable",
      "SRBI foreign investors roll over holdings",
      "BI holds 6.00–6.25%, first cut Q4 2027"],
     ["IDR EOY: ~18,600","SBN 10Y: ~8.00%","Reserves: ~$130B","CPI Dec: 2.3%","GDP: 5.4%"],
     "#2ECC71"),
    ("BASE (~55%)",
     ["Fed to 4.75% (Jan+Mar+Apr hikes)",
      "MSCI moves Indonesia to Standalone (Jun 30 decision)",
      "Fitch −1 notch (March 2027 annual review)",
      "SRBI rolloff Apr–Jul (~Rp154.5T foreign holdings)",
      "BI to 6.50%; IDR weakens gradually"],
     ["IDR EOY: ~19,500","SBN 10Y peak: 8.85%","Reserves: ~$114B","CPI Dec: 2.50%","GDP: 5.25%"],
     "#F5C518"),
    ("SQUEEZE (~30%)",
     ["Sticky US inflation → Fed to 5.00%+",
      "MSCI + 2 agencies downgrade + SRBI rolloff converge Q2",
      "Commodity prices −10% (oil price shock reverses)",
      "Reserves fall below $110B; BI forced to 7.00%",
      "IDR 20,500–21,000; spending cuts ~Rp220T needed"],
     ["IDR EOY: 20,500–21,000","SBN 10Y: 9.5–9.8%","Reserves: <$110B","CPI Dec: ~3.2%","GDP: ~4.9%"],
     "#E83A3A"),
]
for i,(title,risks,outcomes,col) in enumerate(sc):
    x = 0.2 + i*4.38
    rgb = bytes.fromhex(col.lstrip("#"))
    box(s, x, 0.95, 4.15, 0.38, RGBColor(*rgb))
    txt(s, title, x+0.1, 1.00, 3.95, 0.3, sz=11, bold=True)

    box(s, x, 1.37, 4.15, 0.26, C_PNL, RGBColor(*rgb))
    txt(s, "DRIVERS / RISKS", x+0.1, 1.41, 3.95, 0.2, sz=8, bold=True, color=RGBColor(*rgb))
    for j,r in enumerate(risks):
        txt(s, f"• {r}", x+0.1, 1.68+j*0.47, 3.95, 0.42, sz=7.8, color=C_WHT)

    box(s, x, 4.08, 4.15, 0.26, C_PNL, RGBColor(*rgb))
    txt(s, "OUTCOMES", x+0.1, 4.12, 3.95, 0.2, sz=8, bold=True, color=RGBColor(*rgb))
    for j,o in enumerate(outcomes):
        txt(s, f"▶ {o}", x+0.1, 4.38+j*0.47, 3.95, 0.42, sz=7.8, color=RGBColor(*rgb))
notes(s, """Q1 2027 SCENARIO DETAIL
RELIEF (15%): 0/5 Fernandez conditions met. Very unlikely.
BASE (55%): Three independent >50% probability events. Joint probability ~40-50%.
SQUEEZE (30%): Requires 3-shock simultaneous hit. Historical: 2018 came close (-15.8% IDR).
Key: Fitch review March + FOMC hike March + BI response March = same-week convergence risk.
SRBI rolloff $8.4B equivalent over 4 months = largest single mechanical USD demand pressure in 2027.""")

# ── 20: Dexter's Lab — Inspirasi Nama ───────────────────────────────────────
s = new_slide(prs)
hdr(s, "Kenapa 'Dexter'? — Easter Egg di Balik Nama",
    'Terinspirasi Dexter\'s Laboratory (CN, 1996) | en.wikipedia.org/wiki/Dexter\'s_Laboratory')
ftr(s); num(s, 20, TOTAL)

fig_dl = chart_dexter_lab(); buf_dl = fig2buf(fig_dl); plt.close(fig_dl)
s.shapes.add_picture(buf_dl, Inches(0.1), Inches(0.92), Inches(13.1), Inches(5.05))

# Real Dexter & Dee Dee image (Wikipedia/CN) — replaces matplotlib character
img_dd = "docs/screenshots/dexter_dee_dee_nobg.png"
if os.path.exists(img_dd):
    s.shapes.add_picture(img_dd, Inches(0.22), Inches(2.0), Inches(3.5), Inches(2.63))
# Speech bubble above characters
box(s, 1.4, 1.35, 1.9, 0.50, C_WHT, C_GOLD)
txt(s, '"Omelette du fromage!"', 1.46, 1.37, 1.78, 0.44, sz=8.5, bold=True,
    color=C_BG, align=PP_ALIGN.CENTER)

txt(s, "Referensi: en.wikipedia.org/wiki/Dexter%27s_Laboratory  |  SOUL.md baris 1-12",
    0.3, 6.08, 12.7, 0.3, sz=7.5, color=C_GRY)
notes(s, """DEXTER'S LABORATORY — NAME ORIGIN
Dexter's Laboratory adalah serial kartun Cartoon Network (1996-2003).
Protagonis: Dexter, seorang bocah jenius yang membangun laboratorium rahasia di balik lemari buku kamarnya.
Orang tuanya tidak tahu. Kakaknya Deedee selalu masuk dan merusak eksperimen.

SOUL.md (baris 7-9) secara eksplisit menyebut ini:
  "My namesake is a cartoon kid who built interdimensional portals in a secret laboratory
   behind his bookshelf. He didn't ask if something was possible. He just built it."

APLIKASI KE DEXTER INTEL:
- 'Secret lab behind the bookshelf' = sistem yang berjalan di terminal, tidak terlihat
- '13 experiments' = 13 engine modules TypeScript
- 'Deedee kills experiments' = kill switch KS#1-4 yang menginvalidasi thesis
- 'Parents don't know' = Silent Crisis Detector — krisis tidak terlihat dari luar
- 'Builds impossible things' = Morris-Shin attack zone, Calvo debt trap, Bayesian credibility
  semuanya diimplementasi sebagai working code, bukan hanya referensi akademis.

Untuk media: "Namanya terinspirasi dari kartun bocah jenius Dexter — karena Dexter Intel
juga membangun 'laboratorium rahasia' untuk membaca sinyal krisis yang tidak terlihat." """)

# ── 21: Back Cover ────────────────────────────────────────────────────────────
s = new_slide(prs)
box(s, 0, 0, 13.33, 7.5, C_RED)
txt(s, "DEXTER INTEL", 0.5, 1.9, 12.3, 1.0, sz=50, bold=True, align=PP_ALIGN.CENTER)
txt(s, "Indonesia Sovereign Stress Monitor", 0.5, 3.1, 12.3, 0.55, sz=22, align=PP_ALIGN.CENTER)
txt(s, "4 Desember 2026  |  SCD 72% RED  |  Sadasa Research",
    0.5, 3.75, 12.3, 0.4, sz=14, align=PP_ALIGN.CENTER, color=RGBColor(0xFF,0xAA,0xAA))
txt(s, '"He didn\'t ask if something was possible. He just built it."  — SOUL.md',
    0.5, 4.4, 12.3, 0.4, sz=12, align=PP_ALIGN.CENTER, color=RGBColor(0xFF,0xDD,0xAA))
txt(s, "github.com/uradn/dex_indonesia",
    0.5, 6.85, 12.3, 0.35, sz=11, align=PP_ALIGN.CENTER, color=RGBColor(0xFF,0xAA,0xAA))
num(s, 21, TOTAL)
notes(s, """BACK COVER
Contact: victor@sadasa.id | github.com/uradn/dex_indonesia
Quote from SOUL.md — the persona document that defines what Dexter is.
Next milestone: Thesis #15 T+90 = Feb 14 2027 (CDS/IDR/SBN actuals vs targets).
Next event: FOMC Dec 9 2026 (+25bps consensus) → BI response Jan 2027 RDG.""")

# ── SAVE ─────────────────────────────────────────────────────────────────────
out = "docs/Dexter_Intel_Brief_Dec2026.pptx"
prs.save(out)
print(f"Saved: {out}")
print(f"Size: {os.path.getsize(out)/1024:.0f} KB | Slides: {len(prs.slides)}")
