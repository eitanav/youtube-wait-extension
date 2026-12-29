// The lake. Moving the mouse disturbs it; sitting still lets it settle until
// the number is reflected cleanly. Ducks, lanterns and visitors live here too.
(() => {
  const canvas = document.getElementById("water");
  const ctx = canvas.getContext("2d");
  const mirror = document.createElement("canvas");
  const mctx = mirror.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const TAU = Math.PI * 2;

  let W = 0, H = 0, dpr = 1;
  let colors = {};
  let sky = "day";
  let horizon = 0.8, horizonTo = 0.8;
  let stir = 0;            // 0 = mirror, 1 = broken up
  let rings = [];
  let number = null;       // the text on the waterline
  let breath = null;       // 0..1, the circle of the breathing exercise
  let flipped = false;
  let disc = { x: 0.2, y: 0.3, r: 0.07, face: "" };
  let mirrorDirty = true;
  let frame = 0;
  let calmOnly = false;
  let life = { ducks: 0, boats: 0 };
  let weather = "none";
  let drops = [];
  let parade = { x: -60, dir: 1 };
  let bigDuck = null, visitor = null, fish = null, star = null, stone = null;
  let lost = 0;            // text column that the sun must not cover

  const calm = () => calmOnly || reduced.matches;
  const seeded = (i, k = 1) => { const s = Math.sin(i * 91.7 * k + k * 13.1) * 43758.5453; return s - Math.floor(s); };
  const dark = () => ["dusk", "night", "aurora", "neon"].includes(sky);

  function readColors() {
    const s = getComputedStyle(document.documentElement);
    for (const k of ["sky-1", "sky-2", "sky-3", "water-1", "water-2", "disc", "glint", "ink", "duck", "duckling", "beak", "paper"]) {
      colors[k] = s.getPropertyValue("--" + k).trim();
    }
    mirrorDirty = true;
  }

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    mirrorDirty = true;
    kick();
  }

  // ===== What stands on the waterline =====
  const numberSize = () => Math.min(H * 0.46, W * (String(number).length > 2 ? 0.32 : 0.44));
  function drawNumber(c, hy, alpha) {
    if (number === null) return;
    c.save();
    c.font = `700 ${numberSize()}px ${getComputedStyle(document.body).fontFamily}`;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.globalAlpha = alpha;
    c.fillStyle = colors.ink;
    const m = c.measureText(number);
    if (sky === "neon") { c.shadowColor = colors.ink; c.shadowBlur = 26 * dpr; }
    if (flipped) { c.translate(0, hy - m.actualBoundingBoxAscent / 2); c.scale(1, -1); c.fillText(number, W / 2, m.actualBoundingBoxAscent / 2); }
    else c.fillText(number, W / 2, hy - Math.max(0, m.actualBoundingBoxDescent) * 0.5); // round digits dip a little
    c.restore();
  }
  function drawBreath(c, hy, alpha) {
    if (breath === null) return;
    const r = Math.min(H * 0.23, W * 0.2) * (0.35 + 0.65 * breath);
    c.globalAlpha = alpha;
    c.fillStyle = colors.ink;
    c.beginPath(); c.arc(W / 2, hy - r, r, 0, TAU); c.fill();
    c.globalAlpha = 1;
  }

  const discRadius = () => disc.r * Math.min(W, H * 1.4);
  const discY = () => (disc.y / 0.8) * horizon * H; // its height is a share of the sky, wherever the waterline is
  const discShown = () => number !== null || breath !== null || !lost || (W - lost) / 2 >= W * 0.085 + discRadius() + 12;
  function drawDisc(c, alpha) {
    if (!discShown()) return;
    const r = discRadius(), x = disc.x * W, y = discY();
    c.globalAlpha = alpha;
    c.fillStyle = colors.disc;
    if (sky === "neon") {
      c.strokeStyle = colors.disc; c.lineWidth = r * 0.12;
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
      c.beginPath(); c.moveTo(x - r * 0.3, y - r * 0.42); c.lineTo(x + r * 0.5, y); c.lineTo(x - r * 0.3, y + r * 0.42); c.fill();
    } else {
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    }
    if (disc.face === "shades") {
      c.fillStyle = "#1b2430"; c.strokeStyle = "#1b2430"; c.lineWidth = r * 0.07;
      for (const s of [-1, 1]) { c.beginPath(); c.roundRect(x + s * r * 0.4 - r * 0.32, y - r * 0.3, r * 0.64, r * 0.42, r * 0.14); c.fill(); }
      c.beginPath(); c.moveTo(x - r * 0.95, y - r * 0.25); c.lineTo(x + r * 0.95, y - r * 0.25); c.stroke();
      c.beginPath(); c.arc(x, y + r * 0.22, r * 0.36, 0.2, Math.PI - 0.2); c.stroke();
    }
    if (disc.face === "awake") {
      c.fillStyle = "#5d6b7c"; c.strokeStyle = "#5d6b7c"; c.lineWidth = r * 0.06;
      for (const s of [-1, 1]) { c.beginPath(); c.arc(x + s * r * 0.34, y - r * 0.1, r * 0.08, 0, TAU); c.fill(); }
      c.beginPath(); c.arc(x, y + r * 0.34, r * 0.13, 0, TAU); c.stroke();
    }
    c.globalAlpha = 1;
  }

  // Drawn upside down once, then sliced every frame.
  function drawMirror(hy) {
    mirror.width = W * dpr; mirror.height = Math.max(1, Math.ceil(H - hy) * dpr);
    mctx.setTransform(dpr, 0, 0, -dpr, 0, hy * dpr);
    drawDisc(mctx, 0.55);
    drawBreath(mctx, hy, 0.55);
    drawNumber(mctx, hy, 0.6);
    mirrorDirty = false;
  }

  // ===== Things that float: drawn with their own faint reflection =====
  function floating(x, y, scale, dir, paint) {
    for (const up of [false, true]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale * dir, up ? scale : -scale * 0.7);
      ctx.globalAlpha = up ? 1 : 0.22;
      paint(ctx, up);
      ctx.restore();
    }
  }
  const duckShape = (body) => (c) => {
    c.fillStyle = body;
    c.beginPath(); // body with a raised tail, facing right
    c.moveTo(-17, -9); c.quadraticCurveTo(-13, -5, -8, -7); c.quadraticCurveTo(2, -12, 10, -7);
    c.quadraticCurveTo(17, -2, 10, 2); c.lineTo(-10, 2); c.quadraticCurveTo(-18, 0, -17, -9); c.fill();
    c.beginPath(); c.moveTo(5, -6); c.lineTo(6, -16); c.lineTo(13, -14); c.lineTo(13, -4); c.fill();
    c.beginPath(); c.arc(9.5, -17, 5.6, 0, TAU); c.fill();
    c.fillStyle = colors.beak;
    c.beginPath(); c.moveTo(14, -18.5); c.lineTo(21, -15.8); c.lineTo(14, -14.2); c.fill();
    c.fillStyle = "#1b2430"; c.beginPath(); c.arc(11, -18.4, 1, 0, TAU); c.fill();
    c.strokeStyle = "#00000026"; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(-9, -4); c.quadraticCurveTo(-2, 0, 5, -4); c.stroke();
  };
  const paperBoat = (c) => {
    c.fillStyle = colors.paper;
    c.beginPath(); c.moveTo(-13, -6); c.lineTo(13, -6); c.lineTo(8, 1); c.lineTo(-8, 1); c.fill();
    c.globalAlpha *= 0.82;
    c.beginPath(); c.moveTo(-6, -6); c.lineTo(0, -15); c.lineTo(6, -6); c.fill();
  };
  const lantern = (c, up) => {
    if (up) {
      const g = c.createRadialGradient(0, -9, 1, 0, -9, 34);
      g.addColorStop(0, "#ffd89a88"); g.addColorStop(1, "#ffb45a00");
      c.fillStyle = g; c.fillRect(-34, -43, 68, 68);
    }
    c.fillStyle = "#ffcf87"; c.beginPath(); c.roundRect(-7, -17, 14, 17, 2.5); c.fill();
    c.fillStyle = "#fff3d6"; c.beginPath(); c.ellipse(0, -7, 2.6, 4.6, 0, 0, TAU); c.fill();
    c.fillStyle = "#7a4a34"; c.fillRect(-9, -1, 18, 2);
  };
  const sailBoat = (c) => {
    c.fillStyle = "#ffc98a"; c.beginPath(); c.moveTo(-9, -44); c.lineTo(20, -9); c.lineTo(-9, -9); c.fill();
    c.fillStyle = dark() ? "#cfd9e6" : "#7a4a34"; c.beginPath(); c.moveTo(-22, -7); c.lineTo(24, -7); c.lineTo(16, 3); c.lineTo(-15, 3); c.fill();
  };
  const nessie = (c) => {
    c.fillStyle = dark() ? "#0a1a22" : "#1f4a4c";
    for (const [x, r] of [[-46, 9], [-22, 13], [6, 12]]) { c.beginPath(); c.arc(x, 2, r, Math.PI, 0); c.fill(); }
    c.beginPath(); c.moveTo(24, 2); c.quadraticCurveTo(30, -20, 27, -34); c.quadraticCurveTo(30, -45, 42, -42); c.quadraticCurveTo(52, -38, 50, -33);
    c.quadraticCurveTo(42, -32, 38, -33); c.quadraticCurveTo(44, -14, 42, 2); c.fill();
    c.fillStyle = "#fff"; c.beginPath(); c.arc(38, -38, 2, 0, TAU); c.fill();
  };

  function drawLife(now, hy, dt) {
    const depth = H - hy, t = now / 1000;
    for (let i = 0; i < life.boats; i++) {
      const d = 0.1 + 0.5 * seeded(i, 3);
      const x = ((seeded(i, 7) + (calm() ? 0 : t * 0.0016 * (0.5 + seeded(i, 5)))) % 1.06 - 0.03) * W;
      const y = hy + depth * d + (calm() ? 0 : Math.sin(t * 0.9 + i) * 1.5);
      floating(x, y, 0.55 + d * 0.9, i % 2 ? 1 : -1, dark() && sky !== "neon" ? lantern : paperBoat);
    }
    if (life.ducks > 0) {
      if (!calm()) parade.x += parade.dir * dt * 15;
      const span = life.ducks * 27 + 60;
      if (parade.x > W + span) parade = { x: W + 40, dir: -1 };
      if (parade.x < -span) parade = { x: -40, dir: 1 };
      const y = hy + depth * 0.3;
      const bob = (i) => (calm() ? 0 : Math.sin(t * 2.2 + i * 1.1) * 1.4);
      for (let i = life.ducks; i > 0; i--) floating(parade.x - parade.dir * (22 + i * 25), y + bob(i), 0.72, parade.dir, duckShape(colors.duckling));
      floating(parade.x, y + bob(0), 1.35, parade.dir, duckShape(colors.duck));
    }
    if (bigDuck) {
      bigDuck.x += dt * W * 0.16;
      floating(bigDuck.x, hy + depth * 0.45, Math.min(W, H) / 60, 1, duckShape(colors.duckling));
      if (bigDuck.x > W * 1.3) bigDuck = null;
    }
    if (visitor) {
      visitor.age += dt;
      const { kind, age } = visitor;
      const y = hy + depth * (kind === "boat" ? 0.06 : 0.2);
      if (kind === "boat") {
        visitor.x += dt * 20;
        floating(visitor.x, y, 0.9, 1, sailBoat);
        if (visitor.x > W + 60) visitor = null;
      } else {
        const up = Math.min(1, age / 2.5, (12 - age) / 2.5);
        if (up <= 0 && age > 1) visitor = null;
        else {
          ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, y); ctx.clip();
          ctx.translate(visitor.x + age * 7, y + (1 - up) * 55); nessie(ctx); ctx.restore();
          if (Math.random() < dt * 3) rings.push({ x: visitor.x + age * 7 + 20, y, t0: now });
        }
      }
    }
    if (fish) {
      fish.age += dt;
      const p = fish.age / 0.95;
      if (p >= 1) { rings.push({ x: fish.x + 70, y: fish.y, t0: now }); fish = null; }
      else {
        ctx.save(); ctx.translate(fish.x + p * 70, fish.y - Math.sin(p * Math.PI) * 74); ctx.rotate(-0.9 + p * 1.8);
        ctx.fillStyle = colors.glint; ctx.beginPath(); ctx.ellipse(0, 0, 13, 5, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(-20, -6); ctx.lineTo(-20, 6); ctx.fill(); ctx.restore();
      }
    }
  }

  // ===== Skipping a stone (on the "My lake" page) =====
  function drawStone(now, hy, dt) {
    if (!stone) return;
    const s = stone;
    s.age += dt;
    const hop = s.hops[s.i];
    const p = Math.min(1, s.age / hop.time);
    const x = s.x + hop.dx * p, y = s.y + hop.dy * p;
    const scale = 0.35 + 0.9 * Math.max(0, (y - hy) / (H - hy));
    ctx.fillStyle = dark() ? "#aebccb" : "#2b3a42";
    ctx.beginPath(); ctx.ellipse(x, y - Math.sin(p * Math.PI) * hop.h, 9 * scale, 5 * scale, 0, 0, TAU); ctx.fill();
    if (p < 1) return;
    [s.x, s.y, s.age] = [x, y, 0];
    rings.push({ x, y, t0: now, size: scale });
    s.i += 1;
    s.onHop?.(s.i);
    if (s.i >= s.hops.length || x < -20 || x > W + 20) { const n = s.i, done = s.onDone; stone = null; done?.(n); }
  }

  // ===== Sky extras =====
  function drawSkyExtras(t, hy, dt) {
    if (["night", "aurora"].includes(sky)) {
      ctx.fillStyle = "#fff";
      for (let i = 0; i < 80; i++) {
        ctx.globalAlpha = 0.18 + 0.4 * Math.abs(Math.sin(t * 0.6 + i * 2.4)) * seeded(i, 2);
        const r = 0.6 + seeded(i, 4) * 0.9;
        ctx.beginPath(); ctx.arc(seeded(i, 1) * W, seeded(i, 6) * hy * 0.85, r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (sky === "aurora") {
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      for (const [n, color] of [[0, "60,220,160"], [1, "70,170,220"], [2, "150,110,220"]]) {
        const top = hy * (0.1 + n * 0.09), tall = hy * 0.62;
        const g = ctx.createLinearGradient(0, top, 0, top + tall);
        g.addColorStop(0, `rgba(${color},0)`); g.addColorStop(0.45, `rgba(${color},.2)`); g.addColorStop(1, `rgba(${color},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        const wave = (x) => Math.sin(x * 0.004 + t * 0.12 + n * 2) * 36 + Math.sin(x * 0.011 - t * 0.2 + n) * 14;
        ctx.moveTo(0, top + wave(0));
        for (let x = 0; x <= W; x += 24) ctx.lineTo(x, top + wave(x));
        for (let x = W; x >= 0; x -= 24) ctx.lineTo(x, top + tall + wave(x) * 0.6);
        ctx.fill();
      }
      ctx.restore();
    }
    if (star) {
      star.age += dt;
      const p = star.age / 0.9;
      if (p >= 1) star = null;
      else {
        const x = star.x + p * 260, y = star.y + p * 90;
        const g = ctx.createLinearGradient(x - 90, y - 31, x, y);
        g.addColorStop(0, "#ffffff00"); g.addColorStop(1, "#ffffff");
        ctx.globalAlpha = 1 - p; ctx.strokeStyle = g; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x - 90, y - 31); ctx.lineTo(x, y); ctx.stroke(); ctx.globalAlpha = 1;
      }
    }
  }

  function drawWeather(now, hy, dt) {
    if (weather === "none" || calm()) return;
    const snow = weather === "snow";
    while (drops.length < (snow ? 110 : 130)) drops.push({ x: Math.random() * W, y: Math.random() * H, z: Math.random(), end: hy + Math.random() * (H - hy) });
    ctx.strokeStyle = colors.glint; ctx.fillStyle = snow ? "#ffffff" : colors.glint;
    for (const d of drops) {
      d.y += dt * (snow ? 40 + 50 * d.z : 620 + 420 * d.z);
      if (snow) d.x += Math.sin(now / 900 + d.z * 20) * dt * 22;
      if (d.y > d.end) {
        if (!snow && Math.random() < 0.3) rings.push({ x: d.x, y: d.end, t0: now, size: 0.12 });
        d.y = -20; d.x = Math.random() * W; d.end = hy + Math.random() * (H - hy);
      }
      ctx.globalAlpha = snow ? 0.5 + 0.4 * d.z : 0.22 + 0.2 * d.z;
      ctx.beginPath();
      if (snow) { ctx.arc(d.x, d.y, 1.2 + 1.8 * d.z, 0, TAU); ctx.fill(); }
      else { ctx.lineWidth = 1; ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - 1.5, d.y + 13 + 8 * d.z); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }

  // ===== One frame =====
  function draw(now, dt) {
    const hy = Math.round(horizon * H);
    const t = calm() ? 0 : now / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const air = ctx.createLinearGradient(0, 0, 0, hy);
    air.addColorStop(0, colors["sky-1"]); air.addColorStop(0.62, colors["sky-2"]); air.addColorStop(1, colors["sky-3"]);
    ctx.fillStyle = air;
    ctx.fillRect(0, 0, W, hy);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, hy); ctx.clip();
    drawSkyExtras(t, hy, dt);
    drawDisc(ctx, 1);
    drawBreath(ctx, hy, 1);
    drawNumber(ctx, hy, 1);
    ctx.restore();

    const water = ctx.createLinearGradient(0, hy, 0, H);
    water.addColorStop(0, colors["water-1"]); water.addColorStop(1, colors["water-2"]);
    ctx.fillStyle = water;
    ctx.fillRect(0, hy, W, H - hy);

    if (mirrorDirty) drawMirror(hy);
    const depth = H - hy, step = 2;
    for (let y = 0; y < depth; y += step) {
      const d = y / depth;
      const reach = 0.3 + 1.4 * d + stir * (10 + 60 * d);
      const dx = Math.sin(y * (0.32 - 0.2 * d) + t * 2.1) * reach + Math.sin(y * 0.11 - t * 3.3) * reach * 0.6 * stir;
      ctx.globalAlpha = Math.max(0, 1 - d * 0.9);
      ctx.drawImage(mirror, 0, y * dpr, W * dpr, step * dpr, dx, hy + y, W, step);
    }
    ctx.globalAlpha = 1;

    ctx.strokeStyle = colors.glint;
    ctx.lineCap = "round";
    if (sky === "neon") {
      ctx.lineWidth = 1; ctx.globalAlpha = 0.35;
      for (let i = 0; i < 12; i++) { const y = hy + depth * (((i + (t * 0.25) % 1) / 12) ** 2); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      for (let i = -14; i <= 14; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * W * 0.035, hy); ctx.lineTo(W / 2 + i * W * 0.17, H); ctx.stroke(); }
      ctx.globalAlpha = 1;
    } else {
      // Glints: short level strokes, wider and further apart toward the viewer.
      for (let i = 0; i < 26; i++) {
        const d = ((i + 0.5) / 26) ** 1.7;
        const y = hy + d * depth;
        const x = seeded(i) * W + Math.sin(t * 0.35 + i) * 14;
        const len = (18 + 90 * d) * (0.75 + 0.25 * Math.sin(t * 0.8 + i * 2));
        ctx.globalAlpha = 0.16 + 0.14 * Math.sin(t * 0.7 + i * 1.7) ** 2;
        ctx.lineWidth = 1 + d * 1.4;
        ctx.beginPath(); ctx.moveTo(x - len / 2, y); ctx.lineTo(x + len / 2, y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    drawLife(now, hy, dt);
    drawStone(now, hy, dt);

    rings = rings.filter((r) => now - r.t0 < 2200);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, hy, W, depth); ctx.clip();
    ctx.strokeStyle = colors.glint;
    for (const r of rings) {
      const age = (now - r.t0) / 2200, size = r.size || 1;
      for (const lag of [0, 0.12]) {
        const a = age - lag;
        if (a <= 0) continue;
        ctx.globalAlpha = (1 - a) ** 2 * 0.7;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(r.x, r.y, (14 + a * 210) * size, (3 + a * 46) * size, 0, 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    drawWeather(now, hy, dt);
  }

  let last = 0;
  function loop(now) {
    frame = 0;
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    stir *= Math.exp(-dt * 1.5);
    if (Math.abs(horizonTo - horizon) > 0.0005) {
      horizon += (horizonTo - horizon) * (calm() ? 1 : 1 - Math.exp(-dt * 7));
      mirrorDirty = true;
    }
    draw(now, dt);
    if ((!calm() || stone || bigDuck || visitor || fish) && !document.hidden) frame = requestAnimationFrame(loop);
  }
  const kick = () => { if (!frame) frame = requestAnimationFrame(loop); };

  // Early and late the sun is low; at noon it is high. At night it's the moon.
  function setSky(date, scene = "auto") {
    const h = date.getHours() + date.getMinutes() / 60;
    sky = scene !== "auto" ? scene : h >= 5 && h < 8 ? "dawn" : h >= 8 && h < 17 ? "day" : h >= 17 && h < 20 ? "dusk" : "night";
    document.documentElement.dataset.sky = sky;
    const moon = sky === "night" || sky === "aurora";
    const fixed = { dawn: 0.2, day: 0.9, dusk: 0.16, night: 0.8, aurora: 0.95, neon: 0.85 };
    const arc = scene !== "auto" ? fixed[sky] : moon ? Math.sin((((h + 4) % 24) / 9) * Math.PI) : Math.sin(((h - 5) / 15) * Math.PI);
    disc.x = document.documentElement.dir === "rtl" ? 0.085 : 0.915;
    disc.y = 0.8 - Math.max(0, arc) * 0.55;
    disc.r = moon ? 0.042 : 0.056;
    readColors();
    kick();
  }

  addEventListener("resize", resize);
  document.addEventListener("visibilitychange", kick);
  reduced.addEventListener("change", kick);

  let lastRing = 0;
  globalThis.Water = {
    setSky,
    get sky() { return sky; },
    setHorizon(v) { horizonTo = v; kick(); },
    setNumber(v) { number = v === null ? null : String(v); mirrorDirty = true; kick(); },
    setBreath(v) { breath = v; mirrorDirty = true; kick(); },
    setText(width) { lost = width; mirrorDirty = true; kick(); },
    flip(on) { flipped = on; mirrorDirty = true; kick(); },
    configure({ ducks = 0, boats = 0, rain = "none", quiet = false }) {
      life = { ducks: Math.min(ducks, 14), boats: Math.min(boats, 24) };
      weather = rain; drops = [];
      calmOnly = quiet;
      parade = { x: W * 0.35, dir: 1 };
      kick();
    },
    summon(kind) {
      if (kind === "duck") bigDuck ||= { x: -W * 0.3 };
      if (kind === "boat") visitor ||= { kind, x: -50, age: 0 };
      if (kind === "nessie") visitor = { kind, x: W * (0.3 + Math.random() * 0.4), age: 0 };
      if (kind === "fish") fish ||= { x: W * (0.3 + Math.random() * 0.3), y: H * horizon + (H - H * horizon) * 0.35, age: 0 };
      if (kind === "star" && ["night", "aurora"].includes(sky)) star ||= { x: W * Math.random() * 0.6, y: H * 0.08 + Math.random() * H * 0.2, age: 0 };
      kick();
    },
    face(kind) { disc.face = kind; mirrorDirty = true; kick(); },
    // What is under this point: the sun or moon, a visitor, or nothing.
    hit(x, y) {
      if (discShown() && Math.hypot(x - disc.x * W, y - discY()) < discRadius() + 6) return "disc";
      if (visitor?.kind === "nessie" && Math.abs(x - visitor.x - visitor.age * 7) < 70 && Math.abs(y - H * horizon) < 90) return "nessie";
      return null;
    },
    disturb(x, y, strength) {
      stir = Math.min(1, stir + strength);
      const now = performance.now();
      if (!calm() && now - lastRing > 130) {
        lastRing = now;
        const hy = horizon * H;
        rings.push({ x, y: y > hy ? y : hy + (H - hy) * (0.12 + 0.5 * (y / hy)), t0: now });
      }
      kick();
    },
    // A quick, flat flick skips far. A slow or steep one sinks.
    throwStone(x, y, vx, vy, onHop, onDone) {
      if (stone) return false;
      const speed = Math.hypot(vx, vy);
      const steep = Math.min(1, Math.abs(Math.atan2(Math.abs(vy), Math.abs(vx))) / (Math.PI / 3));
      const quality = Math.min(1, speed / 2.6) * (1 - 0.75 * steep);
      const n = Math.max(1, Math.round(quality * 15 + Math.random() * 2.4 - 0.6));
      const hops = [];
      const hy = horizon * H;
      let reach = Math.min(W * 0.2, 40 + speed * 75), rise = 20 + 26 * quality;
      const far = Math.max(0, y - hy - 8);
      for (let i = 0; i < n; i++) {
        const k = 0.8 ** i;
        hops.push({ dx: Math.sign(vx || 1) * reach * k, dy: -far * 0.2 * k, h: rise * k, time: 0.16 + 0.3 * k });
      }
      stone = { x, y, i: 0, age: 0, hops, onHop, onDone };
      kick();
      return true;
    },
  };
  readColors();
  resize();
  document.fonts?.ready.then(() => { mirrorDirty = true; kick(); });
})();
