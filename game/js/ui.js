/**
 * DOM HUD, menus, tutorial prompts, and settings. No game simulation lives here.
 */
export function createUI(root) {
  const $ = (id) => root.querySelector(`#${id}`);
  const els = {
    hud: $("hud"),
    score: $("scoreValue"),
    coins: $("coinValue"),
    dist: $("distValue"),
    multi: $("multiValue"),
    best: $("bestValue"),
    menuBest: $("menuBest"),
    power: $("powerRow"),
    turn: $("turnPrompt"),
    tutorial: $("tutorial"),
    menu: $("menu"),
    pause: $("pausePanel"),
    over: $("overPanel"),
    overScore: $("overScore"),
    overBest: $("overBest"),
    overDist: $("overDist"),
    overCoins: $("overCoins"),
    overGems: $("overGems"),
    newBest: $("newBest"),
    muteBtn: $("muteBtn"),
    pauseBtn: $("pauseBtn"),
    quality: $("qualitySelect"),
    motion: $("motionToggle"),
    fallback: $("fallback"),
    error: $("errorPanel"),
    errorText: $("errorText"),
    fps: $("fpsMeter"),
  };

  function show(el, on) {
    if (!el) return;
    el.hidden = !on;
  }

  return {
    els,
    setHud(state) {
      els.score.textContent = String(Math.floor(state.score));
      els.coins.textContent = String(state.coins);
      els.dist.textContent = `${Math.floor(state.distance)} m`;
      els.multi.textContent = `x${state.multiplier}`;
    },
    setBest(best) {
      els.best.textContent = String(best);
      els.menuBest.textContent = String(best);
    },
    setPowers(state) {
      const bits = [];
      if (state.magnetT > 0) bits.push(`Magnet ${state.magnetT.toFixed(1)}s`);
      if (state.shieldT > 0) bits.push("Shield");
      if (state.boostT > 0) bits.push(`Boost ${state.boostT.toFixed(1)}s`);
      if (state.multiT > 0) bits.push(`Score x2 ${state.multiT.toFixed(1)}s`);
      els.power.textContent = bits.join(" · ");
    },
    setTurn(kind) {
      if (!kind) {
        show(els.turn, false);
        return;
      }
      els.turn.hidden = false;
      els.turn.textContent = kind === "left" ? "TURN LEFT" : "TURN RIGHT";
      els.turn.dataset.dir = kind;
    },
    setTutorial(text) {
      if (!text) {
        show(els.tutorial, false);
        return;
      }
      els.tutorial.hidden = false;
      els.tutorial.textContent = text;
    },
    showMenu(on) { show(els.menu, on); },
    showHud(on) {
      show(els.hud, on);
      show(els.pauseBtn, on);
      const pad = root.querySelector("#touchPad");
      if (pad) pad.hidden = !on;
    },
    showPause(on) { show(els.pause, on); },
    showOver(stats) {
      show(els.over, true);
      els.overScore.textContent = String(Math.floor(stats.score));
      els.overBest.textContent = String(stats.best);
      els.overDist.textContent = `${Math.floor(stats.distance)} m`;
      els.overCoins.textContent = String(stats.coins);
      els.overGems.textContent = String(stats.gems);
      show(els.newBest, stats.isNewBest);
    },
    hideOver() { show(els.over, false); },
    setMuted(muted) {
      els.muteBtn.setAttribute("aria-pressed", muted ? "true" : "false");
      els.muteBtn.textContent = muted ? "Sound off" : "Sound on";
    },
    setQuality(value) { els.quality.value = value; },
    setMotion(on) { els.motion.checked = on; },
    showFallback(on) { show(els.fallback, on); },
    showError(message) {
      els.error.hidden = false;
      els.errorText.textContent = message;
    },
    setFps(text) {
      if (els.fps) els.fps.textContent = text;
    },
  };
}
