# clip-ship

Turn a video archive into a month of short-form posts. Open source.

**01 Harvest → 02 Clip → 03 Ship**

| Step | What it does | Run |
|---|---|---|
| Harvest | Downloads a YouTube channel (videos + Shorts) with titles, thumbnails and auto-transcripts; optional Instagram. Re-runs fetch only new videos. Writes `content_index.csv`. | `./harvest.sh` |
| Clip | Scores transcript windows for the good moments, renders 9:16 clips (30–50 s) with word-by-word captions, a hook card, brand bar, end card and covers. Clips that mention prices are flagged. | `python3 tools/batch.py 60` |
| Ship | Builds a posting plan: day folders, captions, hashtags, covers and `posting_manifest.json/.csv` (noon + evening Reels, LinkedIn Mon/Wed/Fri). | `python3 tools/package.py` |

## Setup
1. Needs macOS/Linux with Python 3, `ffmpeg`, `yt-dlp` (and `gallery-dl` for Instagram). `harvest.sh` installs them with Homebrew if missing. `pip install pillow`.
2. Edit **`brand.json`**: name, site, accent color, end-card CTA, channel URL, captions and hashtags.
3. Run the three steps above. Output lands in `youtube/`, `clips/`, `posting/` (all git-ignored).

Only harvest channels you own or have rights to.

## Studio (browser editor)
`studio/` is a no-install editor: drop in videos, get captioned 9:16 clips with hooks, B-roll, emojis, zooms and end cards. Speech-to-text runs in the browser (Whisper via transformers.js). Brand presets are saved per browser. Optional "import from link" needs the small server in `studio/server/`.

## Website
`index.html`, `app.html` (demo), `thanks.html` are the project site. Deploy the repo on Netlify (no build command); Studio is served at `/studio/`.

## Agents
Built to be run by an agent (Claude, Codex): each step is one command, and the manifest is the hand-off for a posting agent. Rows with status `CHECK PRICE` need a human review before posting.
