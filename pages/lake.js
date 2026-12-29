const W = globalThis.Wait;
const P = globalThis.WaitProgress;
const $ = (id) => document.getElementById(id);
let i18n, settings, data, sum;

// A lantern, lit once the achievement is earned.
const LANTERN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 34" aria-hidden="true"><rect x="6" y="5" width="18" height="23" rx="4" fill="FILL" stroke="currentColor" stroke-width="1.5"/><path d="M4 29h22M11 5V2h8v3" stroke="currentColor" stroke-width="1.5" fill="none"/>FLAME</svg>';
function lantern(lit) {
  const text = LANTERN.replace("FILL", lit ? "#ffcf87" : "none").replace("FLAME", lit ? '<ellipse cx="15" cy="18" rx="3.4" ry="6" fill="#fff3d6"/>' : "");
  return document.importNode(new DOMParser().parseFromString(text, "image/svg+xml").documentElement, true);
}

function badges() {
  const got = data.badges || {};
  const t = i18n.t;
  const ids = P.BADGES.map(([id]) => id);
  const known = ids.filter((id) => got[id]).sort((a, b) => got[b] - got[a]);
  const ahead = ids.filter((id) => !got[id]);
  $("badges-title").textContent = t("lake.badges", { n: known.length, of: ids.length });
  $("open").textContent = t("lake.badges", { n: known.length, of: ids.length });
  $("list").replaceChildren(...[...known, ...ahead].map((id) => {
    const secret = !got[id] && P.SECRETS.has(id);
    const li = document.createElement("li");
    li.className = got[id] ? "" : "not";
    const line = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    li.append(lantern(!!got[id]), line("b", t(secret ? "bdg.secret" : "bdg." + id)), line("span", t(secret ? "bdg.secret.d" : `bdg.${id}.d`)), line("small", got[id] ? t("lake.when", { d: i18n.date(got[id]) }) : t("lake.locked")));
    return li;
  }));
}

function render() {
  const t = i18n.t;
  globalThis.WaitI18n.apply(document, i18n);
  document.title = t("nav.lake");
  document.documentElement.classList.toggle("big", settings.bigText);
  sum = P.summary(data.stats, settings, data.record || {});
  const r = P.rank(sum.turned);
  $("rank").textContent = t("rank." + r.id);
  $("next").textContent = r.next ? t("lake.next", { n: r.to - sum.turned, x: t("rank." + r.next) }) : t("lake.top");
  $("life").textContent = [settings.goalMinutes ? t("lake.ducks", { n: sum.streak }) : t("lake.noducks"), t("lake.boats", { n: sum.weekTurned })].join(settings.goalMinutes ? ". " : " ");
  $("best").textContent = data.record?.stones ? t("lake.best", { n: data.record.stones }) : "";
  Water.configure({ ducks: sum.streak, boats: sum.weekTurned, rain: settings.weather === "surprise" ? "none" : settings.weather, quiet: false });
  Water.setHorizon(0.5);
  const tick = () => Water.setSky(new Date(), settings.scene);
  tick();
  clearInterval(render.timer);
  render.timer = setInterval(tick, 30_000);
  badges();
}

// ===== Skipping stones =====
let trail = null;
const free = (e) => !e.target.closest("button, a, dialog") && !document.querySelector("dialog[open]");
addEventListener("pointerdown", (e) => { if (free(e) && e.clientY > innerHeight * 0.5) trail = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }]; });
addEventListener("pointermove", (e) => {
  Water.disturb(e.clientX, e.clientY, 0.02);
  if (!trail) return;
  trail.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  trail = trail.filter((p) => e.timeStamp - p.t < 90); // the speed of the last moment is what counts
});
let fade;
function score(text) {
  $("score").textContent = text;
  $("score").classList.add("on");
  clearTimeout(fade);
  fade = setTimeout(() => $("score").classList.remove("on"), 1600);
}
addEventListener("pointerup", (e) => {
  if (!trail) return;
  const from = trail[0];
  trail = null;
  const dt = Math.max(8, e.timeStamp - from.t);
  const vx = (e.clientX - from.x) / dt, vy = (e.clientY - from.y) / dt;
  if (Math.hypot(vx, vy) < 0.15) return;
  Water.throwStone(e.clientX, Math.max(e.clientY, innerHeight * 0.55), vx, vy, (n) => score(i18n.t("lake.hops", { n })), (n) => {
    chrome.runtime.sendMessage({ type: "stones", n });
  });
});

let pokes = 0;
addEventListener("click", (e) => {
  if (!free(e) || Water.hit(e.clientX, e.clientY) !== "disc" || ++pokes !== 7) return;
  const moon = ["night", "aurora"].includes(Water.sky);
  Water.face(moon ? "awake" : "shades");
  chrome.runtime.sendMessage({ type: "found", id: moon ? "moon" : "sun" });
});

$("open").addEventListener("click", () => $("badges").showModal());
$("close").addEventListener("click", () => $("badges").close());

async function load() {
  data = await chrome.storage.local.get(["settings", "stats", "badges", "record", "lang"]);
  settings = W.normalize(data.settings);
  i18n = globalThis.WaitI18n.maker(globalThis.WaitI18n.pick(data.lang));
  render();
}
load().then(() => { if (location.hash === "#badges") $("badges").showModal(); });
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== "local") return;
  if (c.record) { data.record = c.record.newValue; $("best").textContent = i18n.t("lake.best", { n: data.record.stones }); }
  if (c.badges) { data.badges = c.badges.newValue; badges(); }
  if (c.lang) load();
});
