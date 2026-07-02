(function () {
  const DEFAULT_CONFIG = {
    schoolName: "留馀外国语中学",
    gameTitle: "留馀外国语中学闯关挑战",
    subtitle: "从一个想法开始，把它做成作品",
    victoryMessage: "恭喜完成从想法到作品的挑战！",
    hero: {
      name: "校园英雄",
      emoji: "🦸",
      style: "校园热血"
    },
    theme: {
      name: "blue-tech",
      primaryColor: "#0b2a55",
      accentColor: "#1683ff",
      backgroundName: "AI 创作校园"
    },
    collectible: {
      name: "想法能量",
      emoji: "💡"
    },
    obstacle: {
      name: "拖延怪",
      emoji: "👾"
    },
    goal: {
      name: "作品发布台",
      emoji: "🚀"
    },
    questions: [
      {
        question: "一个好的 prompt，首先要说清楚什么？",
        options: ["目标", "天气", "颜色", "座位"],
        answer: "目标",
        explanation: "说清楚目标，AI 才知道要帮你完成什么。"
      }
    ]
  };

  const GAME_PHYSICS = {
    gravity: 0.88,
    moveSpeed: 5.4,
    jumpPower: 15.5,
    floorY: 400,
    playerWidth: 68,
    playerHeight: 68
  };

  const PLAYER_START_X = 80;
  const gateWidth = 92;
  const goalWidth = 86;

  const config = mergeConfig(DEFAULT_CONFIG, window.GAME_CONFIG || {});
  const questions = normalizeQuestions(config.questions);
  config.questions = questions;

  const elements = {
    body: document.body,
    gameTitle: document.getElementById("gameTitle"),
    subtitle: document.getElementById("subtitle"),
    schoolName: document.getElementById("schoolName"),
    scoreValue: document.getElementById("scoreValue"),
    livesValue: document.getElementById("livesValue"),
    progressValue: document.getElementById("progressValue"),
    stageDescription: document.getElementById("stageDescription"),
    statusMessage: document.getElementById("statusMessage"),
    player: document.getElementById("player"),
    playerEmoji: document.getElementById("playerEmoji"),
    world: document.getElementById("world"),
    viewport: document.getElementById("gameViewport"),
    platform: document.getElementById("platform"),
    restartButton: document.getElementById("restartButton"),
    demoButton: document.getElementById("demoButton"),
    configPreview: {
      school: document.getElementById("previewSchool"),
      hero: document.getElementById("previewHero"),
      theme: document.getElementById("previewTheme"),
      questions: document.getElementById("previewQuestions")
    },
    legend: {
      collectibleIcon: document.getElementById("legendCollectibleIcon"),
      collectibleName: document.getElementById("legendCollectibleName"),
      obstacleIcon: document.getElementById("legendObstacleIcon"),
      obstacleName: document.getElementById("legendObstacleName"),
      goalIcon: document.getElementById("legendGoalIcon"),
      goalName: document.getElementById("legendGoalName")
    },
    touchButtons: Array.from(document.querySelectorAll(".control-button")),
    quizModal: document.getElementById("quizModal"),
    quizQuestion: document.getElementById("quizQuestion"),
    quizOptions: document.getElementById("quizOptions"),
    quizFeedback: document.getElementById("quizFeedback"),
    victoryOverlay: document.getElementById("victoryOverlay"),
    victoryTitle: document.getElementById("victoryTitle"),
    victoryMessage: document.getElementById("victoryMessage"),
    victoryGoalIcon: document.getElementById("victoryGoalIcon"),
    playAgainButton: document.getElementById("playAgainButton")
  };

  const gameState = {
    running: true,
    paused: false,
    won: false,
    demoMode: false,
    autoRestartTimer: null,
    player: {
      x: PLAYER_START_X,
      y: GAME_PHYSICS.floorY - GAME_PHYSICS.playerHeight,
      width: GAME_PHYSICS.playerWidth,
      height: GAME_PHYSICS.playerHeight,
      vx: 0,
      vy: 0,
      onGround: true,
      invincibleUntil: 0
    },
    score: 0,
    lives: 3,
    checkpointX: PLAYER_START_X,
    currentGateIndex: null,
    currentQuestionAttempts: 0,
    cameraX: 0,
    keys: {
      left: false,
      right: false,
      jump: false,
      jumpQueued: false
    },
    lastFrameTime: performance.now(),
    collectibles: [],
    obstacles: [],
    gates: [],
    goal: null
  };

  applyTheme(config.theme);
  applyTextContent(config);
  buildLevel();
  bindEvents();
  render();
  requestAnimationFrame(gameLoop);

  function mergeConfig(defaults, incoming) {
    if (!isPlainObject(defaults)) {
      return incoming === undefined ? defaults : incoming;
    }

    const result = { ...defaults };
    const safeIncoming = isPlainObject(incoming) ? incoming : {};

    Object.keys(safeIncoming).forEach((key) => {
      const currentValue = safeIncoming[key];
      if (isPlainObject(defaults[key])) {
        result[key] = mergeConfig(defaults[key], currentValue);
      } else if (Array.isArray(defaults[key]) && Array.isArray(currentValue)) {
        result[key] = currentValue;
      } else if (currentValue !== undefined && currentValue !== null && currentValue !== "") {
        result[key] = currentValue;
      }
    });

    return result;
  }

  function isPlainObject(value) {
    return Object.prototype.toString.call(value) === "[object Object]";
  }

  function normalizeQuestions(rawQuestions) {
    if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
      return DEFAULT_CONFIG.questions;
    }

    return rawQuestions.map((item, index) => {
      const fallback = DEFAULT_CONFIG.questions[index % DEFAULT_CONFIG.questions.length];
      const options = Array.isArray(item && item.options) && item.options.length >= 2
        ? item.options.filter(Boolean)
        : fallback.options;

      return {
        question: (item && item.question) || fallback.question,
        options,
        answer:
          (item && options.includes(item.answer) && item.answer) ||
          options[0] ||
          fallback.answer,
        explanation: (item && item.explanation) || fallback.explanation
      };
    });
  }

  function applyTheme(theme) {
    const root = document.documentElement;
    const primary = theme.primaryColor || DEFAULT_CONFIG.theme.primaryColor;
    const accent = theme.accentColor || DEFAULT_CONFIG.theme.accentColor;
    root.style.setProperty("--primary", primary);
    root.style.setProperty("--accent", accent);
    root.style.setProperty("--accent-soft", hexToRgba(accent, 0.22));
    root.style.setProperty("--panel", hexToRgba(primary, 0.76));
    root.style.setProperty("--panel-border", hexToRgba(accent, 0.34));
  }

  function hexToRgba(hex, alpha) {
    const safeHex = String(hex || "").replace("#", "");
    const normalized = safeHex.length === 3
      ? safeHex.split("").map((char) => char + char).join("")
      : safeHex.padEnd(6, "0").slice(0, 6);
    const intValue = parseInt(normalized, 16);
    const red = (intValue >> 16) & 255;
    const green = (intValue >> 8) & 255;
    const blue = intValue & 255;
    return "rgba(" + red + ", " + green + ", " + blue + ", " + alpha + ")";
  }

  function applyTextContent(currentConfig) {
    document.title = currentConfig.gameTitle || DEFAULT_CONFIG.gameTitle;
    elements.gameTitle.textContent = currentConfig.gameTitle || DEFAULT_CONFIG.gameTitle;
    elements.subtitle.textContent = currentConfig.subtitle || DEFAULT_CONFIG.subtitle;
    elements.schoolName.textContent = currentConfig.schoolName || DEFAULT_CONFIG.schoolName;
    elements.stageDescription.textContent =
      "收集" +
      currentConfig.collectible.name +
      "，避开" +
      currentConfig.obstacle.name +
      "，突破知识关卡，冲向" +
      currentConfig.goal.name +
      "。";
    elements.playerEmoji.textContent = currentConfig.hero.emoji || DEFAULT_CONFIG.hero.emoji;
    elements.player.title =
      (currentConfig.hero.name || DEFAULT_CONFIG.hero.name) +
      " · " +
      (currentConfig.hero.style || DEFAULT_CONFIG.hero.style);
    elements.victoryTitle.textContent = currentConfig.gameTitle || DEFAULT_CONFIG.gameTitle;
    elements.victoryMessage.textContent =
      currentConfig.victoryMessage || DEFAULT_CONFIG.victoryMessage;
    elements.victoryGoalIcon.textContent = currentConfig.goal.emoji || DEFAULT_CONFIG.goal.emoji;

    elements.configPreview.school.textContent = currentConfig.schoolName;
    elements.configPreview.hero.textContent =
      (currentConfig.hero.emoji || DEFAULT_CONFIG.hero.emoji) +
      " " +
      (currentConfig.hero.name || DEFAULT_CONFIG.hero.name) +
      " / " +
      (currentConfig.hero.style || DEFAULT_CONFIG.hero.style);
    elements.configPreview.theme.textContent =
      (currentConfig.theme.name || DEFAULT_CONFIG.theme.name) +
      " · " +
      (currentConfig.theme.backgroundName || DEFAULT_CONFIG.theme.backgroundName);
    elements.configPreview.questions.textContent = String(currentConfig.questions.length);

    elements.legend.collectibleIcon.textContent = currentConfig.collectible.emoji;
    elements.legend.collectibleName.textContent = currentConfig.collectible.name;
    elements.legend.obstacleIcon.textContent = currentConfig.obstacle.emoji;
    elements.legend.obstacleName.textContent = currentConfig.obstacle.name;
    elements.legend.goalIcon.textContent = currentConfig.goal.emoji;
    elements.legend.goalName.textContent = currentConfig.goal.name;
  }

  function buildLevel() {
    cleanupDynamicObjects();

    const questionCount = config.questions.length;
    const worldWidth = 2500 + questionCount * 600;
    elements.world.style.width = worldWidth + "px";
    elements.platform.style.width = worldWidth + "px";

    gameState.collectibles = createCollectibles(worldWidth);
    gameState.obstacles = createObstacles(questionCount);
    gameState.gates = createGates(questionCount);
    gameState.goal = createGoal(worldWidth - 170);

    gameState.collectibles.forEach((item) => {
      item.element = createWorldObject("div", "collectible", config.collectible.emoji, {
        left: item.x + "px",
        top: item.y + "px"
      });
      item.element.title = config.collectible.name;
    });

    gameState.obstacles.forEach((item) => {
      item.element = createWorldObject("div", "obstacle", config.obstacle.emoji, {
        left: item.x + "px",
        top: item.y + "px"
      });
      item.element.title = config.obstacle.name;
    });

    gameState.gates.forEach((gate, index) => {
      gate.element = createWorldObject("div", "gate", "<span>🧠</span>", {
        left: gate.x + "px",
        top: gate.y + "px"
      });
      gate.element.dataset.label = "知识门 " + (index + 1);
      gate.element.title = "知识门 " + (index + 1);
    });

    gameState.goal.element = createWorldObject("div", "goal", config.goal.emoji, {
      left: gameState.goal.x + "px",
      top: gameState.goal.y + "px"
    });
    gameState.goal.element.dataset.label = config.goal.name;

    resetRun();
  }

  function cleanupDynamicObjects() {
    Array.from(elements.world.querySelectorAll(".collectible, .obstacle, .goal, .gate, .effect-text"))
      .forEach((node) => node.remove());
  }

  function createCollectibles(worldWidth) {
    const basePositions = [
      { x: 260, y: 286 },
      { x: 410, y: 240 },
      { x: 620, y: 286 },
      { x: 1050, y: 248 },
      { x: 1220, y: 286 },
      { x: 1560, y: 252 },
      { x: 1790, y: 286 },
      { x: 2140, y: 244 },
      { x: 2470, y: 286 }
    ];

    const generated = [];
    const extraCount = Math.max(0, Math.floor((worldWidth - 2600) / 320));

    basePositions.forEach((position, index) => {
      generated.push({
        id: "c-" + index,
        x: position.x,
        y: position.y,
        width: 44,
        height: 44,
        collected: false,
        element: null
      });
    });

    for (let i = 0; i < extraCount; i += 1) {
      const x = 2700 + i * 300;
      generated.push({
        id: "c-extra-" + i,
        x,
        y: i % 2 === 0 ? 246 : 286,
        width: 44,
        height: 44,
        collected: false,
        element: null
      });
    }

    return generated;
  }

  function createObstacles(questionCount) {
    const positions = [
      { x: 760, y: 300 },
      { x: 1410, y: 300 },
      { x: 2010, y: 300 }
    ];
    const extra = [];

    for (let i = 0; i < questionCount; i += 1) {
      extra.push({
        x: 920 + i * 600,
        y: 300
      });
    }

    return positions.concat(extra).map((position, index) => ({
      id: "o-" + index,
      x: position.x,
      y: position.y,
      width: 70,
      height: 70,
      element: null
    }));
  }

  function createGates(questionCount) {
    return config.questions.map((question, index) => ({
      id: "g-" + index,
      question,
      x: 1120 + index * 600,
      y: 238,
      width: gateWidth,
      height: 160,
      open: false,
      element: null
    }));
  }

  function createGoal(x) {
    return {
      x,
      y: 206,
      width: goalWidth,
      height: 116,
      element: null
    };
  }

  function createWorldObject(tagName, className, innerHTML, styleMap) {
    const element = document.createElement(tagName);
    element.className = className;
    element.innerHTML = innerHTML;
    Object.keys(styleMap).forEach((key) => {
      element.style[key] = styleMap[key];
    });
    elements.world.appendChild(element);
    return element;
  }

  function resetRun() {
    window.clearTimeout(gameState.autoRestartTimer);
    gameState.running = true;
    gameState.paused = false;
    gameState.won = false;
    gameState.score = 0;
    gameState.lives = 3;
    gameState.currentGateIndex = null;
    gameState.currentQuestionAttempts = 0;
    gameState.cameraX = 0;
    gameState.checkpointX = PLAYER_START_X;
    gameState.lastFrameTime = performance.now();

    gameState.player.x = PLAYER_START_X;
    gameState.player.y = GAME_PHYSICS.floorY - GAME_PHYSICS.playerHeight;
    gameState.player.vx = 0;
    gameState.player.vy = 0;
    gameState.player.onGround = true;
    gameState.player.invincibleUntil = 0;

    clearControls();

    gameState.collectibles.forEach((item) => {
      item.collected = false;
      if (item.element) {
        item.element.classList.remove("collected");
      }
    });

    gameState.gates.forEach((gate) => {
      gate.open = false;
      if (gate.element) {
        gate.element.classList.remove("open");
      }
    });

    elements.quizModal.classList.add("hidden");
    elements.victoryOverlay.classList.add("hidden");
    setStatus(
      config.hero.name +
        "已就位。收集" +
        config.collectible.name +
        "，避开" +
        config.obstacle.name +
        "，冲向" +
        config.goal.name +
        "。"
    );
    updateHud();
    render();
  }

  function bindEvents() {
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    elements.restartButton.addEventListener("click", () => {
      gameState.demoMode = false;
      updateDemoButton();
      resetRun();
    });
    elements.demoButton.addEventListener("click", toggleDemoMode);
    elements.playAgainButton.addEventListener("click", () => {
      elements.victoryOverlay.classList.add("hidden");
      resetRun();
    });

    elements.touchButtons.forEach((button) => {
      const control = button.dataset.control;
      const activate = (event) => {
        event.preventDefault();
        setControlState(control, true);
      };
      const deactivate = (event) => {
        event.preventDefault();
        setControlState(control, false);
      };

      button.addEventListener("pointerdown", activate);
      button.addEventListener("pointerup", deactivate);
      button.addEventListener("pointerleave", deactivate);
      button.addEventListener("pointercancel", deactivate);
    });
  }

  function handleKeyDown(event) {
    if (event.repeat) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a") {
      setControlState("left", true);
    }
    if (key === "arrowright" || key === "d") {
      setControlState("right", true);
    }
    if (key === " " || key === "spacebar") {
      event.preventDefault();
      setControlState("jump", true);
    }
  }

  function handleKeyUp(event) {
    const key = event.key.toLowerCase();
    if (key === "arrowleft" || key === "a") {
      setControlState("left", false);
    }
    if (key === "arrowright" || key === "d") {
      setControlState("right", false);
    }
    if (key === " " || key === "spacebar") {
      setControlState("jump", false);
    }
  }

  function setControlState(control, isActive) {
    if (control === "left") {
      gameState.keys.left = isActive;
      if (isActive) {
        gameState.demoMode = false;
        updateDemoButton();
      }
    }

    if (control === "right") {
      gameState.keys.right = isActive;
      if (isActive) {
        gameState.demoMode = false;
        updateDemoButton();
      }
    }

    if (control === "jump") {
      if (isActive) {
        gameState.keys.jumpQueued = true;
        gameState.demoMode = false;
        updateDemoButton();
      }
      gameState.keys.jump = isActive;
    }
  }

  function toggleDemoMode() {
    gameState.demoMode = !gameState.demoMode;
    if (gameState.demoMode) {
      setStatus("演示模式开启：角色会自动前进并展示答题流程。");
    } else {
      clearControls();
      setStatus("演示模式关闭，已切回手动操作。");
    }
    updateDemoButton();
  }

  function updateDemoButton() {
    elements.demoButton.textContent = gameState.demoMode ? "关闭演示" : "演示模式";
    elements.player.classList.toggle("is-demo", gameState.demoMode);
  }

  function clearControls() {
    gameState.keys.left = false;
    gameState.keys.right = false;
    gameState.keys.jump = false;
    gameState.keys.jumpQueued = false;
  }

  function gameLoop(timestamp) {
    const rawDelta = timestamp - gameState.lastFrameTime;
    gameState.lastFrameTime = timestamp;
    const delta = Math.min(rawDelta / 16.6667, 1.35);

    if (!gameState.paused && gameState.running) {
      update(delta, timestamp);
    }

    render();
    requestAnimationFrame(gameLoop);
  }

  function update(delta, timestamp) {
    updateControlsForDemo(timestamp);
    updatePlayerPhysics(delta);
    collectItems();
    resolveObstacleHits(timestamp);
    checkGateTriggers();
    checkGoalReached();
    updateHud();
  }

  function updateControlsForDemo(timestamp) {
    if (!gameState.demoMode || gameState.paused || gameState.won) {
      return;
    }

    const player = gameState.player;
    const nextGate = gameState.gates.find((gate) => !gate.open);
    const nextObstacle = gameState.obstacles.find((item) => item.x + item.width > player.x);
    const nearObstacle =
      nextObstacle &&
      nextObstacle.x - player.x < 110 &&
      nextObstacle.x - player.x > 10 &&
      player.onGround;
    const nearGate =
      nextGate &&
      !nextGate.open &&
      nextGate.x - player.x < 140 &&
      nextGate.x - player.x > 10 &&
      player.onGround;

    gameState.keys.left = false;
    gameState.keys.right = true;

    if ((nearObstacle || nearGate) && timestamp % 18 < 9) {
      gameState.keys.jumpQueued = true;
    }
  }

  function updatePlayerPhysics(delta) {
    const player = gameState.player;
    const movingLeft = gameState.keys.left && !gameState.keys.right;
    const movingRight = gameState.keys.right && !gameState.keys.left;

    if (movingLeft) {
      player.vx = -GAME_PHYSICS.moveSpeed;
    } else if (movingRight) {
      player.vx = GAME_PHYSICS.moveSpeed;
    } else if (gameState.demoMode) {
      player.vx = GAME_PHYSICS.moveSpeed * 0.9;
    } else {
      player.vx = 0;
    }

    if (gameState.keys.jumpQueued && player.onGround) {
      player.vy = -GAME_PHYSICS.jumpPower;
      player.onGround = false;
      gameState.keys.jumpQueued = false;
    }

    player.vy += GAME_PHYSICS.gravity * delta;
    player.x += player.vx * delta;
    player.y += player.vy * delta;

    player.x = clamp(player.x, 0, getWorldWidth() - player.width);

    const floorTop = GAME_PHYSICS.floorY - player.height;
    if (player.y >= floorTop) {
      player.y = floorTop;
      player.vy = 0;
      player.onGround = true;
    }
  }

  function collectItems() {
    gameState.collectibles.forEach((item) => {
      if (item.collected) {
        return;
      }

      if (intersects(gameState.player, item)) {
        item.collected = true;
        item.element.classList.add("collected");
        gameState.score += 10;
        spawnEffect(item.x, item.y, "+10");
        setStatus("收集到" + config.collectible.name + "，灵感继续累积。");
      }
    });
  }

  function resolveObstacleHits(timestamp) {
    if (timestamp < gameState.player.invincibleUntil) {
      return;
    }

    const hitObstacle = gameState.obstacles.find((item) => intersects(gameState.player, item));
    if (!hitObstacle) {
      return;
    }

    gameState.player.invincibleUntil = timestamp + 1200;
    gameState.player.x = Math.max(gameState.checkpointX - 30, PLAYER_START_X);
    gameState.player.vx = 0;
    gameState.player.vy = -6;
    gameState.lives -= 1;
    elements.player.classList.add("is-hit");
    window.setTimeout(() => elements.player.classList.remove("is-hit"), 1000);
    spawnEffect(hitObstacle.x, hitObstacle.y - 12, "-1 生命");

    if (gameState.lives <= 0) {
      resetRun();
      setStatus("被" + config.obstacle.name + "拖住了，已回到起点重新蓄力。");
    } else {
      setStatus("小心 " + config.obstacle.name + "，生命值减少 1。");
    }
  }

  function checkGateTriggers() {
    const player = gameState.player;
    const gate = gameState.gates.find((item) => !item.open && intersects(player, expandHitbox(item, 8)));
    if (!gate || gameState.paused) {
      return;
    }

    player.x = gate.x - player.width - 4;
    player.vx = 0;
    openQuiz(gate);
  }

  function expandHitbox(item, extra) {
    return {
      x: item.x - extra,
      y: item.y,
      width: item.width + extra * 2,
      height: item.height
    };
  }

  function openQuiz(gate) {
    const gateIndex = gameState.gates.indexOf(gate);
    gameState.currentGateIndex = gateIndex;
    gameState.currentQuestionAttempts = 0;
    gameState.paused = true;
    elements.quizModal.classList.remove("hidden");
    elements.quizQuestion.textContent = gate.question.question;
    elements.quizOptions.innerHTML = "";
    elements.quizFeedback.textContent =
      "答对后即可打开知识门，继续前往 " + config.goal.name + "。";

    gate.question.options.forEach((option) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "option-button";
      button.textContent = option;
      button.addEventListener("click", () => answerQuestion(option, button));
      elements.quizOptions.appendChild(button);
    });

    setStatus("知识关卡出现，回答问题打开大门。");

    if (gameState.demoMode) {
      window.setTimeout(() => {
        if (gameState.paused && gameState.currentGateIndex === gateIndex) {
          answerQuestion(gate.question.answer);
        }
      }, 1100);
    }
  }

  function answerQuestion(option, clickedButton) {
    const gate = gameState.gates[gameState.currentGateIndex];
    if (!gate) {
      return;
    }

    const buttons = Array.from(elements.quizOptions.querySelectorAll(".option-button"));
    const isCorrect = option === gate.question.answer;

    if (isCorrect) {
      buttons.forEach((button) => {
        if (button.textContent === option) {
          button.classList.add("correct");
        }
      });
      gate.open = true;
      gate.element.classList.add("open");
      gameState.currentGateIndex = null;
      gameState.score += 20;
      gameState.checkpointX = gate.x + gate.width + 20;
      elements.quizFeedback.textContent = gate.question.explanation;
      setStatus("回答正确，知识门已打开。继续冲向下一关。");

      window.setTimeout(() => {
        elements.quizModal.classList.add("hidden");
        elements.quizOptions.innerHTML = "";
        gameState.paused = false;
      }, gameState.demoMode ? 700 : 900);
      return;
    }

    gameState.currentQuestionAttempts += 1;
    buttons.forEach((button) => button.classList.remove("wrong"));
    if (clickedButton) {
      clickedButton.classList.add("wrong");
    }
    elements.quizFeedback.textContent =
      "还差一点。" +
      gate.question.explanation +
      " 请再试一次。";
    setStatus("答案不对，看看提示再试一次。");
  }

  function checkGoalReached() {
    if (gameState.won) {
      return;
    }

    const allGatesOpen = gameState.gates.every((gate) => gate.open);
    if (!allGatesOpen) {
      return;
    }

    if (intersects(gameState.player, gameState.goal)) {
      gameState.won = true;
      gameState.running = false;
      elements.victoryOverlay.classList.remove("hidden");
      elements.victoryMessage.textContent =
        config.victoryMessage || DEFAULT_CONFIG.victoryMessage;
      setStatus("恭喜通关，已经抵达 " + config.goal.name + "。");

      if (gameState.demoMode) {
        window.clearTimeout(gameState.autoRestartTimer);
        gameState.autoRestartTimer = window.setTimeout(() => {
          elements.victoryOverlay.classList.add("hidden");
          resetRun();
        }, 2600);
      }
    }
  }

  function updateHud() {
    const openedGateCount = gameState.gates.filter((gate) => gate.open).length;
    const totalProgressUnits = gameState.collectibles.length + gameState.gates.length + 1;
    const completedUnits =
      gameState.collectibles.filter((item) => item.collected).length +
      openedGateCount +
      (gameState.won ? 1 : 0);
    const progress = Math.round((completedUnits / totalProgressUnits) * 100);

    elements.scoreValue.textContent = String(gameState.score);
    elements.livesValue.textContent = String(gameState.lives);
    elements.progressValue.textContent = progress + "%";
  }

  function render() {
    const player = gameState.player;
    const viewportWidth = elements.viewport.clientWidth;
    const worldWidth = getWorldWidth();
    const desiredCamera = player.x - viewportWidth * 0.38;
    gameState.cameraX = clamp(desiredCamera, 0, Math.max(worldWidth - viewportWidth, 0));

    elements.player.style.left = player.x + "px";
    elements.player.style.top = player.y + "px";
    elements.world.style.transform = "translate3d(" + -gameState.cameraX + "px, 0, 0)";
  }

  function getWorldWidth() {
    return elements.world.getBoundingClientRect().width || 3000;
  }

  function setStatus(message) {
    elements.statusMessage.textContent = message;
  }

  function spawnEffect(x, y, text) {
    const effect = document.createElement("div");
    effect.className = "effect-text";
    effect.textContent = text;
    effect.style.left = x + "px";
    effect.style.top = y + "px";
    elements.world.appendChild(effect);
    window.setTimeout(() => effect.remove(), 900);
  }

  function intersects(a, b) {
    return (
      a.x < b.x + b.width &&
      a.x + a.width > b.x &&
      a.y < b.y + b.height &&
      a.y + a.height > b.y
    );
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }
})();
