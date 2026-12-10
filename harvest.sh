#!/bin/bash
# clip-ship harvest: YouTube (videos + shorts) + optional Instagram -> ./youtube ./instagram + content_index.csv
# Usage: ./harvest.sh [channel-url]   (default: youtube_channel in brand.json)
set -e
cd "$(dirname "$0")"
command -v yt-dlp >/dev/null || brew install yt-dlp
command -v ffmpeg >/dev/null || brew install ffmpeg
command -v gallery-dl >/dev/null || brew install gallery-dl
cfg() { python3 -c "import json;print(json.load(open('brand.json')).get('$1',''))"; }
CH="${1:-$(cfg youtube_channel)}"; CH="${CH%/}"
[ -n "$CH" ] || { echo "Set youtube_channel in brand.json or pass a channel URL"; exit 1; }
IG="$(cfg instagram_url)"
mkdir -p youtube instagram
for tab in videos shorts; do
  yt-dlp "$CH/$tab" -f "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b" --merge-output-format mp4 \
    --write-info-json --write-thumbnail --convert-thumbnails jpg \
    --write-auto-subs --sub-langs en --convert-subs srt \
    -o "youtube/$tab/%(upload_date)s_%(id)s/%(title).80B.%(ext)s" \
    --download-archive youtube/done.txt --ignore-errors || true
done
[ -n "$IG" ] && { gallery-dl --cookies-from-browser chrome --write-metadata -d instagram "$IG" || true; }
# Index for the posting package
python3 - <<'PY'
import json,glob,csv,os
rows=[]
for f in sorted(glob.glob("youtube/*/*/*.info.json")):
    d=json.load(open(f)); folder=os.path.dirname(f)
    rows.append({"source":"youtube","tab":f.split("/")[1],"id":d.get("id"),"date":d.get("upload_date"),"title":d.get("title"),
      "duration_s":d.get("duration"),"views":d.get("view_count"),"width":d.get("width"),"height":d.get("height"),
      "url":d.get("webpage_url"),"folder":folder,"description":(d.get("description") or "")[:500]})
for f in sorted(glob.glob("instagram/**/*.json",recursive=True)):
    try: d=json.load(open(f))
    except: continue
    rows.append({"source":"instagram","tab":d.get("typename",""),"id":d.get("shortcode") or d.get("post_shortcode"),"date":str(d.get("date","")),
      "title":"","duration_s":d.get("video_duration"),"views":d.get("video_view_count"),"width":d.get("width"),"height":d.get("height"),
      "url":d.get("post_url",""),"folder":os.path.dirname(f),"description":(d.get("description") or "")[:500]})
with open("content_index.csv","w",newline="") as o:
    w=csv.DictWriter(o,fieldnames=list(rows[0].keys()) if rows else ["source"]); w.writeheader(); w.writerows(rows)
print(len(rows),"items indexed -> content_index.csv")
PY
# Optional: copy the raw archive to a folder (e.g. a Google Drive for desktop folder)
DEST="$(cfg copy_to)"
if [ -n "$DEST" ]; then mkdir -p "$DEST"; rsync -a --exclude='*.part' youtube instagram content_index.csv "$DEST/"; echo "Copied to $DEST"; fi
