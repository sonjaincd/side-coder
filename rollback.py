#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Side Coder 独立应急回滚脚本（逃生口）
不依赖 side_server.py，当工作台自身被改坏无法启动时，可直接运行本脚本恢复最近一次备份。

用法:
  python rollback.py
  python rollback.py --root D:\your_project
"""

import argparse
import json
import os
import shutil
from pathlib import Path


def rollback_latest(root_dir: Path) -> None:
    bak_base = root_dir / ".code_desk_bak"
    if not bak_base.exists():
        raise SystemExit("[rollback] .code_desk_bak directory not found; no backups available.")

    dirs = sorted(p for p in bak_base.iterdir() if p.is_dir())
    if not dirs:
        raise SystemExit("[rollback] No backup entries found in .code_desk_bak.")

    latest_dir = dirs[-1]
    restored = []
    deleted = []
    errors = []

    manifest_path = latest_dir / "_manifest.json"
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception as e:
            errors.append(f"Failed to read _manifest.json ({e})")
            manifest = {}
        for rel_path in manifest.get("created", []):
            try:
                target = (root_dir / rel_path).resolve()
                target.relative_to(root_dir)
                if target.exists():
                    target.unlink()
                    deleted.append(rel_path)
            except Exception as e:
                errors.append(f"Failed to remove created file {rel_path} ({e})")

    for dirpath, dirnames, filenames in os.walk(latest_dir):
        for dname in dirnames:
            src_dir = Path(dirpath) / dname
            rel_dir = src_dir.relative_to(latest_dir)
            try:
                dst_dir = (root_dir / rel_dir).resolve()
                dst_dir.relative_to(root_dir)
                dst_dir.mkdir(parents=True, exist_ok=True)
            except Exception as e:
                errors.append(f"Failed to restore directory {rel_dir.as_posix()} ({e})")
        for fname in filenames:
            if fname == "_manifest.json":
                continue
            src = Path(dirpath) / fname
            rel = src.relative_to(latest_dir)
            try:
                dst = (root_dir / rel).resolve()
                dst.relative_to(root_dir)
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
                restored.append(rel.as_posix())
            except Exception as e:
                errors.append(f"Failed to restore file {rel.as_posix()} ({e})")

    if errors:
        print(f"[rollback] Rollback partially failed; backup preserved at: {latest_dir}")
        for err in errors:
            print(f"[rollback] Error: {err}")
        raise SystemExit(1)

    shutil.rmtree(latest_dir)
    print(f"[rollback] Restored backup: {latest_dir.name}")
    print(f"[rollback] Restored files ({len(restored)}): {restored}")
    print(f"[rollback] Removed created files ({len(deleted)}): {deleted}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Side Coder standalone emergency rollback script")
    parser.add_argument("--root", default=".", help="Target project root directory (default: current directory)")
    args = parser.parse_args()
    rollback_latest(Path(args.root).resolve())