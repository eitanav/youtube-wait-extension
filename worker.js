importScripts("shared/config.js", "shared/i18n.js", "shared/tasks.js", "shared/progress.js");

const W = globalThis.Wait;
const P = globalThis.WaitProgress;
const T = globalThis.WaitTasks;
const store = chrome.storage.local;
const brief = chrome.storage.session; // gone when the browser closes
const YOUTUBE = "*://*.youtube.com/*";

// ===== One writer at a time =====
// Every read-change-write goes through this queue, so two tabs reporting at
// once can't overwrite each other.
let queue = Promise.resolve();
function serial(job) {
  const run = queue.then(job, job);
  queue = run.catch((e) => console.error("[Wait]", e));
  return run;
}

const get = async (key, fallback = null) => (await store.get(key))[key] ?? fallback;
const getSettings = async () => W.normalize(await get("settings"));
const OK = { ok: true };
const NO = { ok: false };

// ===== Daily totals =====
async function changeDay(change) {
  const [settings, stats] = [await getSettings(), await get("stats", { days: {} })];
  const key = W.dayKey(new Date(), settings.dayStart);
  const day = structuredClone(W.dayOf(stats, key));
  change(day);
  stats.days = { ...stats.days, [key]: day };
  stats.since ||= key;
  const oldest = W.dayKey(new Date(Date.now() - 730 * W.DAY_MS));
  for (const k of Object.keys(stats.days)) if (k < oldest) delete stats.days[k];
  await store.set({ stats, today: { key, ...day } });
}
const bucket = (day, id) => (day.intents[id] = { n: 0, ms: 0, ...(day.intents[id] || {}) });

// ===== Achievements =====
async function award(...ids) {
  const badges = await get("badges", {});
  const fresh = ids.filter((id) => !badges[id]);
  if (!fresh.length) return [];
  for (const id of fresh) badges[id] = Date.now();
  await store.set({ badges, freshBadges: [...(await get("freshBadges", [])), ...fresh] });
  return fresh;
}
async function checkBadges() {
  const d = await store.get(["stats", "settings", "notes", "record", "lock", "contract"]);
  const settings = W.normalize(d.settings);
  const notes = Object.values(d.notes || {}).reduce((n, v) => n + v.items.length, 0);
  const s = P.summary(d.stats, settings, { notes, ...(d.record || {}), locked: !!d.lock, contract: !!d.contract });
  return award(...P.earned(s));
}
async function record(change) {
  const r = { stones: 0, kept: 0, timers: 0, dares: 0, ...(await get("record", {})) };
  change(r);
  await store.set({ record: r });
}

// ===== The lock =====
// It is friction, not security: anyone can remove an extension. The password
// itself is never saved, only a slow one-way hash of it.
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function hash(password, salt) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(salt), iterations: 310_000 }, key, 256));
}

async function activeContract() {
  const contract = await get("contract");
  return contract && contract.until > Date.now() ? contract : null;
}

// What stands in the way of a change that makes things easier, or null.
async function barrier() {
  const contract = await activeContract();
  if (contract) return { by: "contract", until: contract.until, breakAt: contract.breakAt || 0 };
  const lock = await get("lock");
  if (!lock) return null;
  const { unlockedUntil = 0 } = await brief.get("unlockedUntil");
  if (unlockedUntil > Date.now()) return null;
  return { by: lock.type, minutes: lock.minutes, requestAt: lock.requestAt || 0, forgotAt: lock.forgotAt || 0 };
}
async function unlocked(lock) {
  await brief.set({ unlockedUntil: Date.now() + (lock.openFor || 10) * W.MIN });
  await brief.remove(["task", "misses"]);
  if (lock.requestAt || lock.forgotAt) await store.set({ lock: { ...lock, requestAt: 0, forgotAt: 0 } });
  return OK;
}

const guarded = (job) => async (msg, sender) => {
  const locked = await barrier();
  return locked ? { ok: false, locked } : job(msg, sender);
};

const lockHandlers = {
  barrier: async () => ({ ok: true, locked: await barrier(), lock: !!(await get("lock")) }),

  async setLock(msg) {
    const locked = await barrier();
    if (locked) return { ok: false, locked };
    const type = ["password", "type", "math", "wait"].includes(msg.kind) ? msg.kind : null;
    if (!type) { await store.remove("lock"); return OK; }
    const lock = { type, minutes: W.clamp(msg.minutes, 1, 1440, 30), openFor: W.clamp(msg.openFor, 1, 120, 10), all: !!msg.all };
    if (type === "password") {
      if (typeof msg.password !== "string" || msg.password.length < 4) return NO;
      lock.salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      lock.hash = await hash(msg.password, lock.salt);
    }
    await store.set({ lock });
    await brief.remove("unlockedUntil");
    await checkBadges();
    return OK;
  },

  // Start whatever the lock asks for: an exercise, a sentence, or the clock.
  async unlockTask({ text }) {
    const lock = await get("lock");
    if (!lock) return NO;
    if (lock.type === "math") {
      const task = T.math("medium", 5);
      await brief.set({ task: { answers: task.map((t) => t.answer) } });
      return { ok: true, ask: task.map((t) => t.ask) };
    }
    if (lock.type === "type") {
      await brief.set({ task: { text: String(text || "").slice(0, 600) } });
      return OK;
    }
    if (lock.type === "wait") {
      if (!lock.requestAt) await store.set({ lock: { ...lock, requestAt: Date.now() } });
      return { ok: true, readyAt: (lock.requestAt || Date.now()) + lock.minutes * W.MIN };
    }
    return OK;
  },

  async unlock({ password, answers, typed, forgot }) {
    if (await activeContract()) return NO;
    const lock = await get("lock");
    if (!lock) return OK;
    const now = Date.now();
    if (forgot) {
      if (!lock.forgotAt || now < lock.forgotAt + W.UNLOCK_FORGOT_MS) return NO;
      await store.remove("lock");
      return OK;
    }
    const { task, misses = { n: 0, until: 0 } } = await brief.get(["task", "misses"]);
    if (misses.until > now) return { ok: false, retryAt: misses.until };
    let right = false;
    if (lock.type === "password") right = typeof password === "string" && (await hash(password, lock.salt)) === lock.hash;
    if (lock.type === "math") right = !!task?.answers && task.answers.length === answers?.length && task.answers.every((a, i) => a === Number(answers[i]));
    if (lock.type === "type") right = !!task?.text && T.plain(typed || "") === T.plain(task.text);
    if (lock.type === "wait") right = !!lock.requestAt && now >= lock.requestAt + lock.minutes * W.MIN;
    if (right) return unlocked(lock);
    const n = misses.n + 1;
    const until = lock.type === "password" && n % 5 === 0 ? now + W.MIN : 0;
    await brief.set({ misses: { n, until } });
    return { ok: false, retryAt: until };
  },

  async forgot() {
    const lock = await get("lock");
    if (!lock) return OK;
    const forgotAt = lock.forgotAt || Date.now();
    await store.set({ lock: { ...lock, forgotAt } });
    return { ok: true, readyAt: forgotAt + W.UNLOCK_FORGOT_MS };
  },
  async cancelUnlock() {
    const lock = await get("lock");
    if (lock) await store.set({ lock: { ...lock, requestAt: 0, forgotAt: 0 } });
    return OK;
  },
  async lockNow() { await brief.remove("unlockedUntil"); return OK; },

  async signContract({ until, words, sign }) {
    if (await activeContract()) return NO;
    const now = Date.now();
    if (!(until > now + W.MIN) || until > now + 366 * W.DAY_MS) return NO;
    await store.set({ contract: { until, signedAt: now, words: String(words || "").slice(0, 300), sign: /^data:image\/png;base64,/.test(sign || "") && sign.length < 60_000 ? sign : "" } });
    await checkBadges();
    await refresh();
    return OK;
  },
  // A contract can be broken, but only a day after asking.
  async breakContract() {
    const contract = await activeContract();
    if (!contract) return OK;
    if (!contract.breakAt) {
      const breakAt = Date.now() + W.DAY_MS;
      await store.set({ contract: { ...contract, breakAt } });
      return { ok: true, breakAt };
    }
    if (Date.now() < contract.breakAt) return { ok: false, breakAt: contract.breakAt };
    await store.remove("contract");
    return OK;
  },
  async keepContract() {
    const contract = await activeContract();
    if (contract) await store.set({ contract: { ...contract, breakAt: 0 } });
    return OK;
  },
};

// ===== Visits =====
const visitHandlers = {
  async begin({ intent: id, note, skipped, target }) {
    const st = W.stateFrom(await store.get(W.STATE_KEYS));
    const { settings } = st;
    const now = Date.now();
    const intent = settings.intents.find((i) => i.id === id) || { ...W.GENERAL_INTENT };
    const url = W.safeTarget(target);
    const v = W.verdict(url, st, now);
    const today = W.todayOf(st.today, settings, now);
    if (skipped) {
      if (today.skips >= settings.skipsPerDay || (v.do === "closed" && !settings.skipWhenClosed)) return NO;
    } else if (v.do === "closed") return NO;
    const minutes = skipped ? settings.skipMinutes : intent.minutes;
    await store.set({
      session: {
        id: now, intent: intent.id, label: intent.label || "", note: String(note || "").slice(0, 120), minutes,
        startedAt: now, endsAt: now + minutes * W.MIN, extended: 0, skip: !!skipped,
        one: !!intent.one && !skipped, video: null, videos: 0, shorts: 0, seen: [],
      },
    });
    const date = new Date(now);
    await changeDay((day) => {
      day.entered += 1;
      if (skipped) day.skips += 1;
      day.first ??= date.getHours() * 60 + date.getMinutes();
      bucket(day, intent.id).n += 1;
    });
    await checkBadges();
    return OK;
  },

  async turnBack({ saved }) {
    await store.set({ turnedBackAt: Date.now() });
    await changeDay((day) => { day.turned += 1; if (saved) day.later += 1; });
    await checkBadges();
    return OK;
  },

  // A video or Short was opened during a visit. Each counts once.
  async seen({ kind, video }) {
    const session = await get("session");
    if (!video || !W.sessionActive(session)) return NO;
    const seen = session.seen || [];
    if (session.one && !session.video && kind === "video") session.video = video;
    if (!seen.includes(video)) {
      const key = kind === "shorts" ? "shorts" : "videos";
      session[key] = (session[key] || 0) + 1;
      session.seen = [...seen, video].slice(-300);
      await changeDay((day) => { day[key] += 1; });
    }
    await store.set({ session });
    return OK;
  },

  async extend() {
    const [session, settings] = [await get("session"), await getSettings()];
    if (!session || session.extended >= settings.extensions) return NO;
    session.extended += 1;
    session.endsAt = Math.max(Date.now(), session.endsAt) + settings.extendMinutes * W.MIN;
    await store.set({ session });
    return OK;
  },

  // "Let me finish this video": once a visit, up to a ceiling.
  async finish({ left }) {
    const [session, settings] = [await get("session"), await getSettings()];
    if (!session || session.finished || !settings.finishVideo || !(left > 0)) return NO;
    session.finished = true;
    session.endsAt = Date.now() + Math.min(left + 2000, settings.finishMax * W.MIN);
    await store.set({ session });
    return OK;
  },

  async endSession() {
    const session = await get("session");
    if (W.sessionActive(session)) await store.set({ session: { ...session, endsAt: Date.now() } });
    return OK;
  },

  async worth({ yes }) {
    const session = await get("session");
    if (!session || session.rated) return NO;
    await store.set({ session: { ...session, rated: true } });
    await changeDay((day) => {
      day[yes ? "yes" : "no"] += 1;
      const b = bucket(day, session.intent);
      b[yes ? "yes" : "no"] = (b[yes ? "yes" : "no"] || 0) + 1;
    });
    await checkBadges();
    return OK;
  },

  // A visible YouTube tab reports how long it was watched since its last report.
  // Several tabs can report the same seconds, so only time not yet counted is added.
  async tick({ ms }) {
    const now = Date.now();
    const { countedUntil = 0, session } = await store.get(["countedUntil", "session"]);
    const add = Math.max(0, Math.min(Number(ms) || 0, 15_000, now - countedUntil));
    if (!add) return OK;
    await store.set({ countedUntil: now });
    await changeDay((day) => {
      day.ms += add;
      const h = new Date(now).getHours();
      day.hours[h] = (day.hours[h] || 0) + add;
      if (session && now < session.endsAt + 15_000) bucket(day, session.intent).ms += add;
    });
    return OK;
  },

  async leave(_msg, sender) { await leaveTab(sender.tab); return OK; },
};

// ===== Everything else =====
const otherHandlers = {
  // The only way settings are saved. Tighter always goes through.
  async save({ settings }) {
    const before = await getSettings();
    const after = W.normalize(settings);
    const lock = await get("lock");
    const changed = JSON.stringify(before) !== JSON.stringify(after);
    if (changed && (W.loosens(before, after) || lock?.all)) {
      const locked = await barrier();
      if (locked) return { ok: false, locked };
    }
    await store.set({ settings: after });
    return { ok: true, settings: after };
  },

  snooze: guarded(async ({ until }) => {
    if (!(until > Date.now())) return NO;
    await store.set({ snoozeUntil: Math.min(until, Date.now() + 2 * W.DAY_MS) });
    return OK;
  }),
  async resume() { await store.remove("snoozeUntil"); return OK; },

  async timerStart(msg) {
    const s = (await getSettings()).timer;
    const session = await get("session");
    if (W.sessionActive(session)) await store.set({ session: { ...session, endsAt: Date.now() } });
    await store.set({ timer: {
      startedAt: Date.now(), work: W.clamp(msg.work, 5, 240, s.work), rest: W.clamp(msg.rest, 1, 60, s.rest),
      rounds: W.clamp(msg.rounds, 1, 12, s.rounds), counted: 0,
    } });
    return OK;
  },
  timerStop: guarded(async () => { await store.remove("timer"); return OK; }),

  async later({ url, title }) {
    const u = W.safeTarget(url);
    const { video } = W.idsOf(u);
    if (!video) return NO;
    const list = await get("later", []);
    if (!list.some((x) => x.video === video)) {
      list.unshift({ video, url: u, title: String(title || "").slice(0, 160), at: Date.now() });
      await store.set({ later: list.slice(0, 200) });
    }
    return OK;
  },
  async laterRemove({ video }) {
    await store.set({ later: (await get("later", [])).filter((x) => x.video !== video) });
    return OK;
  },

  async note({ video, title, t, text }) {
    const clean = String(text || "").trim().slice(0, 2000);
    if (!clean || !video) return NO;
    const notes = await get("notes", {});
    const entry = notes[video] || { title: "", items: [] };
    if (title) entry.title = String(title).slice(0, 160);
    entry.items.push({ t: Math.max(0, Math.floor(Number(t) || 0)), text: clean, at: Date.now() });
    entry.items.sort((a, b) => a.t - b.t);
    notes[video] = entry;
    await store.set({ notes });
    await checkBadges();
    return OK;
  },
  async noteRemove({ video, at }) {
    const notes = await get("notes", {});
    if (!notes[video]) return OK;
    notes[video].items = notes[video].items.filter((n) => n.at !== at);
    if (!notes[video].items.length) delete notes[video];
    await store.set({ notes });
    return OK;
  },

  async found({ id }) { return { ok: true, fresh: P.SECRETS.has(id) ? await award(id) : [] }; },
  async stones({ n }) {
    const score = W.clamp(n, 0, 60, 0);
    await record((r) => { r.stones = Math.max(r.stones, score); });
    if (score >= 15) await award("stone15");
    await checkBadges();
    return OK;
  },
  async dare({ id }) {
    if (!P.DARES[id]) { await store.remove("dare"); return OK; }
    await store.set({ dare: { id, from: W.dayKey(new Date(), (await getSettings()).dayStart) } });
    return OK;
  },
  async clearStats() {
    const settings = await getSettings();
    await store.set({ stats: { days: {}, since: W.dayKey(new Date(), settings.dayStart) } });
    await store.remove(["today", "dare"]);
    return OK;
  },
  // Settings from a backup pass through the lock like any other change.
  async restore({ data }) {
    if (!data || typeof data !== "object") return NO;
    if (data.settings) {
      const saved = await otherHandlers.save({ settings: data.settings });
      if (!saved.ok) return saved;
    }
    const patch = {};
    if (data.stats?.days && typeof data.stats.days === "object") {
      const days = {};
      for (const [k, d] of Object.entries(data.stats.days)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !d || typeof d !== "object") continue;
        const e = W.emptyDay();
        for (const f of ["ms", "entered", "turned", "skips", "videos", "shorts", "yes", "no", "later"]) e[f] = Math.max(0, Number(d[f]) || 0);
        for (const [h, ms] of Object.entries(d.hours || {})) if (+h >= 0 && +h < 24) e.hours[+h] = Math.max(0, Number(ms) || 0);
        for (const [id, v] of Object.entries(d.intents || {})) e.intents[id] = { n: Math.max(0, Number(v?.n) || 0), ms: Math.max(0, Number(v?.ms) || 0) };
        e.first = Number.isFinite(d.first) ? d.first : null;
        days[k] = e;
      }
      const since = /^\d{4}-\d{2}-\d{2}$/.test(data.stats.since || "") ? data.stats.since : Object.keys(days).sort()[0];
      patch.stats = { days, since };
      await store.remove("today");
    }
    if (Array.isArray(data.later)) {
      patch.later = data.later.map((x) => ({ ...x, url: W.safeTarget(x?.url) })).map((x) => ({ video: W.idsOf(x.url).video, url: x.url, title: String(x.title || "").slice(0, 160), at: Number(x.at) || Date.now() })).filter((x) => x.video).slice(0, 200);
    }
    if (data.notes && typeof data.notes === "object") {
      patch.notes = {};
      for (const [video, v] of Object.entries(data.notes)) {
        if (!/^[\w-]{6,20}$/.test(video) || !Array.isArray(v?.items)) continue;
        patch.notes[video] = { title: String(v.title || "").slice(0, 160), items: v.items.map((n) => ({ t: Math.max(0, Number(n?.t) || 0), text: String(n?.text || "").slice(0, 2000), at: Number(n?.at) || Date.now() })) };
      }
    }
    await store.set(patch);
    return OK;
  },
};

const handlers = { ...lockHandlers, ...visitHandlers, ...otherHandlers };

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(handlers, msg?.type)) return;
  serial(() => handlers[msg.type](msg, sender)).then(reply, () => reply(NO));
  return true;
});

// Closing the last tab would close the whole browser window, so that one
// becomes a new tab page instead.
async function leaveTab(tab) {
  if (!tab?.id) return;
  const [win, tabs] = await Promise.all([
    chrome.windows.get(tab.windowId).catch(() => null),
    chrome.tabs.query({ windowId: tab.windowId }),
  ]);
  if (win?.type === "normal" && tabs.length <= 1) await chrome.tabs.update(tab.id, { url: "chrome://newtab/" });
  else await chrome.tabs.remove(tab.id);
}

// "The visit ends when YouTube is closed"
chrome.tabs.onRemoved.addListener(() => serial(async () => {
  const [settings, session] = [await getSettings(), await get("session")];
  if (!settings.endWithTabs || !W.sessionActive(session)) return;
  await new Promise((r) => setTimeout(r, 300));
  if (!(await chrome.tabs.query({ url: YOUTUBE })).length) await handlers.endSession();
}));

// ===== Toolbar icon, timer phases, contract end =====
async function refresh() {
  const data = await store.get([...W.STATE_KEYS, "contract"]);
  const st = W.stateFrom(data);
  const { settings, session, snoozeUntil } = st;
  const now = Date.now();
  const phase = W.timerPhase(st.timer, now);
  const minutes = (until) => String(Math.ceil((until - now) / W.MIN));
  let text = "", color = "#1d5566", next = 0;
  if (!settings.enabled || W.snoozed(snoozeUntil, now)) {
    [text, color, next] = ["off", "#5d6b70", settings.enabled ? snoozeUntil : 0];
  } else if (phase) {
    [text, color, next] = [minutes(phase.until), phase.phase === "work" ? "#8c2f12" : "#2f6b4a", phase.until];
  } else if (W.sessionActive(session, now)) {
    if (settings.badge === "left") text = minutes(session.endsAt);
    next = session.endsAt;
  }
  if (!text && settings.badge === "today") {
    const m = Math.floor(W.todayOf(st.today, settings, now).ms / W.MIN);
    text = m >= 60 ? `${Math.floor(m / 60)}h` : `${m}m`;
  }
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeTextColor?.({ color: "#ffffff" });
  await chrome.action.setBadgeText({ text });
  if (next) chrome.alarms.create("refresh", { when: Math.min(next + 500, now + W.MIN) });
  else if (data.contract) chrome.alarms.create("refresh", { when: Math.min(data.contract.until + 500, now + 3_600_000) });
  else chrome.alarms.clear("refresh");
}

async function onMinute() {
  const { timer, contract } = await store.get(["timer", "contract"]);
  const now = Date.now();
  if (contract && contract.until <= now) {
    await store.remove("contract");
    await record((r) => { r.kept += 1; });
    await checkBadges();
  }
  if (timer) {
    const phase = W.timerPhase(timer, now);
    const finished = phase ? phase.round - (phase.phase === "work" ? 1 : 0) : timer.rounds;
    const name = phase ? `${phase.phase}${phase.round}` : "done";
    if (finished > (timer.counted || 0)) await record((r) => { r.timers += finished - (timer.counted || 0); });
    if (name !== timer.told) {
      if (timer.told) notifyTimer(phase);
      if (phase) await store.set({ timer: { ...timer, told: name, counted: finished } });
      else await store.remove("timer");
      await checkBadges();
    }
  }
  await refresh();
}

async function notifyTimer(phase) {
  const settings = await getSettings();
  if (!settings.timer.notify || !chrome.notifications) return;
  const i = globalThis.WaitI18n.maker(globalThis.WaitI18n.pick(await get("lang")));
  const key = !phase ? "timer.over" : phase.phase === "rest" ? "timer.toRest" : "timer.toWork";
  chrome.notifications.create("timer", { type: "basic", iconUrl: "icons/icon128.png", title: "Wait", message: i.t(key, { n: phase ? Math.round((phase.until - Date.now()) / W.MIN) : 0 }) }, () => void chrome.runtime.lastError);
}

chrome.alarms.onAlarm.addListener((a) => { if (a.name === "refresh") serial(onMinute); });
chrome.storage.onChanged.addListener((c, area) => {
  if (area === "local" && (c.session || c.snoozeUntil || c.settings || c.timer || c.contract || c.today)) refresh();
  if (area === "local" && c.lang) buildMenu();
});
chrome.runtime.onStartup.addListener(() => serial(onMinute));

// ===== Shortcuts, right click, address bar =====
chrome.commands?.onCommand.addListener((name) => {
  if (name === "focus") serial(async () => ((await get("timer")) ? handlers.timerStop({}) : handlers.timerStart({})));
  if (name === "end-visit") serial(() => handlers.endSession());
});

async function buildMenu() {
  if (!chrome.contextMenus) return;
  const i = globalThis.WaitI18n.maker(globalThis.WaitI18n.pick(await get("lang")));
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: "later", title: i.t("menu.later"), contexts: ["link"],
    targetUrlPatterns: ["*://*.youtube.com/watch*", "*://*.youtube.com/shorts/*", "*://youtu.be/*"],
  });
}
chrome.contextMenus?.onClicked.addListener((info) => {
  if (info.menuItemId !== "later" || !info.linkUrl) return;
  const { video } = W.idsOf(info.linkUrl);
  if (video) serial(() => handlers.later({ url: `https://www.youtube.com/watch?v=${video}`, title: info.selectionText || "" }));
});

chrome.omnibox?.onInputStarted.addListener(async () => {
  const i = globalThis.WaitI18n.maker(globalThis.WaitI18n.pick(await get("lang")));
  chrome.omnibox.setDefaultSuggestion({ description: i.t("omni") });
});
chrome.omnibox?.onInputEntered.addListener((q, where) => {
  const url = q.trim() ? W.searchUrl(q.trim()) : "https://www.youtube.com/";
  if (where === "currentTab") chrome.tabs.update({ url });
  else chrome.tabs.create({ url, active: where !== "newBackgroundTab" });
});

// ===== Install and upgrade =====
// Chrome doesn't always report an update (for example when an unpacked folder is
// replaced), so check at every start. It is one small read once the work is done.
const upgrade = serial(migrate);

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const upgraded = await upgrade;
  await buildMenu();
  await serial(onMinute);
  if (reason === "install" && !upgraded) chrome.tabs.create({ url: chrome.runtime.getURL("pages/options.html?welcome=1") });
});

async function migrate() {
  const schema = await get("schema", 0);
  if (schema === 3) return false;
  const all = await store.get(null);
  const patch = { schema: 3 };
  const drop = [];
  let had = schema === 2 || all.settings?.v === 2;
  if (!had) had = fromV1(all, patch, drop);
  const settings = W.normalize(patch.settings || all.settings);
  // In version 2 one switch hid both the sidebar and the end screen.
  if (all.settings?.v === 2 && all.settings.focus?.related) settings.focus.endscreen = true;
  if (had) patch.settings = settings;
  const stats = patch.stats || all.stats || { days: {} };
  stats.since ||= Object.keys(stats.days).sort()[0] || W.dayKey(new Date(), settings.dayStart);
  patch.stats = stats;
  const key = W.dayKey(new Date(), settings.dayStart);
  patch.today = { key, ...W.dayOf(stats, key) };
  await store.set(patch);
  if (drop.length) await store.remove(drop);
  return had;
}

// Version 1 kept one key per day (named by UTC date), a log of visited
// addresses, and one waiting time for every reason. Keep what matters, drop the addresses.
function fromV1(all, patch, drop) {
  const oldDays = Object.keys(all).filter((k) => /^yt_\d{4}-\d{2}-\d{2}$/.test(k));
  const old = all.settings || null;
  if (!old && !oldDays.length && !all.intents) return false;
  if (old) {
    const s = structuredClone(W.DEFAULTS);
    s.enabled = old.enabled !== false;
    const is = (o) => Object.entries(o).every(([k, v]) => old[k] === v);
    if (is({ idleSeconds: 25, graceMinutes: 10 })) s.mode = "study";
    else if (is({ idleSeconds: 0, enableCategories: false, enableFinalChoice: false })) s.mode = "vacation";
    else {
      s.askIntent = old.enableCategories !== false;
      s.finalChoice = old.enableFinalChoice !== false;
      s.runawaySkip = old.movingCancel !== false;
      const pace = (old.idleSeconds ?? 10) / 10;
      const span = (old.graceMinutes ?? 30) / 30;
      s.intents = s.intents.map((i) => ({
        ...i,
        wait: i.urgent ? Math.min(i.wait, old.idleSeconds ?? 10) : W.clamp(i.wait * pace, 0, 120, i.wait),
        minutes: W.clamp(i.minutes * span, 5, 240, i.minutes),
      }));
    }
    s.showStats = old.showStats !== false;
    patch.settings = s;
  }
  const stats = { days: {} };
  const day = (key) => (stats.days[key] ||= W.emptyDay());
  for (const k of oldDays) day(k.slice(3)).ms += all[k] || 0;
  for (const e of Array.isArray(all.intents) ? all.intents : []) {
    if (e?.ts && e.category) bucket(day(W.dayKey(new Date(e.ts))), e.category).n += 1;
  }
  patch.stats = stats;
  if (!all.lang) patch.lang = "he"; // version 1 was Hebrew unless changed
  drop.push(...oldDays, "intents", "graceUntil");
  return true;
}
