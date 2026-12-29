const W = globalThis.Wait;
const P = globalThis.WaitProgress;
const T = globalThis.WaitTasks;
const Sound = globalThis.WaitSound;
const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
const query = new URLSearchParams(location.search);
const target = W.safeTarget(query.get("t"));
const kind = W.classify(target);
const toFeed = kind === "home";
const videoId = W.idsOf(target).video;

let st, settings, look, i18n, stats, today, dare;
let chosen = null;
let note = "";
let gone = false;

const ask = (msg) => chrome.runtime.sendMessage(msg).catch(() => ({ ok: false }));
const verdict = () => W.verdict(target, st);
const whisper = (text) => { $("whisper").textContent = text; };
const find = (id) => ask({ type: "found", id });

// ===== Leaving this page =====
function go(url) {
  if (gone) return;
  gone = true;
  Sound.stop();
  location.replace(url || (note && toFeed ? W.searchUrl(note) : target));
}

async function enter({ skipped = false } = {}) {
  if (gone) return;
  const intent = chosen || W.GENERAL_INTENT;
  // With words to search for, the visit starts on the results page.
  const to = note && toFeed ? W.searchUrl(note) : target;
  const { ok } = (await ask({ type: "begin", intent: intent.id, note, skipped, target })) || {};
  if (ok) go(to);
  else restart();
}

async function turnBack({ saved = false, count = true } = {}) {
  if (gone) return;
  gone = true;
  stopTask();
  Sound.stop();
  if (count) await ask({ type: "turnBack", saved });
  else await store.set({ turnedBackAt: Date.now() });
  // Back to the page before YouTube. If there isn't one, this tab was opened
  // just for YouTube, so close it.
  if (history.length > 1) {
    history.back();
    setTimeout(() => ask({ type: "leave" }), 700);
  } else {
    ask({ type: "leave" });
  }
}

// ===== Views =====
const views = ["intent", "count", "type", "math", "choice", "closed"];
function show(name) {
  for (const v of views) $("view-" + v).hidden = v !== name;
  document.body.dataset.view = name;
  if (name !== "count") { Water.setNumber(null); Water.setBreath(null); $("hold").hidden = true; }
  $("later").hidden = !(settings.later && videoId && name !== "count");
  Water.setText(name === "count" ? 0 : 860);
  placeHorizon();
}

// Text stays above the water, also in a short window.
function placeHorizon() {
  const view = views.find((v) => !$("view-" + v).hidden);
  if (!view) return;
  if (view === "count") return Water.setHorizon(0.66);
  const bottom = [...$("view-" + view).children].reduce((b, e) => (e.hidden || !e.offsetHeight ? b : Math.max(b, e.getBoundingClientRect().bottom)), 0) + scrollY;
  Water.setHorizon(Math.min(0.9, Math.max(0.8, (bottom + 24) / innerHeight)));
}
addEventListener("resize", placeHorizon);
document.fonts.ready.then(placeHorizon);

function showToday() {
  if (!settings.showStats) return;
  const goal = settings.goalMinutes * W.MIN;
  const over = W.overGoal(today, settings);
  const vars = { t: i18n.duration(today.ms), g: i18n.t("min", { n: settings.goalMinutes }) };
  $("today-text").textContent = i18n.t(over ? "gate.today.over" : goal ? "gate.today.goal" : "gate.today", vars);
  $("today-meter").hidden = !goal;
  $("today-meter").classList.toggle("over", over);
  if (goal) $("today-meter").firstElementChild.style.width = Math.min(100, (today.ms / goal) * 100) + "%";
  const extra = [];
  if (settings.hourValue && today.ms >= W.MIN) extra.push(i18n.t("gate.money", { m: settings.currency + ((today.ms / 3_600_000) * settings.hourValue).toFixed(0) }));
  const pace = settings.showYear && P.yearPace(stats, settings);
  if (pace) extra.push(i18n.t("gate.year", { n: pace < 10 ? pace.toFixed(1) : Math.round(pace) }));
  $("extra").textContent = extra.join(". ");
  $("today").hidden = false;
}

function tickClock() {
  const now = new Date();
  $("clock").textContent = settings.clock ? i18n.time(now) : "";
  Water.setSky(now, konami ? "neon" : settings.scene);
}

// ===== 1. Why =====
function askWhy(why) {
  const list = W.reasons(settings);
  const needNote = look.requireNote;
  const askNote = toFeed || settings.noteAlways || look.noteAlways || needNote;
  $("find").hidden = !askNote;
  $("find-label").textContent = i18n.t(toFeed ? "gate.find" : "gate.note");
  $("find-text").placeholder = i18n.t(toFeed ? "gate.find.ph" : "gate.note.ph");
  if (why === "one") whisper(i18n.t("gate.one"));
  if (!settings.askIntent || !list.length) return choose(W.GENERAL_INTENT);
  $("intents").replaceChildren(...list.map((intent, n) => {
    const b = document.createElement("button");
    b.type = "button";
    const key = document.createElement("kbd");
    key.textContent = n < 9 ? n + 1 : "";
    const name = document.createElement("span");
    name.textContent = i18n.intentName(intent);
    const cost = document.createElement("span");
    cost.className = "cost";
    cost.textContent = i18n.t("sec", { n: W.waitSeconds(intent, settings, today) });
    b.append(key, name, cost);
    b.addEventListener("click", () => choose(intent));
    return b;
  }));
  show("intent");
}

function choose(intent) {
  note = $("find-text").value.trim();
  if (look.requireNote && settings.askIntent && note.length < 2) {
    $("find-then").textContent = i18n.t("gate.find.need");
    return $("find-text").focus();
  }
  chosen = intent;
  if (settings.sound !== "off") Sound.play(settings.sound, settings.volume);
  document.querySelectorAll(".for").forEach((el) => { el.textContent = i18n.t("gate.for", { x: note || i18n.intentName(chosen) }); });
  let seconds = W.waitSeconds(intent, settings, today);
  if (settings.surprise && !intent.urgent) seconds = Math.max(1, Math.round(seconds * (0.5 + Math.random())));
  if (seconds <= 0) return afterTask();
  let task = intent.urgent ? "count" : W.realChallenge(intent, look);
  if (task === "random") task = T.any(["still", "breathe", "hold", "type", "math"]);
  ({ count: startCount, still: startCount, breathe: startBreath, hold: startHold, type: startTyping, math: startMath })[task](seconds, task);
}

$("find").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!$("find-text").value.trim()) return;
  $("find-then").textContent = toFeed ? i18n.t("gate.find.then") : "";
  $("intents").querySelector("button")?.focus();
});

// ===== 2. The challenge =====
let task = null;
function stopTask() {
  if (task?.timer) clearInterval(task.timer);
  if (task?.frame) cancelAnimationFrame(task.frame);
  task = null;
}
function afterTask() {
  stopTask();
  if (settings.bell && !chosen.urgent) Sound.bell(settings.volume);
  if (!look.finalChoice || chosen.urgent) return enter();
  askLast();
}

// Waiting in another tab or window isn't waiting.
const present = () => !document.hidden && document.hasFocus();
const PI = "3141592653589793238462643383279502884197";

function startCount(seconds, how) {
  task = { how, total: seconds, left: seconds * 1000, last: performance.now(), since: performance.now(), shown: "", quiet: how === "still" };
  const base = () => i18n.t(task.quiet ? "gate.still" : "gate.count");
  $("hint").textContent = base();
  show("count");
  document.activeElement?.blur?.();
  if (isPi) { whisper(i18n.t("egg.pi")); find("pi"); }
  const step = () => {
    const c = task;
    if (!c) return;
    const now = performance.now();
    if (present() && !(c.how === "hold" && !c.holding)) c.left -= Math.min(now - c.last, 1000);
    c.last = now;
    if (c.how !== "hold" && present() === !!c.paused) {
      c.paused = !present();
      $("hint").textContent = c.paused ? i18n.t("gate.paused") : base();
    }
    if (c.left <= 0) return afterTask();
    const text = String(Math.ceil(c.left / 1000));
    if (text === c.shown) return;
    c.shown = text;
    $("count").textContent = text;
    Water.setNumber(isPi ? PI[(c.total - +text) % PI.length] : text);
  };
  task.timer = setInterval(step, 100);
  step();
}

function restartCount() {
  if (!task || !task.quiet) return;
  // The hand needs a moment to settle after clicking a reason.
  if (performance.now() - task.since < 900) return;
  if (task.left < task.total * 1000 - 400) $("hint").textContent = i18n.t("gate.still.moved");
  task.left = task.total * 1000;
}

function startHold(seconds) {
  startCount(seconds, "hold");
  $("hint").textContent = i18n.t("ch.hold.hint");
  $("hold").hidden = false;
}
function holding(on) {
  if (task?.how !== "hold" || task.holding === on) return;
  task.holding = on;
  task.last = performance.now();
  $("hold").classList.toggle("on", on);
  if (!on) { task.left = task.total * 1000; Water.disturb(innerWidth / 2, innerHeight * 0.8, 0.5); }
}
$("hold").addEventListener("pointerdown", (e) => { $("hold").setPointerCapture(e.pointerId); holding(true); });
for (const type of ["pointerup", "pointercancel", "blur"]) $("hold").addEventListener(type, () => holding(false));
addEventListener("blur", () => holding(false));

function startBreath(seconds) {
  const CYCLE = 8000;
  const cycles = Math.max(1, Math.round((seconds * 1000) / CYCLE));
  task = { how: "breathe", spent: 0, last: performance.now() };
  show("count");
  document.activeElement?.blur?.();
  let word = "";
  const step = (now) => {
    if (!task) return;
    if (present()) task.spent += Math.min(now - task.last, 200);
    task.last = now;
    const at = (task.spent % CYCLE) / CYCLE;
    const done = Math.floor(task.spent / CYCLE);
    if (done >= cycles) return afterTask();
    Water.setBreath(0.5 - 0.5 * Math.cos(at * Math.PI * 2));
    const next = i18n.t(at < 0.5 ? "ch.breathe.in" : "ch.breathe.out");
    if (next !== word) {
      word = next;
      $("view-count").querySelector(".for").textContent = word;
      $("hint").textContent = i18n.t("ch.breathe.hint", { n: cycles - done });
    }
    task.frame = requestAnimationFrame(step);
  };
  task.frame = requestAnimationFrame(step);
}

function startTyping(seconds) {
  const own = settings.typeText.trim();
  const text = own || i18n.t("ch.type.text", { x: i18n.intentName(chosen), n: chosen.minutes }) + (seconds >= 15 ? " " + i18n.t("ch.type.long") : "");
  task = { how: "type", text };
  $("type-text").value = "";
  paintTyping();
  show("type");
  $("type-text").focus();
}
// Shows how far the typing matches, and where it went wrong.
function paintTyping() {
  const typed = T.plain($("type-text").value);
  const goal = task.text;
  let ok = 0;
  for (let n = 1; n <= goal.length; n++) if (typed.startsWith(T.plain(goal.slice(0, n)))) ok = n;
  const right = T.plain(goal.slice(0, ok));
  const wrong = typed.length > right.length ? 1 : 0;
  const part = (text, className) => Object.assign(document.createElement("span"), { textContent: text, className });
  $("type-goal").replaceChildren(part(goal.slice(0, ok), "ok"), part(goal.slice(ok, ok + wrong), "bad"), part(goal.slice(ok + wrong), ""));
  if (typed === T.plain(goal)) afterTask();
}
$("type-text").addEventListener("input", () => { if (task?.how === "type") paintTyping(); });
for (const type of ["paste", "drop"]) $("type-text").addEventListener(type, (e) => e.preventDefault());
$("type-text").addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });

function startMath(seconds) {
  task = { how: "math", list: T.math(settings.mathLevel, Math.min(6, Math.max(1, Math.round(seconds / 8)))), n: 0 };
  showMath();
  show("math");
  $("math-answer").focus();
}
function showMath() {
  $("math-ask").textContent = task.list[task.n].ask + (task.list[task.n].ask.includes("f(x)") ? " = ?" : " = ");
  $("math-answer").value = "";
  $("math-hint").textContent = i18n.t("ch.math.hint", { n: task.n + 1, of: task.list.length });
}
$("math").addEventListener("submit", (e) => {
  e.preventDefault();
  if (task?.how !== "math") return;
  const value = $("math-answer").value.trim().replace("−", "-");
  if (!/^-?\d+$/.test(value) || Number(value) !== task.list[task.n].answer) {
    $("math-hint").textContent = i18n.t("ch.math.wrong");
    Water.disturb(innerWidth / 2, innerHeight * 0.85, 0.5);
    return $("math-answer").select();
  }
  task.n += 1;
  if (task.n >= task.list.length) return afterTask();
  showMath();
});

// ===== 3. Decide =====
function altText() {
  const own = settings.alternatives;
  const pool = own.length ? own : Object.keys(globalThis.WaitI18n.STRINGS[i18n.lang]).filter((k) => /^alt\.\d+$/.test(k)).map((k) => i18n.t(k));
  return settings.showAlt ? i18n.t("gate.alt", { x: T.any(pool) }) : "";
}
let zenTimer;
function askLast() {
  $("say").textContent = globalThis.WaitSay(i18n, settings, chosen.id, new Date().getHours());
  $("yes-until").textContent = i18n.t("gate.yes.until", { n: chosen.minutes, time: i18n.time(Date.now() + chosen.minutes * W.MIN) });
  $("alt").textContent = altText();
  show("choice");
  $("no").focus({ focusVisible: false });
  waitForZen();
}
function waitForZen() {
  clearTimeout(zenTimer);
  if ($("view-choice").hidden) return;
  zenTimer = setTimeout(() => { Water.summon("fish"); whisper(i18n.t("egg.zen")); find("zen"); }, 60_000);
}

$("yes").addEventListener("click", () => enter());
$("no").addEventListener("click", () => turnBack());
$("back").addEventListener("click", () => turnBack({ count: $("view-closed").hidden }));
$("later").addEventListener("click", async () => {
  await ask({ type: "later", url: target, title: query.get("n") || "" });
  turnBack({ saved: true });
});

// ===== Closed =====
let reopen;
function showClosed(v) {
  stopTask();
  const time = v.until ? i18n.when(v.until) : "";
  const phase = W.timerPhase(st.timer);
  const last = v.why === "timer" && (phase.round === phase.rounds || !settings.timer.openInRest);
  $("closed-title").textContent = i18n.t("closed." + v.why);
  $("closed-more").textContent = i18n.t(last ? "closed.timer.end" : `closed.${v.why}.more`, {
    time: last ? i18n.when(phase.end) : time, t: i18n.duration(today.ms), n: v.why === "timer" ? phase.round : today.entered, of: phase?.rounds,
  });
  $("closed-alt").textContent = altText();
  $("closed-find").hidden = v.why !== "monk";
  $("back").hidden = true;
  show("closed");
  $("closed-back").focus({ focusVisible: false });
  clearTimeout(reopen);
  if (v.until) reopen = setTimeout(restart, Math.min(v.until - Date.now() + 500, 2_000_000_000));
}
$("closed-back").addEventListener("click", () => turnBack({ count: false }));
$("closed-find").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("closed-text").value.trim();
  if (q) go(W.searchUrl(q));
});

// ===== The skip button =====
let skipReady = false;
function setUpSkip(closed) {
  const skip = $("skip");
  const left = settings.skipsPerDay - today.skips;
  skip.hidden = left <= 0 || (closed && !settings.skipWhenClosed);
  skip.textContent = i18n.t("gate.skip", { n: left });
  if (skipReady) return;
  skipReady = true;
  skip.addEventListener("click", () => { stopTask(); note = $("find-text").value.trim(); enter({ skipped: true }); });
  if (!settings.runawaySkip || settings.calmMotion || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let dodges = 0, x = 0, y = 0;
  addEventListener("mousemove", (e) => {
    if (dodges >= 6 || skip.hidden) return;
    const b = skip.getBoundingClientRect();
    const near = e.clientX > b.left - 45 && e.clientX < b.right + 45 && e.clientY > b.top - 45 && e.clientY < b.bottom + 45;
    if (!near) return;
    dodges += 1;
    if (dodges >= 6) { skip.textContent = i18n.t("gate.skip.caught"); return; }
    // Along the water only, so it never lands on the answers.
    const homeX = b.left - x, homeY = b.top - y;
    let to;
    do to = 20 + Math.random() * (innerWidth - b.width - 40);
    while (Math.abs(to + b.width / 2 - e.clientX) < Math.min(220, innerWidth / 4));
    x = to - homeX;
    y = innerHeight * 0.92 + Math.random() * Math.max(0, innerHeight * 0.06 - b.height) - homeY;
    skip.style.translate = `${x}px ${y}px`;
  }, { passive: true });
}

// ===== Mouse and keyboard =====
// Chrome also sends "mousemove" when only the page moved, and a hand resting on a
// mouse trembles. Count real travel, not every event.
const STEADY = { low: 28, mid: 8, high: 2 };
let at = null, travel = 0, travelSince = 0;
addEventListener("mousemove", (e) => {
  const d = at ? Math.hypot(e.screenX - at.x, e.screenY - at.y) : 0;
  at = { x: e.screenX, y: e.screenY };
  if (!d) return;
  const now = performance.now();
  if (now - travelSince > 500) { travel = 0; travelSince = now; }
  travel += d;
  Water.disturb(e.clientX, e.clientY, Math.min(0.12, d / 260));
  if (travel > (STEADY[settings?.steady] ?? 8)) restartCount();
  waitForZen();
}, { passive: true });
for (const type of ["mousedown", "wheel", "touchstart", "touchmove"]) {
  addEventListener(type, (e) => { Water.disturb(e.clientX ?? innerWidth / 2, e.clientY ?? innerHeight / 2, 0.4); restartCount(); waitForZen(); }, { passive: true });
}

const KONAMI = "ArrowUp ArrowUp ArrowDown ArrowDown ArrowLeft ArrowRight ArrowLeft ArrowRight KeyB KeyA".split(" ");
let typed = [], konami = false;
addEventListener("keydown", (e) => {
  if (e.key === "Escape") return turnBack({ count: $("view-closed").hidden });
  typed = [...typed, e.code].slice(-10);
  if (!konami && typed.join() === KONAMI.join()) { konami = true; tickClock(); whisper(i18n.t("egg.konami")); find("konami"); }
  const writing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if (e.code === "Space" && task?.how === "hold") { e.preventDefault(); return holding(true); }
  if (e.ctrlKey || e.metaKey || e.altKey || writing) return;
  if (!$("view-intent").hidden && /^[1-9]$/.test(e.key)) {
    e.preventDefault(); // the next screen may have a text box, which would get the digit too
    $("intents").children[e.key - 1]?.click();
  } else if (task?.quiet && !["Shift", "Control", "Alt", "Meta"].includes(e.key)) {
    Water.disturb(innerWidth / 2, innerHeight * 0.7, 0.4);
    restartCount();
  }
});
addEventListener("keyup", (e) => { if (e.code === "Space") holding(false); });

// ===== Things to find =====
const now0 = new Date();
const isPi = now0.getMonth() === 2 && now0.getDate() === 14;
function surprises() {
  const h = now0.getHours();
  if (h >= 3 && h < 5) { whisper(i18n.t("egg.night", { time: i18n.time(now0) })); find("owl"); }
  if (videoId === "dQw4w9WgXcQ") { whisper(i18n.t("egg.roll")); find("roll"); }
  if (now0.getMonth() === 3 && now0.getDate() === 1) { Water.flip(true); whisper(i18n.t("egg.april")); }
  if (!settings.visitors) return;
  const luck = Math.random();
  if (luck < 1 / 120) setTimeout(() => Water.summon("nessie"), 5000);
  else if (luck < 1 / 20) Water.summon("boat");
  else if (luck < 1 / 8) setTimeout(() => Water.summon("star"), 2500);
}
$("find-text").addEventListener("input", (e) => {
  const v = e.target.value.trim().toLowerCase();
  if (/^(ברווז|געגע|duck|quack)$/.test(v)) { Water.summon("duck"); whisper(i18n.t("egg.duck")); if (settings.sound !== "off") Sound.quack(settings.volume); find("duck"); }
  if (/איינשטיין|תורת היחסות|einstein|relativity|e ?= ?mc(2|\^2|²)/.test(v)) { document.documentElement.classList.add("relativity"); whisper(i18n.t("egg.relativity")); find("relativity"); }
});
let pokes = 0;
document.addEventListener("click", (e) => {
  if (e.target.closest("button, input, textarea, label, a")) return;
  const what = Water.hit(e.clientX, e.clientY);
  if (what === "nessie") { whisper(i18n.t("egg.nessie")); find("nessie"); }
  if (what === "disc" && ++pokes === 7) {
    const moon = ["night", "aurora"].includes(Water.sky);
    Water.face(moon ? "awake" : "shades");
    find(moon ? "moon" : "sun");
  }
});

// ===== Start =====
let started = false;
async function read() {
  const data = await store.get([...W.STATE_KEYS, "stats", "dare"]);
  st = W.stateFrom(data);
  ({ settings } = st);
  look = W.effective(settings);
  ({ stats, dare } = data);
  today = W.todayOf(st.today, settings);
  i18n = globalThis.WaitI18n.maker(globalThis.WaitI18n.pick(data.lang));
}
function restart() { if (!gone) read().then(decide); }

function decide() {
  const v = verdict();
  if (v.do === "pass") return go();
  if (!started) {
    started = true;
    globalThis.WaitI18n.apply(document, i18n);
    document.title = i18n.t("gate.title");
    document.documentElement.classList.toggle("big", settings.bigText);
    const sum = P.summary(stats, settings);
    const rain = settings.weather === "surprise" ? T.any(["none", "none", "rain", "snow"]) : settings.weather;
    Water.configure({ ducks: settings.life ? sum.streak : 0, boats: settings.life ? sum.weekTurned : 0, rain, quiet: settings.calmMotion });
    tickClock();
    setInterval(tickClock, 20_000);
    const d = dare && P.dareProgress(dare, stats, settings);
    if (d && !d.done && !d.failed) whisper(i18n.t("gate.dare", { x: i18n.t("dare." + dare.id), n: d.n, of: d.of }));
    surprises();
  }
  showToday();
  setUpSkip(v.do === "closed");
  if (v.do === "closed") return showClosed(v);
  $("back").hidden = false;
  askWhy(v.why);
}
restart();

// Several videos can be waiting in different tabs. One decision opens them all.
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== "local" || !settings || gone) return;
  if (!(c.settings || c.session || c.snoozeUntil || c.timer)) return;
  read().then(() => {
    const v = verdict();
    if (v.do === "pass" && !document.hidden) go();
    else if ((v.do === "closed") !== !$("view-closed").hidden) decide();
  });
});
document.addEventListener("visibilitychange", () => { if (settings && !document.hidden && !gone) read().then(() => { if (verdict().do === "pass") go(); }); });
addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });
