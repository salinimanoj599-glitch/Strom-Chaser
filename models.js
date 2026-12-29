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

  /**
   * Reusable Storm Cell hazard data model (pure data + update/collision helpers, zero rendering).
   */
  function createStormCellModel(options = {}) {
    const x = options.x ?? 0;
    const y = options.y ?? 0;
    const radius = options.radius ?? 42;
    const vx = options.vx ?? 0;
    const vy = options.vy ?? 0;

    return {
      id: options.id ?? "storm-cell",
      type: options.type ?? "vortex", // "vortex" | "strike"
      position: { x, y },
      origin: { x, y },
      radius,
      collisionBounds: {
        type: "circle",
        x,
        y,
        r: radius,
      },
      velocity: { vx, vy },
      pattern: {
        kind: options.patternKind ?? "orbit", // "orbit" | "patrol" | "horizontal-patrol" | "vertical-drift" | "waypoint" | "sine" | "pulse"
        amplitudeX: options.amplitudeX ?? 36,
        amplitudeY: options.amplitudeY ?? 18,
        speed: options.speed ?? 0.8,
        phase: options.phase ?? 0,
        waypoints: Array.isArray(options.waypoints) ? options.waypoints : [],
        waypointIndex: options.waypointIndex ?? 0,
        moveSpeed: options.moveSpeed ?? 80,
      },
      movementBounds: options.movementBounds ?? null,
      active: options.active ?? true,
    };
  }

  function clampCellToBounds(cell, bounds) {
    if (!bounds) return;
    const minX = bounds.minX + cell.radius;
    const maxX = Math.max(minX, bounds.maxX - cell.radius);
    const minY = bounds.minY + cell.radius;
    const maxY = Math.max(minY, bounds.maxY - cell.radius);

    if (cell.position.x < minX) {
      cell.position.x = minX;
      cell.velocity.vx = Math.abs(cell.velocity.vx);
    } else if (cell.position.x > maxX) {
      cell.position.x = maxX;
      cell.velocity.vx = -Math.abs(cell.velocity.vx);
    }

    if (cell.position.y < minY) {
      cell.position.y = minY;
      cell.velocity.vy = Math.abs(cell.velocity.vy);
    } else if (cell.position.y > maxY) {
      cell.position.y = maxY;
      cell.velocity.vy = -Math.abs(cell.velocity.vy);
    }
  }

  function updateStormCell(cell, dt, bounds) {
    if (!cell.active) return;

    const activeBounds = cell.movementBounds || bounds;
    cell.pattern.phase += dt * cell.pattern.speed;
    const p = cell.pattern;

    if (p.kind === "horizontal-patrol") {
      cell.velocity.vy = 0;
      cell.position.x += cell.velocity.vx * dt;
      clampCellToBounds(cell, activeBounds);
    } else if (p.kind === "vertical-drift") {
      cell.velocity.vx = 0;
      cell.position.y += cell.velocity.vy * dt;
      clampCellToBounds(cell, activeBounds);
    } else if (p.kind === "waypoint" && p.waypoints.length >= 2) {
      const target = p.waypoints[p.waypointIndex % p.waypoints.length];
      const dx = target.x - cell.position.x;
      const dy = target.y - cell.position.y;
      const dist = Math.hypot(dx, dy);
      const step = p.moveSpeed * dt;

      if (dist <= step || dist < 1) {
        // Advance cleanly without overshooting or teleporting
        cell.position.x = target.x;
        cell.position.y = target.y;
        cell.velocity.vx = 0;
        cell.velocity.vy = 0;
        p.waypointIndex = (p.waypointIndex + 1) % p.waypoints.length;
      } else {
        const nx = dx / dist;
        const ny = dy / dist;
        cell.velocity.vx = nx * p.moveSpeed;
        cell.velocity.vy = ny * p.moveSpeed;
        cell.position.x += cell.velocity.vx * dt;
        cell.position.y += cell.velocity.vy * dt;
      }
      clampCellToBounds(cell, activeBounds);
    } else if (p.kind === "orbit") {
      const nextX = cell.origin.x + Math.sin(p.phase) * p.amplitudeX;
      const nextY = cell.origin.y + Math.cos(p.phase * 0.8) * p.amplitudeY;
      cell.velocity.vx = dt > 0 ? (nextX - cell.position.x) / dt : 0;
      cell.velocity.vy = dt > 0 ? (nextY - cell.position.y) / dt : 0;
      cell.position.x = nextX;
      cell.position.y = nextY;
      clampCellToBounds(cell, activeBounds);
    } else if (p.kind === "patrol") {
      cell.position.x += cell.velocity.vx * dt;
      cell.position.y += cell.velocity.vy * dt;
      clampCellToBounds(cell, activeBounds);
    } else if (p.kind === "sine") {
      const nextX = cell.origin.x + Math.sin(p.phase) * p.amplitudeX;
      const nextY = cell.origin.y + Math.sin(p.phase * 2) * p.amplitudeY;
      cell.velocity.vx = dt > 0 ? (nextX - cell.position.x) / dt : 0;
      cell.velocity.vy = dt > 0 ? (nextY - cell.position.y) / dt : 0;
      cell.position.x = nextX;
      cell.position.y = nextY;
      clampCellToBounds(cell, activeBounds);
    }

    // Keep collision bounds synced to position
    cell.collisionBounds.x = cell.position.x;
    cell.collisionBounds.y = cell.position.y;
    cell.collisionBounds.r = cell.radius;
  }

  window.StormModels = Object.freeze({
    createPlayerModel,
    syncPlayerBounds,
    createShelterModel,
    isPointInSafeZone,
    isPointNearEntrance,
    createStormCellModel,
    updateStormCell,
  });
})();
