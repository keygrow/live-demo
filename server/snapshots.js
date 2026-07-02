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
