// Runs the real extension in Chromium against the stand-in site.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startServer } from "./fake-youtube.mjs";

const EXT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const YT = "https://www.youtube.com";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, ctx, sw, id;
const errors = [];

async function launch(ext = EXT, dir = fs.mkdtempSync(path.join(os.tmpdir(), "wait-"))) {
  const map = ["*.youtube.com", "youtube.com", "youtu.be", "example.com", "notyoutube.com"].map((h) => `MAP ${h}:443 127.0.0.1:${server.port}`);
  const c = await chromium.launchPersistentContext(dir, {
    channel: "chromium", headless: true, viewport: { width: 1280, height: 800 }, locale: "en-US",
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--ignore-certificate-errors", "--no-proxy-server", "--lang=en-US",
      `--host-resolver-rules=${map.join(",")}`],
  });
  const worker = c.serviceWorkers()[0] || (await c.waitForEvent("serviceworker"));
  return { ctx: c, sw: worker, id: new URL(worker.url()).host, dir };
}

let control; // an extension page that stays open, so tests don't depend on the worker being awake
const get = (keys = null) => control.evaluate((k) => chrome.storage.local.get(k), keys);
const set = (o) => control.evaluate((v) => chrome.storage.local.set(v), o);
const tell = (msg) => control.evaluate((m) => chrome.runtime.sendMessage(m), msg);
// Settings are given as { "focus.shorts": true, ... } on top of the defaults.
const reset = async (patch = {}) => {
  await control.evaluate(async (patch) => {
    const keep = await chrome.storage.local.get("schema");
    await chrome.storage.local.clear();
    await chrome.storage.session.clear();
    const s = structuredClone(Wait.DEFAULTS);
    for (const [k, v] of Object.entries(patch)) Wait.put(s, k, v);
    await chrome.storage.local.set({ ...keep, settings: Wait.normalize(s), lang: "en" });
  }, patch);
};
const change = (patch) => control.evaluate(async (patch) => {
  const { settings } = await chrome.storage.local.get("settings");
  for (const [k, v] of Object.entries(patch)) Wait.put(settings, k, v);
  await chrome.storage.local.set({ settings });
}, patch);
const day = async (o) => { const key = await control.evaluate("Wait.dayKey()"); const d = await control.evaluate((o) => ({ ...Wait.emptyDay(), ...o }), o); await set({ today: { key, ...d }, stats: { since: "2020-01-01", days: { [key]: d } } }); };
const today = async () => (await get("today")).today;
const session = (over = {}) => ({ id: Date.now(), intent: "learn", label: "", note: "", minutes: 45, startedAt: Date.now(), endsAt: Date.now() + 45 * 60_000, extended: 0, videos: 0, shorts: 0, seen: [], ...over });
const open = async (url) => { const p = await ctx.newPage(); await p.goto(url).catch(() => {}); return p; };
const page = (name) => open(`chrome-extension://${id}/pages/${name}`);
const isGate = (p) => p.waitForURL(/pages\/gate\.html/, { timeout: 4000 }).then(() => p.waitForSelector("body[data-view]"));
const view = (p, name) => p.waitForSelector(`body[data-view=${name}]`, { timeout: 12_000 });
const stays = async (p, pattern) => { await sleep(500); assert.match(p.url(), pattern); assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).visibility), "visible"); };
const pick = (p, id) => p.locator("#intents button").nth(["work", "learn", "sent", "music", "hobby", "tech-news", "news", "waste"].indexOf(id));
const finishCount = async (p) => { await view(p, "count"); await p.evaluate("task.left = 1"); };
const count = (p) => p.evaluate("task ? Math.ceil(task.left / 1000) : null");
const layer = (p) => p.locator("wait-layer").count();
const paused = (p) => p.evaluate(() => document.querySelector("video").paused);
const playing = (p) => p.waitForFunction(() => { const v = document.querySelector("video"); return v && !v.paused && v.duration > 0; });
const press = async (p, ...keys) => { for (const k of keys) await p.keyboard.press(k); await sleep(400); };

before(async () => {
  server = await startServer();
  ({ ctx, sw, id } = await launch());
  ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(`${p.url()}: ${e.message}`)));
  control = await ctx.newPage();
  await control.goto(`chrome-extension://${id}/pages/popup.html`);
});
after(async () => { await ctx.close(); server.close(); });

test("installing opens the welcome page", async () => {
  await sleep(300);
  assert.ok(ctx.pages().some((p) => p.url().endsWith("options.html?welcome=1")));
});

test("pauses viewing pages and nothing else", async () => {
  await reset();
  for (const url of [YT + "/", YT + "/watch?v=aaaaaaaaaaa", YT + "/shorts/aaaaaaaaaaa", "https://youtu.be/aaaaaaaaaaa", "https://youtube.com/"]) {
    const p = await open(url); await isGate(p); await p.close();
  }
  for (const [url, end] of [
    [YT + "/redirect?q=https%3A%2F%2Fexample.com%2F", /example\.com/], [YT + "/account", /account/],
    ["https://studio.youtube.com/", /studio/], ["https://accounts.youtube.com/x", /accounts/],
    [YT + "/results?search_query=x", /results/], ["https://notyoutube.com/", /notyoutube/],
  ]) { const p = await open(url); await stays(p, end); await p.close(); }
});

test("clicking the YouTube logo or a video inside YouTube is caught", async () => {
  await reset();
  const p = await open(YT + "/results?search_query=x");
  await p.click("#logo"); await isGate(p);
  await p.goto(YT + "/results?search_query=x");
  await p.click("a.vid"); await isGate(p);
  assert.match(decodeURIComponent(p.url()), /watch\?v=result00001/);
  await p.close();
});

test("a link in a video description opens", async () => {
  await reset(); await set({ session: session() });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await stays(p, /watch/);
  const [tab] = await Promise.all([ctx.waitForEvent("page"), p.click("#ext")]);
  await tab.waitForURL(/example\.com/); await tab.close(); await p.close();
});

test("a page Chrome loaded in advance is still paused", async () => {
  await reset();
  const p = await open(YT + "/account"); await sleep(1200);
  assert.ok(server.prerendered(), "Chrome really did load the home page in advance");
  await p.click("#home"); await isGate(p); await p.close();
});

test("urgent work: 3 seconds, moving is fine, straight in", async () => {
  await reset();
  const p = await open("https://youtu.be/aaaaaaaaaaa"); await isGate(p);
  const t0 = Date.now();
  await pick(p, "work").click();
  for (let i = 0; i < 10; i++) { await p.mouse.move(300 + i * 40, 300); await sleep(100); }
  await p.waitForURL(/youtube\.com\/watch\?v=aaaaaaaaaaa/, { timeout: 5000 });
  const took = Date.now() - t0;
  assert.ok(took > 2700 && took < 4500, `took ${took}ms`);
  await stays(p, /watch/);
  await p.close();
});

test("quiet count: moving restarts it, sitting still finishes it", async () => {
  await reset();
  const p = await open(YT + "/"); await isGate(p);
  await pick(p, "sent").click(); await sleep(2300);
  assert.ok((await count(p)) <= 3);
  await p.mouse.move(200, 200); await p.mouse.move(400, 300, { steps: 5 });
  assert.equal(await count(p), 5);
  await p.waitForSelector("body[data-view=choice]", { timeout: 7000 });
  await p.click("#yes"); await p.waitForURL(YT + "/"); await stays(p, /youtube\.com\/$/);
  const s = (await get("session")).session;
  assert.equal(s.intent, "sent"); assert.equal(s.minutes, 10);
  await p.close();
});

test("waiting in another tab doesn't count", async () => {
  await reset();
  const p = await open(YT + "/"); await isGate(p);
  await pick(p, "waste").click(); await sleep(300);
  await p.evaluate(() => Object.defineProperty(document, "hidden", { get: () => true, configurable: true }));
  await sleep(200); const a = await p.evaluate("task.left"); await sleep(1500);
  assert.ok(a - (await p.evaluate("task.left")) < 200);
  await p.close();
});

test("typing what you want skips the home page", async () => {
  await reset();
  const p = await open(YT + "/"); await isGate(p);
  await p.fill("#find-text", "double integrals & series"); await pick(p, "learn").click(); await finishCount(p);
  await p.click("#yes"); await p.waitForURL(/results/);
  assert.equal(new URL(p.url()).searchParams.get("search_query"), "double integrals & series");
  await p.close();
});

test("Back after a visit skips the pause screen", async () => {
  await reset();
  const p = await open("https://example.com/"); await p.click("#toyt"); await isGate(p);
  await pick(p, "learn").click(); await finishCount(p); await p.click("#yes"); await p.waitForURL(YT + "/");
  await p.goBack(); await p.waitForURL(/example\.com/); await p.close();
});

test("turning back returns to the page before, and is counted", async () => {
  await reset();
  const p = await open("https://example.com/"); await p.click("#short"); await isGate(p);
  await p.keyboard.press("Escape"); await p.waitForURL(/example\.com/);
  const day = await today();
  assert.deepEqual([day.turned, day.entered], [1, 0]);
  await p.close();
});

test("turning back from a tab opened for YouTube closes it", async () => {
  await reset();
  const p = await open("https://example.com/");
  const [tab] = await Promise.all([ctx.waitForEvent("page"), p.evaluate(() => void window.open("https://www.youtube.com/", "_blank", "noopener"))]);
  await isGate(tab); const closed = tab.waitForEvent("close"); await tab.click("#back"); await closed; await p.close();
});

test("turning back in the only tab keeps the window open", async () => {
  await reset();
  const [p] = await Promise.all([ctx.waitForEvent("page"), control.evaluate(() => chrome.windows.create({ url: "https://www.youtube.com/" }).then((w) => { globalThis.lonely = w.id; }))]);
  await isGate(p); await p.keyboard.press("Escape"); await sleep(1500);
  const tabs = await control.evaluate(() => chrome.tabs.query({ windowId: globalThis.lonely }));
  assert.equal(tabs.length, 1); assert.doesNotMatch(p.url(), /gate\.html|youtube/);
  await p.close();
});

test("time up during full screen leaves full screen", async () => {
  await reset(); await set({ session: session() });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await p.waitForSelector("video");
  await p.evaluate(() => document.addEventListener("click", () => document.querySelector("video").requestFullscreen(), { once: true }));
  await p.mouse.click(700, 600); await p.waitForFunction(() => !!document.fullscreenElement);
  await set({ session: session({ endsAt: Date.now() + 100 }) }); await sleep(1200);
  assert.equal(await p.evaluate(() => !!document.fullscreenElement), false);
  assert.equal(await p.locator("wait-layer").count(), 1);
  await p.close();
});

test("when time is up: video stops, two extensions, then a new reason is needed", async () => {
  await reset({ finishVideo: false, askWorth: false, later: false }); await set({ session: session({ endsAt: Date.now() + 2500 }) });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await playing(p);
  await p.fill("#draft", "a comment I was writing");
  await sleep(3200); assert.equal(await layer(p), 1); assert.equal(await paused(p), true);
  await p.evaluate(() => document.querySelector("video").play().catch(() => {})); await sleep(200);
  assert.equal(await paused(p), true, "can't be started behind the message");
  await press(p, "Escape"); assert.equal(await layer(p), 1, "Escape doesn't dismiss it");
  for (let n = 1; n <= 2; n++) {
    await press(p, "Tab", "Enter");
    assert.equal(await layer(p), 0, "extension " + n); assert.equal(await paused(p), false, "keeps playing");
    const s = (await get("session")).session; assert.equal(s.extended, n);
    await set({ session: { ...s, endsAt: Date.now() + 200 } }); await sleep(900); assert.equal(await layer(p), 1);
  }
  assert.equal(await p.inputValue("#draft"), "a comment I was writing");
  await press(p, "Tab", "Enter"); await isGate(p); // third time: only "new reason" is left
  await p.close();
});

test("going back to a frozen YouTube page after the visit ended is caught", async () => {
  await reset(); await set({ session: session() });
  const p = await open(YT + "/"); await stays(p, /youtube\.com\/$/);
  await p.goto("https://example.com/"); await set({ session: session({ endsAt: Date.now() - 10 }) });
  await p.goBack().catch(() => {}); await isGate(p); await p.close();
});

test("one decision opens every waiting tab", async () => {
  await reset();
  const a = await open(YT + "/watch?v=aaaaaaaaaaa"), b = await open(YT + "/watch?v=bbbbbbbbbbb"); await isGate(a); await isGate(b);
  await pick(b, "work").click(); await b.waitForURL(/youtube\.com\/watch\?v=bbb/, { timeout: 6000 });
  await a.bringToFront(); await a.waitForURL(/youtube\.com\/watch\?v=aaa/); await a.close(); await b.close();
});

test("viewing time survives Chrome stopping the background worker, once per second watched", async () => {
  await reset(); await set({ session: session() });
  const a = await open(YT + "/watch?v=aaaaaaaaaaa"), b = await open(YT + "/watch?v=bbbbbbbbbbb");
  const cdp = await ctx.newCDPSession(control); await cdp.send("ServiceWorker.enable");
  const t0 = Date.now();
  for (let i = 0; i < 3; i++) { await sleep(6000); await cdp.send("ServiceWorker.stopAllWorkers"); }
  await sleep(6000);
  const watched = (Date.now() - t0) / 1000;
  const day = await today();
  assert.ok(Math.abs(day.ms / 1000 - watched) < 8, `watched ${watched}s, recorded ${day.ms / 1000}s`);
  assert.equal(day.intents.learn.ms, day.ms);
  await a.close(); await b.close();
});

test("daily goal doubles the wait, except for urgent", async () => {
  await reset({ goalMinutes: 30 }); await day({ ms: 31 * 60_000, entered: 1 });
  const p = await open(YT + "/"); await isGate(p);
  assert.match(await pick(p, "work").innerText(), /3 sec/); assert.match(await pick(p, "waste").innerText(), /40 sec/);
  assert.match(await p.innerText("#today-text"), /doubled/); await p.close();
});

test("emergency skips run out", async () => {
  await reset({ skipsPerDay: 1, runawaySkip: false });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await isGate(p); await p.click("#skip"); await p.waitForURL(/youtube\.com\/watch/);
  assert.equal((await get("session")).session.minutes, 10); assert.equal((await today()).skips, 1);
  await set({ session: null }); await p.goto(YT + "/watch?v=aaaaaaaaaaa").catch(() => {}); await isGate(p);
  assert.equal(await p.isVisible("#skip"), false);
  assert.equal((await tell({ type: "begin", intent: "work", skipped: true })).ok, false);
  await p.close();
});

test("the skip button runs away, then gives up", async () => {
  await reset();
  const p = await open(YT + "/"); await isGate(p);
  for (let i = 0; i < 9; i++) { const b = await p.locator("#skip").boundingBox(); await p.mouse.move(640, 300); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 3 }); await sleep(300); }
  await p.locator("#skip").click({ timeout: 2000 }); await p.waitForURL(YT + "/"); await p.close();
});

test("always-open list, snooze and off", async () => {
  await reset({ allow: [{ type: "playlist", id: "PL123456789" }] });
  let p = await open(YT + "/watch?v=aaaaaaaaaaa&list=PL123456789"); await stays(p, /watch/); await p.close();
  await reset(); await set({ snoozeUntil: Date.now() + 1500 });
  p = await open(YT + "/watch?v=aaaaaaaaaaa"); await stays(p, /watch/); await sleep(1800);
  assert.equal(await p.locator("wait-layer").count(), 1, "says when the snooze ends"); await p.close();
  await reset({ enabled: false }); p = await open(YT + "/"); await stays(p, /youtube/); await p.close();
});

test("cleaner YouTube hides things only when asked", async () => {
  await reset(); await set({ session: session() });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await p.waitForSelector("video");
  assert.equal(await p.isVisible("#related"), true);
  await change({ mode: "study" }); await sleep(900);
  assert.equal(await p.isVisible("#related"), false); assert.equal(await p.isVisible("#comments"), true);
  assert.equal(await p.isVisible("ytd-mini-guide-entry-renderer"), false);
  assert.equal(await p.getAttribute(".ytp-autonav-toggle-button", "aria-checked"), "false");
  await p.close();
});

test("settings page: every setting has a row, search finds it, changes are saved", async () => {
  await reset();
  const p = await page("options.html");
  const rows = await p.locator("[data-path]").evaluateAll((l) => l.map((n) => n.dataset.path));
  assert.deepEqual([...rows].sort(), (await control.evaluate(() => Object.keys(Wait.FIELDS))).sort());
  await p.fill("#search", "comments"); await sleep(100);
  assert.deepEqual(await p.locator("[data-path]:visible").evaluateAll((l) => l.map((n) => n.dataset.path)), ["focus.comments"]);
  await p.locator("[data-path='focus.comments'] input").check(); await sleep(200);
  await p.fill("#search", "zzzz"); assert.equal(await p.isVisible("#nothing"), true); await p.fill("#search", "");
  await p.goto(p.url().split("#")[0] + "#intents");
  await p.locator("#intents tbody input[type=number]").first().fill("7"); await p.keyboard.press("Tab");
  await p.click("#intents .buttons button"); await sleep(300); await p.keyboard.type("Cooking"); await p.keyboard.press("Tab"); await sleep(200);
  await p.goto(p.url().split("#")[0] + "#allow");
  await p.fill("#allow-link", "nope"); await p.keyboard.press("Enter"); assert.match(await p.innerText("#allow-error"), /isn't a link/);
  await p.fill("#allow-link", "https://www.youtube.com/playlist?list=PL999999999"); await p.keyboard.press("Enter"); await sleep(300);
  const { settings } = await get("settings");
  assert.equal(settings.focus.comments, true); assert.equal(settings.intents[0].wait, 7); assert.equal(settings.intents.at(-1).label, "Cooking"); assert.equal(settings.allow[0].id, "PL999999999");
  await p.goto(p.url().split("#")[0] + "#general"); await p.locator("#general select").last().selectOption("he"); await sleep(300);
  assert.equal(await p.getAttribute("html", "dir"), "rtl"); await p.close(); await set({ lang: "en" });
  const g = await open(YT + "/"); await isGate(g); assert.match(await g.locator("#intents button").last().innerText(), /Cooking/); await g.close();
});

test("the pause screen can't be used to send people elsewhere", async () => {
  await reset(); await set({ session: session() });
  const p = await open(`chrome-extension://${id}/pages/gate.html?t=${encodeURIComponent("https://example.com/")}`);
  await p.waitForURL(/www\.youtube\.com/); await p.close();
});

// ===== Challenges =====
test("breathing, holding, typing and exercises each lead in", async () => {
  await reset({ challenge: "breathe" });
  const p = await open(YT + "/"); await isGate(p);
  const t0 = Date.now(); await pick(p, "sent").click(); await view(p, "choice"); assert.ok(Date.now() - t0 > 7500, "one full breath");

  await change({ challenge: "hold" }); await p.reload(); await view(p, "intent"); await pick(p, "sent").click(); await view(p, "count");
  await sleep(700); assert.equal(await count(p), 5, "nothing happens until it is held");
  await p.keyboard.down("Space"); await sleep(1500); await p.keyboard.up("Space"); await sleep(150); assert.equal(await count(p), 5, "letting go starts over");
  await p.hover("#hold"); await p.mouse.down(); await view(p, "choice"); await p.mouse.up();

  await change({ challenge: "type" }); await p.reload(); await view(p, "intent"); await p.keyboard.press("3"); await view(p, "type");
  assert.equal(await p.inputValue("#type-text"), "", "the key that chose the reason isn't typed");
  const goal = await p.evaluate("task.text"); assert.match(goal, /A video someone sent me.*10 minutes/);
  await p.evaluate(() => { const d = new DataTransfer(); d.setData("text", "x"); window.pasted = !document.getElementById("type-text").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
  assert.equal(await p.evaluate("pasted"), true, "pasting is blocked");
  await p.keyboard.type("I bm"); assert.equal(await p.locator("#type-goal .bad").count(), 1);
  await p.fill("#type-text", ""); await p.keyboard.type(goal.toUpperCase()); await view(p, "choice");

  await change({ challenge: "math", mathLevel: "hard" }); await p.reload(); await view(p, "intent"); await pick(p, "waste").click(); await view(p, "math");
  await p.fill("#math-answer", "123456"); await p.keyboard.press("Enter"); assert.match(await p.innerText("#math-hint"), /Not quite/);
  const n = await p.evaluate("task.list.length"); assert.equal(n, 3);
  for (let i = 0; i < n; i++) { await p.fill("#math-answer", String(await p.evaluate("task.list[task.n].answer"))); await p.keyboard.press("Enter"); }
  await view(p, "choice"); await p.close();
});

test("writing what you want can be required, and comes back at the end", async () => {
  await reset({ requireNote: true });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await isGate(p);
  await pick(p, "work").click(); assert.equal(await p.getAttribute("body", "data-view"), "intent");
  await p.fill("#find-text", "the proof"); await pick(p, "work").click(); await p.waitForURL(/youtube\.com\/watch/, { timeout: 6000 });
  assert.equal((await get("session")).session.note, "the proof"); await p.close();
});

// ===== Closed =====
test("schedule, hard limit, visits, break and monk mode close YouTube", async () => {
  await reset({ schedule: [{ id: "a", on: true, days: [0, 1, 2, 3, 4, 5, 6], from: "00:00", to: "23:59", act: "closed" }], skipsPerDay: 0 });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await isGate(p); await view(p, "closed");
  assert.match(await p.innerText("#closed-title"), /closed right now/); assert.equal(await p.isVisible("#skip"), false);
  assert.equal((await tell({ type: "begin", intent: "work", target: YT + "/" })).ok, false, "the worker refuses too");
  await change({ schedule: [] }); await view(p, "intent"); // opens by itself
  for (const [patch, d, title] of [[{ hardMinutes: 30 }, { ms: 31 * 60_000 }, /used up/], [{ maxVisits: 2 }, { entered: 2 }, /No visits left/]]) {
    await reset(patch); await day(d); await p.goto(YT + "/").catch(() => {}); await isGate(p); await view(p, "closed"); assert.match(await p.innerText("#closed-title"), title);
  }
  await p.click("#skip", { force: true }).catch(() => {});
  await reset({ restMinutes: 30 }); await set({ session: session({ endsAt: Date.now() - 1000 }) }); await p.goto(YT + "/").catch(() => {}); await isGate(p); await view(p, "closed"); assert.match(await p.innerText("#closed-title"), /break between/);
  await reset({ mode: "monk" }); await p.goto(YT + "/").catch(() => {}); await isGate(p); await view(p, "closed");
  await p.fill("#closed-text", "fourier"); await p.keyboard.press("Enter"); await p.waitForURL(/results\?search_query=fourier/); await p.close();
});

test("a limit reached while watching stops the video", async () => {
  await reset({ hardMinutes: 30 }); await day({ ms: 29.95 * 60_000 }); await set({ session: session() });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await playing(p); assert.equal(await layer(p), 0);
  await sleep(6500); assert.equal(await layer(p), 1); assert.equal(await paused(p), true); await p.close();
});

test("focus timer: closed while working, open in the break", async () => {
  await reset(); await set({ session: session() });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await playing(p);
  assert.equal((await tell({ type: "timerStart" })).ok, true); await sleep(700);
  assert.equal(await layer(p), 1, "starting the timer ends the visit"); await p.close();
  const g = await open(YT + "/"); await isGate(g); await view(g, "closed"); assert.match(await g.innerText("#closed-more"), /Round 1 of 4/);
  const { timer } = await get("timer"); await set({ timer: { ...timer, startedAt: Date.now() - 25.5 * 60_000 } });
  await g.waitForURL(YT + "/"); await g.close();
});

// ===== During the visit =====
test("one-video visits end with the video, and another video asks again", async () => {
  await reset({ askWorth: true });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await isGate(p); await pick(p, "sent").click(); await finishCount(p); await p.click("#yes"); await p.waitForURL(/youtube\.com\/watch/); await playing(p); await sleep(300);
  assert.equal((await get("session")).session.video, "aaaaaaaaaaa");
  await p.evaluate(() => { const v = document.querySelector("video"); v.loop = false; v.currentTime = v.duration - 0.4; }); await sleep(1500);
  assert.equal(await layer(p), 1);
  await press(p, "Shift+Tab", "Shift+Tab", "Enter"); await sleep(200); // "Yes", it was worth it
  const d = await today(); assert.equal(d.yes + d.no, 1);
  await set({ session: session({ one: true, video: "aaaaaaaaaaa" }) });
  await p.goto(YT + "/watch?v=bbbbbbbbbbb").catch(() => {}); await isGate(p); assert.match(await p.innerText("#whisper"), /one video/); await p.close();
});

test("finishing the current video, once", async () => {
  await reset({ askWorth: false }); await set({ session: session({ endsAt: Date.now() + 1500 }) });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await playing(p); await sleep(2200); assert.equal(await layer(p), 1);
  await press(p, "Tab", "Enter"); assert.equal(await layer(p), 0);
  const { session: s } = await get("session"); assert.equal(s.finished, true); assert.ok(s.endsAt - Date.now() < 22_000);
  assert.equal((await tell({ type: "finish", left: 9000 })).ok, false); await p.close();
});

test("Shorts limit, and Shorts as regular videos", async () => {
  await reset({ shortsMax: 1 }); await set({ session: session() });
  const p = await open(YT + "/shorts/aaaaaaaaaaa"); await sleep(500); assert.equal(await layer(p), 0);
  await p.click("#shorts"); await sleep(900); assert.equal(await layer(p), 1, "the second one is over the limit"); assert.equal((await today()).shorts, 2);
  await reset({ "focus.shortsToVideo": true }); await set({ session: session() });
  await p.goto(YT + "/shorts/ccccccccccc").catch(() => {}); await p.waitForURL(/youtube\.com\/watch\?v=ccccccccccc/); await p.close();
});

test("notebook keeps the time in the video", async () => {
  await reset(); await set({ session: session() });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await playing(p); await sleep(300);
  await p.evaluate(() => { const v = document.querySelector("video"); v.pause(); v.currentTime = 12.3; }); await sleep(200);
  await p.mouse.click(45, 800 - 36); await sleep(400); await p.keyboard.type("an idea k"); await p.keyboard.press("Enter"); await sleep(400);
  assert.equal(await paused(p), true, "typing doesn't reach the player");
  const { notes } = await get("notes"); assert.deepEqual([notes.aaaaaaaaaaa.items[0].t, notes.aaaaaaaaaaa.items[0].text], [12, "an idea k"]);
  const o = await page("options.html#notes"); assert.match(await o.innerText("#notes"), /0:12\s*an idea k/); await o.close(); await p.close();
});

test("saving for later turns back and keeps the title", async () => {
  await reset();
  const p = await open(YT + "/results?search_query=x"); await p.click("a.vid"); await isGate(p); await p.click("#later"); await p.waitForURL(/results/);
  const { later } = await get("later"); assert.deepEqual([later[0].video, later[0].title], ["result00001", "Result"]);
  const d = await today(); assert.deepEqual([d.turned, d.later], [1, 1]); await p.close();
  const o = await page("options.html#later"); assert.match(await o.innerText("#later"), /Result/); await o.click("#later .link"); await sleep(300); assert.equal((await get("later")).later.length, 0); await o.close();
});

test("player helpers: speed, waiting for a click, pausing in the background, fading", async () => {
  await reset({ "focus.speed": "1.5", "focus.pauseHidden": true, fadeMinutes: 10 }); await set({ session: session({ endsAt: Date.now() + 5 * 60_000 }) });
  const p = await open(YT + "/watch?v=aaaaaaaaaaa"); await playing(p); await sleep(300);
  assert.equal(await p.evaluate(() => document.querySelector("video").playbackRate), 1.5);
  assert.match(await p.evaluate(() => getComputedStyle(document.documentElement).filter), /saturate\(0\.[45]/);
  await p.evaluate(() => { Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await p.close();
  await reset({ "focus.waitForPlay": true }); await set({ session: session() });
  const q = await open(YT + "/watch?v=aaaaaaaaaaa"); await sleep(1200); assert.equal(await paused(q), true);
  await q.mouse.click(600, 700); await q.evaluate(() => document.querySelector("video").play()); await sleep(300); assert.equal(await paused(q), false); await q.close();
});

test("the visit can end when YouTube is closed", async () => {
  await reset({ endWithTabs: true }); await set({ session: session() });
  const a = await open(YT + "/watch?v=aaaaaaaaaaa"), b = await open(YT + "/watch?v=bbbbbbbbbbb"); await sleep(300);
  await a.close(); await sleep(900); assert.ok((await get("session")).session.endsAt > Date.now(), "one tab is still open");
  await b.close(); await sleep(1200); assert.ok((await get("session")).session.endsAt <= Date.now());
});

// ===== The lock =====
test("password: easing asks for it, tightening doesn't, and it isn't stored", async () => {
  await reset({ hardMinutes: 60 });
  const o = await page("options.html#lock");
  await o.fill("#lock-pass1", "open sesame"); await o.fill("#lock-pass2", "different"); await o.click("#lock-set"); assert.match(await o.innerText("#lock"), /two passwords are different/);
  await o.fill("#lock-pass2", "open sesame"); await o.click("#lock-set"); await sleep(1200);
  const { lock } = await get("lock"); assert.equal(lock.type, "password"); assert.ok(!JSON.stringify(await get()).includes("sesame"));
  assert.equal((await control.evaluate(() => chrome.storage.local.get("settings"))).settings.hardMinutes, 60);

  await o.goto(o.url().split("#")[0] + "#limits");
  const box = o.locator("[data-path=hardMinutes] input");
  await box.fill("45"); await box.press("Tab"); await sleep(400); assert.equal((await get("settings")).settings.hardMinutes, 45, "tighter goes through");
  await box.fill("90"); await box.press("Tab"); await o.waitForSelector("dialog.unlock[open]");
  await o.fill("dialog.unlock input", "wrong"); await o.keyboard.press("Enter"); await o.waitForFunction(() => document.querySelector(".unlock .error").textContent);
  await o.locator("dialog.unlock .quiet").first().click(); await sleep(300);
  assert.equal((await get("settings")).settings.hardMinutes, 45); assert.equal(await o.locator("[data-path=hardMinutes] input").inputValue(), "45", "the box goes back");
  for (const msg of [{ type: "snooze", until: Date.now() + 9e5 }, { type: "setLock", kind: null }, { type: "save", settings: { enabled: false } }]) assert.equal((await tell(msg)).ok, false, msg.type);
  await o.locator("[data-path=hardMinutes] input").fill("90"); await o.keyboard.press("Tab"); await o.waitForSelector("dialog.unlock[open]");
  await o.fill("dialog.unlock input", "open sesame"); await o.keyboard.press("Enter"); await sleep(1500);
  assert.equal((await get("settings")).settings.hardMinutes, 90, "and the change that was waiting is saved");
  await tell({ type: "lockNow" }); assert.equal((await tell({ type: "save", settings: {} })).ok, false); await o.close();
});

test("too many wrong passwords wait a minute, and forgetting takes a day", async () => {
  await reset(); await tell({ type: "setLock", kind: "password", password: "abcd" });
  for (let i = 0; i < 5; i++) await tell({ type: "unlock", password: "x" });
  const r = await tell({ type: "unlock", password: "abcd" }); assert.equal(r.ok, false); assert.ok(r.retryAt > Date.now());
  await tell({ type: "forgot" }); assert.equal((await tell({ type: "unlock", forgot: true })).ok, false);
  const { lock } = await get("lock"); await set({ lock: { ...lock, forgotAt: Date.now() - 25 * 3_600_000 } });
  assert.equal((await tell({ type: "unlock", forgot: true })).ok, true); assert.equal((await get("lock")).lock, undefined);
});

test("locks by exercises, typing and waiting", async () => {
  await reset(); await tell({ type: "setLock", kind: "math" });
  const o = await page("options.html#general"); await o.locator("[data-path=enabled] input").click(); await o.waitForSelector(".exercises input");
  const asks = await o.locator(".exercises span").allInnerTexts(); assert.equal(asks.length, 5);
  for (let i = 0; i < 5; i++) { const v = await o.evaluate((s) => { const m = /^(\d+) mod (\d+)$/.exec(s); if (m) return m[1] % m[2]; let r; const n = (x) => +x; if ((r = /^\((\d+) \+ (\d+)\) × (\d+)$/.exec(s))) return (n(r[1]) + n(r[2])) * n(r[3]); if ((r = /^(\d+)²$/.exec(s))) return n(r[1]) ** 2; if ((r = /^(\d+)% × (\d+)$/.exec(s))) return (n(r[1]) * n(r[2])) / 100; r = /^(\d+) × (\d+)$/.exec(s); return n(r[1]) * n(r[2]); }, asks[i].replace(/ =$/, "").trim()); await o.locator(".exercises input").nth(i).fill(String(v)); }
  await o.keyboard.press("Enter"); await sleep(500); assert.equal((await get("settings")).settings.enabled, false);
  await reset(); await tell({ type: "setLock", kind: "type" }); await o.reload(); await o.locator("[data-path=enabled] input").click(); await o.waitForSelector(".unlock textarea");
  await o.fill(".unlock textarea", await o.innerText(".unlock blockquote")); await o.click(".unlock .main"); await sleep(500); assert.equal((await get("settings")).settings.enabled, false); await o.close();
  await reset(); await tell({ type: "setLock", kind: "wait", minutes: 30 }); await tell({ type: "unlockTask" }); assert.equal((await tell({ type: "unlock" })).ok, false);
  const { lock } = await get("lock"); await set({ lock: { ...lock, requestAt: Date.now() - 31 * 60_000 } }); assert.equal((await tell({ type: "unlock" })).ok, true);
});

test("a signed contract holds even with the password, and breaking it takes a day", async () => {
  await reset(); await tell({ type: "setLock", kind: "password", password: "abcd" });
  const o = await page("options.html#lock"); await o.click("#con-sign"); assert.match(await o.innerText("#lock"), /sign inside/);
  const b = await o.locator("#sign").boundingBox(); await o.mouse.move(b.x + 40, b.y + 60); await o.mouse.down(); await o.mouse.move(b.x + 160, b.y + 30, { steps: 5 }); await o.mouse.move(b.x + 220, b.y + 90, { steps: 5 }); await o.mouse.up();
  await o.click("#con-sign"); await o.waitForSelector(".contract img");
  assert.equal((await tell({ type: "unlock", password: "abcd" })).ok, false); assert.equal((await tell({ type: "save", settings: { enabled: false } })).locked.by, "contract");
  assert.equal((await tell({ type: "save", settings: { hardMinutes: 60 } })).ok, true);
  await tell({ type: "breakContract" }); assert.equal((await tell({ type: "breakContract" })).ok, false);
  const { contract } = await get("contract"); await set({ contract: { ...contract, breakAt: Date.now() - 1 } }); assert.equal((await tell({ type: "breakContract" })).ok, true); await o.close();
});

// ===== Backup, lake, surprises =====
test("a backup restores everything, and can't be used to get around the lock", async () => {
  await reset({ goalMinutes: 40 }); await day({ ms: 60_000, turned: 3 }); await tell({ type: "note", video: "aaaaaaaaaaa", title: "T", t: 5, text: "x" });
  const data = await get(["settings", "stats", "later", "notes"]);
  await reset({ goalMinutes: 10 }); await tell({ type: "setLock", kind: "password", password: "abcd" });
  assert.equal((await tell({ type: "restore", data })).ok, false); assert.equal((await get("settings")).settings.goalMinutes, 10);
  await tell({ type: "unlock", password: "abcd" }); assert.equal((await tell({ type: "restore", data })).ok, true);
  const now = await get(); assert.equal(now.settings.goalMinutes, 40); assert.equal(Object.values(now.stats.days)[0].turned, 3); assert.equal(now.notes.aaaaaaaaaaa.items[0].text, "x");
  assert.equal((await tell({ type: "restore", data: { stats: { days: { "x<script>": { ms: 1 }, "2026-01-01": { ms: "abc", hours: { 99: 5 } } } } } })).ok, true);
  assert.deepEqual(Object.keys((await get("stats")).stats.days), ["2026-01-01"]);
});

test("the lake: stones skip, achievements light up, and secrets can be found", async () => {
  await reset({ goalMinutes: 60 }); await tell({ type: "turnBack" });
  const p = await page("lake.html"); await sleep(300);
  await p.mouse.move(300, 600); await p.mouse.down(); await p.mouse.move(700, 590, { steps: 3 }); await p.mouse.up(); await sleep(6500);
  const { record, badges } = await get(["record", "badges"]); assert.ok(record.stones >= 1); assert.ok(badges.first);
  await p.click("#open"); assert.match(await p.innerText("#badges"), /The first no/); assert.match(await p.innerText("#badges"), /Secret achievement/); await p.close();
  const g = await open(YT + "/"); await isGate(g);
  for (const k of ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"]) await g.keyboard.press(k);
  await g.fill("#find-text", "quack"); await sleep(400);
  assert.equal(await g.getAttribute("html", "data-sky"), "neon"); const after = (await get("badges")).badges; assert.ok(after.konami && after.duck);
  assert.deepEqual((await tell({ type: "found", id: "hundred" })).fresh, [], "earned ones can't be claimed"); await g.close();
});

test("the popup reflects what is going on", async () => {
  await reset({ goalMinutes: 60 }); await set({ session: session({ endsAt: Date.now() + 12 * 60_000 }) });
  const p = await page("popup.html"); assert.match(await p.innerText("#state"), /12 min left/);
  await p.click("#timer-start"); await sleep(400); assert.match(await p.innerText("#state"), /Focus: 25 min/); await p.click("#timer-stop"); await sleep(300);
  await p.click("#snooze-hour"); await sleep(400); assert.match(await p.innerText("#state"), /Paused until/); await p.click("#resume"); await sleep(300);
  await p.locator("[value=monk]").check({ force: true }); await sleep(300); assert.equal((await get("settings")).settings.mode, "monk"); await p.close();
});

// ===== Upgrades =====
const migrateNow = async (data) => {
  await control.evaluate(async (d) => { await chrome.storage.local.clear(); await chrome.storage.local.set(d); }, data);
  const w = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker")); await w.evaluate("migrate()"); return get();
};
test("data from version 1 is kept, without the visited addresses", async () => {
  const out = await migrateNow({ "yt_2026-06-20": 600000, graceUntil: 5, intents: [{ category: "learn", target: "https://www.youtube.com/watch?v=secret", ts: new Date(2026, 5, 20, 12).getTime() }],
    settings: { enabled: true, showStats: false, enableCategories: true, idleSeconds: 20, enableFinalChoice: true, movingCancel: false, graceMinutes: 30 } });
  assert.equal(out.stats.days["2026-06-20"].ms, 600000); assert.equal(out.stats.days["2026-06-20"].intents.learn.n, 1); assert.equal(out.stats.since, "2026-06-20");
  assert.equal(out.lang, "he"); assert.equal(out.settings.showStats, false); assert.equal(out.settings.runawaySkip, false);
  const wait = (k) => out.settings.intents.find((i) => i.id === k).wait; assert.equal(wait("news"), 20); assert.equal(wait("work"), 3);
  assert.ok(!JSON.stringify(out).includes("secret")); assert.ok(!("intents" in out) && !("graceUntil" in out));
});
test("data from version 2 is kept", async () => {
  const out = await migrateNow({ schema: 2, lang: "en", stats: { days: { "2026-12-01": { ms: 5, entered: 1, turned: 2, skips: 0, intents: {} } } }, settings: { v: 2, mode: "study", goalMinutes: 45, focus: { related: true }, intents: [{ id: "work", wait: 4, minutes: 30, urgent: true, hidden: false }], allow: [{ type: "video", id: "abcdefghijk", name: "n" }] } });
  assert.equal(out.settings.mode, "study"); assert.equal(out.settings.goalMinutes, 45); assert.equal(out.settings.focus.endscreen, true); assert.equal(out.settings.intents[0].wait, 4); assert.equal(out.settings.allow.length, 1);
  assert.equal(out.stats.days["2026-12-01"].turned, 2); assert.equal(out.schema, 3); await reset();
});

test("no script errors along the way", () => assert.deepEqual(errors, []));
