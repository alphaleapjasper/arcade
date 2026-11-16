#!/usr/bin/env python3
"""Append complaints to pains/pains.csv. Reads JSON lines on stdin.
Each line: {"d": post_date, "src": source, "plat": platform, "country": .., "lang": .., "age": age_band,
"skill": skill_area, "cluster": .., "eng": engagement, "q": quote_original, "en": quote_en, "url": .., "win": "yes"/"no"}
Skips rows whose (url, quote) already exist; for an existing url+quote it bumps last_seen and nights_seen."""
import csv, json, sys, datetime, os
PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "pains", "pains.csv")
today = os.environ.get("RUN_DATE") or datetime.date.today().isoformat()
with open(PATH, newline="", encoding="utf-8") as f:
    rows = list(csv.DictReader(f))
fields = ["id","first_seen","last_seen","nights_seen","post_date","source","platform","country","language","age_band","skill_area","cluster","engagement","quote_original","quote_en","url","in_30d_window"]
index = {(r["url"], r["quote_original"]): r for r in rows}
n = max([int(r["id"][1:]) for r in rows] or [0])
added = bumped = 0
for line in sys.stdin:
    line = line.strip()
    if not line: continue
    j = json.loads(line)
    key = (j["url"], j["q"])
    if key in index:
        r = index[key]
        if r["last_seen"] != today:
            r["last_seen"] = today; r["nights_seen"] = str(int(r["nights_seen"]) + 1); bumped += 1
        continue
    n += 1
    r = {"id": f"P{n:03d}", "first_seen": today, "last_seen": today, "nights_seen": "1", "post_date": j["d"],
         "source": j["src"], "platform": j.get("plat","reddit"), "country": j.get("country","unknown"),
         "language": j.get("lang","en"), "age_band": j["age"], "skill_area": j.get("skill","all"),
         "cluster": j["cluster"], "engagement": j.get("eng",""), "quote_original": j["q"],
         "quote_en": j.get("en",""), "url": j["url"], "in_30d_window": j.get("win","yes")}
    rows.append(r); index[key] = r; added += 1
with open(PATH, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)
print(f"added {added}, bumped {bumped}, total {len(rows)}")
