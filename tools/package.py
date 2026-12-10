#!/usr/bin/env python3
"""Build the 30-day posting package from clips/ -> posting/ (day folders, manifest json/csv)."""
import json, glob, os, re, shutil, csv, datetime as dt
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = json.load(open(os.path.join(ROOT, "brand.json")))
SKIP = re.compile("|".join(map(re.escape, B.get("skip_video_ids", []))) or r"^$")  # video ids to leave out
START = dt.date.fromisoformat(B["start_date"]) if B.get("start_date") else dt.date.today() + dt.timedelta(1); DAYS = int(B.get("days", 30))
TAGS_BASE = B.get("hashtags", "")
TOPIC = [tuple(t) for t in B.get("topic_hashtags", [])]  # [regex, extra hashtags]
CTA = B.get("cta", "")
LI_TAGS = B.get("linkedin_hashtags", "")
def sent(desc):
    for s in re.split(r"(?<=[.!?])\s+|\n+", desc):
        s = s.strip()
        if 25 < len(s) < 200 and not re.search(r"http|www\.|patreon|subscribe|merch|instagram|facebook|tiktok|code|discount|%|startengine|invest|sponsor|affiliate|email|@|#|welcome|episode|today we|in this video|this week|channel|video|need help buying|help us choose|do you want to buy|key highlights|insane|long time coming", s, re.I) and not s.endswith(":"):
            return s
    return ""
def sc(h): return h[0] + h[1:].lower() if h else h
clips = []
for f in glob.glob(os.path.join(ROOT, "clips", "*", "meta.json")):
    m = json.load(open(f))
    if SKIP.search(m["clip"]): continue
    m["dir"] = os.path.dirname(f); clips.append(m)
clean = sorted([c for c in clips if not c["check_price"]], key=lambda c: -c["views"])
flag = sorted([c for c in clips if c["check_price"]], key=lambda c: -c["views"])
# noon slot = best clean clips first, then flagged; evening (weekdays) = the rest. Keep same source off the same day.
order = clean + flag
days = [START + dt.timedelta(d) for d in range(DAYS)]
slots = [(d, "12:00") for d in days] + [(d, "18:00") for d in days if d.weekday() < 5]
used_src = {}; plan = []
pool = order[:]
for d, t in slots:
    pick = next((c for c in pool if used_src.get((d, c["source_id"])) is None and not any(p[2]["source_id"] == c["source_id"] and abs((p[0] - d).days) < 3 for p in plan)), None) or (pool[0] if pool else None)
    if not pick: break
    pool.remove(pick); used_src[(d, pick["source_id"])] = 1; plan.append((d, t, pick))
plan.sort(key=lambda p: (p[0], p[1]))
out = os.path.join(ROOT, "posting"); os.makedirs(out, exist_ok=True)
rows = []; n = 0
for d in days:
    todays = [p for p in plan if p[0] == d]
    if not todays: continue
    slug = re.sub(r"[^A-Za-z0-9]+", "-", todays[0][2]["hook"].replace("'", "").title())[:40].strip("-")
    folder = f"{d.isoformat()}_Day{(d - START).days + 1:02d}_{slug}"; fd = os.path.join(out, folder); os.makedirs(fd, exist_ok=True)
    cap_txt = []
    for k, (_, t, c) in enumerate(todays, 1):
        sub = os.path.join(fd, "1_noon" if t == "12:00" else "2_evening"); os.makedirs(sub, exist_ok=True)
        for fn in ("video.mp4", "cover_vertical_1080x1920.jpg", "cover_horizontal_1280x720.jpg"):
            dst = os.path.join(sub, fn)
            if not os.path.exists(dst): shutil.copyfile(os.path.join(c["dir"], fn), dst)
        topic = " ".join(tg for rx, tg in TOPIC if re.search(rx, c["source_title"] + " " + c["transcript"], re.I))
        line = sent(c["description"])
        meta_cap = f"{sc(c['hook'])} 👇\n\n{line + chr(10) + chr(10) if line else ''}{CTA}"
        tags = (TAGS_BASE + " " + topic).strip()
        li_cap = f"{sc(c['hook'])}.\n\n{line + chr(10) + chr(10) if line else ''}{B.get('linkedin_blurb', CTA)}"
        status = "CHECK PRICE (clip mentions prices or costs)" if c["check_price"] else "READY"
        tm = "12:00 PM" if t == "12:00" else "6:00 PM"
        posts = [("Instagram Reel + Facebook Reel", tm, meta_cap, tags)]
        if t == "12:00" and d.weekday() in (0, 2, 4): posts.append(("LinkedIn (company page)", "8:00 AM", li_cap, LI_TAGS))
        for plat, ptime, cap, tg in posts:
            n += 1
            rows.append(dict(post_id=f"{B.get('post_prefix', 'CS')}-{n:03d}", date=d.isoformat(), time_ct=ptime, platform=plat, post_type="Reel (9:16 video)" if "Reel" in plat else "Native video",
                             folder=f"posting/{folder}/{os.path.basename(sub)}", media_file="video.mp4",
                             cover_file="cover_vertical_1080x1920.jpg" if "Reel" in plat else "cover_horizontal_1280x720.jpg",
                             caption=cap, hashtags=tg, on_screen_hook=c["hook"], source_video=c["source_url"], source_title=c["source_title"],
                             clip_range_s=f"{c['start']}-{c['end']}", status=status))
            cap_txt.append(f"=== {ptime} CT | {plat} | {os.path.basename(sub)}/video.mp4 | {status} ===\n{cap}\n\n{tg}\n")
    open(os.path.join(fd, "captions.txt"), "w").write("\n".join(cap_txt))
rows.sort(key=lambda r: (r["date"], dt.datetime.strptime(r["time_ct"], "%I:%M %p").time()))
json.dump(rows, open(os.path.join(ROOT, "posting_manifest.json"), "w"), indent=1, ensure_ascii=False)
with open(os.path.join(ROOT, "posting_manifest.csv"), "w", newline="") as fh:
    w = csv.DictWriter(fh, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
print(len(rows), "posts;", len(plan), "reels;", sum(1 for r in rows if "LinkedIn" in r["platform"]), "linkedin;", sum(1 for r in rows if r["status"] != "READY"), "flagged;", "unused clips:", len(pool))
