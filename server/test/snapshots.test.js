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
