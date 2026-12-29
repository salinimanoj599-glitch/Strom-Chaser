(() => {
  "use strict";

  /**
   * Reusable Player data model (pure data + collision helpers, zero rendering).
   */
  function createPlayerModel(options = {}) {
    const x = options.x ?? 0;
    const y = options.y ?? 0;
    const radius = options.radius ?? 14;

    return {
      id: options.id ?? "player",
      position: { x, y },
      velocity: { vx: 0, vy: 0 },
      facing: { x: 1, y: 0 },
      dimensions: {
        w: radius * 2,
        h: radius * 2,
        r: radius,
      },
      collisionBounds: {
        type: "circle",
        x,
        y,
        r: radius,
      },
      visibility: {
        visible: options.visible ?? true,
        alpha: options.alpha ?? 1,
      },
      state: options.state ?? "idle", // "idle" | "moving" | "sheltered" | "hit"
      speed: options.speed ?? 240,
      accel: options.accel ?? 12,
    };
  }

  function syncPlayerBounds(player) {
    player.collisionBounds.x = player.position.x;
    player.collisionBounds.y = player.position.y;
    player.collisionBounds.r = player.dimensions.r;
  }

  /**
   * Reusable Shelter data model (pure data + safe zone / entrance helpers, zero rendering).
   */
  function createShelterModel(options = {}) {
    const x = options.x ?? 0;
    const y = options.y ?? 0;
    const w = options.w ?? 88;
    const h = options.h ?? 56;
    const safeRadius = options.safeRadius ?? 74;
    const entranceW = options.entranceW ?? 24;
    const entranceH = options.entranceH ?? 14;

    return {
      id: options.id ?? "shelter",
      label: options.label ?? "SHELTER",
      position: { x, y },
      dimensions: { w, h },
      collisionBounds: {
        type: "rect",
        x: x - w / 2,
        y: y - h / 2,
        w,
        h,
      },
      entrance: {
        x: x - entranceW / 2,
        y: y + h / 2 - entranceH,
        w: entranceW,
        h: entranceH,
        cx: x,
        cy: y + h / 2,
      },
      safeZone: {
        x,
        y,
        radius: safeRadius,
      },
      visibility: {
        visible: options.visible ?? true,
        alpha: options.alpha ?? 1,
      },
      state: options.state ?? "open", // "open" | "occupied" | "locked"
    };
  }

  function isPointInSafeZone(shelter, px, py) {
    if (!shelter.visibility.visible || shelter.state === "locked") return false;
    const dx = px - shelter.safeZone.x;
    const dy = py - shelter.safeZone.y;
    return Math.hypot(dx, dy) <= shelter.safeZone.radius;
  }

  function isPointNearEntrance(shelter, px, py, margin = 12) {
    if (!shelter.visibility.visible || shelter.state === "locked") return false;
    const e = shelter.entrance;
    return (
      px >= e.x - margin &&
      px <= e.x + e.w + margin &&
      py >= e.y - margin &&
      py <= e.y + e.h + margin
    );
  }

  window.StormModels = Object.freeze({
    createPlayerModel,
    syncPlayerBounds,
    createShelterModel,
    isPointInSafeZone,
    isPointNearEntrance,
  });
})();
