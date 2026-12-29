(() => {
  "use strict";

  let audioCtx = null;
  let enabled = true;

  function ensureContext() {
    if (!enabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "sine", volume = 0.08, delay = 0) {
    const ctx = ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playCheckpoint() {
    playTone(523.25, 0.14, "triangle", 0.09, 0);
    playTone(659.25, 0.22, "triangle", 0.09, 0.09);
  }

  function playLevelComplete() {
    playTone(523.25, 0.15, "triangle", 0.09, 0);
    playTone(659.25, 0.15, "triangle", 0.09, 0.1);
    playTone(783.99, 0.28, "triangle", 0.1, 0.2);
  }

  function playGameOver() {
    playTone(220, 0.22, "sawtooth", 0.06, 0);
    playTone(155.56, 0.32, "sawtooth", 0.06, 0.14);
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    return enabled;
  }

  function isEnabled() {
    return enabled;
  }

  window.StormAudio = Object.freeze({
    playCheckpoint,
    playLevelComplete,
    playGameOver,
    setEnabled,
    isEnabled,
  });
})();
