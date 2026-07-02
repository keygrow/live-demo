const path = require("path");

const ROOT = path.resolve(__dirname, "..");

module.exports = {
  PORT: 5173,
  ROOT,
  GAME_DIR: path.join(ROOT, "game"),
  CONSOLE_DIR: path.join(ROOT, "console"),
  SNAPSHOTS_DIR: path.join(ROOT, "snapshots"),
  // 引擎："codex"（主）| "claude"（备用）| "fake"（测试/彩排）
  ENGINE: process.env.VIBE_ENGINE || "codex",
  // 单轮施工超时（毫秒）
  ENGINE_TIMEOUT_MS: 150000,
};
