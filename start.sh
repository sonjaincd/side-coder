#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if command -v python3 >/dev/null 2>&1; then
  PY_CMD="python3"
elif command -v python >/dev/null 2>&1; then
  PY_CMD="python"
else
  echo "[Side Coder] Python 3.10+ not found. Please install Python first."
  exit 1
fi

echo "[Side Coder] Starting Hub in background..."
"$PY_CMD" side_server.py --hub --bg