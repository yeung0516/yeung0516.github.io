/**
 * Synthesized Web Audio music and SFX. Unlocked on the first user gesture.
 */
export function createAudio() {
  let ctx = null;
  let master = null;
  let musicGain = null;
  let sfxGain = null;
  let muted = false;
  let musicTimer = 0;
  let step = 0;
  let playingMusic = false;
  let unlocked = false;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    musicGain = ctx.createGain();
    sfxGain = ctx.createGain();
    musicGain.gain.value = 0.22;
    sfxGain.gain.value = 0.55;
    master.gain.value = muted ? 0 : 1;
    musicGain.connect(master);
    sfxGain.connect(master);
    master.connect(ctx.destination);
    return ctx;
  }

  async function unlock() {
    const audio = ensure();
    if (!audio) return;
    if (audio.state === "suspended") {
      try {
        await audio.resume();
      } catch {
        return;
      }
    }
    unlocked = audio.state === "running";
  }

  function envGain(duration, peak, dest) {
    const g = ctx.createGain();
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    g.connect(dest);
    return g;
  }

  function tone(freq, duration, type, peak, dest) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = envGain(duration, peak, dest);
    osc.connect(g);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  }

  function noiseBurst(duration, peak, hpFreq) {
    if (!ctx || muted) return;
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = hpFreq;
    const g = envGain(duration, peak, sfxGain);
    src.connect(filter);
    filter.connect(g);
    src.start();
  }

  const PENTA = [196, 220, 247, 294, 330, 392, 440, 494];

  function tickMusic() {
    if (!ctx || !playingMusic || muted) return;
    const t = step % 16;
    if (t % 4 === 0) tone(98, 0.18, "triangle", 0.18, musicGain);
    if (t % 2 === 0) tone(PENTA[(step * 3) % PENTA.length] * 0.5, 0.12, "sine", 0.08, musicGain);
    if (t === 0 || t === 7 || t === 10) {
      tone(PENTA[(step + 2) % PENTA.length], 0.16, "triangle", 0.07, musicGain);
    }
    if (t % 2 === 1) noiseHat();
    step += 1;
  }

  function noiseHat() {
    if (!ctx || muted) return;
    const length = Math.floor(ctx.sampleRate * 0.04);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 0.05;
    src.connect(g);
    g.connect(musicGain);
    src.start();
  }

  function startMusic() {
    if (!ensure()) return;
    playingMusic = true;
    if (!musicTimer) {
      musicTimer = window.setInterval(tickMusic, 180);
    }
  }

  function stopMusic() {
    playingMusic = false;
    if (musicTimer) {
      window.clearInterval(musicTimer);
      musicTimer = 0;
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
    if (master) master.gain.value = muted ? 0 : 1;
    if (muted) stopMusic();
  }

  return {
    unlock,
    startMusic,
    stopMusic,
    setMuted,
    isMuted: () => muted,
    isUnlocked: () => unlocked,
    coin() {
      tone(880, 0.09, "sine", 0.22, sfxGain);
      tone(1320, 0.12, "triangle", 0.12, sfxGain);
    },
    gem() {
      tone(660, 0.1, "sine", 0.2, sfxGain);
      tone(990, 0.14, "triangle", 0.16, sfxGain);
      tone(1320, 0.18, "sine", 0.1, sfxGain);
    },
    jump() {
      tone(240, 0.12, "sine", 0.16, sfxGain);
      noiseBurst(0.08, 0.08, 800);
    },
    slide() {
      noiseBurst(0.18, 0.16, 400);
    },
    land() {
      tone(90, 0.08, "sine", 0.12, sfxGain);
    },
    lane() {
      tone(320, 0.06, "triangle", 0.08, sfxGain);
    },
    turn() {
      tone(180, 0.16, "sawtooth", 0.08, sfxGain);
      tone(360, 0.12, "triangle", 0.1, sfxGain);
    },
    power() {
      tone(392, 0.1, "sine", 0.16, sfxGain);
      tone(523, 0.12, "sine", 0.14, sfxGain);
      tone(659, 0.16, "sine", 0.12, sfxGain);
    },
    stumble() {
      tone(110, 0.2, "square", 0.1, sfxGain);
      noiseBurst(0.16, 0.18, 200);
    },
    crash() {
      tone(70, 0.4, "sawtooth", 0.18, sfxGain);
      noiseBurst(0.35, 0.28, 80);
    },
    click() {
      tone(520, 0.05, "triangle", 0.1, sfxGain);
    },
    dispose() {
      stopMusic();
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
