// ============================================================
// 接东西小游戏 —— 施工区
// 结构：CONFIG（可调参数）→ 状态 → 输入 → 生成/移动/碰撞 → 渲染 → 主循环
// 修改约定见同目录 AGENTS.md
// ============================================================

const CONFIG = {
  playerWidth: 60,      // 玩家板子宽度
  playerHeight: 16,     // 玩家板子高度
  playerSpeed: 6,       // 玩家每帧移动像素
  itemSize: 24,         // 掉落物边长
  itemFallSpeed: 2.5,   // 掉落物每帧下落像素
  spawnIntervalMs: 900, // 掉落物生成间隔（毫秒）
  coinsPerWiden: 5,     // 每接到多少个金币加宽一次
  widenAmount: 14,      // 每次加宽的像素数
  maxPlayerWidth: 160,  // 板子宽度上限
  // 掉落物类型表：现场加新类型就在这里加一行
  items: [
    { type: "coin", emoji: "🪙", score: 1 },
    { type: "bomb", emoji: "💣", score: -2 },
  ],
};

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("score");

const state = {
  playerX: canvas.width / 2 - CONFIG.playerWidth / 2,
  playerWidth: CONFIG.playerWidth,
  items: [], // 每项 { x, y, def }，def 指向 CONFIG.items 中的一项
  score: 0,
  coinsCaught: 0, // 累计接到的金币数，用于加宽奖励
  keys: { left: false, right: false },
};

// ---------- 输入 ----------
document.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") state.keys.left = true;
  if (e.key === "ArrowRight") state.keys.right = true;
});
document.addEventListener("keyup", (e) => {
  if (e.key === "ArrowLeft") state.keys.left = false;
  if (e.key === "ArrowRight") state.keys.right = false;
});

// ---------- 生成 ----------
function spawnItem() {
  const def = CONFIG.items[Math.floor(Math.random() * CONFIG.items.length)];
  state.items.push({
    x: Math.random() * (canvas.width - CONFIG.itemSize),
    y: -CONFIG.itemSize,
    def,
  });
}
setInterval(spawnItem, CONFIG.spawnIntervalMs);

// ---------- 奖励：金币攒够就加宽板子 ----------
function widenPlayer() {
  const newWidth = Math.min(CONFIG.maxPlayerWidth, state.playerWidth + CONFIG.widenAmount);
  state.playerX -= (newWidth - state.playerWidth) / 2; // 向两侧对称加宽
  state.playerWidth = newWidth;
  state.playerX = Math.max(0, Math.min(canvas.width - state.playerWidth, state.playerX));
}

// ---------- 移动与碰撞 ----------
function update() {
  if (state.keys.left) state.playerX -= CONFIG.playerSpeed;
  if (state.keys.right) state.playerX += CONFIG.playerSpeed;
  state.playerX = Math.max(0, Math.min(canvas.width - state.playerWidth, state.playerX));

  const playerY = canvas.height - 40; // 板子顶面的 y 坐标
  state.items = state.items.filter((item) => {
    item.y += CONFIG.itemFallSpeed;
    const overlapsX =
      item.x + CONFIG.itemSize >= state.playerX &&
      item.x <= state.playerX + state.playerWidth;
    const reachesPlayer = item.y + CONFIG.itemSize >= playerY && item.y < canvas.height;
    if (overlapsX && reachesPlayer) {
      state.score += item.def.score;
      scoreEl.textContent = `得分：${state.score}`;
      if (item.def.type === "coin") {
        state.coinsCaught += 1;
        if (state.coinsCaught % CONFIG.coinsPerWiden === 0) widenPlayer();
      }
      return false; // 接到，移除
    }
    return item.y < canvas.height + CONFIG.itemSize; // 落出屏幕则移除
  });
}

// ---------- 渲染 ----------
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // 玩家板子
  ctx.fillStyle = "#333333";
  ctx.fillRect(state.playerX, canvas.height - 40, state.playerWidth, CONFIG.playerHeight);
  // 掉落物
  ctx.font = `${CONFIG.itemSize}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const item of state.items) {
    ctx.fillText(
      item.def.emoji,
      item.x + CONFIG.itemSize / 2,
      item.y + CONFIG.itemSize / 2,
    );
  }
}

// ---------- 主循环 ----------
function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}
loop();
