#!/usr/bin/env bash
# 启动 vibe-coding 演示系统。永不修改现有状态；想清零请先运行 ./clean.sh
set -euo pipefail
cd "$(dirname "$0")"

# ---------- 环境自检与自动安装（macOS） ----------
ENGINE="${VIBE_ENGINE:-codex}"

ensure_brew() {
  if ! command -v brew >/dev/null 2>&1; then
    echo "未检测到 Homebrew，正在自动安装（可能需要输入系统密码）…"
    NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    # Apple Silicon 默认装在 /opt/homebrew，当前 shell 需要手动加载
    if [ -x /opt/homebrew/bin/brew ]; then
      eval "$(/opt/homebrew/bin/brew shellenv)"
    elif [ -x /usr/local/bin/brew ]; then
      eval "$(/usr/local/bin/brew shellenv)"
    fi
  fi
}

# Node ≥ 20（服务器依赖 fs.cpSync / node:test）
NODE_OK=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR=$(node -v | sed 's/^v//' | cut -d. -f1)
  [ "${NODE_MAJOR}" -ge 20 ] && NODE_OK=1
fi
if [ "${NODE_OK}" -eq 0 ]; then
  echo "未检测到 Node.js ≥ 20，正在通过 Homebrew 自动安装…"
  ensure_brew
  brew install node
fi

# AI 引擎 CLI（fake 引擎无需安装）
if [ "${ENGINE}" = "codex" ] && ! command -v codex >/dev/null 2>&1; then
  echo "未检测到 codex CLI，正在自动安装（npm install -g @openai/codex）…"
  npm install -g @openai/codex
  echo "⚠️ codex 已安装，但首次使用需要登录：请先在终端运行 codex login 再重新启动"
  exit 1
fi
if [ "${ENGINE}" = "claude" ] && ! command -v claude >/dev/null 2>&1; then
  echo "未检测到 Claude Code CLI，正在自动安装（npm install -g @anthropic-ai/claude-code）…"
  npm install -g @anthropic-ai/claude-code
  echo "⚠️ claude 已安装，但首次使用需要登录：请先在终端运行 claude 完成登录再重新启动"
  exit 1
fi
echo "环境就绪：node $(node -v) · 引擎 ${ENGINE}"
# ---------- 环境自检结束 ----------

# 防御：已有实例在跑时给出友好提示，而不是 EADDRINUSE 崩溃栈
if lsof -ti:5173 >/dev/null 2>&1; then
  echo "端口 5173 已被占用——演示系统可能已经在运行。"
  echo "直接打开 http://localhost:5173 即可；如需重启请先关闭旧实例。"
  exit 1
fi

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
