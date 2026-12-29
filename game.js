(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas ? canvas.getContext("2d", { alpha: false }) : null;

  if (!canvas || !ctx) {
    console.error("Storm Chaser: Failed to initialize 2D canvas context.");
    return;
  }

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlaySubtitle = document.getElementById("overlaySubtitle");
  const overlayHint = document.getElementById("overlayHint");
  const levelGrid = document.getElementById("levelGrid");

  const startBtn = document.getElementById("startBtn");
  const resumeBtn = document.getElementById("resumeBtn");
  const nextLevelBtn = document.getElementById("nextLevelBtn");
  const restartBtn = document.getElementById("restartBtn");
  const levelSelectBtn = document.getElementById("levelSelectBtn");
  const mainMenuBtn = document.getElementById("mainMenuBtn");
  const hudSoundBtn = document.getElementById("hudSoundBtn");
  const hudPauseBtn = document.getElementById("hudPauseBtn");
  const levelButtons = Array.from(document.querySelectorAll("[data-level]"));

  const hud = document.getElementById("hud");
  const hudLevel = document.getElementById("hudLevel");
  const hudScore = document.getElementById("hudScore");
  const hudShelter = document.getElementById("hudShelter");
  const hudObjective = document.getElementById("hudObjective");
  const hudTime = document.getElementById("hudTime");
  const controlsHint = document.getElementById("controlsHint");
  const checkpointBanner = document.getElementById("checkpointBanner");
  const touchControls = document.getElementById("touchControls");
  const touchButtons = Array.from(document.querySelectorAll("[data-dir]"));

  const TOTAL_LEVELS = 3;

  const STATES = Object.freeze({
    TITLE: "TITLE",
    LEVEL_SELECT: "LEVEL_SELECT",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    LEVEL_COMPLETE: "LEVEL_COMPLETE",
    GAME_OVER: "GAME_OVER",
    VICTORY: "VICTORY",
  });

  // Strict state transition table to prevent invalid state transitions
  const ALLOWED_TRANSITIONS = Object.freeze({
    [STATES.TITLE]: [STATES.LEVEL_SELECT, STATES.PLAYING],
    [STATES.LEVEL_SELECT]: [STATES.TITLE, STATES.PLAYING],
    [STATES.PLAYING]: [STATES.PAUSED, STATES.LEVEL_COMPLETE, STATES.GAME_OVER, STATES.VICTORY],
    [STATES.PAUSED]: [STATES.PLAYING, STATES.LEVEL_SELECT, STATES.TITLE],
    [STATES.LEVEL_COMPLETE]: [STATES.PLAYING, STATES.LEVEL_SELECT, STATES.TITLE, STATES.VICTORY],
    [STATES.GAME_OVER]: [STATES.PLAYING, STATES.LEVEL_SELECT, STATES.TITLE],
    [STATES.VICTORY]: [STATES.PLAYING, STATES.LEVEL_SELECT, STATES.TITLE],
  });

  const {
    createPlayerModel,
    syncPlayerBounds,
    createShelterModel,
    isPointNearEntrance,
    createStormCellModel,
    updateStormCell,
  } = window.StormModels;

  const {
    checkStormHazardCollisions,
    checkSafeZoneMembership,
    resolveObstacleCollisions,
  } = window.StormCollision;

  const state = {
    mode: STATES.TITLE,
    currentLevel: 1,
    routeStep: 0, // 0 = reach first shelter (SHELTER A), 1 = reach final shelter (SHELTER B)
    score: 0,
    levelShelterScore: 0,
    levelTimeBonus: 0,
    levelCleanBonus: 0,
    levelBonusAwarded: false,
    obstacleBumps: 0,
    failReason: "",
    currentShelterName: "OUTSIDE",
    activatedShelters: new Set(),
    checkpointTimer: 0,
    elapsed: 0,
    lastFrame: 0,
    rafId: null,
    width: 0,
    height: 0,
    dpr: 1,
    lightningAlpha: 0,
    nextLightningIn: 4,
    lightningBolt: null,
    keys: new Set(),
    touchDirs: new Set(),
    player: createPlayerModel({ radius: 14, speed: 255, accel: 14 }),
    rain: [],
    clouds: [],
    shelters: [],
    obstacles: [],
    hazards: [],
    fogBands: [],
  };

  function buildScene() {
    const { width, height } = state;
    const horizonY = height * 0.28;
    const playTop = horizonY + 18;
    const playBottom = height - 24;
    const playH = Math.max(120, playBottom - playTop);

    // Layered storm clouds across the sky
    state.clouds = Array.from({ length: 12 }, (_, i) => ({
      x: (i / 12) * width + Math.random() * 90,
      y: 26 + (i % 3) * (horizonY * 0.26) + Math.random() * 18,
      rx: 90 + Math.random() * 120,
      ry: 28 + Math.random() * 24,
      speed: 10 + Math.random() * 18,
      alpha: 0.28 + Math.random() * 0.26,
    }));

    // Low drifting fog bands over the terrain
    state.fogBands = Array.from({ length: 5 }, (_, i) => ({
      x: Math.random() * width,
      y: playTop + (i / 4) * playH,
      w: 220 + Math.random() * 260,
      h: 26 + Math.random() * 22,
      speed: 16 + Math.random() * 20,
      alpha: 0.06 + Math.random() * 0.07,
    }));

    if (state.currentLevel === 2) {
      // Level 2: Two simultaneous shelter targets — visit BOTH in EITHER ORDER
      state.shelters = [
        createShelterModel({
          id: "shelter-north",
          label: "SHELTER NORTH (ANY ORDER)",
          x: width * 0.68,
          y: playTop + playH * 0.24,
          w: 90,
          h: 54,
          safeRadius: 68,
          state: "open",
        }),
        createShelterModel({
          id: "shelter-south",
          label: "SHELTER SOUTH (ANY ORDER)",
          x: width * 0.68,
          y: playTop + playH * 0.76,
          w: 90,
          h: 54,
          safeRadius: 68,
          state: "open",
        }),
      ];
    } else {
      // Level 1 (and Level 3 default): Two-step sequential route
      state.shelters = [
        createShelterModel({
          id: "shelter-a",
          label: "SHELTER A (1/2)",
          x: width * 0.46,
          y: playTop + playH * 0.50,
          w: 88,
          h: 54,
          safeRadius: 70,
          state: "open",
        }),
        createShelterModel({
          id: "shelter-b",
          label: "SHELTER B (FINAL)",
          x: width * 0.84,
          y: playTop + playH * 0.50,
          w: 94,
          h: 58,
          safeRadius: 74,
          state: state.routeStep >= 1 ? "open" : "locked",
        }),
      ];
    }

    if (state.currentLevel === 2) {
      // Level 2: Tighter, fair navigation framing North, Center, and South lanes
      state.obstacles = [
        { type: "rock", x: width * 0.24, y: playTop + playH * 0.34, r: 22 },
        { type: "rock", x: width * 0.24, y: playTop + playH * 0.68, r: 22 },
        { type: "debris", x: width * 0.44, y: playTop + playH * 0.32, w: 68, h: 14, angle: 0.08 },
        { type: "debris", x: width * 0.44, y: playTop + playH * 0.68, w: 68, h: 14, angle: -0.08 },
        { type: "rock", x: width * 0.60, y: playTop + playH * 0.50, r: 20 },
      ];
    } else {
      // Guiding static obstacles that frame two clear lanes without blocking every route
      state.obstacles = [
        // Leg 1: Start -> SHELTER A (open upper & lower corridors)
        { type: "rock", x: width * 0.24, y: playTop + playH * 0.30, r: 20 },
        { type: "debris", x: width * 0.30, y: playTop + playH * 0.74, w: 62, h: 14, angle: 0.12 },
        // Leg 2: SHELTER A -> SHELTER B (frames timing window around vertical drift)
        { type: "debris", x: width * 0.61, y: playTop + playH * 0.24, w: 62, h: 14, angle: -0.14 },
        { type: "rock", x: width * 0.64, y: playTop + playH * 0.76, r: 20 },
        { type: "rock", x: width * 0.74, y: playTop + playH * 0.30, r: 16 },
      ];
    }

    // Reusable moving storm cell hazards (tuned for fair, learnable Level 1 patterns)
    const speedScale = 1 + (state.currentLevel - 1) * 0.25;
    state.hazards = [
      createStormCellModel({
        id: "cell-horiz-patrol",
        type: "vortex",
        x: width * 0.44,
        y: playTop + playH * 0.24,
        radius: 34,
        vx: 62 * speedScale,
        vy: 0,
        patternKind: "horizontal-patrol",
        movementBounds: {
          minX: width * 0.30,
          maxX: width * 0.66,
          minY: playTop,
          maxY: playBottom,
        },
        speed: 1.2 * speedScale,
        phase: 0,
      }),
      createStormCellModel({
        id: "cell-vert-drift",
        type: "vortex",
        x: width * 0.67,
        y: playTop + playH * 0.46,
        radius: 34,
        vx: 0,
        vy: 52 * speedScale,
        patternKind: "vertical-drift",
        movementBounds: {
          minX: 10,
          maxX: width - 10,
          minY: playTop + 16,
          maxY: playBottom - 16,
        },
        speed: 1.15 * speedScale,
        phase: 1.2,
      }),
      createStormCellModel({
        id: "cell-waypoint-1",
        type: "vortex",
        x: width * 0.36,
        y: playTop + playH * 0.66,
        radius: 34,
        patternKind: "waypoint",
        moveSpeed: 58 * speedScale,
        waypoints: [
          { x: width * 0.33, y: playTop + playH * 0.56 },
          { x: width * 0.52, y: playTop + playH * 0.56 },
          { x: width * 0.52, y: playTop + playH * 0.78 },
          { x: width * 0.33, y: playTop + playH * 0.78 },
        ],
        speed: 1.0 * speedScale,
        phase: 2.1,
      }),
      // Level 2: extra moving environmental danger zone (telegraphed drifting strike cell)
      ...(state.currentLevel >= 2
        ? [
            createStormCellModel({
              id: "cell-drift-strike",
              type: "strike",
              x: width * 0.48,
              y: playTop + playH * 0.50,
              radius: 30,
              vx: 46 * speedScale,
              vy: 0,
              patternKind: "horizontal-patrol",
              movementBounds: {
                minX: width * 0.28,
                maxX: width * 0.72,
                minY: playTop + 16,
                maxY: playBottom - 16,
              },
              speed: 2.2 * speedScale,
              phase: 1.5,
            }),
          ]
        : []),
    ];
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.floor(rect.width || window.innerWidth));
    const cssHeight = Math.max(1, Math.floor(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const backingWidth = Math.floor(cssWidth * dpr);
    const backingHeight = Math.floor(cssHeight * dpr);

    if (
      canvas.width !== backingWidth ||
      canvas.height !== backingHeight ||
      state.dpr !== dpr
    ) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
      state.width = cssWidth;
      state.height = cssHeight;
      state.dpr = dpr;
      initRain();
      buildScene();
    }

    // Keep drawing coordinates in crisp CSS pixels scaled by DPR
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
  }

  function initRain() {
    const count = Math.min(180, Math.floor((state.width * state.height) / 7000));
    state.rain = Array.from({ length: count }, () => ({
      x: Math.random() * state.width,
      y: Math.random() * state.height,
      len: 14 + Math.random() * 18,
      speed: 420 + Math.random() * 340,
      alpha: 0.15 + Math.random() * 0.35,
    }));
  }

  function formatTime(seconds) {
    const total = Math.floor(seconds);
    const mins = String(Math.floor(total / 60)).padStart(2, "0");
    const secs = String(total % 60).padStart(2, "0");
    return `${mins}:${secs}`;
  }

  function showEl(el, visible) {
    if (!el) return;
    el.classList.toggle("hidden", !visible);
  }

  function renderUIForState() {
    const m = state.mode;
    hudLevel.textContent = `${state.currentLevel} / ${TOTAL_LEVELS}`;
    if (hudScore) hudScore.textContent = String(state.score);
    if (hudShelter) hudShelter.textContent = state.currentShelterName;
    hudTime.textContent = formatTime(state.elapsed);
    if (hudObjective) {
      if (state.currentLevel === 2) {
        const northDone = state.activatedShelters.has("shelter-north") ? "✓" : "○";
        const southDone = state.activatedShelters.has("shelter-south") ? "✓" : "○";
        hudObjective.textContent = `N:${northDone}  S:${southDone}`;
      } else {
        hudObjective.textContent =
          state.routeStep === 0 ? "1/2 SHELTER A" : "2/2 FINAL SHELTER";
      }
    }

    // Default visibility reset
    showEl(overlay, m !== STATES.PLAYING);
    showEl(hud, m === STATES.PLAYING || m === STATES.PAUSED);
    showEl(controlsHint, m === STATES.PLAYING);
    showEl(touchControls, m === STATES.PLAYING);
    showEl(levelGrid, m === STATES.LEVEL_SELECT);

    showEl(startBtn, false);
    showEl(resumeBtn, false);
    showEl(nextLevelBtn, false);
    showEl(restartBtn, false);
    showEl(levelSelectBtn, false);
    showEl(mainMenuBtn, false);

    if (m === STATES.TITLE) {
      overlayTitle.textContent = "STORM CHASER";
      overlaySubtitle.textContent = "Survive the storm. Reach the shelters.";
      overlayHint.textContent = "Press Space or Enter to start";
      showEl(startBtn, true);
      showEl(levelSelectBtn, true);
    } else if (m === STATES.LEVEL_SELECT) {
      overlayTitle.textContent = "LEVEL SELECT";
      overlaySubtitle.textContent = "Choose a storm zone to begin.";
      overlayHint.textContent = "Press Esc to return to Main Menu";
      showEl(mainMenuBtn, true);
    } else if (m === STATES.PAUSED) {
      overlayTitle.textContent = "PAUSED";
      overlaySubtitle.textContent = `Level ${state.currentLevel} • Time ${formatTime(state.elapsed)}`;
      overlayHint.textContent = "Press P or Esc to resume";
      showEl(resumeBtn, true);
      showEl(restartBtn, true);
      showEl(levelSelectBtn, true);
      showEl(mainMenuBtn, true);
    } else if (m === STATES.LEVEL_COMPLETE) {
      overlayTitle.textContent = `LEVEL ${state.currentLevel} COMPLETE`;
      overlaySubtitle.textContent = buildResultsSummary();
      overlayHint.textContent = "Press Enter to continue to the next level";
      if (state.currentLevel < TOTAL_LEVELS) {
        nextLevelBtn.textContent = `CONTINUE TO LEVEL ${state.currentLevel + 1}`;
        showEl(nextLevelBtn, true);
      }
      showEl(restartBtn, true);
      showEl(levelSelectBtn, true);
      showEl(mainMenuBtn, true);
    } else if (m === STATES.GAME_OVER) {
      overlayTitle.textContent = "GAME OVER";
      const reason = state.failReason || "Caught in a storm cell";
      overlaySubtitle.textContent = `${reason} on Level ${state.currentLevel} • Score: ${state.score}`;
      overlayHint.textContent = "Press Enter or Space to retry";
      restartBtn.textContent = "RETRY";
      showEl(restartBtn, true);
      showEl(levelSelectBtn, true);
      showEl(mainMenuBtn, true);
    } else if (m === STATES.VICTORY) {
      overlayTitle.textContent = "VICTORY";
      overlaySubtitle.textContent = `All storm zones survived! ${buildResultsSummary()}`;
      overlayHint.textContent = "Press Enter to play again";
      showEl(restartBtn, true);
      showEl(levelSelectBtn, true);
      showEl(mainMenuBtn, true);
    }
  }

  function transitionTo(nextState) {
    if (!Object.values(STATES).includes(nextState)) {
      console.warn(`Storm Chaser: Unknown state "${nextState}".`);
      return false;
    }
    if (nextState === state.mode) {
      return false;
    }
    const allowed = ALLOWED_TRANSITIONS[state.mode] || [];
    if (!allowed.includes(nextState)) {
      console.warn(`Storm Chaser: Blocked invalid transition ${state.mode} -> ${nextState}.`);
      return false;
    }
    state.mode = nextState;
    renderUIForState();
    return true;
  }

  function addScore(points) {
    const safePoints = Math.max(0, Math.floor(points));
    state.score = Math.max(0, state.score + safePoints);
    if (hudScore) hudScore.textContent = String(state.score);
    return safePoints;
  }

  function awardLevelCompletionBonus() {
    if (state.levelBonusAwarded) return; // Prevent duplicate level bonuses
    state.levelBonusAwarded = true;

    const parTime = state.currentLevel === 1 ? 60 : state.currentLevel === 2 ? 75 : 90;
    const remainingTime = Math.max(0, parTime - state.elapsed);
    state.levelTimeBonus = addScore(remainingTime * 5);
    state.levelCleanBonus = state.obstacleBumps === 0 ? addScore(100) : 0;
  }

  function buildResultsSummary() {
    return (
      `Time ${formatTime(state.elapsed)} • Shelters +${state.levelShelterScore} ` +
      `• Time Bonus +${state.levelTimeBonus} • Clean Run +${state.levelCleanBonus} ` +
      `• Total Score: ${state.score}`
    );
  }

  function showCheckpointBanner(message, duration = 2.6) {
    if (!checkpointBanner) return;
    checkpointBanner.textContent = message;
    showEl(checkpointBanner, true);
    state.checkpointTimer = duration;
  }

  function startLevel(levelNumber) {
    const level = Math.min(Math.max(1, levelNumber), TOTAL_LEVELS);
    state.currentLevel = level;
    state.routeStep = 0;
    if (level === 1 && state.mode === STATES.TITLE) {
      state.score = 0;
    }
    state.levelShelterScore = 0;
    state.levelTimeBonus = 0;
    state.levelCleanBonus = 0;
    state.levelBonusAwarded = false;
    state.obstacleBumps = 0;
    state.currentShelterName = "OUTSIDE";
    state.activatedShelters.clear();
    state.checkpointTimer = 0;
    showEl(checkpointBanner, false);
    state.elapsed = 0;
    state.keys.clear();
    state.touchDirs.clear();
    buildScene();
    resetPlayer();
    transitionTo(STATES.PLAYING);
  }

  function resumeGame() {
    if (state.mode === STATES.PAUSED) {
      transitionTo(STATES.PLAYING);
    }
  }

  function restartLevel() {
    // Roll back any points earned during this attempt so restarting cannot farm score
    const attemptPoints =
      state.levelShelterScore + state.levelTimeBonus + state.levelCleanBonus;
    state.score = Math.max(0, state.score - attemptPoints);

    state.routeStep = 0;
    state.levelShelterScore = 0;
    state.levelTimeBonus = 0;
    state.levelCleanBonus = 0;
    state.levelBonusAwarded = false;
    state.obstacleBumps = 0;
    state.currentShelterName = "OUTSIDE";
    state.activatedShelters.clear();
    state.checkpointTimer = 0;
    showEl(checkpointBanner, false);
    state.elapsed = 0;
    state.lightningAlpha = 0;
    state.lightningBolt = null;
    state.nextLightningIn = 4;
    state.keys.clear();
    state.touchDirs.clear();
    buildScene();
    resetPlayer();
    if (state.mode === STATES.PLAYING) {
      renderUIForState();
    } else {
      transitionTo(STATES.PLAYING);
    }
    startLoop(); // Safe no-op if loop is already running
  }

  function nextLevel() {
    if (state.mode !== STATES.LEVEL_COMPLETE) return;
    if (state.currentLevel < TOTAL_LEVELS) {
      startLevel(state.currentLevel + 1);
    } else {
      transitionTo(STATES.VICTORY);
    }
  }

  function openLevelSelect() {
    transitionTo(STATES.LEVEL_SELECT);
  }

  function goToMainMenu() {
    state.keys.clear();
    state.touchDirs.clear();
    transitionTo(STATES.TITLE);
  }

  function togglePause() {
    if (state.mode === STATES.PLAYING) {
      transitionTo(STATES.PAUSED);
    } else if (state.mode === STATES.PAUSED) {
      transitionTo(STATES.PLAYING);
    }
  }

  function resetPlayer() {
    const p = state.player;
    const horizonY = state.height * 0.28;
    const playTop = horizonY + 18;
    const playH = Math.max(120, state.height - 24 - playTop);
    p.position.x = Math.max(46, state.width * 0.11);
    p.position.y = playTop + playH * 0.52;
    p.velocity.vx = 0;
    p.velocity.vy = 0;
    p.facing.x = 1;
    p.facing.y = 0;
    p.state = "idle";
    p.visibility.visible = true;
    p.visibility.alpha = 1;
    clampPlayer();
    syncPlayerBounds(p);
  }

  function clampPlayer() {
    const p = state.player;
    const r = p.dimensions.r;
    const horizonY = state.height * 0.28;
    const minX = 10 + r;
    const maxX = Math.max(minX, state.width - 10 - r);
    const minY = horizonY + 8 + r;
    const maxY = Math.max(minY, state.height - 10 - r);

    p.position.x = Math.min(Math.max(p.position.x, minX), maxX);
    p.position.y = Math.min(Math.max(p.position.y, minY), maxY);
    syncPlayerBounds(p);
  }

  function updatePlayer(dt) {
    const p = state.player;
    let ix = 0;
    let iy = 0;

    if (state.keys.has("ArrowLeft") || state.keys.has("KeyA") || state.touchDirs.has("left")) ix -= 1;
    if (state.keys.has("ArrowRight") || state.keys.has("KeyD") || state.touchDirs.has("right")) ix += 1;
    if (state.keys.has("ArrowUp") || state.keys.has("KeyW") || state.touchDirs.has("up")) iy -= 1;
    if (state.keys.has("ArrowDown") || state.keys.has("KeyS") || state.touchDirs.has("down")) iy += 1;

    // Normalize diagonal movement so speed stays consistent in every direction
    const len = Math.hypot(ix, iy);
    if (len > 0) {
      ix /= len;
      iy /= len;
      p.facing.x = ix;
      p.facing.y = iy;
    }

    const targetVx = ix * p.speed;
    const targetVy = iy * p.speed;
    const blend = Math.min(1, p.accel * dt);
    p.velocity.vx += (targetVx - p.velocity.vx) * blend;
    p.velocity.vy += (targetVy - p.velocity.vy) * blend;

    // Snap tiny drift to zero
    const speedMag = Math.hypot(p.velocity.vx, p.velocity.vy);
    if (len === 0 && speedMag < 1) {
      p.velocity.vx = 0;
      p.velocity.vy = 0;
    }

    p.position.x += p.velocity.vx * dt;
    p.position.y += p.velocity.vy * dt;
    clampPlayer();

    // Centralized obstacle collision resolution (boulders & debris)
    if (resolveObstacleCollisions(p, state.obstacles, syncPlayerBounds)) {
      state.obstacleBumps += 1;
    }
    clampPlayer();

    // Shelter occupancy requires player to actually enter the safe zone area
    const activeSafeZones = checkSafeZoneMembership(p.position, state.shelters);
    const inShelterZone = activeSafeZones.length > 0;
    state.currentShelterName = inShelterZone
      ? activeSafeZones[0].label.replace(/\s*\(.*\)/, "")
      : "OUTSIDE";
    if (hudShelter) {
      hudShelter.textContent = state.currentShelterName;
    }
    for (const s of state.shelters) {
      if (s.state === "locked") continue;
      const inside = activeSafeZones.includes(s);
      s.state = inside ? "occupied" : "open";
    }

    if (state.currentLevel === 2) {
      // Level 2 rule: both simultaneous shelters must be visited, in either order
      for (const s of activeSafeZones) {
        if (!state.activatedShelters.has(s.id)) {
          state.activatedShelters.add(s.id);
          const count = state.activatedShelters.size;
          if (count < 2) {
            state.levelShelterScore += addScore(150);
            if (hudObjective) {
              const northDone = state.activatedShelters.has("shelter-north") ? "✓" : "○";
              const southDone = state.activatedShelters.has("shelter-south") ? "✓" : "○";
              hudObjective.textContent = `N:${northDone}  S:${southDone}`;
            }
            showCheckpointBanner("1/2 REACHED (+150) — VISIT THE OTHER SHELTER");
            if (window.StormAudio) window.StormAudio.playCheckpoint();
          } else {
            state.levelShelterScore += addScore(250);
            awardLevelCompletionBonus();
            if (hudObjective) hudObjective.textContent = "N:✓  S:✓";
            if (window.StormAudio) window.StormAudio.playLevelComplete();
            transitionTo(STATES.LEVEL_COMPLETE);
            return;
          }
        }
      }
    } else {
      // Level 1 (and Level 3 default): Two-step sequential progression with double-activation guard
      const firstShelter = state.shelters[0];
      const finalShelter = state.shelters[1];
      if (
        state.routeStep === 0 &&
        firstShelter &&
        activeSafeZones.includes(firstShelter) &&
        !state.activatedShelters.has(firstShelter.id)
      ) {
        state.activatedShelters.add(firstShelter.id);
        state.levelShelterScore += addScore(100);
        state.routeStep = 1;
        if (finalShelter) {
          finalShelter.state = "open";
        }
        if (hudObjective) {
          hudObjective.textContent = "2/2 FINAL SHELTER";
        }
        showCheckpointBanner("CHECKPOINT 1/2 REACHED (+100) — HEAD TO SHELTER B");
        if (window.StormAudio) window.StormAudio.playCheckpoint();
      } else if (
        state.routeStep === 1 &&
        finalShelter &&
        activeSafeZones.includes(finalShelter) &&
        !state.activatedShelters.has(finalShelter.id)
      ) {
        state.activatedShelters.add(finalShelter.id);
        state.levelShelterScore += addScore(250);
        awardLevelCompletionBonus();
        if (window.StormAudio) window.StormAudio.playLevelComplete();
        if (state.currentLevel >= TOTAL_LEVELS) {
          transitionTo(STATES.VICTORY);
        } else {
          transitionTo(STATES.LEVEL_COMPLETE);
        }
        return;
      }
    }

    // Centralized storm cell hazard collision check (shelters protect the player)
    const hazardHits = inShelterZone
      ? []
      : checkStormHazardCollisions(p.collisionBounds, state.hazards);

    if (hazardHits.length > 0) {
      p.state = "hit";
      state.failReason = "Caught in a storm cell";
      if (window.StormAudio) window.StormAudio.playGameOver();
      transitionTo(STATES.GAME_OVER);
      return;
    }

    const timeLimit = state.currentLevel === 1 ? 60 : state.currentLevel === 2 ? 75 : 90;
    if (state.elapsed >= timeLimit) {
      p.state = "hit";
      state.failReason = "Time expired before reaching shelter";
      if (window.StormAudio) window.StormAudio.playGameOver();
      transitionTo(STATES.GAME_OVER);
      return;
    }

    if (inShelterZone) {
      p.state = "sheltered";
    } else if (len > 0 || speedMag >= 1) {
      p.state = "moving";
    } else {
      p.state = "idle";
    }
  }

  function drawPlayer() {
    const p = state.player;
    if (!p.visibility.visible) return;

    const { x, y } = p.position;
    const r = p.dimensions.r;
    const isSheltered = p.state === "sheltered";

    ctx.save();
    ctx.globalAlpha = p.visibility.alpha;

    // Soft visibility halo (emerald when sheltered, cyan otherwise)
    const haloColor = isSheltered ? "rgba(52, 211, 153, 0.4)" : "rgba(56, 189, 248, 0.35)";
    const halo = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 2.1);
    halo.addColorStop(0, haloColor);
    halo.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.72, r * 0.85, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Player body (high-contrast storm jacket)
    ctx.fillStyle = isSheltered ? "#34d399" : "#38bdf8";
    ctx.strokeStyle = "#f0f9ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Facing visor / direction chevron
    const angle = Math.atan2(p.facing.y, p.facing.x);
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.moveTo(r - 1, 0);
    ctx.lineTo(3, -5);
    ctx.lineTo(3, 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function createLightningBolt() {
    const startX = state.width * (0.15 + Math.random() * 0.7);
    const endY = state.height * 0.28 + 4;
    const segments = [];
    let x = startX;
    let y = 0;
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const nextY = (endY / steps) * i;
      const nextX = x + (Math.random() - 0.5) * 34;
      segments.push({ x1: x, y1: y, x2: nextX, y2: nextY });
      x = nextX;
      y = nextY;
    }
    return { segments, alpha: 1 };
  }

  function update(dt) {
    // Ambient storm atmosphere runs in every state except PAUSED
    if (state.mode !== STATES.PAUSED) {
      const windX = -150;
      for (const drop of state.rain) {
        drop.x += windX * dt;
        drop.y += drop.speed * dt;
        if (drop.y > state.height + 20 || drop.x < -20) {
          drop.y = -drop.len - Math.random() * 40;
          drop.x = Math.random() * (state.width + 180);
        }
      }

      for (const cloud of state.clouds) {
        cloud.x -= cloud.speed * dt;
        if (cloud.x + cloud.rx < -20) {
          cloud.x = state.width + cloud.rx + 20;
        }
      }

      for (const band of state.fogBands) {
        band.x -= band.speed * dt;
        if (band.x + band.w < -20) {
          band.x = state.width + 20;
        }
      }

      const playBounds = {
        minX: 10,
        maxX: state.width - 10,
        minY: state.height * 0.28 + 8,
        maxY: state.height - 10,
      };
      for (const hazard of state.hazards) {
        updateStormCell(hazard, dt, playBounds);
      }

      state.nextLightningIn -= dt;
      if (state.nextLightningIn <= 0) {
        state.lightningAlpha = 0.24 + Math.random() * 0.16;
        state.lightningBolt = createLightningBolt();
        state.nextLightningIn = 3.5 + Math.random() * 5.5;
      }
      state.lightningAlpha = Math.max(0, state.lightningAlpha - dt * 1.4);
      if (state.lightningBolt) {
        state.lightningBolt.alpha = Math.max(0, state.lightningBolt.alpha - dt * 3.2);
        if (state.lightningBolt.alpha <= 0) {
          state.lightningBolt = null;
        }
      }
    }

    if (state.mode === STATES.PLAYING) {
      state.elapsed += dt;
      if (state.checkpointTimer > 0) {
        state.checkpointTimer = Math.max(0, state.checkpointTimer - dt);
        if (state.checkpointTimer === 0) {
          showEl(checkpointBanner, false);
        }
      }
      updatePlayer(dt);
      hudTime.textContent = formatTime(state.elapsed);
    }
  }

  function drawSky(horizonY) {
    const { width } = state;
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, "#070c17");
    sky.addColorStop(0.55, "#111c33");
    sky.addColorStop(1, "#1e2e4a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, horizonY);

    // Distant cloud banks
    for (const cloud of state.clouds) {
      ctx.fillStyle = `rgba(15, 23, 42, ${cloud.alpha})`;
      ctx.beginPath();
      ctx.ellipse(cloud.x, cloud.y, cloud.rx, cloud.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lightning bolt in sky
    if (state.lightningBolt) {
      ctx.save();
      ctx.strokeStyle = `rgba(224, 242, 254, ${state.lightningBolt.alpha})`;
      ctx.lineWidth = 2.5;
      ctx.shadowColor = "#7dd3fc";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      state.lightningBolt.segments.forEach((seg, idx) => {
        if (idx === 0) ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Distant ridge silhouette along horizon
    ctx.fillStyle = "#0b1322";
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    const peaks = 10;
    for (let i = 0; i <= peaks; i++) {
      const px = (i / peaks) * width;
      const py = horizonY - 8 - Math.sin(i * 1.9) * 10 - (i % 2) * 8;
      ctx.lineTo(px, py);
    }
    ctx.lineTo(width, horizonY);
    ctx.closePath();
    ctx.fill();
  }

  function drawTerrain(horizonY) {
    const { width, height } = state;

    // Ground plane: muted dark slate-green for strong contrast with hazards & shelters
    const ground = ctx.createLinearGradient(0, horizonY, 0, height);
    ground.addColorStop(0, "#18242b");
    ground.addColorStop(0.5, "#152023");
    ground.addColorStop(1, "#10181b");
    ctx.fillStyle = ground;
    ctx.fillRect(0, horizonY, width, height - horizonY);

    // Subtle terrain grid / contour lines to ground the play area
    ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
    ctx.lineWidth = 1;
    const step = 48;
    for (let y = horizonY + step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, horizonY);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    // Connecting dirt trail between shelters
    if (state.shelters.length >= 2) {
      ctx.save();
      ctx.strokeStyle = "rgba(120, 113, 108, 0.28)";
      ctx.lineWidth = 22;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      state.shelters.forEach((s, i) => {
        if (i === 0) ctx.moveTo(s.position.x, s.position.y);
        else ctx.lineTo(s.position.x, s.position.y);
      });
      ctx.stroke();

      ctx.strokeStyle = "rgba(214, 211, 209, 0.14)";
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 12]);
      ctx.stroke();
      ctx.restore();
    }

    // Play area border highlight
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 2;
    ctx.strokeRect(10, horizonY + 8, width - 20, height - horizonY - 18);
    ctx.restore();
  }

  function drawSafeZonesAndShelters() {
    const activeTarget = state.shelters[state.routeStep] || null;

    // Subtle guiding route line from player to current objective shelter
    if (state.mode === STATES.PLAYING && activeTarget) {
      ctx.save();
      ctx.strokeStyle = "rgba(251, 191, 36, 0.35)";
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      ctx.moveTo(state.player.position.x, state.player.position.y);
      ctx.lineTo(activeTarget.entrance.cx, activeTarget.entrance.cy);
      ctx.stroke();
      ctx.restore();
    }

    for (const s of state.shelters) {
      if (!s.visibility.visible) continue;

      const { x, y } = s.position;
      const { w, h } = s.dimensions;
      const { radius } = s.safeZone;
      const e = s.entrance;
      const isOccupied = s.state === "occupied";
      const isLocked = s.state === "locked";
      const isTarget = activeTarget && activeTarget.id === s.id;

      ctx.save();
      ctx.globalAlpha = isLocked ? 0.55 : s.visibility.alpha;

      // Safe zone marker ring (amber pulse for active objective, emerald when open/occupied, muted when locked)
      const zoneGrad = ctx.createRadialGradient(s.safeZone.x, s.safeZone.y, w * 0.2, s.safeZone.x, s.safeZone.y, radius);
      if (isLocked) {
        zoneGrad.addColorStop(0, "rgba(100, 116, 139, 0.16)");
        zoneGrad.addColorStop(1, "rgba(100, 116, 139, 0.02)");
      } else {
        zoneGrad.addColorStop(0, isOccupied ? "rgba(16, 185, 129, 0.34)" : "rgba(16, 185, 129, 0.2)");
        zoneGrad.addColorStop(1, "rgba(16, 185, 129, 0.03)");
      }
      ctx.fillStyle = zoneGrad;
      ctx.beginPath();
      ctx.arc(s.safeZone.x, s.safeZone.y, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isLocked
        ? "rgba(148, 163, 184, 0.5)"
        : isTarget
        ? "rgba(251, 191, 36, 0.9)"
        : isOccupied
        ? "rgba(110, 231, 183, 0.95)"
        : "rgba(52, 211, 153, 0.72)";
      ctx.lineWidth = isTarget || isOccupied ? 2.5 : 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(s.safeZone.x, s.safeZone.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(s.collisionBounds.x + 6, s.collisionBounds.y + 8, w, h);

      // Shelter building walls & reinforced roof
      ctx.fillStyle = "#334155";
      ctx.fillRect(s.collisionBounds.x, s.collisionBounds.y, w, h);

      ctx.fillStyle = "#475569";
      ctx.fillRect(s.collisionBounds.x + 4, s.collisionBounds.y + 4, w - 8, h - 16);

      // Marked entrance doorway with warm beacon light
      ctx.fillStyle = isLocked ? "#64748b" : "#fbbf24";
      ctx.fillRect(e.x, e.y, e.w, e.h);
      ctx.strokeStyle = isLocked ? "#cbd5e1" : "#fef3c7";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(e.x, e.y, e.w, e.h);

      // Entrance doormat arrow marker pointing into shelter
      ctx.fillStyle = isLocked ? "rgba(148, 163, 184, 0.6)" : "rgba(251, 191, 36, 0.85)";
      ctx.beginPath();
      ctx.moveTo(e.cx, e.cy + 2);
      ctx.lineTo(e.cx - 6, e.cy + 10);
      ctx.lineTo(e.cx + 6, e.cy + 10);
      ctx.closePath();
      ctx.fill();

      // Label
      ctx.fillStyle = isTarget ? "#fde68a" : isLocked ? "#cbd5e1" : "#ecfdf5";
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(isTarget ? `▶ ${s.label}` : s.label, x, s.collisionBounds.y - 8);

      ctx.restore();
    }
  }

  function drawObstacles() {
    for (const obs of state.obstacles) {
      ctx.save();
      if (obs.type === "rock") {
        // Drop shadow
        ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
        ctx.beginPath();
        ctx.ellipse(obs.x + 4, obs.y + 6, obs.r, obs.r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();

        // Boulder silhouette
        ctx.fillStyle = "#293548";
        ctx.strokeStyle = "#64748b";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(obs.x, obs.y, obs.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Rim highlight
        ctx.fillStyle = "rgba(148, 163, 184, 0.25)";
        ctx.beginPath();
        ctx.arc(obs.x - obs.r * 0.28, obs.y - obs.r * 0.28, obs.r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Downed debris / log obstacle
        ctx.translate(obs.x, obs.y);
        ctx.rotate(obs.angle);
        ctx.fillStyle = "rgba(0, 0, 0, 0.32)";
        ctx.fillRect(-obs.w / 2 + 4, -obs.h / 2 + 5, obs.w, obs.h);

        ctx.fillStyle = "#3b2f2f";
        ctx.strokeStyle = "#78716c";
        ctx.lineWidth = 1.25;
        ctx.fillRect(-obs.w / 2, -obs.h / 2, obs.w, obs.h);
        ctx.strokeRect(-obs.w / 2, -obs.h / 2, obs.w, obs.h);
      }
      ctx.restore();
    }
  }

  function drawHazards() {
    for (const h of state.hazards) {
      if (!h.active) continue;
      const { x, y } = h.position;
      const r = h.radius;
      const phase = h.pattern.phase;

      ctx.save();
      if (h.type === "vortex") {
        // High-contrast crimson/amber hazard zone
        const grad = ctx.createRadialGradient(x, y, 4, x, y, r);
        grad.addColorStop(0, "rgba(244, 63, 94, 0.55)");
        grad.addColorStop(0.55, "rgba(225, 29, 72, 0.24)");
        grad.addColorStop(1, "rgba(225, 29, 72, 0.0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();

        // Swirling wind arcs
        ctx.translate(x, y);
        ctx.rotate(phase * 2.2);
        ctx.strokeStyle = "rgba(251, 113, 133, 0.85)";
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.rotate((Math.PI * 2) / 3);
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.68, 0, Math.PI * 0.55);
          ctx.stroke();
        }
        // Center warning eye
        ctx.fillStyle = "#fda4af";
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Telegraph movement direction arrow so players can anticipate hazard paths
        const speedMag = Math.hypot(h.velocity.vx, h.velocity.vy);
        if (speedMag > 4) {
          const dirAngle = Math.atan2(h.velocity.vy, h.velocity.vx);
          const tipX = x + Math.cos(dirAngle) * (r + 12);
          const tipY = y + Math.sin(dirAngle) * (r + 12);
          ctx.save();
          ctx.strokeStyle = "rgba(251, 113, 133, 0.7)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(dirAngle) * (r - 2), y + Math.sin(dirAngle) * (r - 2));
          ctx.lineTo(tipX, tipY);
          ctx.stroke();
          ctx.restore();
        }
        continue;
      } else {
        // Pulsing lightning strike telegraph hazard
        const pulse = 0.5 + 0.5 * Math.sin(phase * 2.5);
        ctx.fillStyle = `rgba(245, 158, 11, ${0.12 + pulse * 0.14})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(251, 191, 36, ${0.5 + pulse * 0.45})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(x, y, r * (0.72 + pulse * 0.22), 0, Math.PI * 2);
        ctx.stroke();

        // Inner danger diamond
        ctx.setLineDash([]);
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.moveTo(x, y - 7);
        ctx.lineTo(x + 7, y);
        ctx.lineTo(x, y + 7);
        ctx.lineTo(x - 7, y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawAtmosphere() {
    const { width, height } = state;

    // Low drifting fog bands
    for (const band of state.fogBands) {
      ctx.fillStyle = `rgba(203, 213, 225, ${band.alpha})`;
      ctx.beginPath();
      ctx.ellipse(band.x + band.w * 0.5, band.y, band.w * 0.5, band.h, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wind-swept rain streaks
    ctx.lineWidth = 1.25;
    for (const drop of state.rain) {
      ctx.strokeStyle = `rgba(186, 230, 253, ${drop.alpha})`;
      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - drop.len * 0.28, drop.y + drop.len);
      ctx.stroke();
    }

    // Subtle lightning flash overlay
    if (state.lightningAlpha > 0) {
      ctx.fillStyle = `rgba(224, 242, 254, ${state.lightningAlpha})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  function render() {
    const horizonY = state.height * 0.28;

    drawSky(horizonY);
    drawTerrain(horizonY);
    drawSafeZonesAndShelters();
    drawObstacles();
    drawHazards();
    drawPlayer();
    drawAtmosphere();
  }

  function loop(now) {
    if (!state.lastFrame) state.lastFrame = now;
    const dt = Math.min(Math.max((now - state.lastFrame) / 1000, 0), 0.05);
    state.lastFrame = now;

    update(dt);
    render();

    state.rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (state.rafId !== null) return; // Prevent duplicate animation loops
    state.lastFrame = 0;
    state.rafId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (state.rafId === null) return;
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }

  // Event listeners
  if (typeof ResizeObserver === "function") {
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
  }
  window.addEventListener("resize", resize);
  startBtn.addEventListener("click", () => startLevel(state.currentLevel));
  resumeBtn.addEventListener("click", resumeGame);
  nextLevelBtn.addEventListener("click", nextLevel);
  restartBtn.addEventListener("click", restartLevel);
  levelSelectBtn.addEventListener("click", openLevelSelect);
  mainMenuBtn.addEventListener("click", goToMainMenu);
  if (hudSoundBtn && window.StormAudio) {
    hudSoundBtn.addEventListener("click", () => {
      const next = window.StormAudio.setEnabled(!window.StormAudio.isEnabled());
      hudSoundBtn.textContent = next ? "SFX: ON" : "SFX: OFF";
    });
  }
  hudPauseBtn.addEventListener("click", togglePause);

  for (const btn of levelButtons) {
    btn.addEventListener("click", () => {
      const level = Number(btn.getAttribute("data-level")) || 1;
      startLevel(level);
    });
  }

  for (const btn of touchButtons) {
    const dir = btn.getAttribute("data-dir");
    const press = (event) => {
      event.preventDefault();
      state.touchDirs.add(dir);
      btn.classList.add("active");
    };
    const release = () => {
      state.touchDirs.delete(dir);
      btn.classList.remove("active");
    };
    btn.addEventListener("pointerdown", press);
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
    btn.addEventListener("pointerleave", release);
  }

  window.addEventListener("keydown", (event) => {
    state.keys.add(event.code);

    if (event.code === "Escape") {
      if (state.mode === STATES.PLAYING || state.mode === STATES.PAUSED) {
        togglePause();
      } else if (state.mode === STATES.LEVEL_SELECT) {
        goToMainMenu();
      }
      return;
    }

    if (event.code === "KeyP") {
      togglePause();
      return;
    }

    if (event.code === "Space" || event.code === "Enter") {
      if (state.mode === STATES.TITLE) {
        event.preventDefault();
        startLevel(state.currentLevel);
      } else if (state.mode === STATES.PAUSED) {
        event.preventDefault();
        resumeGame();
      } else if (state.mode === STATES.LEVEL_COMPLETE) {
        event.preventDefault();
        nextLevel();
      } else if (state.mode === STATES.GAME_OVER || state.mode === STATES.VICTORY) {
        event.preventDefault();
        restartLevel();
      }
    }
  });

  window.addEventListener("keyup", (event) => {
    state.keys.delete(event.code);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  });

  // Boot
  resize();
  renderUIForState();
  startLoop();
})();
