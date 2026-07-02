#!/usr/bin/env bash
# 启动 vibe-coding 演示系统。永不修改现有状态；想清零请先运行 ./clean.sh
set -euo pipefail
cd "$(dirname "$0")"
# 防御：snapshots 目录缺失时自动重建，避免 find 在 set -e 下中断
mkdir -p snapshots

COUNT=$(find snapshots -maxdepth 1 -type d \( -name 'auto-*' -o -name 'save-*' \) 2>/dev/null | wc -l | tr -d ' ')
if [ "${COUNT}" -gt 0 ]; then
  echo "检测到 ${COUNT} 个历史快照，将从上次状态继续；如需全新开始请先运行 ./clean.sh"
else
  echo "全新开始"
fi

( sleep 1 && open "http://localhost:5173" ) &
exec node server/index.js
