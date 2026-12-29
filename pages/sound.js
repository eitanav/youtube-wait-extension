// Quiet sounds, made here from noise and sine waves. No audio files.
globalThis.WaitSound = (() => {
  let ac = null, out = null, stopNow = null;
  const context = () => {
    if (!ac) { ac = new AudioContext(); out = ac.createGain(); out.connect(ac.destination); }
    if (ac.state === "suspended") ac.resume();
    return ac;
  };
  function noise(brown) {
    const buf = ac.createBuffer(1, ac.sampleRate * 4, ac.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      last = brown ? (last + 0.02 * w) / 1.02 : w;
      d[i] = brown ? last * 3.2 : w * 0.5;
    }
    const src = ac.createBufferSource();
    src.buffer = buf; src.loop = true;
    return src;
  }
  function filter(type, frequency, Q = 0.7) {
    const f = ac.createBiquadFilter();
    f.type = type; f.frequency.value = frequency; f.Q.value = Q;
    return f;
  }
  function sway(param, base, depth, hz) {
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.frequency.value = hz; g.gain.value = depth; param.value = base;
    osc.connect(g).connect(param); osc.start();
    return osc;
  }
  const SCENES = {
    water() {
      const src = noise(true), f = filter("lowpass", 520), g = ac.createGain();
      src.connect(f).connect(g).connect(out); src.start();
      return [src, sway(g.gain, 0.55, 0.25, 0.11), sway(f.frequency, 520, 200, 0.07)];
    },
    rain() {
      const src = noise(false), f = filter("bandpass", 2600, 0.5), g = ac.createGain();
      g.gain.value = 0.28; src.connect(f).connect(g).connect(out); src.start();
      const low = noise(true), lg = ac.createGain(); lg.gain.value = 0.35; low.connect(lg).connect(out); low.start();
      return [src, low];
    },
    night() {
      const parts = SCENES.water();
      for (const [hz, pulse, level] of [[4300, 15, 0.012], [4720, 11, 0.009]]) {
        const o = ac.createOscillator(), g = ac.createGain(), slow = ac.createGain();
        o.frequency.value = hz; o.connect(g).connect(slow).connect(out); o.start();
        parts.push(o, sway(g.gain, level, level, pulse), sway(slow.gain, 0.5, 0.5, 0.23 + pulse / 100));
      }
      return parts;
    },
  };
  return {
    play(kind, volume) {
      this.stop();
      if (!SCENES[kind]) return;
      context();
      out.gain.setValueAtTime(0, ac.currentTime);
      out.gain.linearRampToValueAtTime(volume / 100, ac.currentTime + 1.5);
      const parts = SCENES[kind]();
      stopNow = () => parts.forEach((p) => { try { p.stop(); } catch { /* already stopped */ } });
    },
    stop() { stopNow?.(); stopNow = null; },
    bell(volume) {
      context();
      const g = ac.createGain(); g.connect(ac.destination);
      for (const [ratio, level] of [[1, 0.5], [2.01, 0.22], [2.99, 0.12], [4.2, 0.06]]) {
        const o = ac.createOscillator(), e = ac.createGain();
        o.frequency.value = 528 * ratio; o.connect(e).connect(g);
        e.gain.setValueAtTime((level * volume) / 100, ac.currentTime);
        e.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 3 / ratio + 0.6);
        o.start(); o.stop(ac.currentTime + 4);
      }
    },
    quack(volume) {
      context();
      for (const at of [0, 0.22]) {
        const o = ac.createOscillator(), f = filter("bandpass", 1100, 3), e = ac.createGain(), t = ac.currentTime + at;
        o.type = "sawtooth"; o.frequency.setValueAtTime(330, t); o.frequency.exponentialRampToValueAtTime(190, t + 0.15);
        e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime((0.5 * volume) / 100, t + 0.02); e.gain.linearRampToValueAtTime(0, t + 0.17);
        o.connect(f).connect(e).connect(ac.destination); o.start(t); o.stop(t + 0.2);
      }
    },
  };
})();
