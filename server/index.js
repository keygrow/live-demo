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
    for (const res of [...sseClients]) {
      if (res.destroyed || res.writableEnded) {
        sseClients.delete(res);
        continue;
      }
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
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
    if (busy) return sendJSON(res, 409, { error: "上一轮施工还没结束，请稍候" });
    busy = true; // 立刻占位，防止并发请求穿过检查
    let prompt = "";
    try {
      prompt = String(JSON.parse(await readBody(req)).prompt || "").trim();
    } catch {
      busy = false;
      return sendJSON(res, 400, { error: "请求体不是合法 JSON" });
    }
    if (!prompt) {
      busy = false;
      return sendJSON(res, 400, { error: "prompt 不能为空" });
    }
    const startedAt = Date.now();
    const snap = store.create("auto");
    broadcast("state", currentState());
    broadcast("log", { text: `🤖 收到需求："${prompt}"` });
    broadcast("log", { text: `📸 已自动备份当前版本（${snap.name}），随时可以撤销这一轮` });

    const { cmd, args, cwd } = buildEngineCommand(config.ENGINE, prompt, config.GAME_DIR);
    // stdio: ['ignore', ...] — 不给子进程留一个悬空的 stdin 管道。
    // codex exec 在 stdin 是打开但从不关闭/写入的管道时会打印
    // "Reading additional input from stdin..." 并挂起等待 EOF，
    // 导致每一轮施工都跑满整个超时时间才被强制杀死（Task 7 彩排实测）。
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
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
      res.on("error", () => sseClients.delete(res));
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
    const all = store.list();
    const saves = all.filter((s) => s.kind === "save").length;
    console.log(`启构实验室服务器已启动：http://localhost:${baseConfig.PORT}（引擎：${baseConfig.ENGINE}）`);
    console.log(
      all.length > 0
        ? `检测到 ${saves} 个存档（共 ${all.length} 个快照），从上次状态继续；如需全新开始请先运行 ./clean.sh`
        : "全新开始"
    );
  });
}
