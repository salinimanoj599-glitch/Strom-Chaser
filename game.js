(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas ? canvas.getContext("2d", { alpha: false }) : null;

  if (!canvas || !ctx) {
    console.error("Storm Chaser: Failed to initialize 2D canvas context.");
    return;
  }

  const overlay = document.getElementById("overlay");
  const startBtn = document.getElementById("startBtn");
  const hud = document.getElementById("hud");
  const hudStatus = document.getElementById("hudStatus");
  const hudTime = document.getElementById("hudTime");

  const state = {
    mode: "menu", // "menu" | "playing" | "paused"
    elapsed: 0,
    lastFrame: 0,
    rafId: null,
    width: 0,
    height: 0,
    dpr: 1,
    lightningAlpha: 0,
    nextLightningIn: 4,
    keys: new Set(),
    rain: [],
  };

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

  function update(dt) {
    // Ambient storm atmosphere runs in every state except paused
    if (state.mode !== "paused") {
      const windX = -140;
      for (const drop of state.rain) {
        drop.x += windX * dt;
        drop.y += drop.speed * dt;
        if (drop.y > state.height + 20 || drop.x < -20) {
          drop.y = -drop.len - Math.random() * 40;
          drop.x = Math.random() * (state.width + 180);
        }
      }

      state.nextLightningIn -= dt;
      if (state.nextLightningIn <= 0) {
        state.lightningAlpha = 0.28 + Math.random() * 0.2;
        state.nextLightningIn = 3.5 + Math.random() * 6;
      }
      state.lightningAlpha = Math.max(0, state.lightningAlpha - dt * 1.6);
    }

    if (state.mode === "playing") {
      state.elapsed += dt;
      hudTime.textContent = formatTime(state.elapsed);
    }
  }

  function render() {
    const { width, height } = state;

    // Storm sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "#0b1220");
    sky.addColorStop(0.55, "#152238");
    sky.addColorStop(1, "#0f172a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Distant horizon line
    const horizonY = height * 0.78;
    ctx.fillStyle = "#090f1d";
    ctx.fillRect(0, horizonY, width, height - horizonY);

    // Rain streaks
    ctx.lineWidth = 1.25;
    for (const drop of state.rain) {
      ctx.strokeStyle = `rgba(186, 230, 253, ${drop.alpha})`;
      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - drop.len * 0.26, drop.y + drop.len);
      ctx.stroke();
    }

    // Subtle lightning flash
    if (state.lightningAlpha > 0) {
      ctx.fillStyle = `rgba(224, 242, 254, ${state.lightningAlpha})`;
      ctx.fillRect(0, 0, width, height);
    }

    // Active play placeholder center marker
    if (state.mode === "playing") {
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.4)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.strokeRect(width * 0.5 - 120, height * 0.5 - 40, 240, 80);
      ctx.fillStyle = "rgba(226, 232, 240, 0.8)";
      ctx.font = "600 14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Game Shell Ready", width * 0.5, height * 0.5);
      ctx.restore();
    }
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
