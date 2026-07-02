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
