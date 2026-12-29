const W = globalThis.Wait;
const P = globalThis.WaitProgress;
const C = globalThis.WaitCharts;
const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
const PRIVACY = "https://github.com/eitanav/youtube-wait-extension/blob/main/PRIVACY.md";
let all = {}, settings, lang, i18n, t;

const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k in node && !["list", "role"].includes(k)) node[k] = v; else node.setAttribute(k, v);
  }
  node.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false && k !== ""));
  return node;
};
const button = (text, onclick, className = "button") => el("button", { type: "button", textContent: text, className, onclick });
const p = (text, className) => el("p", { textContent: text, className });

// ===== Saving =====
let savedTimer;
function say(text, ms = 1400) {
  $("saved").textContent = text;
  $("saved").classList.add("on");
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => $("saved").classList.remove("on"), ms);
}
const send = (msg) => globalThis.WaitSend(i18n, msg);

// All saves go through the background worker, which refuses looser settings while locked.
async function save(patch, { redraw = false } = {}) {
  const before = JSON.stringify(W.effective(settings));
  const r = await send({ type: "save", settings: { ...settings, ...patch } });
  if (!r.ok) return render(); // put the controls back
  settings = r.settings;
  say(t("saved"));
  if (redraw || modeChanged(before)) render();
  return true;
}
const modeChanged = (before) => { const b = JSON.parse(before), a = W.effective(settings); return b.mode !== a.mode; };
const set = (path, value) => save(W.put(structuredClone(settings), path, value));

// ===== One row for each setting, built from the table in config.js =====
const describe = (path) => {
  const d = t(`s.${path}.d`);
  const eff = W.effective(settings);
  const now = W.at(eff, path);
  const forced = eff.mode !== "normal" && path !== "mode" && now !== undefined && now !== W.at(settings, path);
  const value = typeof now === "boolean" ? t(now ? "on" : "off") : W.FIELDS[path]?.[0] === "pick" ? t(`o.${path}.${now}`) : now;
  return el("span", {}, el("b", { textContent: t("s." + path) }), d !== `s.${path}.d` && el("small", { textContent: d }),
    forced && el("small", { className: "forced", textContent: t("by.mode", { mode: t("mode." + eff.mode), v: value }) }));
};

function numberInput(value, min, max, onChange, label) {
  const input = el("input", { type: "number", value, min, max, step: 1, inputMode: "numeric", className: "num", "aria-label": label });
  input.addEventListener("change", () => {
    const n = W.clamp(input.value, min, max, value);
    input.value = n;
    if (n !== value) { value = n; onChange(n); }
  });
  return input;
}
function switchInput(checked, onChange, label) {
  const input = el("input", { type: "checkbox", className: "switch", checked, role: "switch", "aria-label": label });
  input.addEventListener("change", () => onChange(input.checked));
  return input;
}
function selectInput(options, value, onChange, label) {
  const s = el("select", { "aria-label": label }, options.map(([v, text]) => el("option", { value: v, textContent: text })));
  s.value = value;
  s.addEventListener("change", () => onChange(s.value));
  return s;
}

function row(path) {
  const [type, , o] = W.FIELDS[path];
  const value = W.at(settings, path);
  let control;
  if (type === "bool") control = switchInput(value, (v) => (path === "timer.notify" ? setNotify(v) : set(path, v)));
  if (type === "num") control = numberInput(value, o.min, o.max, (v) => { set(path, v); if (v === 42) found42(); });
  if (type === "pick") control = selectInput(o.options.map((v) => [v, t(`o.${path}.${v}`)]), value, (v) => set(path, v));
  if (type === "text") { control = el("input", { type: "text", value, maxLength: o.max }); control.addEventListener("change", () => set(path, control.value.trim())); }
  if (type === "lines") {
    control = el("textarea", { value: value.join("\n"), placeholder: t("lines.hint"), rows: 3 });
    control.addEventListener("change", () => set(path, control.value.split("\n")));
  }
  const tall = type === "lines" || (type === "text" && o.max > 10);
  const node = el("label", { className: "set" + (tall ? " tall" : "") }, describe(path), control);
  if (type === "text" && !tall) control.style.width = "70px";
  node.dataset.path = path;
  return node;
}

async function setNotify(on) {
  const ok = !on || (await chrome.permissions.request({ permissions: ["notifications"] }).catch(() => false));
  if (!ok) { say(t("timer.denied"), 4000); return render(); }
  set("timer.notify", on);
}

// ===== The sections =====
// A string is a setting, ["h", key] a heading, ["p", key] a line of text, and a function builds the rest.
const SECTIONS = [
  ["stats", [statsSection]],
  ["gate", [["p", "gate.lead"], ["h", "h.gate.where"], "gate.home", "gate.video", "gate.shorts", "gate.browse", "gate.music", ["note", "gate.never"],
    ["h", "h.gate.what"], "askIntent", "requireNote", "noteAlways", "finalChoice", "later", "showStats", "showAlt", "alternatives",
    ["h", "h.gate.skip"], "skipsPerDay", "skipMinutes", "skipWhenClosed", "runawaySkip",
    ["h", "h.gate.cost"], "hourValue", "currency", "showYear"]],
  ["intents", [["p", "int.lead"], intentsTable, ["h", "h.int.how"], "challenge", "steady", "typeText", "mathLevel", "climb", "surprise"]],
  ["limits", [["p", "limits.lead"], ["h", "h.lim.goal"], "goalMinutes", "goalFactor", ["h", "h.lim.hard"], "hardMinutes", "maxVisits", "restMinutes", ["h", "h.lim.visit"], "videosMax", "shortsMax", "dayStart"]],
  ["schedule", [["p", "sch.lead"], scheduleSection]],
  ["visit", [["h", "h.visit.end"], "extendMinutes", "extensions", "finishVideo", "finishMax", "askWorth", "endWithTabs", ["h", "h.visit.during"], "warnMinutes", "checkEvery", "fadeMinutes", "pill", "pillSide", "notes"]],
  ["focus", [["p", "focus.lead"], ["h", "h.focus.hide"], "focus.shorts", "focus.feed", "focus.related", "focus.endscreen", "focus.comments", "focus.chat", "focus.bell", "focus.explore", "focus.subs", "focus.mixes", "focus.counts",
    ["h", "h.focus.calm"], "focus.thumbs", "focus.previews", "focus.titles", "focus.gray", "focus.shortsToVideo",
    ["h", "h.focus.player"], "focus.autoplay", "focus.waitForPlay", "focus.pauseHidden", "focus.speed"]],
  ["allow", [["p", "allow.lead"], allowSection]],
  ["later", [["p", "later.lead"], laterSection]],
  ["notes", [["p", "notes.lead"], notesSection]],
  ["timer", [["p", "timer.lead"], "timer.work", "timer.rest", "timer.rounds", "timer.openInRest", "timer.notify"]],
  ["look", [["h", "h.look.lake"], "scene", "weather", "life", "visitors", ["h", "h.look.say"], "voice", "ownLines", "onlyOwn", ["h", "h.look.sound"], "sound", "volume", "bell", soundTry, ["h", "h.look.read"], "clock", "bigText", "calmMotion"]],
  ["lock", [["p", "lock.lead"], lockSection, ["h", "con.title"], ["p", "con.lead"], contractSection]],
  ["general", ["enabled", "mode", "badge", languageRow, ["h", "h.data"], ["p", "data.lead"], dataSection]],
];
const GAPS = new Set(["gate", "allow", "timer"]);

function buildSection([id, items]) {
  const node = el("section", { id }, el("h2", { textContent: t("nav." + id) }));
  for (const item of items) {
    if (typeof item === "string") node.append(row(item));
    else if (typeof item === "function") node.append(...[item()].flat().filter(Boolean));
    else node.append(item[0] === "h" ? el("h3", { textContent: t(item[1]) }) : p(t(item[1]), item[0] === "note" ? "note" : ""));
  }
  return node;
}

// ===== Stats =====
function statsSection() {
  const stats = all.stats || { days: {} };
  const month = W.lastDays(30, new Date(), settings.dayStart).map((key) => ({ key, ...W.dayOf(stats, key) }));
  const sum = (list, k) => list.reduce((s, d) => s + (d[k] || 0), 0);
  const turned = sum(month, "turned"), entered = sum(month, "entered");
  const s = P.summary(stats, settings, all.record || {});
  const figure = (label, value, more) => el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: value }), more && el("dd", { textContent: more, className: "small" }));
  const known = month.slice(-7).filter((d) => d.key >= (stats.since || ""));
  const out = [el("dl", { className: "figures" },
    figure(t("stats.today"), i18n.duration(month.at(-1).ms)),
    figure(t("stats.avg"), i18n.duration(sum(known, "ms") / Math.max(1, known.length))),
    figure(t("stats.turned"), turned, t("stats.turned.of", { n: turned + entered })),
    figure(t("stats.streak"), settings.goalMinutes ? s.streak : "–", settings.goalMinutes ? "" : t("stats.streak.none")))];
  if (!s.days.some((d) => d.ms || d.turned || d.entered)) return [...out, p(t("stats.empty"), "flag"), dareBox(stats), p(t("stats.note"), "note")];

  const found = P.insights(stats, settings);
  if (found.length) {
    out.push(el("h3", { textContent: t("stats.insights") }), el("ul", { className: "insights" }, found.map(([key, v]) =>
      el("li", { textContent: t(key, { ...v, ...(v.t ? { t: i18n.duration(v.t) } : {}), ...(v.day !== undefined ? { day: C.dayName(v.day, i18n, "long").replace(/^יום /, "") } : {}) }) }))));
  }

  const chart = el("div", { className: "chart" }), hours = el("div", { className: "chart" }), year = el("div", { className: "chart" });
  C.days(chart, month, settings.goalMinutes, i18n);
  out.push(el("h3", { textContent: t("stats.chart") }), chart, el("details", {}, el("summary", { textContent: t("stats.table") }),
    el("table", { className: "table num" }, el("thead", {}, el("tr", {}, ["day", "time", "entered", "turnedCol"].map((k) => el("th", { textContent: t("stats." + k) })))),
      el("tbody", {}, [...month].reverse().map((d) => el("tr", {}, [C.longDate(d.key, i18n), i18n.duration(d.ms), d.entered, d.turned].map((x) => el("td", { textContent: x }))))))));

  const totals = {};
  for (const d of month) for (const [id, v] of Object.entries(d.intents)) {
    const x = (totals[id] ||= { ms: 0, n: 0, yes: 0, no: 0 });
    for (const k in x) x[k] += v[k] || 0;
  }
  const list = Object.entries(totals).sort((a, b) => b[1].ms - a[1].ms || b[1].n - a[1].n);
  const max = Math.max(1, ...list.map(([, v]) => v.ms));
  out.push(el("h3", { textContent: t("stats.by") }), el("div", {}, list.map(([id, v]) => {
    const fill = el("div", { className: "fill" });
    fill.style.width = (v.ms / max) * 58 + "%";
    const worth = v.yes + v.no >= 3 ? t("stats.by.worth", { p: Math.round((v.yes / (v.yes + v.no)) * 100) }) : "";
    return el("div", { className: "share" }, el("span", { textContent: i18n.intentName(settings.intents.find((i) => i.id === id) || { id }) }),
      el("div", { className: "track" }, fill, el("span", { className: "val" }, i18n.duration(v.ms), worth && el("small", { textContent: " " + worth }))));
  })));

  if (s.days.some((d) => Object.keys(d.hours).length)) { C.hours(hours, stats, settings, i18n); out.push(el("h3", { textContent: t("stats.hours") }), hours); }
  C.year(year, stats, settings, i18n);
  out.push(el("h3", { textContent: t("stats.year") }), year);

  out.push(el("h3", { textContent: t("stats.report") }),
    p(t("stats.report.line", { t: i18n.duration(sum(s.week, "ms")), n: s.weekTurned, e: sum(s.week, "entered") })),
    el("div", { className: "buttons" }, button(t("stats.report.img"), async () => download(await C.report(s, i18n), `wait-week-${W.dayKey()}.png`))));
  out.push(dareBox(stats), p(t("stats.note"), "note"));
  return out;
}

function dareBox(stats) {
  const now = all.dare ? P.dareProgress(all.dare, stats, settings) : null;
  const rows = Object.keys(P.DARES).map((id) => {
    const mine = all.dare?.id === id ? now : null;
    const meter = mine && el("div", { className: "meter" }, el("i"));
    if (meter) meter.firstChild.style.width = (mine.n / mine.of) * 100 + "%";
    const state = !mine ? "" : t(mine.done ? "stats.dare.done" : mine.failed ? "stats.dare.failed" : "stats.dare.now", mine);
    const start = button(t("stats.dare.start"), async () => { await send({ type: "dare", id }); }, "link");
    const stop = button(t("stats.dare.stop"), async () => { await send({ type: "dare", id: null }); }, "link");
    return el("div", { className: "dare" }, el("span", {}, el("b", { textContent: t("dare." + id) }), state && el("small", { textContent: "  " + state })), mine && !mine.failed && !mine.done ? stop : start, meter);
  });
  return el("div", {}, el("h3", { textContent: t("stats.dare") }), p(t("stats.dare.lead")), rows);
}

// ===== Reasons =====
function intentsTable() {
  const change = (id, patch, redraw) => save({ intents: settings.intents.map((i) => (i.id === id ? { ...i, ...patch } : i)) }, { redraw });
  const rows = settings.intents.map((intent) => {
    const custom = intent.id.startsWith("c_");
    const name = i18n.intentName(intent);
    let first = name;
    if (custom) {
      first = el("input", { type: "text", value: intent.label, maxLength: 40, placeholder: t("int.new"), "aria-label": t("int.reason") });
      first.addEventListener("change", () => change(intent.id, { label: first.value.trim() }));
    }
    const say = (k) => `${t(k)}: ${name}`;
    return el("tr", { className: intent.hidden ? "dim" : "" },
      el("td", {}, first),
      el("td", {}, numberInput(intent.wait, 0, 300, (n) => { change(intent.id, { wait: n }); if (n === 42) found42(); }, say("int.wait"))),
      el("td", {}, numberInput(intent.minutes, 1, 240, (n) => change(intent.id, { minutes: n }), say("int.minutes"))),
      el("td", {}, selectInput(W.CHALLENGES.map((c) => [c, c === "default" ? t("int.default") : t("o.challenge." + c)]), intent.challenge, (c) => change(intent.id, { challenge: c }), say("int.challenge"))),
      el("td", {}, switchInput(intent.urgent, (on) => change(intent.id, { urgent: on }), say("int.urgent"))),
      el("td", {}, switchInput(intent.one, (on) => change(intent.id, { one: on }), say("int.one"))),
      el("td", {}, switchInput(!intent.hidden, (on) => change(intent.id, { hidden: !on }, true), say("int.show"))),
      el("td", {}, custom && button(t("remove"), () => save({ intents: settings.intents.filter((i) => i.id !== intent.id) }, { redraw: true }), "link")));
  });
  const add = button(t("int.add"), async () => {
    const id = "c_" + Date.now().toString(36);
    if (await save({ intents: [...settings.intents, { id, label: "", wait: 10, minutes: 20 }] }, { redraw: true })) document.querySelector("#intents tbody tr:last-child input")?.focus();
  });
  add.hidden = settings.intents.filter((i) => i.id.startsWith("c_")).length >= W.MAX_CUSTOM_INTENTS;
  const reset = button(t("int.reset"), () => save({ intents: [...W.INTENTS, ...settings.intents.filter((i) => i.id.startsWith("c_"))] }, { redraw: true }), "button quiet");
  return [el("div", { className: "scroll" }, el("table", { className: "edit" },
    el("thead", {}, el("tr", {}, ["reason", "wait", "minutes", "challenge", "urgent", "one", "show"].map((k) => el("th", { textContent: t("int." + k) })), el("th"))),
    el("tbody", {}, rows))), p(t("int.note"), "note"), el("div", { className: "buttons" }, add, reset)];
}

// ===== Schedule =====
function scheduleSection() {
  const change = (id, patch, redraw) => save({ schedule: settings.schedule.map((r) => (r.id === id ? { ...r, ...patch } : r)) }, { redraw });
  const add = (rule) => save({ schedule: [...settings.schedule, { id: Date.now().toString(36), on: true, ...rule }] }, { redraw: true });
  const rules = settings.schedule.map((r) => {
    const days = el("fieldset", { className: "days", "aria-label": t("sch.days") }, [0, 1, 2, 3, 4, 5, 6].map((d) => {
      const box = el("input", { type: "checkbox", checked: r.days.includes(d), "aria-label": C.dayName(d, i18n, "long") });
      box.addEventListener("change", () => change(r.id, { days: box.checked ? [...r.days, d] : r.days.filter((x) => x !== d) }, true));
      return el("label", {}, box, el("span", { textContent: C.dayName(d, i18n, lang === "he" ? "narrow" : "short") }));
    }));
    const time = (k) => {
      const input = el("input", { type: "time", value: r[k], required: true });
      input.addEventListener("change", () => { const other = r[k === "from" ? "to" : "from"]; if (input.value && input.value !== other) change(r.id, { [k]: input.value }); else input.value = r[k]; });
      return el("label", {}, t("sch." + k), input);
    };
    return el("div", { className: "rule" },
      switchInput(r.on, (on) => change(r.id, { on }), t("sch.on")), days, button(t("remove"), () => save({ schedule: settings.schedule.filter((x) => x.id !== r.id) }, { redraw: true }), "link"),
      el("div", { className: "when" }, time("from"), time("to"), selectInput(["closed", "monk", "study", "vacation", "free"].map((a) => [a, t("act." + a)]), r.act, (act) => change(r.id, { act }), t("sch.do"))),
      !r.days.length && p(t("sch.nodays"), "error"));
  });
  const week = [0, 1, 2, 3, 4, 5, 6], weekend = lang === "he" ? [5, 6] : [0, 6];
  return [!rules.length && p(t("sch.empty"), "note"), ...rules, el("div", { className: "buttons" },
    button(t("sch.add"), () => add({ days: week, from: "09:00", to: "17:00", act: "closed" })),
    button(t("sch.sleep"), () => add({ days: week, from: "23:00", to: "07:00", act: "closed" }), "button quiet"),
    button(t("sch.morning"), () => add({ days: week, from: "06:00", to: "10:00", act: "closed" }), "button quiet"),
    button(t("sch.weekend"), () => add({ days: weekend, from: "10:00", to: "22:00", act: "free" }), "button quiet"))].filter(Boolean);
}

// ===== Always open, for later, notebook =====
function allowSection() {
  const link = el("input", { type: "text", dir: "ltr", required: true, autocomplete: "off", placeholder: "https://www.youtube.com/playlist?list=...", id: "allow-link" });
  const name = el("input", { type: "text", maxLength: 60, autocomplete: "off" });
  const error = p("", "error");
  error.setAttribute("role", "alert");
  error.id = "allow-error";
  const form = el("form", { className: "form" }, el("label", { className: "wide" }, t("allow.link"), link), el("label", {}, t("allow.name"), name), el("button", { className: "button main", textContent: t("add") }));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const entry = W.allowEntry(link.value);
    const dup = entry && settings.allow.some((a) => a.id === entry.id);
    error.textContent = !entry ? t("allow.bad") : dup ? t("allow.dup") : "";
    link.setAttribute("aria-invalid", String(!entry || dup));
    if (!entry || dup) return link.focus();
    save({ allow: [...settings.allow, { ...entry, name: name.value.trim() }] }, { redraw: true });
  });
  const list = settings.allow.map((a) => el("li", {}, el("span", {}, a.name && a.name + " ", el("small", { textContent: t("allow." + a.type) + " " }), el("small", { dir: "ltr", textContent: a.id })),
    button(t("remove"), () => save({ allow: settings.allow.filter((x) => x.id !== a.id) }, { redraw: true }), "link")));
  return [form, error, list.length ? el("ul", { className: "list" }, list) : p(t("allow.empty"), "note")];
}

function laterSection() {
  const list = (all.later || []).map((x) => el("li", {},
    el("span", {}, el("a", { href: x.url, target: "_blank", rel: "noopener", textContent: x.title || t("later.untitled", { id: x.video }) }), " ", el("small", { textContent: t("later.at", { d: i18n.date(x.at) }) })),
    button(t("remove"), () => send({ type: "laterRemove", video: x.video }), "link")));
  return list.length ? el("ul", { className: "list" }, list) : p(t("later.empty"), "flag");
}

const noteUrl = (video, sec) => `https://www.youtube.com/watch?v=${video}&t=${sec}s`;
function notesSection() {
  const notes = Object.entries(all.notes || {}).sort((a, b) => b[1].items.at(-1).at - a[1].items.at(-1).at);
  if (!notes.length) return p(t("notes.none"), "flag");
  const markdown = () => notes.map(([video, v]) => `## [${v.title || video}](https://www.youtube.com/watch?v=${video})\n\n${v.items.map((n) => `- [${i18n.clockTime(n.t)}](${noteUrl(video, n.t)}) ${n.text.replace(/\n/g, "\n  ")}`).join("\n")}\n`).join("\n");
  return [el("div", { className: "buttons" }, button(t("notes.export"), () => download(new Blob([markdown()], { type: "text/markdown" }), "wait-notes.md"))),
    ...notes.map(([video, v]) => el("div", { className: "video" }, el("a", { href: `https://www.youtube.com/watch?v=${video}`, target: "_blank", rel: "noopener", textContent: v.title || t("later.untitled", { id: video }) }),
      el("ul", {}, v.items.map((n) => el("li", {}, el("a", { className: "num", href: noteUrl(video, n.t), target: "_blank", rel: "noopener", textContent: i18n.clockTime(n.t) }), el("span", { textContent: n.text }), button(t("remove"), () => send({ type: "noteRemove", video, at: n.at }), "link"))))))];
}

// ===== Sound =====
function soundTry() {
  return el("div", { className: "buttons" }, button(t("sound.try"), () => {
    globalThis.WaitSound.play(settings.sound === "off" ? "water" : settings.sound, settings.volume);
    if (settings.bell) globalThis.WaitSound.bell(settings.volume);
    setTimeout(() => globalThis.WaitSound.stop(), 6000);
  }));
}

// ===== Lock =====
let editingLock = false;
function lockSection() {
  const lock = all.lock;
  const status = el("p", { className: "flag", textContent: lock ? t("lock.is", { x: t("lock.k." + lock.type) }) : t("lock.none") });
  if (lock && !editingLock) {
    return [status, el("div", { className: "buttons" },
      button(t("lock.relock"), async () => { await send({ type: "lockNow" }); say(t("lock.done"), 2500); }),
      button(t("lock.change"), async () => { if (await openFirst()) { editingLock = true; render(); } }, "button quiet"),
      button(t("lock.off"), async () => { await send({ type: "setLock", kind: null }); }, "button quiet"))];
  }
  let kind = lock?.type || "password";
  const pass1 = el("input", { type: "password", autocomplete: "new-password", id: "lock-pass1" }), pass2 = el("input", { type: "password", autocomplete: "new-password", id: "lock-pass2" });
  const passes = el("div", { className: "form" }, el("label", {}, t("lock.pass1"), pass1), el("label", {}, t("lock.pass2"), pass2));
  const passNote = p(t("lock.pass.note"), "note");
  let minutes = lock?.minutes || 30, openFor = lock?.openFor || 10, every = !!lock?.all;
  const waiting = el("label", { className: "set" }, el("b", { textContent: t("lock.minutes") }), numberInput(minutes, 1, 1440, (n) => { minutes = n; }));
  const show = () => { passes.hidden = passNote.hidden = kind !== "password"; waiting.hidden = kind !== "wait"; };
  const kinds = el("fieldset", { className: "kinds", "aria-label": t("lock.kind") }, ["password", "type", "math", "wait"].map((k) => {
    const radio = el("input", { type: "radio", name: "lock-kind", value: k, checked: k === kind });
    radio.addEventListener("change", () => { kind = k; show(); });
    return el("label", {}, radio, el("b", { textContent: t("lock.k." + k) }), el("small", { textContent: t(`lock.k.${k}.d`) }));
  }));
  const error = p("", "error");
  error.setAttribute("role", "alert");
  show();
  return [status, el("b", { textContent: t("lock.kind") }), kinds, passes, waiting,
    el("label", { className: "set" }, el("b", { textContent: t("lock.openFor") }), numberInput(openFor, 1, 120, (n) => { openFor = n; })),
    el("label", { className: "set" }, el("b", { textContent: t("lock.all") }), switchInput(every, (on) => { every = on; })),
    passNote, error, el("div", { className: "buttons" }, el("button", { type: "button", id: "lock-set", className: "button main", textContent: t("lock.set"), onclick: async () => {
      error.textContent = kind !== "password" ? "" : pass1.value.length < 4 ? t("lock.short") : pass1.value !== pass2.value ? t("lock.diff") : "";
      if (error.textContent) return;
      const r = await send({ type: "setLock", kind, password: kind === "password" ? pass1.value : undefined, minutes, openFor, all: every });
      if (r.ok) { editingLock = false; say(t("lock.done"), 2500); }
    } }))];
}
async function openFirst() {
  const { locked } = await chrome.runtime.sendMessage({ type: "barrier" });
  return !locked || globalThis.WaitUnlock(i18n, locked);
}

function contractSection() {
  const c = all.contract?.until > Date.now() ? all.contract : null;
  if (c) {
    const ready = c.breakAt && c.breakAt <= Date.now();
    return el("div", { className: "contract" },
      c.words && el("blockquote", { textContent: c.words }),
      el("b", { textContent: t("con.active", { d: i18n.when(c.until) }) }),
      c.sign && el("img", { src: c.sign, alt: "" }),
      el("small", { textContent: t("con.signed", { d: i18n.date(c.signedAt) }) }),
      c.breakAt && !ready && p(t("con.breaking", { d: i18n.when(c.breakAt) })),
      el("div", { className: "buttons" }, button(t(ready ? "con.break.now" : "con.break"), () => send({ type: "breakContract" }), "button danger"), c.breakAt && button(t("con.keep"), () => send({ type: "keepContract" }), "button")));
  }
  let days = 7, signed = false;
  const words = el("textarea", { rows: 2, maxLength: 300, placeholder: t("con.words.ph") });
  const pad = el("canvas", { className: "sign", width: 440, height: 130, id: "sign" });
  const x = pad.getContext("2d");
  x.lineWidth = 2.6; x.lineCap = x.lineJoin = "round"; x.strokeStyle = "#17333d";
  const at = (e) => { const b = pad.getBoundingClientRect(); return [((e.clientX - b.left) / b.width) * 440, ((e.clientY - b.top) / b.height) * 130]; };
  pad.addEventListener("pointerdown", (e) => { pad.setPointerCapture(e.pointerId); x.beginPath(); x.moveTo(...at(e)); });
  pad.addEventListener("pointermove", (e) => { if (!pad.hasPointerCapture(e.pointerId)) return; x.lineTo(...at(e)); x.stroke(); signed = true; });
  const error = p("", "error");
  error.setAttribute("role", "alert");
  return [el("label", { className: "set" }, el("b", { textContent: t("con.days") }), numberInput(days, 1, 365, (n) => { days = n; })),
    el("label", { className: "set tall" }, el("b", { textContent: t("con.words") }), words),
    el("div", { className: "set tall" }, el("b", { textContent: t("con.sign") }), pad), error,
    el("div", { className: "buttons" }, el("button", { type: "button", id: "con-sign", className: "button main", textContent: t("con.do"), onclick: async () => {
      error.textContent = signed ? "" : t("con.need");
      if (signed) await send({ type: "signContract", until: Date.now() + days * W.DAY_MS, words: words.value.trim(), sign: pad.toDataURL("image/png") });
    } }), button(t("con.clear"), () => { x.clearRect(0, 0, 440, 130); signed = false; }, "button quiet"))];
}

// ===== General =====
function languageRow() {
  return el("label", { className: "set" }, el("b", { textContent: t("lang") }), selectInput([["he", "עברית"], ["en", "English"]], lang, (v) => store.set({ lang: v })));
}

function download(blob, name) {
  const a = el("a", { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function csv() {
  const ids = [...new Set(Object.values(all.stats?.days || {}).flatMap((d) => Object.keys(d.intents || {})))];
  const safe = (v) => (/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""');
  const head = ["date", "minutes", "entered", "turned_back", "skips", "videos", "shorts", "worth_yes", "worth_no", ...ids.map((id) => "min_" + (settings.intents.find((i) => i.id === id)?.label || id))];
  const rows = Object.keys(all.stats?.days || {}).sort().map((k) => { const d = W.dayOf(all.stats, k); return [k, ...[d.ms / W.MIN].map((n) => n.toFixed(1)), d.entered, d.turned, d.skips, d.videos, d.shorts, d.yes, d.no, ...ids.map((id) => ((d.intents[id]?.ms || 0) / W.MIN).toFixed(1))]; });
  return "\ufeff" + [head.map((h) => `"${safe(h)}"`), ...rows].map((r) => r.join(",")).join("\r\n");
}

function dataSection() {
  const file = el("input", { type: "file", accept: "application/json,.json", hidden: true, id: "import-file" });
  file.addEventListener("change", async () => {
    let data = null;
    try { data = JSON.parse(await file.files[0].text()); } catch { /* handled below */ }
    file.value = "";
    if (!data || typeof data !== "object" || !(data.settings || data.stats)) return say(t("data.import.bad"), 4000);
    const r = await send({ type: "restore", data });
    if (r.ok) say(t("data.import.ok"), 2500);
  });
  const clear = async () => {
    const dialog = el("dialog", { className: "sheet" }, el("h3", { textContent: t("data.clear.sure") }), el("form", { method: "dialog", className: "buttons" },
      el("button", { className: "button main", value: "no", textContent: t("data.clear.no") }), el("button", { className: "button danger", value: "yes", textContent: t("data.clear.yes") })));
    document.body.append(dialog);
    dialog.showModal();
    dialog.addEventListener("close", async () => {
      dialog.remove();
      if (dialog.returnValue === "yes") { await send({ type: "clearStats" }); say(t("data.cleared"), 2500); }
    });
  };
  return [el("div", { className: "buttons" },
    button(t("data.export"), async () => download(new Blob([JSON.stringify(await store.get(["settings", "stats", "later", "notes"]), null, 2)], { type: "application/json" }), `wait-backup-${W.dayKey()}.json`)),
    button(t("data.csv"), () => download(new Blob([csv()], { type: "text/csv" }), `wait-days-${W.dayKey()}.csv`)),
    button(t("data.import"), () => file.click()), file),
  el("div", { className: "buttons" }, button(t("data.clear"), clear, "button danger"), el("a", { className: "button quiet", href: PRIVACY, target: "_blank", rel: "noopener", textContent: t("data.privacy") })),
  el("h3", { textContent: t("data.shortcuts") }), p(t("data.keys")), p("Wait " + chrome.runtime.getManifest().version, "note")];
}

// ===== Search and navigation =====
const current = () => (SECTIONS.some(([id]) => "#" + id === location.hash) ? location.hash.slice(1) : "stats");
function showSection() {
  const q = $("search").value.trim().toLowerCase();
  document.body.classList.toggle("searching", !!q);
  let any = !q;
  for (const node of $("sections").children) {
    if (!q) {
      node.hidden = node.id !== current();
      for (const kid of node.children) if (kid.dataset.was) { kid.hidden = false; delete kid.dataset.was; }
      continue;
    }
    const whole = node.id !== "stats" && t("nav." + node.id).toLowerCase().includes(q);
    let hit = whole;
    for (const kid of node.children) {
      if (kid.tagName === "H2" || (kid.hidden && !kid.dataset.was)) continue;
      const text = kid.textContent + " " + (kid.dataset.path || "") + [...kid.querySelectorAll("[placeholder]")].map((x) => x.placeholder).join(" ");
      const on = whole || (node.id !== "stats" && text.toLowerCase().includes(q));
      kid.hidden = !on;
      if (!on) kid.dataset.was = "1"; else delete kid.dataset.was;
      hit ||= on;
    }
    node.hidden = !hit;
    any ||= hit;
  }
  $("nothing").hidden = any;
  for (const a of $("links").children) { const here = !q && a.hash === "#" + current(); a.classList.toggle("here", here); if (here) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
}
$("search").addEventListener("input", () => { showSection(); renderWelcome(); });
addEventListener("hashchange", () => { $("search").value = ""; showSection(); scrollTo(0, 0); });

// ===== Welcome =====
function renderWelcome() {
  $("welcome").hidden = !new URLSearchParams(location.search).has("welcome") || !!$("search").value;
  $("welcome-mode").replaceChildren(...Object.keys(W.MODES).map((m) => {
    const radio = el("input", { type: "radio", name: "welcome-mode", value: m, checked: settings.mode === m });
    radio.addEventListener("change", () => save({ mode: m }, { redraw: true }));
    return el("label", {}, radio, el("span", { textContent: t("mode." + m) }));
  }));
  $("welcome-mode-desc").textContent = t(`mode.${settings.mode}.desc`);
  $("welcome-goal").value = settings.goalMinutes;
}
$("welcome-goal").addEventListener("change", (e) => save({ goalMinutes: W.clamp(e.target.value, 0, 600, 0) }, { redraw: true }));

// ===== Things to find =====
let taps = 0;
$("brand").addEventListener("click", async () => {
  if (++taps !== 10) return;
  taps = 0;
  say(t("egg.maker"), 6000);
  chrome.runtime.sendMessage({ type: "found", id: "maker" });
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = el("canvas", { className: "parade", width: innerWidth, height: 90 });
  document.body.append(c);
  const x = c.getContext("2d"), start = performance.now();
  (function step(now) {
    const at = ((now - start) / 9000) * (innerWidth + 700) - 100;
    x.clearRect(0, 0, c.width, 90);
    for (let i = 0; i < 12; i++) {
      const size = i ? 1.3 : 2.5, px = at - (i ? 40 + i * 44 : 0), py = 82 - Math.abs(Math.sin(now / 130 + i)) * 5;
      x.save(); x.translate(px, py); x.scale(size, size);
      x.fillStyle = i ? "#ffd75e" : "#fffaf0"; x.strokeStyle = "#0c2a3555"; x.lineWidth = 0.7;
      x.beginPath(); x.moveTo(-17, -9); x.quadraticCurveTo(-13, -5, -8, -7); x.quadraticCurveTo(2, -12, 10, -7); x.quadraticCurveTo(17, -2, 10, 2); x.lineTo(-10, 2); x.quadraticCurveTo(-18, 0, -17, -9); x.fill(); x.stroke();
      x.beginPath(); x.arc(9.5, -13, 5.6, 0, 7); x.fill(); x.stroke();
      x.fillStyle = "#e8792b"; x.beginPath(); x.moveTo(14, -14.5); x.lineTo(21, -11.8); x.lineTo(14, -10.2); x.fill();
      x.fillStyle = "#1b2430"; x.beginPath(); x.arc(11, -14.4, 1, 0, 7); x.fill();
      x.restore();
    }
    if (at < innerWidth + 600) requestAnimationFrame(step); else c.remove();
  })(start);
});
function found42() { setTimeout(() => say(t("egg.answer"), 5000), 700); chrome.runtime.sendMessage({ type: "found", id: "answer" }); }

// ===== Start =====
let drawnAt = 0;
function render() {
  drawnAt = Date.now();
  i18n = globalThis.WaitI18n.maker(lang);
  t = i18n.t;
  globalThis.WaitI18n.apply(document, i18n);
  document.title = t("opt.title");
  const spot = document.activeElement?.closest?.(".set")?.dataset.path;
  const y = scrollY;
  $("links").replaceChildren(...SECTIONS.flatMap(([id]) => {
    const a = el("a", { href: "#" + id, textContent: t("nav." + id), className: GAPS.has(id) ? "gap" : "" });
    return id === "stats" ? [a, el("a", { href: "lake.html", textContent: t("nav.lake") })] : [a];
  }));
  $("sections").replaceChildren(...SECTIONS.map(buildSection));
  renderWelcome();
  showSection();
  scrollTo(0, y);
  if (spot) document.querySelector(`[data-path="${spot}"] :is(input, select, textarea)`)?.focus();
}

const KEYS = ["settings", "stats", "lang", "later", "notes", "lock", "contract", "dare", "record"];
async function load() {
  all = await store.get(KEYS);
  settings = W.normalize(all.settings);
  lang = globalThis.WaitI18n.pick(all.lang);
  render();
}

chrome.storage.onChanged.addListener((c, area) => {
  if (area !== "local") return;
  let draw = false;
  for (const k of KEYS) if (k in c) {
    all[k] = c[k].newValue;
    // Our own saves come back here too; only a change made elsewhere needs redrawing.
    if (k === "settings") {
      const next = W.normalize(all.settings);
      if (JSON.stringify(next) !== JSON.stringify(settings)) { settings = next; draw = true; }
    } else if (k !== "stats") draw = true;
    else if ((c[k].newValue?.days && !Object.keys(c[k].newValue.days).length) || (current() === "stats" && Date.now() - drawnAt > 60_000)) draw = true; // totals change every few seconds while watching
  }
  if (c.lang) lang = globalThis.WaitI18n.pick(c.lang.newValue);
  if (draw && !document.querySelector("dialog[open]")) render();
});
load();
