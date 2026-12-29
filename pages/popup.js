const W = globalThis.Wait;
const $ = (id) => document.getElementById(id);
const store = chrome.storage.local;
let data, st, settings, i18n;

const send = async (msg) => { const r = await globalThis.WaitSend(i18n, msg); await load(); return r; };
const save = (patch) => send({ type: "save", settings: { ...settings, ...patch } });

async function load() {
  data = await store.get([...W.STATE_KEYS, "stats", "later", "contract", "freshBadges"]);
  st = W.stateFrom(data);
  ({ settings } = st);
  i18n = globalThis.WaitI18n.maker(globalThis.WaitI18n.pick(data.lang));
  globalThis.WaitI18n.apply(document, i18n);
  render();
}

function render() {
  const { t, duration, when, time } = i18n;
  const now = Date.now();
  const on = settings.enabled;
  const paused = on && W.snoozed(st.snoozeUntil, now);
  const phase = on && !paused ? W.timerPhase(st.timer, now) : null;
  const visit = on && !paused && W.sessionActive(st.session, now) ? st.session : null;
  const v = on && !paused ? W.verdict("https://www.youtube.com/watch?v=0", st, now) : { do: "pass" };
  const rule = W.activeRule(settings, now);
  const minutes = (until) => Math.ceil((until - now) / W.MIN);

  let title = t("pop.on"), note = "";
  if (!on) title = t("pop.off");
  else if (paused) title = t("pop.snoozed", { time: when(st.snoozeUntil) });
  else if (phase) [title, note] = [t(`pop.timer.${phase.phase}`, { n: minutes(phase.until) }), t("pop.timer.round", { n: phase.round, of: phase.rounds })];
  else if (v.do === "closed" && v.until) title = t("pop.closed", { time: when(v.until) });
  else if (visit) [title, note] = [t("pop.left", { n: minutes(visit.endsAt) }), visit.note || i18n.intentName({ id: visit.intent, label: visit.label })];
  else if (rule) note = t("pop.rule", { time: time(rule.until) });
  if (data.contract?.until > now) note = [note, t("pop.contract", { date: i18n.date(data.contract.until) })].filter(Boolean).join(". ");
  $("state").textContent = title;
  $("state-note").textContent = note;
  $("power").checked = on;
  $("power").setAttribute("aria-label", t("pop.on"));
  $("end").hidden = !visit || !!phase;
  $("resume").hidden = !paused;
  $("timer-stop").hidden = !phase;
  $("actions").hidden = !on || paused || !!phase;

  const today = W.todayOf(st.today, settings, now).ms;
  const week = W.lastDays(7, new Date(), settings.dayStart).reduce((sum, d) => sum + W.dayOf(data.stats, d).ms, 0);
  const goal = settings.goalMinutes * W.MIN;
  $("today").textContent = duration(today);
  $("week").textContent = duration(week);
  $("goal").textContent = goal ? t("pop.goal", { g: t("min", { n: settings.goalMinutes }) }) : "";
  $("meter").hidden = !goal;
  $("meter").classList.toggle("over", goal > 0 && today >= goal);
  if (goal) $("meter").firstElementChild.style.width = Math.min(100, (today / goal) * 100) + "%";
  const streak = W.streak(data.stats, settings, now);
  $("streak").hidden = !streak;
  $("streak").textContent = t(streak === 1 ? "pop.streak.one" : "pop.streak", { n: streak });

  document.querySelector(`[name=mode][value=${settings.mode}]`).checked = true;
  $("mode-desc").textContent = t(`mode.${settings.mode}.desc`);
  $("timer-start").textContent = t("pop.timer.start", { n: settings.timer.work });
  $("snooze-hour").textContent = `${t("pop.snooze")} ${t("pop.snooze.hour")}`;
  $("snooze-day").textContent = `${t("pop.snooze")} ${t("pop.snooze.day")}`;
  $("later").hidden = !data.later?.length;
  $("later").textContent = t("pop.later", { n: data.later?.length || 0 });
  const fresh = data.freshBadges?.at(-1);
  $("badge").hidden = !fresh;
  if (fresh) $("badge").textContent = t("pop.badge", { x: t("bdg." + fresh) });
}

$("power").addEventListener("change", async (e) => {
  await chrome.runtime.sendMessage({ type: "resume" });
  save({ enabled: e.target.checked });
});
document.querySelectorAll("[name=mode]").forEach((r) => r.addEventListener("change", () => save({ mode: r.value })));
$("end").addEventListener("click", () => send({ type: "endSession" }));
$("resume").addEventListener("click", () => send({ type: "resume" }));
$("timer-start").addEventListener("click", () => send({ type: "timerStart" }));
$("timer-stop").addEventListener("click", () => send({ type: "timerStop" }));
$("snooze-hour").addEventListener("click", () => send({ type: "snooze", until: Date.now() + 3_600_000 }));
$("snooze-day").addEventListener("click", () => {
  // "Tomorrow" starts at 5 in the morning, so a late night doesn't end it at midnight.
  const now = new Date();
  send({ type: "snooze", until: new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() < 5 ? 0 : 1), 5).getTime() });
});
const page = (path) => { chrome.tabs.create({ url: chrome.runtime.getURL("pages/" + path) }); window.close(); };
$("open").addEventListener("click", () => page("options.html"));
$("later").addEventListener("click", () => page("options.html#later"));
$("lake").addEventListener("click", () => page("lake.html"));
$("badge").addEventListener("click", async () => { await store.remove("freshBadges"); page("lake.html#badges"); });

chrome.storage.onChanged.addListener(() => { if (!document.querySelector("dialog[open]")) load(); });
setInterval(() => data && render(), 10_000);
load();
