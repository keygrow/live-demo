# 启构实验室 · Vibe-Coding 现场演示系统

一个用于中学宣讲的现场演示工具：从一个"能玩但简陋"的小游戏出发，学生现场提想法，
演讲者在网页里输入中文 prompt，AI **真实地当场修改代码**，游戏自动刷新见效——
多轮迭代后共创出一个完整作品，全程不切窗口、不碰终端。

## 快速开始

```bash
./clean.sh   # 每场演示前执行：清空全部历史快照，游戏恢复为初始骨架
./run.sh     # 启动服务器并自动打开浏览器（http://localhost:5173）
```

要求：macOS + Node.js ≥ 20，已安装并登录 [codex CLI](https://github.com/openai/codex)（主引擎）
或 [Claude Code](https://claude.com/claude-code)（备用引擎）。**零 npm 依赖**，无需 install。

`run.sh` 永不破坏状态——重启后从上次的游戏和存档继续；想从头开始必须显式执行 `clean.sh`。

## 页面怎么用

页面左侧是游戏（iframe 运行），右侧是控制台，从上到下四个区：

| 区域 | 用法 |
|---|---|
| Prompt 输入框 | 输入中文需求，回车或点"🚀 开工"；施工中输入自动锁定 |
| 施工日志 | 实时滚动显示 AI 在干什么（已翻译成中文），日志在框内滚动 |
| 💾 存档 / ⏪ 回退 | 存档=记录当前版本；回退=恢复到最近一次存档（带二次确认） |
| 版本时间线 | v0（初始版）和每个存档都可"查看"（新标签页试玩）或"恢复"到该版本 |

AI 改崩游戏时控制台会提示"⚠️ 这一版有 bug"——顺势点回退，把事故变成讲版本管理的教学点。

## 切换引擎

默认用 codex。备用引擎一条命令切换：

```bash
VIBE_ENGINE=claude node server/index.js   # 备用：Claude Code
VIBE_ENGINE=fake node server/index.js     # 假引擎：断网彩排/测试用
```

实测单轮耗时：codex 约 100 秒，claude 约 140 秒（超时上限 240 秒自动终止并提示回退）。

## 目录结构

```
├── run.sh / clean.sh    启动 / 清零（唯一的重置入口）
├── server/              Node 服务器（防弹区，AI 不允许修改）
│                        静态托管 + API + SSE 推送 + 调引擎 + 快照管理
├── console/             控制台前端（防弹区）
├── game/                游戏本体 —— AI 唯一的施工区
│   └── AGENTS.md        给 AI 的施工规则（只改本目录、不引外部依赖等）
└── snapshots/           版本快照（整目录复制，不依赖 git）
    ├── baseline/        初始骨架母本（clean.sh 的恢复来源，勿删）
    ├── rehearsal/       彩排留档（断网兜底）
    └── auto-* / save-*  自动快照 / 手动存档（git 已忽略）
```

版本管理原理：每个快照就是 `game/` 目录的一份完整拷贝，恢复就是复制回去——
零依赖、绝不会出 git 状态问题，且每个历史版本都能直接打开并排试玩。

## 现场演示节奏（10-15 分钟）

1. **开场（1 分钟）**：展示简陋起点。"它接下来长什么样，由你们决定。"
2. **热身轮（2-3 分钟）**：用一条彩排过的 prompt 演示完整循环，点一次存档讲版本概念。
3. **学生点子 ×2-3 轮（6-8 分钟）**：把学生原话整理成具体 prompt；施工空档讲 prompt 技巧。
4. **收尾（2-3 分钟）**：学生上台玩最终版；时间线打开 v0 并排对比——"想法 → 作品，这就是 vibe-coding。"

完整 runbook、风险预案和演前检查清单见
[docs/superpowers/specs/2026-07-02-vibe-coding-live-demo-design.md](docs/superpowers/specs/2026-07-02-vibe-coding-live-demo-design.md)。

## 开发

```bash
node --test server/test/*.test.js   # 运行全部测试（31 个）
```

服务器代码零依赖、纯 Node 内置模块。引擎适配层在 `server/engine.js`，
若 CLI 升级后事件格式变化，参照其中的翻译表补充分支并加测试样例即可。

## 常见问题

- **提交 prompt 后一直转圈到超时** → 看服务器终端的原始引擎输出；多半是引擎 CLI 未登录或网络不通。
- **想撤销刚才那轮但没存档** → 每轮 prompt 前都有自动快照（auto-N），但按钮只回退到手动存档；养成"满意就存档"的习惯。
- **页面越来越长** → 已修复（面板高度锁定、日志内部滚动）；如仍出现请强制刷新（Cmd+Shift+R）。
- **网络彻底挂掉** → `VIBE_ENGINE=fake` 切假引擎 + `snapshots/rehearsal/` 预制版本照常演完。
