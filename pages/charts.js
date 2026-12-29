// Charts for the settings page. One hue, drawn as SVG, each with a tooltip
// that also opens from the keyboard.
globalThis.WaitCharts = (() => {
  const W = globalThis.Wait;
  const NS = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs, text) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

  // Wires a tooltip to every mark, and arrow keys between them.
  function tooltips(box, root, width, marks, i18n, columns = 1) {
    const tip = el("div", { className: "tip", hidden: true });
    tip.dir = i18n.dir;
    marks.forEach(({ node, x, y, big, small }, n) => {
      node.setAttribute("role", "img");
      node.setAttribute("aria-label", `${small}: ${big}`);
      node.setAttribute("tabindex", n === marks.length - 1 ? 0 : -1);
      const open = () => {
        tip.replaceChildren(el("b", { textContent: big }), small);
        tip.hidden = false;
        const scale = root.getBoundingClientRect().width / width;
        const half = tip.offsetWidth / 2;
        tip.style.left = Math.min(width * scale - half, Math.max(half, x * scale)) + "px";
        tip.style.top = y * scale - 8 + "px";
      };
      const close = () => { tip.hidden = true; };
      node.addEventListener("pointerenter", open);
      node.addEventListener("focus", open);
      node.addEventListener("pointerleave", close);
      node.addEventListener("blur", close);
      node.addEventListener("keydown", (e) => {
        const step = { ArrowLeft: -columns, ArrowRight: columns, ArrowUp: columns > 1 ? -1 : 0, ArrowDown: columns > 1 ? 1 : 0 }[e.key];
        if (step && marks[n + step]) { e.preventDefault(); marks[n + step].node.focus(); }
      });
    });
    box.replaceChildren(root, tip);
  }

  const locale = (i18n) => (i18n.lang === "he" ? "he-IL" : undefined);
  const dateOf = (key) => new Date(key + "T12:00:00");
  const shortDate = (key, i18n) => dateOf(key).toLocaleDateString(locale(i18n), { day: "numeric", month: "numeric" });
  const longDate = (key, i18n) => dateOf(key).toLocaleDateString(locale(i18n), { weekday: "long", day: "numeric", month: "long" });
  const dayName = (n, i18n, style = "short") => new Date(2026, 1, 1 + n, 12).toLocaleDateString(locale(i18n), { weekday: style }); // February 1, 2026 is a Sunday

  function days(box, list, goal, i18n) {
    const width = 820, height = 250, left = 46, bottom = 26, top = 26;
    const peak = Math.max(...list.map((d) => d.ms / W.MIN), goal, 10);
    const step = [5, 10, 15, 30, 60, 120, 180, 240, 360].find((s) => peak / s <= 4) || 480;
    const ceil = Math.ceil(peak / step) * step;
    const y = (min) => top + (height - top - bottom) * (1 - min / ceil);
    const band = (width - left) / list.length;
    const bar = Math.min(24, band - 6);
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}` });
    for (let v = 0; v <= ceil; v += step) {
      root.append(svg("line", { class: "grid", x1: left, x2: width, y1: y(v), y2: y(v) }));
      root.append(svg("text", { x: left - 8, y: y(v) + 4, "text-anchor": "end", direction: "ltr" }, v));
    }
    const marks = [];
    list.forEach((d, n) => {
      const min = d.ms / W.MIN, x = left + band * n + (band - bar) / 2;
      if (min > 0) {
        const h = Math.max(1.5, y(0) - y(min)), r = Math.min(4, h, bar / 2), yt = y(0) - h;
        root.append(svg("path", { class: "bar", d: `M${x} ${y(0)}V${yt + r}Q${x} ${yt} ${x + r} ${yt}H${x + bar - r}Q${x + bar} ${yt} ${x + bar} ${yt + r}V${y(0)}Z` }));
      }
      if ((list.length - 1 - n) % 7 === 0) root.append(svg("text", { x: x + bar / 2, y: height - 6, "text-anchor": "middle" }, shortDate(d.key, i18n)));
      marks.push({ node: svg("rect", { class: "hit", x: left + band * n, y: top, width: band, height: height - top - bottom }), x: left + band * (n + 0.5), y: y(min), big: i18n.duration(d.ms), small: longDate(d.key, i18n) });
    });
    if (goal) {
      root.append(svg("line", { class: "goal", x1: left, x2: width, y1: y(goal), y2: y(goal) }));
      root.append(svg("text", { class: "goal-name", x: left + 4, y: y(goal) - 6, direction: i18n.dir, "text-anchor": i18n.dir === "rtl" ? "end" : "start" }, i18n.t("stats.goal", { g: i18n.t("min", { n: goal }) })));
    }
    root.append(...marks.map((m) => m.node));
    tooltips(box, root, width, marks, i18n);
  }

  // More is darker. Zero is the empty track, so "nothing" is not a faint "something".
  const shade = (v, max) => (v <= 0 ? "var(--lake-soft)" : `color-mix(in oklab, var(--lake) ${Math.round(28 + 72 * Math.min(1, v / max))}%, var(--page))`);
  function key(i18n) {
    return el("div", { className: "key" }, i18n.t("stats.less"), ...[0, 0.05, 0.35, 0.65, 1].map((v) => { const i = el("i"); i.style.background = shade(v, 1); return i; }), i18n.t("stats.more"));
  }

  function hours(box, stats, settings, i18n) {
    const width = 820, left = 62, top = 22, w = (width - left) / 24, h = 26;
    const root = svg("svg", { viewBox: `0 0 ${width} ${top + h * 7}` });
    const sum = Array.from({ length: 7 }, () => Array(24).fill(0)), n = Array(7).fill(0);
    for (const k of W.lastDays(90, new Date(), settings.dayStart)) {
      if (k < (stats?.since || "9")) continue;
      const day = dateOf(k).getDay(), d = W.dayOf(stats, k);
      n[day] += 1;
      for (const [hour, ms] of Object.entries(d.hours)) sum[day][hour] += ms;
    }
    const avg = sum.map((row, d) => row.map((ms) => (n[d] ? ms / n[d] : 0)));
    const max = Math.max(1, ...avg.flat());
    for (let hour = 0; hour < 24; hour += 3) root.append(svg("text", { x: left + w * hour, y: 14 }, `${hour}:00`));
    const marks = [];
    avg.forEach((row, d) => {
      root.append(svg("text", { x: 0, y: top + h * d + 18 }, dayName(d, i18n)));
      row.forEach((ms, hour) => {
        const node = svg("rect", { class: "cell", x: left + w * hour + 1, y: top + h * d + 1, width: w - 2, height: h - 2, rx: 4, fill: shade(ms, max) });
        marks.push({ node, x: left + w * (hour + 0.5), y: top + h * d, big: i18n.duration(ms), small: `${dayName(d, i18n, "long")}, ${hour}:00` });
      });
    });
    root.append(...marks.map((m) => m.node));
    tooltips(box, root, width, marks, i18n);
    box.append(key(i18n));
  }

  function year(box, stats, settings, i18n) {
    const width = 820, left = 34, top = 20;
    const today = dateOf(W.dayKey(new Date(), settings.dayStart));
    const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() - 52 * 7, 12);
    const size = (width - left) / 53;
    const root = svg("svg", { viewBox: `0 0 ${width} ${top + size * 7}` });
    const cells = [];
    for (let i = 0; i < 53 * 7; i++) {
      const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, 12);
      if (date > today) break;
      const k = W.dayKey(date);
      cells.push({ i, k, date, d: W.dayOf(stats, k), known: k >= (stats?.since || "9") });
    }
    const max = Math.max(30 * W.MIN, ...cells.map((c) => c.d.ms));
    const marks = [];
    let month = -1, lastX = -99;
    for (const c of cells) {
      const x = left + Math.floor(c.i / 7) * size, y = top + (c.i % 7) * size;
      if (c.i % 7 === 0 && c.date.getMonth() !== month) {
        month = c.date.getMonth();
        if (x - lastX > 40) { root.append(svg("text", { x, y: 12 }, c.date.toLocaleDateString(locale(i18n), { month: "short" }))); lastX = x; }
      }
      const node = svg("rect", { class: "cell", x: x + 1, y: y + 1, width: size - 2, height: size - 2, rx: 3, fill: c.known ? shade(c.d.ms, max) : "none", stroke: c.known ? "none" : "var(--line)" });
      marks.push({ node, x: x + size / 2, y, big: c.known ? i18n.duration(c.d.ms) : "–", small: longDate(c.k, i18n) });
    }
    for (const d of [1, 3, 5]) root.append(svg("text", { x: 0, y: top + size * d + 11 }, dayName(d, i18n)));
    root.append(...marks.map((m) => m.node));
    tooltips(box, root, width, marks, i18n, 7);
    box.append(key(i18n));
  }

  // ===== The weekly report as a picture =====
  async function report(sum, i18n) {
    await Promise.all([document.fonts.load('700 40px "Miriam Libre"', "אבג abc 123"), document.fonts.load('500 40px "Miriam Libre"', "אבג abc 123")]);
    const w = 1080, h = 1350, hy = 830;
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    const x = c.getContext("2d");
    const paint = (from, to, stops) => { const g = x.createLinearGradient(0, from, 0, to); stops.forEach(([p, k]) => g.addColorStop(p, k)); x.fillStyle = g; x.fillRect(0, from, w, to - from); };
    paint(0, hy, [[0, "#262c55"], [0.62, "#47406f"], [1, "#c77a66"]]);
    x.fillStyle = "#ffb27d"; x.beginPath(); x.arc(i18n.dir === "rtl" ? 210 : w - 210, hy - 40, 92, 0, Math.PI * 2); x.fill(); // across from the text
    paint(hy, h, [[0, "#5a4570"], [1, "#1d2146"]]);
    const he = i18n.lang === "he";
    x.direction = i18n.dir; x.textAlign = he ? "right" : "left";
    const edge = he ? w - 90 : 90;
    const say = (text, size, y, color = "#f8f0ee", weight = 700) => { x.font = `${weight} ${size}px "Miriam Libre"`; x.fillStyle = color; x.fillText(text, edge, y); };
    say(i18n.t("report.title"), 64, 170);
    const ms = sum.week.reduce((s, d) => s + d.ms, 0) / 7;
    say(i18n.duration(ms), 190, 420);
    say(i18n.t("report.day"), 42, 490, "#d5cbdb", 500);
    say(String(sum.weekTurned), 120, 660);
    say(i18n.t("report.turned"), 42, 722, "#d5cbdb", 500);
    x.strokeStyle = "#ffc9a6"; x.lineWidth = 3; x.lineCap = "round";
    for (let i = 0; i < 22; i++) {
      const s = Math.sin(i * 91.7) * 43758.5453, f = s - Math.floor(s), y = hy + 24 + ((i / 22) ** 1.5) * (h - hy - 40);
      x.globalAlpha = 0.28; x.beginPath(); x.moveTo(f * w, y); x.lineTo(f * w + 50 + i * 7, y); x.stroke();
    }
    x.globalAlpha = 1;
    // A lantern on the water for each time turned back.
    for (let i = 0; i < Math.min(sum.weekTurned, 24); i++) {
      const s = Math.sin((i + 3) * 57.3) * 24634.6345, f = s - Math.floor(s), s2 = Math.sin((i + 9) * 31.1) * 9634.7, d = s2 - Math.floor(s2);
      const lx = 70 + f * (w - 140), ly = hy + 60 + d * 250, k = 1.6 + d * 1.6;
      const g = x.createRadialGradient(lx, ly - 9 * k, 1, lx, ly - 9 * k, 42 * k);
      g.addColorStop(0, "#ffd89a99"); g.addColorStop(1, "#ffb45a00"); x.fillStyle = g; x.fillRect(lx - 60 * k, ly - 60 * k, 120 * k, 120 * k);
      x.fillStyle = "#ffcf87"; x.beginPath(); x.roundRect(lx - 7 * k, ly - 17 * k, 14 * k, 17 * k, 3 * k); x.fill();
      x.fillStyle = "#fff3d6"; x.beginPath(); x.ellipse(lx, ly - 7 * k, 2.6 * k, 4.6 * k, 0, 0, 7); x.fill();
    }
    if (sum.streak) say(`${sum.streak} ${i18n.t("report.streak")}`, 46, h - 130, "#f8f0ee");
    say("YouTube Wait", 34, h - 66, "#d5cbdb", 500);
    return new Promise((done) => c.toBlob(done, "image/png"));
  }

  return { days, hours, year, report, longDate, dayName, dateOf };
})();
