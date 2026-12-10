# clip-ship Studio importer (server)

Small server that turns a video link (YouTube and most video sites) into an MP4 for clip-ship Studio.
Use only for videos you own or have permission to use.

## Deploy on Railway (about 10 minutes)
1. railway.app → New Project → Deploy from GitHub repo → your fork of `nbc-nbai/clip-ship` (root directory: `studio/server`).
2. Service Settings → **Root Directory** = `server` (it builds the Dockerfile).
3. Variables:
   - `CLIPSHIP_TOKEN` = a long random password (you'll paste the same one into clip-ship Studio)
   - `ALLOWED_ORIGINS` = your Netlify URL, e.g. `https://your-site.netlify.app` (add `http://localhost:8000` for local use)
   - optional `MAX_MINUTES` (default 20)
4. Settings → Networking → **Generate Domain**. Copy the URL (e.g. `https://your-importer.up.railway.app`).
5. In clip-ship Studio → **Import from link** → paste that URL and the token once (saved in your browser).

Fly.io / Render also work: any host that can run the Dockerfile.

## If YouTube says "confirm you're not a bot"
YouTube often blocks cloud servers. Fix: export cookies from a browser where you're signed in to YouTube
(e.g. the "Get cookies.txt LOCALLY" extension), and paste the whole file into a `YTDLP_COOKIES` variable.
Use a separate Google account for this, not your main one. Cookies expire, so you may need to refresh them every few weeks.
yt-dlp updates itself on every restart, which also fixes most breakages. Redeploy if links stop working.

## Endpoints
- `GET /health`
- `GET /info?url=…&token=…` → title, duration
- `GET /fetch?url=…&token=…` → the MP4
