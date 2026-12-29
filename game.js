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
  const hudPauseBtn = document.getElementById("hudPauseBtn");
  const levelButtons = Array.from(document.querySelectorAll("[data-level]"));

  const hud = document.getElementById("hud");
  const hudLevel = document.getElementById("hudLevel");
  const hudStatus = document.getElementById("hudStatus");
  const hudTime = document.getElementById("hudTime");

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

  const state = {
    mode: STATES.TITLE,
    currentLevel: 1,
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

    // Shelter buildings with safe zone rings (distinct teal/amber palette)
    state.shelters = [
      {
        label: "SHELTER A",
        x: width * 0.18,
        y: playTop + playH * 0.38,
        w: 84,
        h: 54,
        safeRadius: 72,
      },
      {
        label: "SHELTER B",
        x: width * 0.52,
        y: playTop + playH * 0.68,
        w: 96,
        h: 58,
        safeRadius: 78,
      },
      {
        label: "SHELTER C",
        x: width * 0.82,
        y: playTop + playH * 0.34,
        w: 84,
        h: 54,
        safeRadius: 72,
      },
    ];

    // Readable terrain obstacles (boulders & downed debris)
    state.obstacles = [
      { type: "rock", x: width * 0.33, y: playTop + playH * 0.22, r: 22 },
      { type: "rock", x: width * 0.37, y: playTop + playH * 0.72, r: 26 },
      { type: "debris", x: width * 0.64, y: playTop + playH * 0.26, w: 64, h: 16, angle: -0.25 },
      { type: "rock", x: width * 0.69, y: playTop + playH * 0.62, r: 20 },
      { type: "debris", x: width * 0.24, y: playTop + playH * 0.80, w: 58, h: 14, angle: 0.2 },
      { type: "rock", x: width * 0.88, y: playTop + playH * 0.74, r: 24 },
      { type: "debris", x: width * 0.48, y: playTop + playH * 0.20, w: 52, h: 14, angle: 0.12 },
    ];

    // Distinct storm hazards (swirling vortex cells & lightning strike zone)
    state.hazards = [
      {
        type: "vortex",
        x: width * 0.42,
        y: playTop + playH * 0.46,
        r: 48,
        baseX: width * 0.42,
        baseY: playTop + playH * 0.46,
        driftX: 38,
        driftY: 16,
        phase: 0,
      },
      {
        type: "vortex",
        x: width * 0.68,
        y: playTop + playH * 0.44,
        r: 42,
        baseX: width * 0.68,
        baseY: playTop + playH * 0.44,
        driftX: 28,
        driftY: 24,
        phase: 2.1,
      },
      {
        type: "strike",
        x: width * 0.28,
        y: playTop + playH * 0.56,
        r: 36,
        phase: 0.8,
      },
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

  function setMode(nextMode) {
    state.mode = nextMode;

    if (nextMode === "menu") {
      overlay.classList.remove("hidden");
      hud.classList.add("hidden");
      startBtn.textContent = "START";
    } else if (nextMode === "playing") {
      overlay.classList.add("hidden");
      hud.classList.remove("hidden");
      hudStatus.textContent = "ACTIVE";
    } else if (nextMode === "paused") {
      overlay.classList.remove("hidden");
      hud.classList.remove("hidden");
      hudStatus.textContent = "PAUSED";
      startBtn.textContent = "RESUME";
    }
  }

  function startOrResume() {
    if (state.mode === "menu") {
      state.elapsed = 0;
    }
    setMode("playing");
  }

  function togglePause() {
    if (state.mode === "playing") {
      setMode("paused");
    } else if (state.mode === "paused") {
      setMode("playing");
    }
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
    // Ambient storm atmosphere runs in every state except paused
    if (state.mode !== "paused") {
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

      for (const hazard of state.hazards) {
        hazard.phase += dt;
        if (hazard.type === "vortex") {
          hazard.x = hazard.baseX + Math.sin(hazard.phase * 0.7) * hazard.driftX;
          hazard.y = hazard.baseY + Math.cos(hazard.phase * 0.55) * hazard.driftY;
        }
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

    if (state.mode === "playing") {
      state.elapsed += dt;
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
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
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
    for (const s of state.shelters) {
      // Safe zone marker ring (emerald/teal for clear visual distinction)
      ctx.save();
      const zoneGrad = ctx.createRadialGradient(s.x, s.y, s.w * 0.2, s.x, s.y, s.safeRadius);
      zoneGrad.addColorStop(0, "rgba(16, 185, 129, 0.22)");
      zoneGrad.addColorStop(1, "rgba(16, 185, 129, 0.04)");
      ctx.fillStyle = zoneGrad;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.safeRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(52, 211, 153, 0.75)";
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.safeRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Ground shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(s.x - s.w / 2 + 6, s.y - s.h / 2 + 8, s.w, s.h);

      // Shelter building walls & reinforced roof
      ctx.fillStyle = "#334155";
      ctx.fillRect(s.x - s.w / 2, s.y - s.h / 2, s.w, s.h);

      ctx.fillStyle = "#475569";
      ctx.fillRect(s.x - s.w / 2 + 4, s.y - s.h / 2 + 4, s.w - 8, s.h - 16);

      // Warm amber doorway light
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(s.x - 10, s.y + s.h / 2 - 12, 20, 12);

      // Label
      ctx.fillStyle = "#ecfdf5";
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(s.label, s.x, s.y - s.h / 2 - 8);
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
      ctx.save();
      if (h.type === "vortex") {
        // High-contrast crimson/amber hazard zone
        const grad = ctx.createRadialGradient(h.x, h.y, 4, h.x, h.y, h.r);
        grad.addColorStop(0, "rgba(244, 63, 94, 0.55)");
        grad.addColorStop(0.55, "rgba(225, 29, 72, 0.24)");
        grad.addColorStop(1, "rgba(225, 29, 72, 0.0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
        ctx.fill();

        // Swirling wind arcs
        ctx.translate(h.x, h.y);
        ctx.rotate(h.phase * 2.2);
        ctx.strokeStyle = "rgba(251, 113, 133, 0.85)";
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.rotate((Math.PI * 2) / 3);
          ctx.beginPath();
          ctx.arc(0, 0, h.r * 0.68, 0, Math.PI * 0.55);
          ctx.stroke();
        }
        // Center warning eye
        ctx.fillStyle = "#fda4af";
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Pulsing lightning strike telegraph hazard
        const pulse = 0.5 + 0.5 * Math.sin(h.phase * 4);
        ctx.fillStyle = `rgba(245, 158, 11, ${0.12 + pulse * 0.14})`;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(251, 191, 36, ${0.5 + pulse * 0.45})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r * (0.72 + pulse * 0.22), 0, Math.PI * 2);
        ctx.stroke();

        // Inner danger diamond
        ctx.setLineDash([]);
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.moveTo(h.x, h.y - 7);
        ctx.lineTo(h.x + 7, h.y);
        ctx.lineTo(h.x, h.y + 7);
        ctx.lineTo(h.x - 7, h.y);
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
  startBtn.addEventListener("click", startOrResume);

  window.addEventListener("keydown", (event) => {
    state.keys.add(event.code);

    if (event.code === "KeyP" || event.code === "Escape") {
      togglePause();
      return;
    }

    if (
      (event.code === "Space" || event.code === "Enter") &&
      (state.mode === "menu" || state.mode === "paused")
    ) {
      event.preventDefault();
      startOrResume();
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
  setMode("menu");
  startLoop();
})();
