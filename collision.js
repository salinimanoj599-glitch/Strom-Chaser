(() => {
  "use strict";

  /**
   * Pure circle vs. circle overlap test.
   * Each circle has { x, y, r }.
   */
  function circleVsCircle(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const radii = a.r + b.r;
    return dx * dx + dy * dy <= radii * radii;
  }

  /**
   * Pure circle vs. axis-aligned rectangle overlap test.
   * circle: { x, y, r }, rect: { x, y, w, h }.
   */
  function circleVsRect(circle, rect) {
    const closestX = Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
    const closestY = Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
    const dx = circle.x - closestX;
    const dy = circle.y - closestY;
    return dx * dx + dy * dy <= circle.r * circle.r;
  }

  /**
   * Pure circle vs. rotated rectangle overlap test (for angled debris).
   * rect: { x, y, w, h, angle } where x, y is the center.
   */
  function circleVsRotatedRect(circle, rect) {
    const cos = Math.cos(-rect.angle);
    const sin = Math.sin(-rect.angle);
    const tx = circle.x - rect.x;
    const ty = circle.y - rect.y;
    const localX = tx * cos - ty * sin;
    const localY = tx * sin + ty * cos;

    return circleVsRect(
      { x: localX, y: localY, r: circle.r },
      { x: -rect.w / 2, y: -rect.h / 2, w: rect.w, h: rect.h }
    );
  }

  /**
   * Push a circle out of a static circle obstacle along the shortest axis.
   * Returns { hit, dx, dy }.
   */
  function resolveCircleVsCircle(circle, obstacle) {
    const dx = circle.x - obstacle.x;
    const dy = circle.y - obstacle.y;
    const dist = Math.hypot(dx, dy);
    const minDist = circle.r + obstacle.r;

    if (dist >= minDist) {
      return { hit: false, dx: 0, dy: 0 };
    }

    if (dist === 0) {
      return { hit: true, dx: minDist, dy: 0 };
    }

    const push = minDist - dist;
    return {
      hit: true,
      dx: (dx / dist) * push,
      dy: (dy / dist) * push,
    };
  }

  /**
   * Push a circle out of a static axis-aligned rectangle.
   * Returns { hit, dx, dy }.
   */
  function resolveCircleVsRect(circle, rect) {
    const closestX = Math.max(rect.x, Math.min(circle.x, rect.x + rect.w));
    const closestY = Math.max(rect.y, Math.min(circle.y, rect.y + rect.h));
    const dx = circle.x - closestX;
    const dy = circle.y - closestY;
    const dist = Math.hypot(dx, dy);

    if (dist >= circle.r) {
      return { hit: false, dx: 0, dy: 0 };
    }

    if (dist === 0) {
      return { hit: true, dx: 0, dy: -circle.r };
    }

    const push = circle.r - dist;
    return {
      hit: true,
      dx: (dx / dist) * push,
      dy: (dy / dist) * push,
    };
  }

  /**
   * Check player collision bounds against all active storm cell hazards.
   * Uses a fair inner core factor (0.92) so grazing outer fade wisps feels fair.
   * Returns array of colliding storm cell objects.
   */
  function checkStormHazardCollisions(playerBounds, hazards, coreScale = 0.92) {
    const hits = [];
    for (const h of hazards) {
      if (!h.active) continue;
      const hb = h.collisionBounds;
      const fairBounds = { x: hb.x, y: hb.y, r: hb.r * coreScale };
      if (circleVsCircle(playerBounds, fairBounds)) {
        hits.push(h);
      }
    }
    return hits;
  }

  /**
   * Check which visible, unlocked shelter safe zones contain the player center.
   */
  function checkSafeZoneMembership(playerPos, shelters) {
    const inside = [];
    for (const s of shelters) {
      if (!s.visibility.visible || s.state === "locked") continue;
      const dx = playerPos.x - s.safeZone.x;
      const dy = playerPos.y - s.safeZone.y;
      if (Math.hypot(dx, dy) <= s.safeZone.radius) {
        inside.push(s);
      }
    }
    return inside;
  }

  /**
   * Resolve player overlaps against static rock (circle) and debris (rotated rect) obstacles.
   * Runs 2 solver iterations so the player slides cleanly along edges without squeezing through.
   */
  function resolveObstacleCollisions(player, obstacles, syncBoundsFn, iterations = 2) {
    let anyHit = false;
    for (let iter = 0; iter < iterations; iter++) {
      let passHit = false;
      for (const obs of obstacles) {
        if (obs.type === "rock") {
          const res = resolveCircleVsCircle(player.collisionBounds, obs);
          if (res.hit) {
            player.position.x += res.dx;
            player.position.y += res.dy;
            if (syncBoundsFn) syncBoundsFn(player);
            passHit = true;
            anyHit = true;
          }
        } else {
          // Rotate player center into debris local space, resolve as AABB, rotate back
          const cos = Math.cos(-obs.angle);
          const sin = Math.sin(-obs.angle);
          const tx = player.position.x - obs.x;
          const ty = player.position.y - obs.y;
          const localCircle = {
            x: tx * cos - ty * sin,
            y: tx * sin + ty * cos,
            r: player.dimensions.r,
          };
          const localRect = { x: -obs.w / 2, y: -obs.h / 2, w: obs.w, h: obs.h };
          const res = resolveCircleVsRect(localCircle, localRect);
          if (res.hit) {
            const rCos = Math.cos(obs.angle);
            const rSin = Math.sin(obs.angle);
            player.position.x += res.dx * rCos - res.dy * rSin;
            player.position.y += res.dx * rSin + res.dy * rCos;
            if (syncBoundsFn) syncBoundsFn(player);
            passHit = true;
            anyHit = true;
          }
        }
      }
      if (!passHit) break;
    }
    return anyHit;
  }

  window.StormCollision = Object.freeze({
    circleVsCircle,
    circleVsRect,
    circleVsRotatedRect,
    resolveCircleVsCircle,
    resolveCircleVsRect,
    checkStormHazardCollisions,
    checkSafeZoneMembership,
    resolveObstacleCollisions,
  });
})();
