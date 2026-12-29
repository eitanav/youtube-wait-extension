import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const load = (f) => (0, eval)(readFileSync(new URL("../" + f, import.meta.url), "utf8"));
globalThis.chrome = { i18n: { getUILanguage: () => "en-US" } };
for (const f of ["shared/config.js", "shared/i18n.js", "shared/fun.js", "shared/tasks.js", "shared/progress.js", "pages/settings-text.js"]) load(f);
const W = globalThis.Wait, P = globalThis.WaitProgress, T = globalThis.WaitTasks;
const on = W.normalize({});
const VIDEO = "https://www.youtube.com/watch?v=abcdefghijk";
const make = (patch) => { const s = structuredClone(on); for (const [k, v] of Object.entries(patch)) W.put(s, k, v); return W.normalize(s); };
const at = (s) => new Date(s).getTime();
const ask = (url, patch = {}, st = {}, now = Date.now()) => W.verdict(url, { settings: make(patch), session: null, snoozeUntil: 0, today: null, timer: null, ...st }, now);

test("only viewing pages are paused", () => {
  const cases = {
    "https://www.youtube.com/": 1, "https://www.youtube.com/?themeRefresh=1": 1, "https://m.youtube.com/watch?v=abcdefghijk": 1,
    "https://www.youtube.com/live/abcdefghijk": 1, "https://www.youtube.com/shorts/abcdefghijk": 1, "https://www.youtube.com/feed/subscriptions": 1,
    "https://www.youtube.com/redirect?q=https%3A%2F%2Fexample.com": 0, "https://www.youtube.com/account": 0, "https://www.youtube.com/account_notifications": 0,
    "https://www.youtube.com/upload": 0, "https://studio.youtube.com/channel/UC1/videos": 0, "https://accounts.youtube.com/accounts/SetSID": 0,
    "https://consent.youtube.com/m": 0, "https://www.youtube.com/results?search_query=x": 0, "https://www.youtube.com/@someone/videos": 0,
    "https://music.youtube.com/": 0, "https://notyoutube.com/": 0, "https://youtube.com.evil.example/watch?v=abcdefghijk": 0,
  };
  for (const [url, gate] of Object.entries(cases)) assert.equal(ask(url).do, gate ? "gate" : "pass", url);
});

test("the pause screen only leads to YouTube", () => {
  assert.equal(W.safeTarget("https://evil.example/"), "https://www.youtube.com/");
  assert.equal(W.safeTarget("javascript:alert(1)"), "https://www.youtube.com/");
  assert.equal(W.safeTarget(null), "https://www.youtube.com/");
  assert.equal(W.safeTarget("http://www.youtube.com/watch?v=a&t=9"), "https://www.youtube.com/watch?v=a&t=9");
});

test("always-open list", () => {
  assert.deepEqual(W.allowEntry("https://www.youtube.com/watch?v=abcdefghijk&list=PL123456789"), { type: "playlist", id: "PL123456789" });
  assert.deepEqual(W.allowEntry("youtu.be/abcdefghijk?si=x"), { type: "video", id: "abcdefghijk" });
  assert.deepEqual(W.allowEntry("https://www.youtube.com/watch?v=abcdefghijk&list=RDabc"), { type: "video", id: "abcdefghijk" });
  assert.equal(W.allowEntry("https://example.com/watch?v=abcdefghijk"), null);
  const allow = [{ type: "playlist", id: "PL123456789" }];
  assert.equal(ask(VIDEO + "&list=PL123456789", { allow }).do, "pass");
  assert.equal(ask(VIDEO + "&list=PL123456789", { allow, mode: "monk" }).do, "pass", "lectures stay open in every mode");
  assert.equal(ask(VIDEO, { allow }).do, "gate");
});

test("waiting times", () => {
  const by = (s, id) => s.intents.find((i) => i.id === id);
  const wait = (patch, id, day = W.emptyDay()) => { const s = make(patch); return W.waitSeconds(by(s, id), s, day); };
  assert.equal(wait({}, "work"), 3);
  assert.equal(wait({}, "waste"), 20);
  assert.equal(wait({ mode: "study" }, "news"), 20);
  assert.equal(wait({ mode: "vacation" }, "news"), 5);
  assert.equal(wait({ climb: 5 }, "news", { ...W.emptyDay(), entered: 3 }), 25);
  const over = { ...W.emptyDay(), ms: 31 * W.MIN };
  assert.equal(wait({ goalMinutes: 30, goalFactor: 3 }, "news", over), 30);
  assert.equal(wait({ goalMinutes: 30, mode: "monk", climb: 9 }, "work", { ...over, entered: 9 }), 3, "urgent is never slowed");
});

test("limits, schedule and timer close YouTube", () => {
  const now = at("2026-12-28T12:00:00"); // a Monday
  const key = "2026-12-28";
  assert.deepEqual([ask(VIDEO, { hardMinutes: 60 }, { today: { key, ms: 61 * W.MIN } }, now).why, ask(VIDEO, { hardMinutes: 60 }, { today: { key: "2026-12-27", ms: 61 * W.MIN } }, now).do], ["hard", "gate"]);
  assert.equal(ask(VIDEO, { maxVisits: 3 }, { today: { key, entered: 3 } }, now).why, "visits");
  const ended = { endsAt: now - 5 * W.MIN, intent: "learn", minutes: 5 };
  assert.deepEqual(ask(VIDEO, { restMinutes: 20 }, { session: ended }, now), { do: "closed", why: "rest", until: now + 15 * W.MIN });
  const active = { endsAt: now + 10 * W.MIN, intent: "learn", minutes: 20 };
  assert.equal(ask(VIDEO, { maxVisits: 1 }, { today: { key, entered: 1 }, session: active }, now).do, "pass", "the visit itself goes on");
  const timer = { startedAt: now - 10 * W.MIN, work: 25, rest: 5, rounds: 2 };
  assert.equal(ask(VIDEO, {}, { timer }, now).why, "timer");
  assert.equal(ask(VIDEO, {}, { timer }, now + 16 * W.MIN).by, "rest");
  assert.equal(ask(VIDEO, { "timer.openInRest": false }, { timer }, now + 16 * W.MIN).do, "gate");
  assert.equal(ask(VIDEO, {}, { timer }, now + 46 * W.MIN).do, "gate", "over after the last round, with no extra break");
  assert.equal(ask(VIDEO, { hardMinutes: 1, skipsPerDay: 1 }, { today: { key, ms: 9e6 }, session: { ...active, skip: true } }, now).do, "pass", "an emergency skip opens a closed YouTube");
  assert.equal(ask("https://studio.youtube.com/", { hardMinutes: 1 }, { today: { key, ms: 9e6 } }, now).do, "pass");
});

test("schedule rules, also past midnight", () => {
  const night = { id: "n", on: true, days: [0], from: "23:00", to: "07:00", act: "closed" }; // Sunday night
  const s = make({ schedule: [night] });
  assert.equal(W.activeRule(s, at("2026-12-27T23:30:00"))?.act, "closed");
  assert.equal(W.activeRule(s, at("2026-12-28T06:59:00"))?.until, at("2026-12-28T07:00:00"));
  assert.equal(W.activeRule(s, at("2026-12-28T07:00:00")), null);
  assert.equal(W.activeRule(s, at("2026-12-28T23:30:00")), null, "not on Monday");
  const both = make({ schedule: [{ ...night, act: "free" }, { id: "x", on: true, days: [0], from: "22:00", to: "23:45", act: "study" }] });
  assert.equal(W.activeRule(both, at("2026-12-27T23:30:00")).act, "study", "the stricter rule wins");
  assert.equal(W.effective(both, at("2026-12-27T23:30:00")).mode, "study");
  assert.equal(ask(VIDEO, { schedule: [{ ...night, act: "free" }] }, {}, at("2026-12-27T23:30:00")).by, "free");
});

test("one-video visits and counts per visit", () => {
  const now = Date.now(), base = { endsAt: now + W.MIN, intent: "sent", minutes: 10 };
  assert.equal(ask(VIDEO, {}, { session: { ...base, one: true, video: "abcdefghijk" } }).do, "pass");
  assert.equal(ask(VIDEO, {}, { session: { ...base, one: true, video: "zzzzzzzzzzz" } }).why, "one");
  assert.equal(ask(VIDEO, { videosMax: 3 }, { session: { ...base, videos: 4 } }).do, "spent");
  assert.equal(ask("https://www.youtube.com/shorts/abcdefghijk", { shortsMax: 3 }, { session: { ...base, shorts: 3 } }).do, "pass");
  assert.equal(ask("https://www.youtube.com/shorts/abcdefghijk", { shortsMax: 3 }, { session: { ...base, shorts: 4 } }).do, "spent");
});

test("monk mode", () => {
  assert.equal(ask("https://www.youtube.com/", { mode: "monk" }).why, "monk");
  assert.equal(ask("https://www.youtube.com/results?search_query=x", { mode: "monk" }).do, "pass");
  assert.deepEqual(W.reasons(make({ mode: "monk" })).map((i) => i.id), ["work", "learn"]);
});

test("the lock knows what makes things easier", () => {
  const easier = (a, b) => W.loosens(make(a), make(b));
  for (const [a, b, name] of [
    [{}, { enabled: false }, "turning off"], [{ mode: "study" }, { mode: "normal" }, "easier mode"], [{ hardMinutes: 60 }, { hardMinutes: 90 }, "higher limit"],
    [{ hardMinutes: 60 }, { hardMinutes: 0 }, "no limit"], [{ goalMinutes: 60 }, { goalMinutes: 0 }, "no goal"], [{ restMinutes: 30 }, { restMinutes: 10 }, "shorter break"],
    [{ skipsPerDay: 1 }, { skipsPerDay: 2 }, "more skips"], [{ "focus.shorts": true }, {}, "showing Shorts"], [{}, { allow: [{ type: "video", id: "abcdefghijk" }] }, "opening a video"],
    [{ challenge: "math" }, { challenge: "count" }, "easier challenge"], [{}, { schedule: [{ days: [1], from: "10:00", to: "12:00", act: "free" }] }, "free hours"],
    [{ schedule: [{ id: "a", days: [1], from: "10:00", to: "12:00", act: "closed" }] }, {}, "removing closed hours"],
    [{}, { intents: on.intents.map((i) => (i.id === "waste" ? { ...i, wait: 1 } : i)) }, "shorter wait"], [{}, { intents: on.intents.map((i) => (i.id === "waste" ? { ...i, minutes: 99 } : i)) }, "longer visit"],
  ]) { assert.equal(easier(a, b), true, name); if (!["opening a video", "free hours"].includes(name)) assert.equal(easier(b, a), false, "the reverse of: " + name); }
  assert.equal(easier({}, { scene: "neon", voice: "grandma", sound: "rain", alternatives: ["tea"] }), false, "looks are free");
  assert.equal(easier({}, { hardMinutes: 60 }), false, "adding a limit is stricter");
});

test("broken settings fall back to working ones", () => {
  const s = W.normalize({ mode: "x", goalMinutes: "abc", hardMinutes: true, intents: [{ id: "work", wait: -5, minutes: 9999, challenge: "zz" }, null, { id: "c_1", label: 5 }], allow: "no", schedule: [{ from: "25:00", to: "x" }, 4], ownLines: [1, " a ", ""], focus: 7 });
  assert.equal(s.mode, "normal"); assert.equal(s.goalMinutes, 0); assert.equal(s.hardMinutes, 0);
  assert.deepEqual([s.intents[0].wait, s.intents[0].minutes, s.intents[0].challenge], [0, 240, "default"]);
  assert.equal(s.intents.at(-1).label, "5");
  assert.deepEqual([s.allow, s.schedule, s.ownLines, s.focus.shorts], [[], [], ["a"], false]);
  assert.deepEqual(W.normalize(s), s, "cleaning twice changes nothing");
});

test("days, day start and streaks", () => {
  assert.equal(W.dayKey(new Date(2026, 0, 5, 0, 30)), "2026-01-05");
  assert.equal(W.dayKey(new Date(2026, 0, 5, 3, 30), 4), "2026-01-04");
  assert.deepEqual(W.lastDays(3, new Date(2026, 2, 1, 1)), ["2026-02-27", "2026-02-28", "2026-03-01"]);
  assert.equal(new Date(W.dayEnd(make({ dayStart: 4 }), at("2026-12-28T02:00:00"))).getHours(), 4);
  const now = at("2026-12-28T12:00:00"), day = (m) => ({ ...W.emptyDay(), ms: m * W.MIN });
  const stats = { since: "2026-12-24", days: { "2026-12-25": day(99), "2026-12-26": day(10), "2026-12-28": day(20) } };
  assert.equal(W.streak(stats, make({ goalMinutes: 30 }), now), 3, "a day without YouTube counts");
  assert.equal(W.streak(stats, on, now), 0, "no goal, no streak");
  assert.equal(W.streak({ since: "2026-12-27", days: {} }, make({ goalMinutes: 30 }), now), 2, "days before installing don't count");
});

test("weekly challenges, ranks and insights", () => {
  const now = at("2026-12-28T12:00:00"), keys = W.lastDays(30, new Date(now));
  const days = Object.fromEntries(keys.map((k, i) => [k, { ...W.emptyDay(), ms: (i > 22 ? 20 : 60) * W.MIN, entered: 2, turned: 1, hours: { 22: 20 * W.MIN }, yes: 1, intents: { waste: { n: 1, ms: 20 * W.MIN } } }]));
  const stats = { since: keys[0], days };
  assert.deepEqual(P.dareProgress({ id: "noShorts", from: keys.at(-4) }, stats, on, now), { n: 3, of: 7, done: false, failed: false });
  assert.equal(P.dareProgress({ id: "noShorts", from: keys.at(-9) }, stats, on, now).done, true);
  assert.equal(P.dareProgress({ id: "honestWeek", from: keys.at(-4) }, stats, on, now).failed, true);
  assert.equal(P.dareProgress({ id: "turner", from: keys.at(-4) }, stats, on, now).n, 4);
  assert.equal(P.rank(0).id, "drop"); assert.equal(P.rank(60).id, "lake"); assert.equal(P.rank(9999).next, null);
  const found = P.insights(stats, on, now).map(([k]) => k);
  for (const k of ["ins.late", "ins.hour", "ins.waste", "ins.worth", "ins.less"]) assert.ok(found.includes(k), k);
  assert.deepEqual(P.insights({ days: {} }, on, now), []);
  assert.ok(P.earned(P.summary(stats, on, {}, now)).includes("ten"));
});

test("every exercise has a right, whole answer", () => {
  const value = (s) => (0, eval)(s.replace(/×/g, "*").replace(/−/g, "-").replace(/(\d+)²/, "$1**2").replace(/(\d+)%/, "$1/100").replace("mod", "%"));
  for (const level of ["easy", "medium"]) for (const q of T.math(level, 300)) assert.ok(Math.abs(value(q.ask) - q.answer) < 1e-9, q.ask);
  for (const q of T.math("hard", 400)) {
    assert.ok(Number.isInteger(q.answer), q.ask);
    let m = /^det \( (\d+)  (\d+) ; (\d+)  (\d+) \)$/.exec(q.ask);
    if (m) assert.equal(q.answer, m[1] * m[4] - m[2] * m[3]);
    if ((m = /^∫₀([⁰¹²³⁴⁵⁶⁷⁸⁹]) \((\d+)x² \+ (\d+)x\) dx$/.exec(q.ask))) { const t = "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(m[1]); assert.equal(q.answer, (m[2] * t ** 3) / 3 + (m[3] * t ** 2) / 2, q.ask); }
    if ((m = /^f\(x\) = (\d+)x(.) \+ (\d+)x,  f′\((\d)\)$/.exec(q.ask))) { const n = "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(m[2]); assert.equal(q.answer, m[1] * n * m[4] ** (n - 1) + +m[3], q.ask); }
  }
  assert.equal(T.plain("“Hi”  — שָׁלוֹם"), T.plain('"hi" - שלום'));
});

test("both languages are complete", () => {
  const { he, en } = globalThis.WaitI18n.STRINGS;
  assert.deepEqual(Object.keys(he).sort(), Object.keys(en).sort());
  const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const k of Object.keys(he)) assert.equal(vars(he[k]), vars(en[k]), k);
  for (const [path, [type, , o]] of Object.entries(W.FIELDS)) {
    assert.ok(en["s." + path], "label for " + path);
    if (type === "pick") for (const v of o.options) assert.ok(en[`o.${path}.${v}`], `${path} = ${v}`);
  }
  for (const [id] of P.BADGES) assert.ok(en["bdg." + id] && en[`bdg.${id}.d`], id);
});
