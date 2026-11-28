#!/usr/bin/env python3
"""从 any-listen 的 .alcfg 备份恢复歌单中丢失的歌曲。

用法：
  py -3 tools/restore-playlists.py --backup "C:/Users/xxx/Downloads/any-listen.backup.alcfg" \
      --db "C:/Users/xxx/AppData/Roaming/any-listen/AnyListenDatas/anylisten.data.db" [--apply]

默认只做 dry-run，打印每个歌单会补回多少首；加 --apply 才写库。
写库前请完全退出 any-listen，并自行备份 .db / -wal / -shm。
不会删除任何现有歌曲：备份里没有、但现在库里有的歌会保留并排在末尾。
"""
from __future__ import annotations

import argparse
import gzip
import json
import shutil
import sqlite3
import sys
import time


def load_backup(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        raw = json.load(f)
    data = raw.get("songlist", raw).get("data", raw)
    lists = []
    for key in ("defaultList", "loveList"):
        if data.get(key):
            lists.append(data[key])
    lists.extend(data.get("userList") or [])
    return lists


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--backup", required=True)
    ap.add_argument("--db", required=True)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--only", default="", help="只处理名字包含该子串的歌单")
    args = ap.parse_args()

    backups = load_backup(args.backup)
    con = sqlite3.connect(args.db)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    db_lists = {r["id"]: r for r in cur.execute("select id,name,type,meta from my_list")}
    total_restored = 0
    total_extra = 0
    report = []

    for bl in backups:
        lid = bl["id"]
        row = db_lists.get(lid)
        if not row:
            report.append((bl["name"], "跳过（库里没有同 id 歌单）", 0, 0, 0))
            continue
        if args.only and args.only not in row["name"]:
            continue

        have = [r["music_id"] for r in cur.execute(
            "select music_id from my_list_music_info_order where list_id=? order by [order]", (lid,))]
        have_set = set(have)
        backup_songs = bl["list"]
        backup_ids = [s["id"] for s in backup_songs]
        backup_set = set(backup_ids)

        missing = [s for s in backup_songs if s["id"] not in have_set]
        extra = [mid for mid in have if mid not in backup_set]

        final_ids = [mid for mid in backup_ids if mid in have_set or any(s["id"] == mid for s in missing)]
        final_ids += extra

        report.append((row["name"], bl["type"], len(missing), len(extra), len(final_ids)))
        total_restored += len(missing)
        total_extra += len(extra)

        if not args.apply:
            continue

        cur.execute("begin")
        for s in missing:
            meta = dict(s.get("meta") or {})
            meta.setdefault("updateTime", int(time.time() * 1000))
            cur.execute(
                "insert or replace into my_list_music_info(id,list_id,name,singer,interval,is_local,meta) values(?,?,?,?,?,?,?)",
                (s["id"], lid, s.get("name") or "", s.get("singer") or "", s.get("interval"),
                 1 if s.get("isLocal") else 0, json.dumps(meta, ensure_ascii=False, separators=(",", ":"))))
        cur.execute("delete from my_list_music_info_order where list_id=?", (lid,))
        cur.executemany(
            "insert into my_list_music_info_order(list_id,music_id,[order]) values(?,?,?)",
            [(lid, mid, i) for i, mid in enumerate(final_ids)])
        meta = json.loads(row["meta"])
        meta["songCount"] = len(final_ids)
        cur.execute("update my_list set meta=? where id=?", (json.dumps(meta, ensure_ascii=False, separators=(",", ":")), lid))
        con.commit()

    print(f"{'歌单':<34} {'类型':<8} {'补回':>4} {'保留新增':>6} {'最终':>5}")
    for name, typ, restored, extra, final in report:
        print(f"{name[:32]:<34} {str(typ):<8} {restored:>6} {extra:>8} {final:>6}")
    print(f"\n合计补回 {total_restored} 首，保留库内新增 {total_extra} 首。")
    if not args.apply:
        print("这是 dry-run；确认无误后加 --apply 写库（先退出 any-listen 并备份数据库）。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
