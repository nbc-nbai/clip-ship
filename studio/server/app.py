"""clip-ship importer: paste a video link (YouTube, etc.), get back an MP4.
Only for videos you own or have rights to use.
Env vars:
  CLIPSHIP_TOKEN   optional backup secret for calls from anywhere else (curl, other tools).
  ALLOWED_ORIGINS  comma list of your clip-ship sites (e.g. https://your-site.netlify.app).
                   Browsers from these sites are trusted without a token.
  MAX_MINUTES      longest video allowed (default 20).
  PER_IP_DAILY     link imports per visitor IP per day (default 10; 0 = no limit).
  ALLOWED_HOSTS    sites links may come from (default: youtube.com,youtu.be,instagram.com).
  MAX_MB           largest download in MB (default 500).
  YTDLP_COOKIES    optional. Netscape cookies.txt contents, helps when YouTube asks "confirm you're not a bot".
"""
import os, tempfile, shutil, glob, re, subprocess, json
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from starlette.background import BackgroundTask

TOKEN = os.environ.get("CLIPSHIP_TOKEN", "")
MAX_MIN = float(os.environ.get("MAX_MINUTES", "20"))
HOSTS = [h.strip().lower() for h in os.environ.get("ALLOWED_HOSTS", "youtube.com,youtu.be,instagram.com").split(",") if h.strip()]
MAX_MB = int(os.environ.get("MAX_MB", "500"))
from urllib.parse import urlparse
def safe_url(url: str) -> str:
    u = urlparse(url.strip())
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not any(host == h or host.endswith("." + h) for h in HOSTS):
        raise HTTPException(400, "Only YouTube and Instagram links are supported")
    return u.geturl()
PER_IP = int(os.environ.get("PER_IP_DAILY", "10")); _uses = {}
def limit(req: Request):
    if not PER_IP: return
    import datetime as _d
    ip = (req.headers.get("x-forwarded-for", "") or (req.client.host if req.client else "")).split(",")[-1].strip()
    k = (ip, _d.date.today().isoformat()); _uses[k] = _uses.get(k, 0) + 1
    if _uses[k] > PER_IP: raise HTTPException(429, f"Daily import limit reached ({PER_IP}). Try tomorrow, upload the file instead, or self-host clip-ship.")
ORIGINS = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "*").split(",") if o.strip()]
COOKIES = None
if os.environ.get("YTDLP_COOKIES"):
    COOKIES = "/tmp/yt_cookies.txt"; open(COOKIES, "w").write(os.environ["YTDLP_COOKIES"])

app = FastAPI(title="clip-ship importer")
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["GET", "POST", "OPTIONS"],
                   allow_headers=["*"], expose_headers=["Content-Disposition", "X-Title"])

def check(req: Request, token: str | None):
    # Requests from your own clip-ship sites (ALLOWED_ORIGINS) need no token.
    origin = req.headers.get("origin", "")
    if origin and "*" not in ORIGINS and origin in ORIGINS: return
    t = token or req.headers.get("x-clipship-token", "")
    if not TOKEN or t != TOKEN: raise HTTPException(401, "Not allowed: open clip-ship from an allowed site, or send the token")

def ytdlp_base():
    b = ["yt-dlp", "--no-playlist", "--no-warnings", "--restrict-filenames"]
    if COOKIES: b += ["--cookies", COOKIES]
    return b

@app.get("/health")
def health(): return {"ok": True}

@app.get("/info")
def info(url: str, req: Request, token: str | None = None):
    check(req, token)
    url = safe_url(url)
    r = subprocess.run(ytdlp_base() + ["-J", url], capture_output=True, text=True, timeout=60)
    if r.returncode: raise HTTPException(400, friendly(r.stderr))
    j = json.loads(r.stdout)
    return {"title": j.get("title"), "duration": j.get("duration"), "uploader": j.get("uploader"), "thumbnail": j.get("thumbnail")}

@app.get("/channel")
def channel(url: str, req: Request, n: int = 12, token: str | None = None):
    """Most-viewed recent videos on a YouTube channel (titles, links, thumbnails). Counts toward the daily limit."""
    check(req, token)
    url = safe_url(url)
    if "instagram.com" in url:
        raise HTTPException(400, "For Instagram, paste a single Reel link in Studio")
    base = re.sub(r"/(videos|shorts|streams|featured)/?$", "", url.rstrip("/"))
    if not re.search(r"youtube\.com/(@[\w.-]+|channel/[\w-]+|c/[\w.-]+|user/[\w.-]+)$", base):
        raise HTTPException(400, "Paste a channel link like youtube.com/@yourchannel")
    limit(req)
    r = subprocess.run(ytdlp_base() + ["--flat-playlist", "-J", "--playlist-end", "40", base + "/videos"], capture_output=True, text=True, timeout=90)
    if r.returncode: raise HTTPException(400, friendly(r.stderr))
    j = json.loads(r.stdout); out = []
    for e in j.get("entries") or []:
        if not e.get("id"): continue
        th = (e.get("thumbnails") or [{}])[-1].get("url") or f"https://i.ytimg.com/vi/{e['id']}/hqdefault.jpg"
        out.append({"id": e["id"], "title": e.get("title") or "", "url": f"https://www.youtube.com/watch?v={e['id']}",
                    "views": e.get("view_count") or 0, "duration": e.get("duration") or 0, "thumbnail": th})
    out.sort(key=lambda v: -v["views"])
    return {"channel": j.get("channel") or j.get("uploader") or j.get("title") or "", "total": len(out), "videos": out[:max(1, min(n, 40))]}

@app.get("/fetch")
def fetch(url: str, req: Request, token: str | None = None):
    check(req, token)
    url = safe_url(url)
    limit(req)
    d = tempfile.mkdtemp()
    cmd = ytdlp_base() + [
        "--match-filter", f"duration <=? {int(MAX_MIN*60)}", "--max-filesize", f"{MAX_MB}M", "--ignore-config",
        "-f", "bv*[height<=1920][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
        "--merge-output-format", "mp4", "-o", f"{d}/%(title).80s.%(ext)s", url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    files = glob.glob(f"{d}/*.mp4")
    if r.returncode or not files:
        shutil.rmtree(d, ignore_errors=True)
        msg = friendly(r.stderr) if r.returncode else f"Video is longer than {MAX_MIN:g} minutes or not available as MP4"
        raise HTTPException(400, msg)
    f = files[0]; name = os.path.basename(f)
    return FileResponse(f, media_type="video/mp4", filename=name, headers={"X-Title": name},
                        background=BackgroundTask(shutil.rmtree, d, ignore_errors=True))

def friendly(err: str) -> str:
    e = err or ""
    if "confirm you" in e.lower() or "sign in to confirm" in e.lower():
        return "YouTube is blocking the server ('confirm you're not a bot'). Add YTDLP_COOKIES on the server, or download the video in YouTube Studio and drop the file in. (" + (e.strip().splitlines() or [''])[-1][:160] + ")"
    if "private" in e.lower(): return "That video is private."
    if "unavailable" in e.lower(): return "That video is unavailable."
    return (e.strip().splitlines() or ["Download failed"])[-1][:300]
