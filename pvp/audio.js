export function createAudio() {
  let ctx = null;
  let muted = false;

  function ensure() {
    if (!ctx) {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, duration, type = "sine", gain = 0.08) {
    if (muted) return;
    const audio = ensure();
    if (!audio) return;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    amp.gain.value = gain;
    osc.connect(amp);
    amp.connect(audio.destination);
    const now = audio.currentTime;
    amp.gain.setValueAtTime(gain, now);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.start(now);
    osc.stop(now + duration);
  }

  return {
    unlock: ensure,
    setMuted(value) {
      muted = Boolean(value);
    },
    isMuted() {
      return muted;
    },
    pop() {
      tone(740, 0.12, "triangle", 0.09);
    },
    storm() {
      tone(160, 0.18, "sawtooth", 0.05);
    },
    drum() {
      tone(180, 0.1, "square", 0.07);
      tone(90, 0.16, "sine", 0.06);
    },
    beat() {
      tone(520, 0.06, "sine", 0.04);
    },
    win() {
      tone(523, 0.12, "triangle", 0.07);
      setTimeout(() => tone(659, 0.12, "triangle", 0.07), 90);
      setTimeout(() => tone(784, 0.18, "triangle", 0.07), 180);
    },
    tap() {
      tone(420, 0.05, "sine", 0.04);
    },
  };
}
