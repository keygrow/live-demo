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

test("并发 POST /api/prompt 只有一个成功，另一个 409", async (t) => {
  const { base } = setup(t);
  const [r1, r2] = await Promise.all([
    postJSON(`${base}/api/prompt`, { prompt: "并发一" }),
    postJSON(`${base}/api/prompt`, { prompt: "并发二" }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  await waitIdle(base);
});

test("SSE 客户端断开后服务器仍正常广播", async (t) => {
  const { base } = setup(t);
  const es = await fetch(`${base}/api/events`);
  const reader = es.body.getReader();
  await reader.read(); // 收到初始 state 事件
  await reader.cancel(); // 断开
  const res = await postJSON(`${base}/api/save`, {}); // 触发广播
  assert.equal(res.status, 200);
  const s = await (await fetch(`${base}/api/state`)).json();
  assert.equal(s.latestSave, "save-1");
});
