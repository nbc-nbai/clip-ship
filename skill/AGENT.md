# clip-ship weekly agent

Schedule weekly (e.g. Sunday evening). Uses the `clip-ship` skill.

1. `cd` into the clip-ship folder. `git pull` for updates.
2. `./harvest.sh` to fetch any new videos.
3. `python3 tools/batch.py <current clip count + 10>` to clip the new videos.
4. Review: list new `check_price` clips and weak hooks.
5. Set `start_date` in `brand.json` to the day after the last scheduled post, then `python3 tools/package.py`.
6. Report to the owner: new videos, new clips, posts added, rows needing approval. Do not post anything.
