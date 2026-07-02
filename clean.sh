#!/usr/bin/env bash
# 清零：删除全部 auto-*/save-* 快照，并把 game/ 恢复为初始骨架。
# baseline 与 rehearsal 永不删除。每场演示前运行一次。
set -euo pipefail
cd "$(dirname "$0")"
# 防御：snapshots 目录缺失时自动重建，避免 find 在 set -e 下中断
mkdir -p snapshots

if [ ! -d snapshots/baseline ]; then
  echo "错误：snapshots/baseline 不存在，无法恢复初始骨架" >&2
  exit 1
fi

find snapshots -maxdepth 1 -type d \( -name 'auto-*' -o -name 'save-*' \) -exec rm -rf {} +
rm -rf game
cp -R snapshots/baseline game
echo "已清理全部历史快照，game/ 已恢复为初始骨架。运行 ./run.sh 开始演示"
