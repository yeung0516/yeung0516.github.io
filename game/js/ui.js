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
      els.dist.textContent = `${Math.floor(state.distance)} 米`;
      els.multi.textContent = `x${state.multiplier}`;
    },
    setBest(best) {
      els.best.textContent = String(best);
      els.menuBest.textContent = String(best);
    },
    setPowers(state) {
      const bits = [];
      if (state.magnetT > 0) bits.push(`磁石 ${state.magnetT.toFixed(1)}秒`);
      if (state.shieldT > 0) bits.push("保護罩");
      if (state.boostT > 0) bits.push(`加速 ${state.boostT.toFixed(1)}秒`);
      if (state.multiT > 0) bits.push(`雙倍分數 ${state.multiT.toFixed(1)}秒`);
      els.power.textContent = bits.join(" · ");
    },
    setTurn(kind) {
      if (!kind) {
        show(els.turn, false);
        return;
      }
      els.turn.hidden = false;
      els.turn.textContent = kind === "left" ? "轉左！" : "轉右！";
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
      els.overDist.textContent = `${Math.floor(stats.distance)} 米`;
      els.overCoins.textContent = String(stats.coins);
      els.overGems.textContent = String(stats.gems);
      show(els.newBest, stats.isNewBest);
    },
    hideOver() { show(els.over, false); },
    setMuted(muted) {
      els.muteBtn.setAttribute("aria-pressed", muted ? "true" : "false");
      els.muteBtn.setAttribute("aria-label", muted ? "音效關" : "音效開");
      els.muteBtn.textContent = muted ? "音效關" : "音效開";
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
