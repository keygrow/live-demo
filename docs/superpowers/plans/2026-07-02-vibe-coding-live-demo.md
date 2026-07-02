# Vibe-Coding 现场演示系统 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建一个现场演示系统：网页控制台输入中文 prompt → 本地服务器调用 codex/claude 真实修改 `game/` 目录里的小游戏 → 中文施工日志实时推送 → 游戏自动刷新，支持一键存档/回退（目录快照，不用 git）。

**Architecture:** 一个零依赖 Node 服务器（静态托管 + REST API + SSE 推送 + 子进程调引擎 + 目录快照）；控制台前端（游戏 iframe + prompt 框 + 日志 + 版本控制）；`game/` 是 AI 唯一施工区。Spec 见 `docs/superpowers/specs/2026-07-02-vibe-coding-live-demo-design.md`。

**Tech Stack:** Node.js ≥ 20（仅内置模块：http/fs/path/child_process/node:test），原生 HTML/CSS/JS 前端，canvas 游戏。无 package.json、无 npm 依赖。

## Global Constraints

- 零 npm 依赖：只用 Node 内置模块；不创建 package.json。
- Node ≥ 20（需要 `fs.cpSync`、`node:test`）。
- 页面与施工日志所有文案一律中文（引擎原始输出只留在服务器终端）。
- AI 只允许修改 `game/` 目录；`server/`、`console/` 是防弹区。
- 服务端口固定 5173；单轮施工超时 240 秒（240000 毫秒，实测 codex ~102s / claude ~140s 后调整）。
- 事件推送用 SSE（Server-Sent Events），不用 WebSocket。
- 快照命名 `auto-<n>` / `save-<n>`，编号跨类型单调递增；`baseline`、`rehearsal` 目录受保护，任何清理逻辑不得删除。
- 主引擎 `codex exec`（codex-cli 0.139.0 已装），备用 `claude -p`（2.1.198 已装），测试用 `fake` 引擎；用环境变量 `VIBE_ENGINE` 切换。
- 静态响应一律 `Cache-Control: no-store`（热重载必须拿到最新文件）。
- 运行测试统一用：`node --test server/test/*.test.js`。

---

### Task 1: 移除旧游戏，创建新游戏骨架（AI 施工区）

**Files:**
- Delete: `game.js`, `gameConfig.js`, `index.html`, `styles.css`（仓库根目录的旧横版闯关）
- Create: `game/index.html`
- Create: `game/style.css`
- Create: `game/game.js`
- Create: `game/AGENTS.md`

**Interfaces:**
- Consumes: 无
- Produces: `game/` 目录 = 一个可直接双击运行的接东西小游戏（"能玩但简陋"）。后续任务把它当作被托管/被快照的内容，不关心其内部实现。`game/index.html` 必须含 `<canvas id="game">` 且从 `file://` 与 HTTP 都能运行。

- [ ] **Step 1: 删除旧文件**

```bash
cd /Users/allenwang/startup/live-game-demo
rm game.js gameConfig.js index.html styles.css
```

- [ ] **Step 2: 创建 game/index.html**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>接东西小游戏</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <div id="score">得分：0</div>
  <canvas id="game" width="480" height="640"></canvas>
  <script src="game.js"></script>
</body>
</html>
```

- [ ] **Step 3: 创建 game/style.css**

```css
/* 故意朴素：这是演示的起点，后续由 AI 现场迭代 */
body {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  font-family: system-ui, "PingFang SC", sans-serif;
  background: #f2f2f2;
}
#score {
  font-size: 20px;
  margin: 12px 0 8px;
}
canvas {
  background: #ffffff;
  border: 1px solid #ccc;
}
```

- [ ] **Step 4: 创建 game/game.js**

```javascript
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
  // 掉落物类型表：现场加新类型就在这里加一行，并在碰撞逻辑里处理效果
  items: [
    { type: "block", color: "#888888", score: 1 },
  ],
};

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("score");

const state = {
  playerX: canvas.width / 2 - CONFIG.playerWidth / 2,
  items: [], // 每项 { x, y, def }，def 指向 CONFIG.items 中的一项
  score: 0,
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

// ---------- 移动与碰撞 ----------
function update() {
  if (state.keys.left) state.playerX -= CONFIG.playerSpeed;
  if (state.keys.right) state.playerX += CONFIG.playerSpeed;
  state.playerX = Math.max(0, Math.min(canvas.width - CONFIG.playerWidth, state.playerX));

  const playerY = canvas.height - 40; // 板子顶面的 y 坐标
  state.items = state.items.filter((item) => {
    item.y += CONFIG.itemFallSpeed;
    const overlapsX =
      item.x + CONFIG.itemSize >= state.playerX &&
      item.x <= state.playerX + CONFIG.playerWidth;
    const reachesPlayer = item.y + CONFIG.itemSize >= playerY && item.y < canvas.height;
    if (overlapsX && reachesPlayer) {
      state.score += item.def.score;
      scoreEl.textContent = `得分：${state.score}`;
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
  ctx.fillRect(state.playerX, canvas.height - 40, CONFIG.playerWidth, CONFIG.playerHeight);
  // 掉落物
  for (const item of state.items) {
    ctx.fillStyle = item.def.color;
    ctx.fillRect(item.x, item.y, CONFIG.itemSize, CONFIG.itemSize);
  }
}

// ---------- 主循环 ----------
function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}
loop();
```

- [ ] **Step 5: 创建 game/AGENTS.md**

```markdown
# 施工须知（给 AI）

这是一个正在现场演示中被迭代的浏览器小游戏（接东西类）。

## 代码结构
- `game.js`：全部游戏逻辑。顶部 `CONFIG` 集中可调参数（含掉落物类型表 `CONFIG.items`）；
  下方按 输入 / 生成 / 移动与碰撞 / 渲染 / 主循环 分块。
- `index.html` / `style.css`：页面骨架与样式。

## 硬规则
1. 只修改本目录（game/）内的文件，绝不创建或修改目录外的任何东西。
2. 不引入外部依赖、不加载外部资源。图形用 canvas 绘制或 emoji 文本，
   音效用 Web Audio API 现场合成。
3. 保持 `index.html` 中 `<canvas id="game">` 和 `<script src="game.js">` 的结构不变。
4. 改动尽量小而聚焦：满足本次需求即可，不顺手重构、不加没被要求的功能。
5. 页面上所有文字一律中文。
6. 完成后确保无 JS 报错、刷新即可玩。
```

- [ ] **Step 6: 手动验证游戏可玩**

```bash
open /Users/allenwang/startup/live-game-demo/game/index.html
```

预期：浏览器打开游戏；← → 移动黑色板子；灰色方块从天上掉；接到后左上角"得分"+1；整体观感简陋。

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: replace legacy platformer with crude catch-game skeleton (AI work area)"
```

---

### Task 2: 服务器配置 + 快照模块（TDD）

**Files:**
- Create: `server/config.js`
- Create: `server/snapshots.js`
- Test: `server/test/snapshots.test.js`

**Interfaces:**
- Consumes: 无
- Produces:
  - `server/config.js` 导出常量对象：`{ PORT: number, ROOT: string, GAME_DIR: string, CONSOLE_DIR: string, SNAPSHOTS_DIR: string, ENGINE: string, ENGINE_TIMEOUT_MS: number }`
  - `server/snapshots.js` 导出 `createSnapshotStore({ gameDir, snapshotsDir })`，返回：
    - `list(): Array<{name: string, kind: "auto"|"save", num: number}>`（按 num 升序，只含 auto-*/save-*）
    - `create(kind: "auto"|"save"): {name, kind, num}`（复制 gameDir 到 snapshotsDir/<name>）
    - `latestSave(): string | null`
    - `restore(name: string): void`（含 `"baseline"`；不存在则 throw，错误信息含"快照不存在"）
    - `clean(): void`（删除全部 auto-*/save-*，保留 baseline、rehearsal 及其他目录）

- [ ] **Step 1: 创建 server/config.js**

```javascript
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
  // 单轮施工超时（毫秒）。实测 codex ~102s、claude ~140s/轮，240s 留足余量
  ENGINE_TIMEOUT_MS: 240000,
};
```

- [ ] **Step 2: 写失败测试 server/test/snapshots.test.js**

```javascript
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSnapshotStore } = require("../snapshots");

function setup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-snap-"));
  const gameDir = path.join(tmp, "game");
  const snapshotsDir = path.join(tmp, "snapshots");
  fs.mkdirSync(gameDir);
  fs.writeFileSync(path.join(gameDir, "game.js"), "v1");
  const store = createSnapshotStore({ gameDir, snapshotsDir });
  return { store, gameDir, snapshotsDir };
}

test("create 把 game/ 复制为编号快照", () => {
  const { store, snapshotsDir } = setup();
  const snap = store.create("auto");
  assert.equal(snap.name, "auto-1");
  assert.equal(snap.kind, "auto");
  assert.equal(
    fs.readFileSync(path.join(snapshotsDir, "auto-1", "game.js"), "utf8"),
    "v1"
  );
});

test("编号跨类型单调递增", () => {
  const { store } = setup();
  assert.equal(store.create("auto").name, "auto-1");
  assert.equal(store.create("save").name, "save-2");
  assert.equal(store.create("auto").name, "auto-3");
  assert.deepEqual(store.list().map((s) => s.name), ["auto-1", "save-2", "auto-3"]);
});

test("create 拒绝未知类型", () => {
  const { store } = setup();
  assert.throws(() => store.create("foo"));
});

test("restore 恢复快照内容到 game/", () => {
  const { store, gameDir } = setup();
  const snap = store.create("save"); // 存下 v1
  fs.writeFileSync(path.join(gameDir, "game.js"), "v2-被改坏了");
  store.restore(snap.name);
  assert.equal(fs.readFileSync(path.join(gameDir, "game.js"), "utf8"), "v1");
});

test("restore 不存在的快照抛错", () => {
  const { store } = setup();
  assert.throws(() => store.restore("save-99"), /快照不存在/);
});

test("restore baseline", () => {
  const { store, gameDir, snapshotsDir } = setup();
  fs.mkdirSync(path.join(snapshotsDir, "baseline"));
  fs.writeFileSync(path.join(snapshotsDir, "baseline", "game.js"), "v0");
  fs.writeFileSync(path.join(gameDir, "game.js"), "v9");
  store.restore("baseline");
  assert.equal(fs.readFileSync(path.join(gameDir, "game.js"), "utf8"), "v0");
});

test("latestSave 返回最近存档，无存档返回 null", () => {
  const { store } = setup();
  assert.equal(store.latestSave(), null);
  store.create("auto");
  store.create("save");
  store.create("auto");
  store.create("save");
  assert.equal(store.latestSave(), "save-4");
});

test("clean 删除 auto/save，保留 baseline 与 rehearsal", () => {
  const { store, snapshotsDir } = setup();
  store.create("auto");
  store.create("save");
  fs.mkdirSync(path.join(snapshotsDir, "baseline"));
  fs.mkdirSync(path.join(snapshotsDir, "rehearsal"));
  store.clean();
  const remaining = fs.readdirSync(snapshotsDir).sort();
  assert.deepEqual(remaining, ["baseline", "rehearsal"]);
});
```

- [ ] **Step 3: 运行测试确认失败**

```bash
cd /Users/allenwang/startup/live-game-demo && node --test server/test/*.test.js
```

预期：FAIL，报错 `Cannot find module '../snapshots'`。

- [ ] **Step 4: 实现 server/snapshots.js**

```javascript
const fs = require("fs");
const path = require("path");

// 受保护目录：clean() 永不删除
const PROTECTED = new Set(["baseline", "rehearsal"]);

function copyDir(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
}

function parseName(name) {
  const m = /^(auto|save)-(\d+)$/.exec(name);
  if (!m) return null;
  return { name, kind: m[1], num: Number(m[2]) };
}

function createSnapshotStore({ gameDir, snapshotsDir }) {
  fs.mkdirSync(snapshotsDir, { recursive: true });

  function list() {
    return fs
      .readdirSync(snapshotsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => parseName(e.name))
      .filter(Boolean)
      .sort((a, b) => a.num - b.num);
  }

  function nextNum() {
    const all = list();
    return all.length ? all[all.length - 1].num + 1 : 1;
  }

  function create(kind) {
    if (kind !== "auto" && kind !== "save") {
      throw new Error(`快照类型必须是 auto 或 save，收到: ${kind}`);
    }
    const name = `${kind}-${nextNum()}`;
    copyDir(gameDir, path.join(snapshotsDir, name));
    return parseName(name);
  }

  function latestSave() {
    const saves = list().filter((s) => s.kind === "save");
    return saves.length ? saves[saves.length - 1].name : null;
  }

  function restore(name) {
    const src = path.join(snapshotsDir, name);
    if (!fs.existsSync(src)) throw new Error(`快照不存在: ${name}`);
    copyDir(src, gameDir);
  }

  function clean() {
    for (const e of fs.readdirSync(snapshotsDir, { withFileTypes: true })) {
      if (e.isDirectory() && !PROTECTED.has(e.name)) {
        fs.rmSync(path.join(snapshotsDir, e.name), { recursive: true, force: true });
      }
    }
  }

  return { list, create, latestSave, restore, clean };
}

module.exports = { createSnapshotStore };
```

- [ ] **Step 5: 运行测试确认通过**

```bash
node --test server/test/*.test.js
```

预期：全部 PASS（8 个测试）。

- [ ] **Step 6: Commit**

```bash
git add server/
git commit -m "feat: snapshot store (dir-copy versioning) with tests"
```

---

### Task 3: 引擎适配层 + 假引擎（TDD）

**Files:**
- Create: `server/engine.js`
- Create: `server/test/fake-engine.js`
- Test: `server/test/engine.test.js`

**Interfaces:**
- Consumes: 无
- Produces:
  - `server/engine.js` 导出：
    - `buildEngineCommand(engine: string, prompt: string, gameDir: string): { cmd: string, args: string[], cwd: string }`（engine 取 `"codex"|"claude"|"fake"`，未知则 throw，错误信息含"未知引擎"）
    - `translateEvent(engine: string, line: string): string | null`（一行引擎 stdout → 中文日志；无法解析或无需展示返回 null）
  - `server/test/fake-engine.js`：可执行脚本，模拟 codex 的 `--json` 事件流，向 `process.cwd()/game.js` 追加一行 `// fake-engine: <prompt>`，退出码 0。环境变量 `FAKE_HANG=1` 时挂起不退出（供超时测试/演练用）。

- [ ] **Step 1: 写失败测试 server/test/engine.test.js**

```javascript
const test = require("node:test");
const assert = require("node:assert");
const { buildEngineCommand, translateEvent } = require("../engine");

test("codex 命令行", () => {
  const c = buildEngineCommand("codex", "加个炸弹", "/tmp/game");
  assert.equal(c.cmd, "codex");
  assert.deepEqual(c.args, [
    "exec",
    "--full-auto",
    "--json",
    "--skip-git-repo-check",
    "加个炸弹",
  ]);
  assert.equal(c.cwd, "/tmp/game");
});

test("claude 命令行", () => {
  const c = buildEngineCommand("claude", "加个炸弹", "/tmp/game");
  assert.equal(c.cmd, "claude");
  assert.deepEqual(c.args, [
    "-p",
    "加个炸弹",
    "--permission-mode",
    "acceptEdits",
    "--output-format",
    "stream-json",
    "--verbose",
  ]);
  assert.equal(c.cwd, "/tmp/game");
});

test("fake 命令行指向 fake-engine.js", () => {
  const c = buildEngineCommand("fake", "x", "/tmp/game");
  assert.equal(c.cmd, process.execPath);
  assert.match(c.args[0], /fake-engine\.js$/);
});

test("未知引擎抛错", () => {
  assert.throws(() => buildEngineCommand("gpt", "x", "/tmp"), /未知引擎/);
});

test("codex 事件翻译成中文", () => {
  const t = (msg) => translateEvent("codex", JSON.stringify({ msg }));
  assert.equal(t({ type: "task_started" }), "🤖 AI 已接单，开始分析需求…");
  assert.equal(t({ type: "patch_apply_begin" }), "✏️ 正在修改代码…");
  assert.equal(t({ type: "task_complete" }), "✅ 引擎报告：本轮施工完成");
  assert.match(t({ type: "agent_message", message: "已加入炸弹" }), /💬 AI：已加入炸弹/);
});

test("claude 事件翻译成中文", () => {
  const t = (obj) => translateEvent("claude", JSON.stringify(obj));
  assert.equal(t({ type: "system", subtype: "init" }), "🤖 AI 已接单，开始分析需求…");
  assert.match(
    t({
      type: "assistant",
      message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "/a/game.js" } }] },
    }),
    /✏️ 修改 game\.js/
  );
  assert.equal(t({ type: "result", subtype: "success" }), "✅ 引擎报告：本轮施工完成");
});

test("垃圾行与未知事件返回 null", () => {
  assert.equal(translateEvent("codex", "not json at all"), null);
  assert.equal(translateEvent("codex", JSON.stringify({ msg: { type: "who_knows" } })), null);
  assert.equal(translateEvent("claude", JSON.stringify({ type: "who_knows" })), null);
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test server/test/*.test.js
```

预期：engine.test.js 全部 FAIL（`Cannot find module '../engine'`），snapshots 测试仍 PASS。

- [ ] **Step 3: 实现 server/engine.js**

```javascript
const path = require("path");

function buildEngineCommand(engine, prompt, gameDir) {
  if (engine === "codex") {
    return {
      cmd: "codex",
      args: ["exec", "--full-auto", "--json", "--skip-git-repo-check", prompt],
      cwd: gameDir,
    };
  }
  if (engine === "claude") {
    return {
      cmd: "claude",
      args: [
        "-p",
        prompt,
        "--permission-mode",
        "acceptEdits",
        "--output-format",
        "stream-json",
        "--verbose",
      ],
      cwd: gameDir,
    };
  }
  if (engine === "fake") {
    return {
      cmd: process.execPath,
      args: [path.join(__dirname, "test", "fake-engine.js"), prompt],
      cwd: gameDir,
    };
  }
  throw new Error(`未知引擎: ${engine}`);
}

function truncate(s) {
  if (!s) return "";
  const oneLine = String(s).replace(/\s+/g, " ").trim();
  return oneLine.length > 80 ? oneLine.slice(0, 80) + "…" : oneLine;
}

function baseName(p) {
  return p ? path.basename(String(p)) : "文件";
}

// codex exec --json：每行 {"id":..,"msg":{"type":...}}
// 事件类型以真实输出为准（Task 7 彩排时校对），未知类型一律返回 null，绝不报错。
function translateCodex(obj) {
  const msg = obj && obj.msg;
  if (!msg || typeof msg.type !== "string") return null;
  switch (msg.type) {
    case "task_started":
      return "🤖 AI 已接单，开始分析需求…";
    case "agent_reasoning":
      return "🧠 思考中…";
    case "exec_command_begin":
      return `🔧 执行命令：${truncate((msg.command || []).join(" "))}`;
    case "patch_apply_begin":
      return "✏️ 正在修改代码…";
    case "turn_diff":
      return "✏️ 代码改动已生成";
    case "agent_message":
      return `💬 AI：${truncate(msg.message)}`;
    case "task_complete":
      return "✅ 引擎报告：本轮施工完成";
    default:
      return null;
  }
}

// claude -p --output-format stream-json：每行 {"type":"system"|"assistant"|"result",...}
function translateClaude(obj) {
  if (!obj || typeof obj.type !== "string") return null;
  if (obj.type === "system" && obj.subtype === "init") {
    return "🤖 AI 已接单，开始分析需求…";
  }
  if (obj.type === "assistant") {
    const parts = (obj.message && obj.message.content) || [];
    for (const p of parts) {
      if (p.type === "tool_use") {
        if (p.name === "Read") return `📖 正在阅读 ${baseName(p.input && p.input.file_path)}…`;
        if (p.name === "Edit" || p.name === "Write") {
          return `✏️ 修改 ${baseName(p.input && p.input.file_path)}…`;
        }
        return `🔧 使用工具：${p.name}`;
      }
      if (p.type === "text" && p.text && p.text.trim()) {
        return `💬 AI：${truncate(p.text)}`;
      }
    }
    return null;
  }
  if (obj.type === "result") {
    return obj.subtype === "success" ? "✅ 引擎报告：本轮施工完成" : "⚠️ 引擎报告：施工失败";
  }
  return null;
}

function translateEvent(engine, line) {
  let obj;
  try {
    obj = JSON.parse(line);
  } catch {
    return null;
  }
  if (engine === "codex" || engine === "fake") return translateCodex(obj);
  if (engine === "claude") return translateClaude(obj);
  return null;
}

module.exports = { buildEngineCommand, translateEvent };
```

- [ ] **Step 4: 创建 server/test/fake-engine.js**

```javascript
// 模拟 codex exec --json 的假引擎：输出事件流并真实修改 cwd 下的 game.js。
// 用途：服务器集成测试、断网彩排。FAKE_HANG=1 时挂起（测超时）。
const fs = require("fs");
const path = require("path");

const prompt = process.argv[2] || "";

function emit(msg) {
  process.stdout.write(JSON.stringify({ id: "fake", msg }) + "\n");
}

emit({ type: "task_started" });

if (process.env.FAKE_HANG === "1") {
  setInterval(() => {}, 1000); // 永不退出
} else {
  setTimeout(() => {
    emit({ type: "patch_apply_begin" });
    fs.appendFileSync(
      path.join(process.cwd(), "game.js"),
      `\n// fake-engine: ${prompt}\n`
    );
    emit({ type: "agent_message", message: `已按需求修改：${prompt}` });
    emit({ type: "task_complete" });
  }, 300);
}
```

- [ ] **Step 5: 运行测试确认通过**

```bash
node --test server/test/*.test.js
```

预期：全部 PASS（snapshots 8 个 + engine 8 个）。

- [ ] **Step 6: Commit**

```bash
git add server/
git commit -m "feat: engine adapter (codex/claude/fake) with Chinese log translation"
```

---

### Task 4: HTTP 服务器（API + SSE + 静态托管）（TDD）

**Files:**
- Create: `server/index.js`
- Test: `server/test/server.test.js`

**Interfaces:**
- Consumes:
  - `createSnapshotStore({gameDir, snapshotsDir})`（Task 2）
  - `buildEngineCommand(engine, prompt, gameDir)`、`translateEvent(engine, line)`（Task 3）
  - `server/config.js` 常量（Task 2）
- Produces:
  - `server/index.js` 导出 `createApp(overrides = {}): http.Server`（overrides 覆盖 config 同名键；`require.main === module` 时 `listen(PORT)` 并打印启动提示）
  - HTTP 接口（后续控制台前端消费）：
    - `GET /api/state` → `{ busy: boolean, engine: string, snapshots: [{name,kind,num}], latestSave: string|null }`
    - `POST /api/prompt` body `{prompt: string}` → 200 `{ok:true, snapshot:"auto-N"}`；空 prompt 400；施工中 409（错误体一律 `{error: "<中文>"}`）
    - `POST /api/save` → 200 `{ok:true, snapshot:"save-N"}`
    - `POST /api/rollback` body 可选 `{target?: string}`（只接受 `save-N` 或 `"baseline"`，非法 target 400）→ 200 `{ok:true, restored:"save-N"|"baseline"}`；缺省 target 时恢复最近存档（无存档则 baseline）；无可回退目标 400
    - `GET /api/events` → SSE 流，事件类型：`log`（data `{text}`）、`reload`（data `{}`）、`state`（data 同 `/api/state`）
    - `GET /game/...` → 托管 GAME_DIR；`GET /versions/<name>/...` → 托管 SNAPSHOTS_DIR/<name>；其余路径 → 托管 CONSOLE_DIR；全部 `Cache-Control: no-store`
  - 行为约定：`/api/prompt` 先自动快照再启动引擎；引擎 stdout 逐行经 `translateEvent` 翻译后广播 `log`；引擎结束（成功/失败/超时 240 秒杀进程）后广播 `log` 总结 + `reload` + `state`

- [ ] **Step 1: 写失败测试 server/test/server.test.js**

```javascript
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createApp } = require("../index");

function setup(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-server-"));
  const gameDir = path.join(tmp, "game");
  const snapshotsDir = path.join(tmp, "snapshots");
  fs.mkdirSync(gameDir);
  fs.writeFileSync(path.join(gameDir, "game.js"), "// v1\n");
  fs.writeFileSync(path.join(gameDir, "index.html"), "<html>游戏</html>");
  const server = createApp({
    ENGINE: "fake",
    GAME_DIR: gameDir,
    SNAPSHOTS_DIR: snapshotsDir,
  }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, gameDir, snapshotsDir };
}

async function postJSON(url, body) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function waitIdle(base) {
  for (let i = 0; i < 100; i++) {
    const s = await (await fetch(`${base}/api/state`)).json();
    if (!s.busy) return s;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("服务器一直处于施工中");
}

test("GET /api/state 初始状态", async (t) => {
  const { base } = setup(t);
  const s = await (await fetch(`${base}/api/state`)).json();
  assert.equal(s.busy, false);
  assert.equal(s.engine, "fake");
  assert.deepEqual(s.snapshots, []);
  assert.equal(s.latestSave, null);
});

test("POST /api/save 创建存档", async (t) => {
  const { base, snapshotsDir } = setup(t);
  const res = await postJSON(`${base}/api/save`, {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.snapshot, "save-1");
  assert.ok(fs.existsSync(path.join(snapshotsDir, "save-1", "game.js")));
});

test("POST /api/prompt：先快照，引擎真实改文件，busy 保护", async (t) => {
  const { base, gameDir, snapshotsDir } = setup(t);
  const res = await postJSON(`${base}/api/prompt`, { prompt: "加个炸弹" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).snapshot, "auto-1");
  // 施工中重复提交被拒
  const res2 = await postJSON(`${base}/api/prompt`, { prompt: "再来" });
  assert.equal(res2.status, 409);
  const s = await waitIdle(base);
  assert.match(
    fs.readFileSync(path.join(gameDir, "game.js"), "utf8"),
    /fake-engine: 加个炸弹/
  );
  // 自动快照保存的是施工前内容
  assert.equal(
    fs.readFileSync(path.join(snapshotsDir, "auto-1", "game.js"), "utf8"),
    "// v1\n"
  );
  assert.equal(s.snapshots.length, 1);
});

test("POST /api/prompt 空 prompt 返回 400", async (t) => {
  const { base } = setup(t);
  const res = await postJSON(`${base}/api/prompt`, { prompt: "  " });
  assert.equal(res.status, 400);
});

test("POST /api/rollback 恢复最近存档", async (t) => {
  const { base, gameDir } = setup(t);
  await postJSON(`${base}/api/save`, {}); // save-1 = v1
  fs.writeFileSync(path.join(gameDir, "game.js"), "// 被改坏了\n");
  const res = await postJSON(`${base}/api/rollback`, {});
  assert.equal((await res.json()).restored, "save-1");
  assert.equal(fs.readFileSync(path.join(gameDir, "game.js"), "utf8"), "// v1\n");
});

test("POST /api/rollback 可指定恢复任意存档", async (t) => {
  const { base, gameDir } = setup(t);
  await postJSON(`${base}/api/save`, {}); // save-1 = v1
  fs.writeFileSync(path.join(gameDir, "game.js"), "// v2\n");
  await postJSON(`${base}/api/save`, {}); // save-2 = v2
  fs.writeFileSync(path.join(gameDir, "game.js"), "// v3\n");
  const res = await postJSON(`${base}/api/rollback`, { target: "save-1" });
  assert.equal((await res.json()).restored, "save-1");
  assert.equal(fs.readFileSync(path.join(gameDir, "game.js"), "utf8"), "// v1\n");
});

test("POST /api/rollback 拒绝非法 target（如 auto-N）", async (t) => {
  const { base } = setup(t);
  const res = await postJSON(`${base}/api/rollback`, { target: "auto-1" });
  assert.equal(res.status, 400);
});

test("POST /api/rollback 无存档且无 baseline 返回 400", async (t) => {
  const { base } = setup(t);
  const res = await postJSON(`${base}/api/rollback`, {});
  assert.equal(res.status, 400);
});

test("静态托管：/game/ 与 /versions/<name>/", async (t) => {
  const { base } = setup(t);
  const g = await fetch(`${base}/game/index.html`);
  assert.equal(g.status, 200);
  assert.equal(g.headers.get("cache-control"), "no-store");
  assert.match(await g.text(), /游戏/);
  await postJSON(`${base}/api/save`, {});
  const v = await fetch(`${base}/versions/save-1/index.html`);
  assert.equal(v.status, 200);
  // 路径穿越被拒绝
  const evil = await fetch(`${base}/versions/..%2F..%2Fetc/passwd`);
  assert.notEqual(evil.status, 200);
});

test("SSE：prompt 全程收到 log 与 reload 事件", async (t) => {
  const { base } = setup(t);
  const events = [];
  const es = await fetch(`${base}/api/events`);
  const reader = es.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const readLoop = (async () => {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const chunk = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const type = (chunk.match(/^event: (.+)$/m) || [])[1];
        if (type) events.push(type);
      }
    }
  })();
  await postJSON(`${base}/api/prompt`, { prompt: "测试" });
  await waitIdle(base);
  await new Promise((r) => setTimeout(r, 200));
  reader.cancel();
  await readLoop.catch(() => {});
  assert.ok(events.includes("log"), `期望有 log 事件，实际: ${events}`);
  assert.ok(events.includes("reload"), `期望有 reload 事件，实际: ${events}`);
});
```

- [ ] **Step 2: 运行测试确认失败**

```bash
node --test server/test/
```

预期：server.test.js 全部 FAIL（`Cannot find module '../index'`），其余仍 PASS。

- [ ] **Step 3: 实现 server/index.js**

```javascript
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const baseConfig = require("./config");
const { createSnapshotStore } = require("./snapshots");
const { buildEngineCommand, translateEvent } = require("./engine");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

function createApp(overrides = {}) {
  const config = { ...baseConfig, ...overrides };
  const store = createSnapshotStore({
    gameDir: config.GAME_DIR,
    snapshotsDir: config.SNAPSHOTS_DIR,
  });

  const sseClients = new Set();
  let busy = false;

  function currentState() {
    return {
      busy,
      engine: config.ENGINE,
      snapshots: store.list(),
      latestSave: store.latestSave(),
    };
  }

  function broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) res.write(payload);
  }

  function sendJSON(res, code, obj) {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(obj));
  }

  function serveStatic(res, baseDir, relPath) {
    let filePath = path.normalize(path.join(baseDir, relPath));
    if (!filePath.startsWith(path.normalize(baseDir + path.sep)) && filePath !== baseDir) {
      return sendJSON(res, 403, { error: "禁止访问" });
    }
    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }
    if (!fs.existsSync(filePath)) return sendJSON(res, 404, { error: "文件不存在" });
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(fs.readFileSync(filePath));
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data));
      req.on("error", reject);
    });
  }

  async function handlePrompt(req, res) {
    let prompt = "";
    try {
      prompt = String(JSON.parse(await readBody(req)).prompt || "").trim();
    } catch {
      return sendJSON(res, 400, { error: "请求体不是合法 JSON" });
    }
    if (!prompt) return sendJSON(res, 400, { error: "prompt 不能为空" });
    if (busy) return sendJSON(res, 409, { error: "上一轮施工还没结束，请稍候" });

    busy = true;
    const startedAt = Date.now();
    const snap = store.create("auto");
    broadcast("state", currentState());
    broadcast("log", { text: `🤖 收到需求："${prompt}"` });
    broadcast("log", { text: `📸 已自动备份当前版本（${snap.name}），随时可以撤销这一轮` });

    const { cmd, args, cwd } = buildEngineCommand(config.ENGINE, prompt, config.GAME_DIR);
    const child = spawn(cmd, args, { cwd });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, config.ENGINE_TIMEOUT_MS);

    let lineBuffer = "";
    child.stdout.on("data", (chunk) => {
      process.stdout.write(chunk); // 原始输出留档在服务器终端
      lineBuffer += chunk.toString();
      let idx;
      while ((idx = lineBuffer.indexOf("\n")) >= 0) {
        const line = lineBuffer.slice(0, idx);
        lineBuffer = lineBuffer.slice(idx + 1);
        const text = translateEvent(config.ENGINE, line);
        if (text) broadcast("log", { text });
      }
    });
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));

    child.on("error", (err) => {
      clearTimeout(timer);
      busy = false;
      broadcast("log", { text: `⚠️ 引擎启动失败：${err.message}` });
      broadcast("state", currentState());
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      busy = false;
      const secs = Math.round((Date.now() - startedAt) / 1000);
      if (timedOut) {
        broadcast("log", { text: `⏰ 施工超时（超过 ${config.ENGINE_TIMEOUT_MS / 1000} 秒），已终止。可点击"回退"恢复后换个说法重试` });
      } else if (code === 0) {
        broadcast("log", { text: `✅ 施工完成，游戏已刷新（用时 ${secs} 秒）` });
      } else {
        broadcast("log", { text: `⚠️ 引擎异常退出（code ${code}）。建议点击"回退"恢复后重试` });
      }
      broadcast("reload", {});
      broadcast("state", currentState());
    });

    sendJSON(res, 200, { ok: true, snapshot: snap.name });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const p = decodeURIComponent(url.pathname);

    if (p === "/api/events" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
      });
      res.write(`event: state\ndata: ${JSON.stringify(currentState())}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }
    if (p === "/api/state" && req.method === "GET") {
      return sendJSON(res, 200, currentState());
    }
    if (p === "/api/prompt" && req.method === "POST") {
      return handlePrompt(req, res);
    }
    if (p === "/api/save" && req.method === "POST") {
      if (busy) return sendJSON(res, 409, { error: "施工中不能存档" });
      const snap = store.create("save");
      broadcast("log", { text: `💾 已存档：${snap.name}` });
      broadcast("state", currentState());
      return sendJSON(res, 200, { ok: true, snapshot: snap.name });
    }
    if (p === "/api/rollback" && req.method === "POST") {
      if (busy) return sendJSON(res, 409, { error: "施工中不能回退" });
      let target = null;
      try {
        const raw = await readBody(req);
        target = raw ? String(JSON.parse(raw).target || "").trim() || null : null;
      } catch {
        return sendJSON(res, 400, { error: "请求体不是合法 JSON" });
      }
      if (target && target !== "baseline" && !/^save-\d+$/.test(target)) {
        return sendJSON(res, 400, { error: "只能恢复到存档（save-N）或初始版 baseline" });
      }
      if (!target) target = store.latestSave() || "baseline";
      try {
        store.restore(target);
      } catch (err) {
        return sendJSON(res, 400, { error: `没有可回退的版本（${err.message}）` });
      }
      broadcast("log", { text: `⏪ 已回退到 ${target}` });
      broadcast("reload", {});
      broadcast("state", currentState());
      return sendJSON(res, 200, { ok: true, restored: target });
    }
    if (p.startsWith("/versions/")) {
      return serveStatic(res, config.SNAPSHOTS_DIR, p.slice("/versions/".length));
    }
    if (p === "/game" || p.startsWith("/game/")) {
      return serveStatic(res, config.GAME_DIR, p.slice("/game".length) || "index.html");
    }
    return serveStatic(res, config.CONSOLE_DIR, p === "/" ? "index.html" : p);
  });

  return server;
}

module.exports = { createApp };

if (require.main === module) {
  const server = createApp();
  server.listen(baseConfig.PORT, () => {
    const store = createSnapshotStore({
      gameDir: baseConfig.GAME_DIR,
      snapshotsDir: baseConfig.SNAPSHOTS_DIR,
    });
    const n = store.list().length;
    console.log(`Vibe 服务器已启动：http://localhost:${baseConfig.PORT}（引擎：${baseConfig.ENGINE}）`);
    console.log(
      n > 0
        ? `检测到 ${n} 个历史快照，从上次状态继续；如需全新开始请先运行 ./clean.sh`
        : "全新开始"
    );
  });
}
```

- [ ] **Step 4: 运行测试确认通过**

```bash
node --test server/test/*.test.js
```

预期：全部 PASS（8 + 8 + 8 个测试）。

- [ ] **Step 5: Commit**

```bash
git add server/
git commit -m "feat: HTTP server with prompt/save/rollback API, SSE push, static hosting"
```

---

### Task 5: 控制台前端

**Files:**
- Create: `console/index.html`
- Create: `console/console.js`
- Create: `console/console.css`

**Interfaces:**
- Consumes: Task 4 的全部 HTTP 接口与 SSE 事件（`log`/`reload`/`state`），字段名严格按 Task 4 的 Produces。
- Produces: 浏览器访问 `http://localhost:5173/` 得到完整控制台（游戏 iframe + prompt 区 + 中文日志区 + 存档/回退 + 版本时间线）。无自动化测试，用假引擎手动验证（本任务 Step 4）。

- [ ] **Step 1: 创建 console/index.html**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>Vibe-Coding 现场控制台</title>
  <link rel="stylesheet" href="console.css" />
</head>
<body>
  <main class="layout">
    <section class="stage">
      <iframe id="gameFrame" src="/game/" title="游戏区域"></iframe>
    </section>
    <aside class="panel">
      <h1>Vibe 控制台 <span id="statusChip" class="chip">连接中…</span></h1>

      <form id="promptForm">
        <textarea
          id="promptInput"
          rows="3"
          placeholder="用一句话描述你想要的改动，比如：接到的东西换成金币，再加上会扣分的炸弹"
        ></textarea>
        <button id="submitBtn" type="submit">🚀 开工</button>
      </form>

      <div id="log" class="log" aria-label="施工日志"></div>

      <div class="versions">
        <button id="saveBtn" type="button">💾 存档</button>
        <button id="rollbackBtn" type="button">⏪ 回退</button>
        <span id="saveInfo">还没有存档</span>
      </div>
      <div id="timeline" class="timeline" aria-label="版本时间线"></div>
    </aside>
  </main>
  <script src="console.js"></script>
</body>
</html>
```

- [ ] **Step 2: 创建 console/console.js**

```javascript
const $ = (id) => document.getElementById(id);
const frame = $("gameFrame");
const log = $("log");
const input = $("promptInput");
const submitBtn = $("submitBtn");
const saveBtn = $("saveBtn");
const rollbackBtn = $("rollbackBtn");
const timeline = $("timeline");
const saveInfo = $("saveInfo");
const statusChip = $("statusChip");

function addLog(text) {
  const line = document.createElement("div");
  line.textContent = text;
  log.appendChild(line);
  log.scrollTop = log.scrollHeight;
}

function setBusy(busy) {
  input.disabled = busy;
  submitBtn.disabled = busy;
  saveBtn.disabled = busy;
  rollbackBtn.disabled = busy;
  statusChip.textContent = busy ? "🛠 施工中…" : "✅ 就绪";
  statusChip.classList.toggle("busy", busy);
}

async function api(path, body) {
  const res = await fetch(
    path,
    body !== undefined
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined
  );
  const data = await res.json();
  if (!res.ok) addLog(`⚠️ ${data.error || "请求失败"}`);
  return { ok: res.ok, data };
}

function renderState(s) {
  setBusy(s.busy);
  const saves = s.snapshots.filter((v) => v.kind === "save");
  saveInfo.textContent = s.latestSave ? `上次存档：${s.latestSave}` : "还没有存档";

  timeline.innerHTML = "";
  addVersionChip("v0 初始版", "baseline");
  saves.forEach((v, i) => addVersionChip(`v${i + 1}（${v.name}）`, v.name));
}

// 每个版本一个条目：查看（新标签页试玩）+ 恢复（把游戏恢复到该版本）
function addVersionChip(label, name) {
  const wrap = document.createElement("div");
  wrap.className = "version";
  const text = document.createElement("span");
  text.textContent = label;
  const viewBtn = document.createElement("button");
  viewBtn.type = "button";
  viewBtn.textContent = "查看";
  viewBtn.onclick = () => window.open(`/versions/${name}/`, "_blank");
  const restoreBtn = document.createElement("button");
  restoreBtn.type = "button";
  restoreBtn.textContent = "恢复";
  restoreBtn.onclick = async () => {
    if (!confirm(`确定把游戏恢复到 ${label} 吗？当前未存档的改动会丢失。`)) return;
    await api("/api/rollback", { target: name });
  };
  wrap.append(text, viewBtn, restoreBtn);
  timeline.appendChild(wrap);
}

$("promptForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const prompt = input.value.trim();
  if (!prompt) return;
  setBusy(true);
  const { ok } = await api("/api/prompt", { prompt });
  if (ok) input.value = "";
  else setBusy(false);
});

// 回车直接提交（Shift+回车换行）
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("promptForm").requestSubmit();
  }
});

saveBtn.onclick = () => api("/api/save", {});

rollbackBtn.onclick = async () => {
  if (!confirm("确定回退到最近一次存档吗？当前未存档的改动会丢失。")) return;
  await api("/api/rollback", {});
};

// 捕获 iframe 内游戏的 JS 报错（同源可访问），把事故变成回退教学点
frame.addEventListener("load", () => {
  try {
    frame.contentWindow.addEventListener("error", (e) => {
      addLog(`⚠️ 这一版有 bug：${e.message} —— 可以点击"回退"恢复`);
    });
  } catch {
    /* iframe 加载异常时忽略 */
  }
});

const es = new EventSource("/api/events");
es.addEventListener("log", (e) => addLog(JSON.parse(e.data).text));
es.addEventListener("reload", () => {
  try {
    frame.contentWindow.location.reload();
  } catch {
    frame.src = "/game/";
  }
});
es.addEventListener("state", (e) => renderState(JSON.parse(e.data)));
es.onerror = () => {
  statusChip.textContent = "🔌 连接断开，重连中…";
};

// 初始状态
(async () => {
  const { ok, data } = await api("/api/state");
  if (ok) {
    renderState(data);
    addLog(
      data.snapshots.length > 0
        ? `📂 继续上次 · 已有 ${data.snapshots.length} 个快照`
        : "🌱 全新开始 · 输入第一个想法吧"
    );
  }
})();
```

- [ ] **Step 3: 创建 console/console.css**

```css
/* 投影仪优先：大字号、高对比 */
* {
  box-sizing: border-box;
}
body {
  margin: 0;
  font-family: system-ui, "PingFang SC", sans-serif;
  background: #0f1220;
  color: #eef;
}
.layout {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 16px;
  height: 100vh;
  padding: 16px;
}
.stage iframe {
  width: 100%;
  height: 100%;
  border: 3px solid #2a2f4a;
  border-radius: 12px;
  background: #ffffff;
}
.panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 380px;
}
h1 {
  font-size: 24px;
  margin: 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.chip {
  font-size: 16px;
  background: #1f9d55;
  border-radius: 999px;
  padding: 4px 14px;
}
.chip.busy {
  background: #b7791f;
}
#promptForm {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
textarea {
  font-size: 20px;
  font-family: inherit;
  padding: 12px;
  border-radius: 10px;
  border: 2px solid #2a2f4a;
  background: #171b30;
  color: #eef;
  resize: vertical;
}
button {
  font-size: 20px;
  padding: 12px 16px;
  border-radius: 10px;
  border: none;
  background: #2f6df6;
  color: #fff;
  cursor: pointer;
}
button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.log {
  flex: 1;
  overflow-y: auto;
  background: #171b30;
  border-radius: 10px;
  padding: 12px;
  font-size: 19px;
  line-height: 1.7;
  min-height: 160px;
}
.versions {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 18px;
}
#rollbackBtn {
  background: #c0442c;
}
.timeline {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.version {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 16px;
  padding: 6px 10px;
  background: #2a2f4a;
  border-radius: 10px;
}
.version button {
  font-size: 15px;
  padding: 6px 10px;
  background: #3b4370;
}
```

- [ ] **Step 4: 用假引擎手动验证完整闭环**

```bash
cd /Users/allenwang/startup/live-game-demo && VIBE_ENGINE=fake node server/index.js
```

浏览器打开 `http://localhost:5173`，依次确认：
1. 左侧 iframe 里游戏可玩，日志区显示"🌱 全新开始"。
2. 输入"加个炸弹"回车 → 输入框与按钮锁定、状态变"🛠 施工中…" → 日志依次出现"收到需求 / 已自动备份 / AI 已接单 / 正在修改代码 / 施工完成" → 游戏自动刷新（`game/game.js` 尾部出现 `// fake-engine: 加个炸弹`）。
3. 点"💾 存档" → 日志"已存档：save-2"，时间线出现 v1，"上次存档"更新。
4. 再提交一轮 prompt，然后点"⏪ 回退" → confirm 弹窗 → 确认后日志"已回退到 save-2"，`game/game.js` 里第二轮追加的注释消失。
5. 点时间线上 v1 的"查看" → 新标签页打开该版本游戏可玩。
6. 再存一档形成 v2 后继续提交一轮 prompt，然后点 v1 的"恢复" → confirm 弹窗 → 确认后日志"已回退到 save-…"，游戏内容恢复到 v1（而非最近存档 v2）。

验证完 Ctrl-C 停掉服务器，并还原被假引擎弄脏的施工区：

```bash
git checkout -- game/ && rm -rf snapshots
```

- [ ] **Step 5: Commit**

```bash
git add console/
git commit -m "feat: live console UI (prompt, Chinese log stream, save/rollback, timeline)"
```

---

### Task 6: baseline 快照 + run.sh / clean.sh + .gitignore

**Files:**
- Create: `snapshots/baseline/`（从 game/ 复制）
- Create: `run.sh`
- Create: `clean.sh`
- Create: `.gitignore`

**Interfaces:**
- Consumes: `server/index.js` 的启动行为（Task 4）；`snapshots/baseline` 受保护约定（Task 2）。
- Produces: `./run.sh`（启动服务器+开浏览器，永不破坏状态）；`./clean.sh`（唯一清零入口：删 auto-*/save-*，从 baseline 恢复 game/）。

- [ ] **Step 1: 创建 baseline 母本**

```bash
cd /Users/allenwang/startup/live-game-demo
rm -rf snapshots/baseline && mkdir -p snapshots && cp -R game snapshots/baseline
```

- [ ] **Step 2: 创建 .gitignore**

```gitignore
snapshots/auto-*
snapshots/save-*
.DS_Store
```

- [ ] **Step 3: 创建 run.sh**

```bash
#!/usr/bin/env bash
# 启动 vibe-coding 演示系统。永不修改现有状态；想清零请先运行 ./clean.sh
set -euo pipefail
cd "$(dirname "$0")"

COUNT=$(find snapshots -maxdepth 1 -type d \( -name 'auto-*' -o -name 'save-*' \) 2>/dev/null | wc -l | tr -d ' ')
if [ "${COUNT}" -gt 0 ]; then
  echo "检测到 ${COUNT} 个历史快照，将从上次状态继续；如需全新开始请先运行 ./clean.sh"
else
  echo "全新开始"
fi

( sleep 1 && open "http://localhost:5173" ) &
exec node server/index.js
```

- [ ] **Step 4: 创建 clean.sh**

```bash
#!/usr/bin/env bash
# 清零：删除全部 auto-*/save-* 快照，并把 game/ 恢复为初始骨架。
# baseline 与 rehearsal 永不删除。每场演示前运行一次。
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d snapshots/baseline ]; then
  echo "错误：snapshots/baseline 不存在，无法恢复初始骨架" >&2
  exit 1
fi

find snapshots -maxdepth 1 -type d \( -name 'auto-*' -o -name 'save-*' \) -exec rm -rf {} +
rm -rf game
cp -R snapshots/baseline game
echo "已清理全部历史快照，game/ 已恢复为初始骨架。运行 ./run.sh 开始演示"
```

- [ ] **Step 5: 加执行权限并验证两个脚本**

```bash
chmod +x run.sh clean.sh
./clean.sh
```

预期输出：`已清理全部历史快照，game/ 已恢复为初始骨架。运行 ./run.sh 开始演示`

```bash
./run.sh
```

预期：终端打印"全新开始"和服务器启动提示，浏览器自动打开控制台。用假引擎流程造一点历史（或手动 `mkdir snapshots/save-1`），Ctrl-C 后再次 `./run.sh`，预期打印"检测到 N 个历史快照，将从上次状态继续…"。验证后清理测试残留：`./clean.sh`。

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: run.sh/clean.sh lifecycle scripts and committed baseline snapshot"
```

---

### Task 7: 真实引擎端到端彩排（验收）

**Files:**
- Modify: `server/engine.js`（仅当彩排发现真实 codex/claude 事件类型与翻译表不符时，修正 translate 映射）
- Create: `snapshots/rehearsal/`（彩排最终版留档）

**Interfaces:**
- Consumes: 整个系统。
- Produces: 验证过的完整演示闭环 + 断网兜底用的 rehearsal 快照。

- [ ] **Step 1: 干净启动**

```bash
./clean.sh && ./run.sh
```

预期：浏览器打开控制台，游戏可玩，日志显示"🌱 全新开始"。

- [ ] **Step 2: 真实 codex 施工一轮（runbook 热身 prompt）**

在控制台输入：`接到的东西换成金币emoji，再加一种炸弹，接到炸弹扣2分，分数可以为负数`

观察：服务器终端有 codex 原始 JSON 输出；页面日志全程中文且合理滚动；≤150 秒完成；游戏自动刷新后金币和炸弹生效。
**若页面日志几乎为空但终端有输出**：说明真实事件类型与 `translateCodex` 映射不符——对照终端里的 `"type"` 字段修正 `server/engine.js` 的 switch 分支，重跑本步骤，然后补充对应的测试样例到 `server/test/engine.test.js` 并确认 `node --test server/test/` 通过。

- [ ] **Step 3: 验证存档/回退闭环**

点"存档" → 再输入一轮容易失败的 prompt（如"把整个游戏改成 3D 的"）或直接输入一轮正常 prompt → 点"回退" → 确认游戏恢复到存档版本。

- [ ] **Step 4: 验证备用引擎**

```bash
# Ctrl-C 停止后
VIBE_ENGINE=claude node server/index.js
```

再施工一轮（如：`加一个每接到5个金币就变宽一点的奖励机制`），确认 claude 引擎全程日志中文、施工成功。若日志映射不符，同 Step 2 修正 `translateClaude`。

- [ ] **Step 5: 验证 iframe 错误捕获**

手动往 `game/game.js` 末尾加一行 `throw new Error("演示用炸弹");`，刷新控制台页面，预期日志出现`⚠️ 这一版有 bug：… —— 可以点击"回退"恢复`。点"回退"恢复。

- [ ] **Step 6: 留下 rehearsal 快照**

彩排出一个满意的最终版后：

```bash
cp -R game snapshots/rehearsal
```

- [ ] **Step 7: 运行全部测试 + 最终提交**

```bash
node --test server/test/*.test.js
```

预期：全部 PASS。

```bash
git add -A
git commit -m "chore: e2e rehearsal fixes and rehearsal snapshot"
```

---

## Self-Review 记录

- **Spec 覆盖**：架构与目录（Task 1/2/4/6）、控制台四区与中文日志（Task 5）、引擎适配 codex/claude（Task 3/7）、快照存档/回退/受保护目录（Task 2/4）、run.sh 续跑规则与 clean.sh 清零（Task 6）、iframe 错误捕获（Task 5 代码 + Task 7 Step 5）、超时兜底（Task 4）、rehearsal 断网兜底（Task 7 Step 6，演示时 `VIBE_ENGINE=fake` 即预制模式的引擎侧兜底）、测试策略三层（Task 2/3/4 单测 + Task 7 彩排）。Spec 第 5 节 runbook 是演示日操作指南，不属于代码实现，无需任务。
- **占位符**：无 TBD/TODO；所有代码步骤给出完整文件内容。
- **类型一致性**：`createSnapshotStore`/`buildEngineCommand`/`translateEvent`/`createApp` 的签名与调用方（Task 4/5）逐一核对一致；SSE 事件名 `log`/`reload`/`state` 与 console.js 监听一致；`/api/*` 字段名（`snapshot`/`restored`/`snapshots`/`latestSave`）在服务器、测试、前端三处一致。
