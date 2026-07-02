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
    case "exec_command_begin": {
      const cmdText = Array.isArray(msg.command) ? msg.command.join(" ") : String(msg.command ?? "");
      return `🔧 执行命令：${truncate(cmdText)}`;
    }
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
  try {
    if (engine === "codex" || engine === "fake") return translateCodex(obj);
    if (engine === "claude") return translateClaude(obj);
  } catch {
    return null;
  }
  return null;
}

module.exports = { buildEngineCommand, translateEvent };
