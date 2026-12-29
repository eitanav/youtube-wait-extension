// Real screenshots of the extension plus the store's promo tiles, into store/.
// The stats screenshot uses made-up sample data. Usage: node tools/make_store_assets.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startServer } from "../tests/fake-youtube.mjs";
import { icon } from "./make_icons.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "store");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = await startServer();

for (const lang of ["en", "he"]) {
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "wait-")), {
    channel: "chromium", headless: true, viewport: { width: 1280, height: 800 }, locale: lang === "he" ? "he-IL" : "en-GB",
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`, "--ignore-certificate-errors", "--no-proxy-server",
      `--host-resolver-rules=MAP *.youtube.com:443 127.0.0.1:${server.port}`],
  });
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const id = new URL(sw.url()).host;
  const p = await ctx.newPage();
  await p.goto(`chrome-extension://${id}/pages/options.html`);
  await p.evaluate(async (lang) => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const share = { learn: 0.3, hobby: 0.15, music: 0.12, waste: 0.12, "tech-news": 0.1, sent: 0.08, news: 0.08, work: 0.05 };
    const days = {}, keys = Wait.lastDays(150);
    keys.forEach((k, i) => {
      const weekday = new Date(k + "T12:00:00").getDay();
      const min = Math.round((i > 142 ? 42 : 78) * (0.35 + rnd() * 0.9) * (weekday === 2 ? 1.5 : 1));
      const intents = Object.fromEntries(Object.entries(share).map(([s, f]) => [s, { n: 1 + Math.round(rnd()), ms: Math.round(min * f * 60000), yes: Math.round(rnd() * (s === "waste" ? 0.6 : 1.3)), no: Math.round(rnd() * (s === "waste" ? 1.2 : 0.7)) }]));
      const hours = Object.fromEntries([[8, 0.05], [13, 0.1], [17, 0.1], [20, 0.2], [21, 0.25], [22, 0.2], [23, 0.1]].map(([h, f]) => [h, Math.round(min * f * (0.5 + rnd()) * 60000)]));
      days[k] = { ...Wait.emptyDay(), ms: min * 60000, entered: 2 + Math.round(rnd() * 3), turned: Math.round(rnd() * (1 + i / 60)), intents, hours, yes: rnd() < 0.7 ? 1 : 0, no: rnd() < 0.4 ? 1 : 0, first: 480 };
    });
    const badges = Object.fromEntries(["first", "ten", "fifty", "hundred", "streak3", "streak7", "honest", "stone5", "duck"].map((b, i) => [b, Date.now() - i * 9e8]));
    await chrome.storage.local.set({ badges, record: { stones: 9 }, lang, stats: { days, since: keys[0] }, today: { key: keys.at(-1), ...days[keys.at(-1)] },
      settings: Wait.normalize({ goalMinutes: 90, visitors: false, focus: { shorts: true, related: true, endscreen: true, thumbs: "gray" } }) });
  }, lang);
  await sleep(500);
  const shot = (n) => p.screenshot({ path: path.join(out, `screenshot-${lang}-${n}.png`) });
  const at = (h, m) => p.evaluate(([h, m]) => {
    const d = new Date(); d.setHours(h, m);
    const clock = document.getElementById("clock");
    if (clock) clock.textContent = i18n.time(d);
    Water.setSky(d);
  }, [h, m]);
  await p.reload(); await sleep(500); await shot("4-stats");
  await p.goto(`chrome-extension://${id}/pages/options.html#focus`); await sleep(400); await shot("5-clean");
  await p.goto(`chrome-extension://${id}/pages/lake.html`); await sleep(500); await at(21, 30); await sleep(700); await shot("3-lake");
  await p.goto("https://www.youtube.com/").catch(() => {});
  await p.waitForSelector("#intents button"); await at(10, 24); await sleep(700); await shot("1-why");
  await p.keyboard.press("5"); await sleep(2600); await at(18, 41); await sleep(500); await shot("2-still");
  await ctx.close();
}
server.close();

// Promo tiles: the icon's half play button, standing in the lake.
const font = (w) => fs.readFileSync(path.join(root, `fonts/miriam-libre-latin-${w}-normal.woff2`)).toString("base64");
const mark = icon("big").match(/<path[\s\S]*<\/g>/)[0].replace("</g>", "");
const tile = (w, h, size, title, line) => `<style>
@font-face{font-family:M;font-weight:700;src:url(data:font/woff2;base64,${font(700)})}
@font-face{font-family:M;font-weight:500;src:url(data:font/woff2;base64,${font(500)})}
body{margin:0;width:${w}px;height:${h}px;position:relative;overflow:hidden;font-kerning:none;color:#f3f9f8;font-family:M;background:linear-gradient(#262c55 0,#47406f 36%,#c77a66 62%,#5a4570 62%,#1d2146)}
svg{position:absolute;width:${size}px;height:${size}px;top:${h * 0.62 - size / 2}px;right:${w * 0.055}px}
div{position:absolute;left:${w * 0.08}px;bottom:${h * 0.38 + h * 0.05}px}
b{display:block;font-size:${title}px;line-height:1}span{display:block;position:absolute;top:calc(100% + ${h * 0.12}px);white-space:nowrap;font-size:${line}px;font-weight:500}
</style><svg viewBox="0 0 128 128">${mark}</svg><div><b>Wait</b><span>A mindful pause for YouTube</span></div>`;
const browser = await chromium.launch({ channel: "chromium" });
for (const [name, w, h, ...sizes] of [["promo-small-440x280", 440, 280, 168, 74, 18], ["promo-marquee-1400x560", 1400, 560, 560, 210, 50]]) {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  await p.setContent(tile(w, h, ...sizes)); await p.evaluate(() => document.fonts.ready); await sleep(200);
  await p.screenshot({ path: path.join(out, name + ".png") });
}
await browser.close();
