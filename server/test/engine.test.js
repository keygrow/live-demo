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

test("exec_command_begin 的 command 非数组也不抛错", () => {
  const t = (msg) => translateEvent("codex", JSON.stringify({ msg }));
  assert.equal(t({ type: "exec_command_begin", command: "ls -la" }), "🔧 执行命令：ls -la");
  assert.equal(t({ type: "exec_command_begin" }), "🔧 执行命令：");
  assert.doesNotThrow(() => t({ type: "exec_command_begin", command: 42 }));
});
