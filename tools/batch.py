#!/usr/bin/env python3
"""Render up to TARGET clips into ../clips, newest-downloaded videos picked up on each pass. Safe to re-run."""
import json, os, sys, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import clclip as c
ROOT = c.ROOT; OUT = os.path.join(ROOT, "clips"); TARGET = int(sys.argv[1]) if len(sys.argv) > 1 else 60
BUDGET = float(sys.argv[2]) if len(sys.argv) > 2 else 1e9; T0 = time.time()
os.makedirs(OUT, exist_ok=True); log = open(os.path.join(ROOT, "batch.log"), "a")
def done(): return [d for d in os.listdir(OUT) if os.path.exists(os.path.join(OUT, d, "meta.json"))]
idle = 0
while len(done()) < TARGET and idle < 20:
    made = 0
    for it in c.ready():
        if len(done()) >= TARGET: break
        short = it["tab"] == "shorts" or it["h"] > it["w"]
        if short and it["dur"] > 90: continue
        if not short and it["dur"] < 60: continue
        n = 1 if short or it["dur"] < 300 else (3 if it["dur"] > 900 else 2)
        if short: wins = [(0.0, max(1.0, it["dur"] - 0.2), "")]
        else: wins = c.windows(c.cues(it["srt"]), it["dur"], n)
        if time.time() - T0 > BUDGET: break
        for k, (s, e, words) in enumerate(wins, 1):
            if time.time() - T0 > BUDGET: break
            name = f"{it['id']}_{k}"; out = os.path.join(OUT, name)
            if os.path.exists(os.path.join(out, "meta.json")) or os.path.exists(os.path.join(out, "FAILED_v2")): continue
            hook = c.hook_of(it["title"])
            try:
                c.render(it, s, e, out, hook, caps=not short)
                meta = dict(clip=name, source_id=it["id"], source_url=f"https://www.youtube.com/watch?v={it['id']}", source_title=it["title"],
                            upload_date=it["date"], views=it["views"], start=round(s, 2), end=round(e, 2), hook=hook, short=short,
                            transcript=words, description=it["desc"][:800],
                            check_price=bool(c.PRICEY.search(it["title"] + " " + words)))
                json.dump(meta, open(os.path.join(out, "meta.json"), "w"), indent=1); made += 1
                log.write(f"{time.ctime()} OK {name} {it['title'][:60]}\n"); log.flush()
            except Exception:
                os.makedirs(out, exist_ok=True); open(os.path.join(out, "FAILED_v2"), "w").write(traceback.format_exc())
                log.write(f"{time.ctime()} FAIL {name}\n"); log.flush()
            if len(done()) >= TARGET: break
    idle = 0 if made else idle + 1
    if time.time() - T0 > BUDGET: break
    if not made: break
log.write(f"{time.ctime()} STOP clips={len(done())}\n")
