---
name: clip-ship
description: Turn a video archive (YouTube channel, Instagram, or uploaded files) into branded 9:16 clips and a 30-day posting schedule using the clip-ship repo. Use when asked to repurpose videos, make Reels/Shorts from long videos, or build a social posting plan from a channel.
---

# clip-ship

Runs the clip-ship pipeline: **Harvest → Clip → Ship**. Repo: https://github.com/nbc-nbai/clip-ship

## Rules
- Only harvest channels and videos the person owns or has rights to. Ask if unclear.
- Never post anything. Produce files and a schedule; a human approves.
- Never invent prices, claims or stats in captions. Clips flagged `CHECK PRICE` need human review.
- Keep the person's brand voice; ask before changing their hashtags or call to action.

## 0. Setup (first run)
1. Clone or open the repo. Check tools: `python3`, `ffmpeg`, `yt-dlp` (and `gallery-dl` for Instagram); `pip install pillow`. On macOS, `harvest.sh` installs missing ones with Homebrew.
2. Ask the person, one question at a time, then write `brand.json`: `name`, `site`, `accent` (hex), `end_cta`, `youtube_channel`, optional `instagram_url`, `cta`, `hashtags`, `linkedin_hashtags`, `linkedin_blurb`, `days`, `start_date` (blank = tomorrow).

## 1. Harvest
`./harvest.sh` (or `./harvest.sh <channel-url>`). Report: videos and Shorts downloaded, how many have transcripts (`*.srt`). Re-runs only fetch new videos.

## 2. Clip
`python3 tools/batch.py 60` (target clip count; optional 2nd arg = time budget in seconds). Safe to re-run; it skips finished clips.
Then spot-check 3 clips: `ffmpeg -ss 1 -i clips/<name>/video.mp4 -frames:v 1 /tmp/a.jpg` (hook), and a frame near the end (end card). Confirm brand name, captions and end card look right.

## 3. Review
- List clips where `meta.json` has `check_price: true`.
- Flag hooks over ~6 words or that read badly; suggest fixes. To fix a hook, add `"Exact title prefix": "NEW HOOK"` to `hook_fix` in `brand.json` and re-render that clip (delete its folder, re-run batch).
- Add any video ids to leave out to `skip_video_ids`.

## 4. Ship
`python3 tools/package.py`. Summarize `posting_manifest.csv`: posts per platform, date range, and rows not `READY`. Point the person (or a posting agent) at `posting/<day>/` folders, which hold `video.mp4`, covers and `captions.txt`.

## Single videos
For one video or an Instagram Reel, use Studio (`studio/` on the site): upload or paste a link, set the brand preset, export.

## Posting calendar (hand-off to a posting agent)
Both the pipeline (`posting_manifest.json` / `.csv`) and Studio ("JSON for your AI agent" / "Download CSV") produce one row per post:

| field | meaning |
|---|---|
| `date` | YYYY-MM-DD |
| `time_ct` / `time_local` | post time (pipeline uses Central Time; Studio uses the browser's time zone, named in `timezone`) |
| `platform` | e.g. `Instagram Reel + Facebook Reel`, `LinkedIn` |
| `folder` + `media_file` (pipeline) or `clip_file` (Studio) | the video to post |
| `cover_file` (pipeline) | cover image for that platform |
| `caption`, `hashtags` | post text |
| `status` | `READY` or `CHECK PRICE` |

A posting agent should: post only `READY` rows, ask the owner before posting anything, never edit prices or claims, and log the post URL back next to each row.
