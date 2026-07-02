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
    const saveCount = data.snapshots.filter((v) => v.kind === "save").length;
    addLog(
      saveCount > 0 || data.snapshots.length > 0
        ? `📂 继续上次 · 已有 ${saveCount} 个存档`
        : "🌱 全新开始 · 输入第一个想法吧"
    );
  }
})();
