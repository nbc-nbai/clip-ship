#!/usr/bin/env python3
"""clip-ship clip step: YouTube download folder -> branded 9:16 clips + covers + captions. Brand settings: brand.json.
Usage: clclip.py render <out_dir> <max_clips>   (skips clips already rendered)"""
import json, glob, os, re, subprocess, sys, unicodedata
from PIL import Image, ImageDraw, ImageFont, ImageFilter
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
YT = os.path.join(ROOT, "youtube")
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
B = json.load(open(os.path.join(ROOT, "brand.json")))
RED, DARK = B.get("accent", "#FF7A1A"), B.get("dark", "#1E1E1E")
def ass_col(h): h = h.lstrip("#"); return f"&H00{h[4:6]}{h[2:4]}{h[0:2]}".upper()
ACC = ass_col(RED)
EXCLUDE = re.compile(B.get("exclude_regex", r"giveaway|live stream|livestream|q&a live"), re.I)
PRICEY = re.compile(B.get("price_regex", r"\$\s?\d|\bcost|\bprice|\bbudget|breakdown"), re.I)
KEY = re.compile(B.get("keyword_regex", r"bedroom|bathroom|kitchen|tour|cost|price|\$|build|insulat|foundation|weld|cut|roof|deck|luxury|pool|shower|permit|plumb|electric|window|door|spray|floor|loft|stair|before|after|finished|reveal"), re.I)

def ready():
    out = []
    for info in glob.glob(os.path.join(YT, "*", "*", "*.info.json")):
        d = os.path.dirname(info)
        mp4 = [f for f in glob.glob(os.path.join(d, "*.mp4"))]
        if not mp4 or glob.glob(os.path.join(d, "*.part")) or glob.glob(os.path.join(d, "*.f*.mp4")): continue
        j = json.load(open(info))
        if EXCLUDE.search(j.get("title", "") + " " + (j.get("description") or "")[:300]): continue
        srt = glob.glob(os.path.join(d, "*.srt"))
        out.append(dict(dir=d, mp4=mp4[0], srt=srt[0] if srt else None, id=j["id"], title=j.get("title", ""),
                        date=j.get("upload_date"), dur=j.get("duration") or 0, views=j.get("view_count") or 0,
                        w=j.get("width") or 1920, h=j.get("height") or 1080, desc=j.get("description") or "",
                        tab=d.split(os.sep)[-2], thumb=(glob.glob(os.path.join(d, "*.jpg")) or [None])[0]))
    return sorted(out, key=lambda x: -x["views"])

def ts(t):
    h, m, s = t.replace(",", ".").split(":"); return int(h) * 3600 + int(m) * 60 + float(s)

def cues(srt):
    """YouTube auto-subs roll; keep the last line of each real cue = new words."""
    if not srt: return []
    out = []
    for b in re.split(r"\n\s*\n", open(srt, encoding="utf-8", errors="ignore").read()):
        L = [l for l in b.strip().splitlines() if l.strip()]
        if len(L) < 3 or "-->" not in L[1]: continue
        a, b2 = L[1].split("-->"); s, e = ts(a.strip()), ts(b2.strip())
        if e - s < 0.1: continue
        t = re.sub(r"\[.*?\]", "", L[-1]).strip()
        if t: out.append((s, e, t))
    return out

def windows(cs, dur, n, lo=30, hi=50):
    """Score windows that start at a cue boundary; prefer keyword-dense, avoid intros/outros."""
    cand = []
    for i, (s, _, _) in enumerate(cs):
        if s < 8 or s > dur - 25: continue
        j, txt = i, []
        while j < len(cs) and cs[j][1] - s < hi:
            txt.append(cs[j][2]); j += 1
            if cs[j - 1][1] - s >= lo and re.search(r"[.!?]$|\b(so|and that|that's it)$", cs[j - 1][2]) : break
        e = cs[j - 1][1]
        if e - s < lo: continue
        words = " ".join(txt)
        score = len(KEY.findall(words)) * 2 + len(words.split()) / 20 - (3 if re.search(r"subscribe|patreon|link below|sponsor", words, re.I) else 0)
        cand.append((score, s, e, words))
    cand.sort(reverse=True); picked = []
    for c in cand:
        if all(c[2] < p[1] - 5 or c[1] > p[2] + 5 for p in picked): picked.append(c)
        if len(picked) == n: break
    if not picked and dur:  # no captions: take a slice from 20% in
        s = max(5, dur * 0.2); picked = [(0, s, min(dur - 2, s + 40), "")]
    return [(s, e, w) for _, s, e, w in sorted(picked, key=lambda p: p[1])]

def clean(t):
    t = "".join(ch for ch in t if unicodedata.category(ch)[0] != "S" or ch in "$&")
    return re.sub(r"\s+", " ", t.replace("：", ":").replace("|", "-")).strip(" -:!")

HOOK_FIX = B.get("hook_fix", {})  # exact title prefix -> on-screen hook
def hook_of(title):
    for k, v in HOOK_FIX.items():
        if title.startswith(k): return v
    parts = [clean(p) for p in re.split(r"\s*[|｜]\s*", title) if clean(p)]
    keep = [parts[0]] + [p for p in parts[1:] if not re.match(r"(ep|part|episode|" + re.escape(B.get("name", "").lower()) + ")", p, re.I)][:1] if parts else [clean(title)]
    t = " - ".join(keep)
    t = re.sub(r"\b20\d\d\b\s*", "", t); t = re.sub(r"\.{2,}", "", t).strip(" -:")
    if len(t) > 64: t = t[:64].rsplit(" ", 1)[0]
    t = re.sub(r"(\s+(A|AN|THE|OF|AND|TO|IN|YOU|WHAT|HERE'S|FROM|ALSO|ON|OUR|&|-|,))+$", "", t.upper()).rstrip(",:-&")
    return t

def wrap(s, n):
    words, lines, cur = s.split(), [], ""
    for w in words:
        if len(cur) + len(w) + 1 > n and cur: lines.append(cur); cur = w
        else: cur = (cur + " " + w).strip()
    if cur: lines.append(cur)
    return lines

def ass_time(t):
    h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60; return f"{h}:{m:02d}:{s:05.2f}"

def esc(t): return t.replace("{", "(").replace("}", ")").replace("\\", "/")

def make_ass(path, cs, s, e, hook, end_len, caps=True):
    dur = e - s
    hdr = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,DejaVu Sans,78,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,6,2,8,60,60,1330,1
Style: Hook,DejaVu Sans,74,&H00FFFFFF,&H00FFFFFF,{ACC},{ACC},1,0,0,0,100,100,0,0,3,22,0,8,70,70,250,1
Style: Brand,DejaVu Sans,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,6,0,1,0,0,8,40,40,110,1
Style: End1,DejaVu Sans,92,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,1,0,0,0,100,100,4,0,1,0,0,5,60,60,0,1
Style: End2,DejaVu Sans,54,&H00FFFFFF,&H00FFFFFF,{ACC},{ACC},1,0,0,0,100,100,0,0,3,26,0,5,60,60,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    ev.append(f"Dialogue: 0,{ass_time(0)},{ass_time(dur)},Brand,,0,0,0,,{esc(B['name'].upper())}")
    ev.append(f"Dialogue: 1,{ass_time(0)},{ass_time(min(4, dur))},Hook,,0,0,0,,{{\\fad(150,200)}}{esc(chr(92)+'N').join(wrap(esc(hook),18)) if False else chr(92).join([''])}" )
    ev[-1] = f"Dialogue: 1,{ass_time(0)},{ass_time(min(4, dur))},Hook,,0,0,0,,{{\\fad(150,200)}}" + "\\N".join(wrap(esc(hook), 18))
    # word-level timing by spreading each cue's words across its span; 3-word chunks, current word in gold
    words = []
    for cs_, ce, t in cs:
        if ce <= s or cs_ >= e: continue
        ws = t.split(); span = (ce - cs_) / max(1, len(ws))
        for k, w in enumerate(ws):
            ws0 = cs_ + k * span
            if s <= ws0 < e: words.append((ws0 - s, min(ws0 + span, e) - s, w))
    if not caps: words = []
    for i in range(0, len(words), 3):
        ch = words[i:i + 3]
        for k, (a, b, _) in enumerate(ch):
            b = ch[k + 1][0] if k + 1 < len(ch) else (words[i + 3][0] if i + 3 < len(words) else b)
            if a < 4.0: continue  # hook owns the first 4 s
            txt = " ".join(("{\\c&H0000C8FF&}" + esc(w.upper()) + "{\\c&H00FFFFFF&}") if j == k else esc(w.upper()) for j, (_, _, w) in enumerate(ch))
            ev.append(f"Dialogue: 2,{ass_time(a)},{ass_time(b)},Cap,,0,0,0,,{txt}")
    ev.append(f"Dialogue: 3,{ass_time(dur)},{ass_time(dur + end_len)},End1,,0,0,0,,{{\\pos(540,800)}}" + "\\N".join(wrap(esc(B['name'].upper()), 12)))
    ev.append(f"Dialogue: 3,{ass_time(dur)},{ass_time(dur + end_len)},End2,,0,0,0,,{{\\pos(540,1130)}}{esc(B.get('end_cta', 'LEARN MORE').upper())}")
    ev.append(f"Dialogue: 3,{ass_time(dur)},{ass_time(dur + end_len)},Brand,,0,0,0,,{{\\an5\\pos(540,1330)\\fs48}}{esc(B.get('site', ''))}")
    open(path, "w").write(hdr + "\n".join(ev) + "\n")

def render(item, s, e, out, hook, end_len=2.5, caps=True):
    os.makedirs(out, exist_ok=True)
    ass = f"/tmp/subs_{os.getpid()}.ass"; make_ass(ass, cues(item["srt"]), s, e, hook, end_len, caps)
    vert = item["h"] > item["w"]
    if vert:
        fg = "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[v0]"
    else:
        fg = ("[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30:2,eq=brightness=-0.25[bg];"
              "[b]scale=1080:-2,crop=1080:min(ih\\,760)[f];[bg][f]overlay=0:(H-h)/2-40,setsar=1[v0]")
    fc = (f"{fg};color=c=0x{DARK.lstrip('#')}:s=1080x1920:r=30:d={end_len}[ec];[v0]fps=30,format=yuv420p[v1];[ec]format=yuv420p[ec2];"
          f"anullsrc=r=44100:cl=stereo,atrim=0:{end_len}[ea];[0:a]aresample=44100,aformat=channel_layouts=stereo,afade=t=out:st={e-s-0.6}:d=0.6[a0];"
          f"[v1][a0][ec2][ea]concat=n=2:v=1:a=1[vc][ac];[vc]ass={ass}[vo]")
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{s:.2f}", "-t", f"{e-s:.2f}", "-i", item["mp4"], "-filter_complex", fc,
           "-map", "[vo]", "-map", "[ac]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-b:a", "128k",
           "-movflags", "+faststart", os.path.join(out, "video.mp4")]
    subprocess.run(cmd, check=True)
    os.remove(ass)
    covers(item, out, hook, 1.5)

def covers(item, out, hook, t):
    fr = f"/tmp/f_{os.getpid()}.jpg"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", os.path.join(out, "video.mp4"), "-frames:v", "1", fr], check=True)
    im = Image.open(fr).convert("RGB"); d = ImageDraw.Draw(im); f = ImageFont.truetype(FONT, 86)
    lines = wrap(hook, 16); y = 1250
    for ln in lines:
        w = d.textlength(ln, font=f); d.rectangle([540 - w / 2 - 24, y - 12, 540 + w / 2 + 24, y + 100], fill=RED)
        d.text((540 - w / 2, y), ln, font=f, fill="white"); y += 122
    im.save(os.path.join(out, "cover_vertical_1080x1920.jpg"), quality=90); os.remove(fr)
    src = Image.open(item["thumb"]).convert("RGB") if item["thumb"] else Image.open(os.path.join(out, "cover_vertical_1080x1920.jpg"))
    r = max(1280 / src.width, 720 / src.height); src = src.resize((int(src.width * r) + 1, int(src.height * r) + 1))
    l, tp = (src.width - 1280) // 2, (src.height - 720) // 2; src.crop((l, tp, l + 1280, tp + 720)).save(os.path.join(out, "cover_horizontal_1280x720.jpg"), quality=90)

if __name__ == "__main__":
    if sys.argv[1] == "list":
        for it in ready(): print(it["views"], it["dur"], it["tab"], it["title"][:70])
