// Shared by the background worker, the YouTube content script and the
// extension pages. Plain script on purpose: content scripts can't import modules.
(() => {
  const DAY_MS = 86_400_000;
  const MIN = 60_000;
  const MAX_CUSTOM_INTENTS = 8;
  const UNLOCK_FORGOT_MS = DAY_MS;

  // wait: seconds before entering. minutes: how long the visit lasts.
  // urgent: a plain count and straight in, never slowed by a mode, goal or challenge.
  // one: the visit covers a single video.
  const INTENTS = [
    { id: "work", wait: 3, minutes: 45, urgent: true },
    { id: "learn", wait: 8, minutes: 45 },
    { id: "sent", wait: 5, minutes: 10, one: true },
    { id: "music", wait: 5, minutes: 120 },
    { id: "hobby", wait: 10, minutes: 30 },
    { id: "tech-news", wait: 10, minutes: 20 },
    { id: "news", wait: 10, minutes: 15 },
    { id: "waste", wait: 20, minutes: 15 },
  ];
  const GENERAL_INTENT = { id: "general", wait: 10, minutes: 30 };

  // ===== Every setting, once =====
  // [type, default, options]. "s" says which direction is stricter, so a lock can
  // let people tighten freely and ask only when something gets looser:
  //   on / off: the strict value. up / down: a bigger / smaller number is stricter.
  //   limit: 0 means no limit, otherwise smaller is stricter.
  //   order: the options are listed from loosest to strictest.
  const bool = (d, s) => ["bool", d, { s }];
  const num = (d, min, max, s) => ["num", d, { min, max, s }];
  const pick = (d, options, s) => ["pick", d, { options, s }];
  const text = (d, max) => ["text", d, { max }];
  const lines = () => ["lines", [], { max: 40 }];

  const FIELDS = {
    enabled: bool(true, "on"),
    mode: pick("normal", ["vacation", "normal", "study", "monk"], "order"),

    "gate.home": bool(true, "on"),
    "gate.video": bool(true, "on"),
    "gate.shorts": bool(true, "on"),
    "gate.browse": bool(false, "on"),
    "gate.music": bool(false, "on"),

    askIntent: bool(true, "on"),
    challenge: pick("still", ["count", "still", "breathe", "hold", "type", "math", "random"], "order"),
    steady: pick("mid", ["low", "mid", "high"], "order"),
    typeText: text("", 200),
    mathLevel: pick("easy", ["easy", "medium", "hard"], "order"),
    finalChoice: bool(true, "on"),
    climb: num(0, 0, 60, "up"),
    surprise: bool(false),
    requireNote: bool(false, "on"),
    noteAlways: bool(false),
    later: bool(true),
    skipsPerDay: num(3, 0, 10, "down"),
    skipMinutes: num(10, 1, 60, "down"),
    skipWhenClosed: bool(true, "off"),
    runawaySkip: bool(true),
    showStats: bool(true),
    showAlt: bool(true),
    alternatives: lines(),
    hourValue: num(0, 0, 100_000),
    currency: text("₪", 4),
    showYear: bool(false),

    goalMinutes: num(0, 0, 600, "limit"),
    goalFactor: num(2, 1, 5, "up"),
    hardMinutes: num(0, 0, 720, "limit"),
    maxVisits: num(0, 0, 50, "limit"),
    restMinutes: num(0, 0, 240, "up"),
    videosMax: num(0, 0, 50, "limit"),
    shortsMax: num(0, 0, 100, "limit"),
    dayStart: num(0, 0, 6),

    extendMinutes: num(5, 1, 30, "down"),
    extensions: num(2, 0, 5, "down"),
    finishVideo: bool(true, "off"),
    finishMax: num(20, 1, 60, "down"),
    warnMinutes: num(1, 0, 10),
    checkEvery: num(0, 0, 60),
    fadeMinutes: num(0, 0, 30),
    askWorth: bool(true),
    pill: bool(true),
    pillSide: pick("start", ["start", "end"]),
    endWithTabs: bool(false, "on"),

    "focus.shorts": bool(false, "on"),
    "focus.shortsToVideo": bool(false, "on"),
    "focus.feed": bool(false, "on"),
    "focus.related": bool(false, "on"),
    "focus.endscreen": bool(false, "on"),
    "focus.comments": bool(false, "on"),
    "focus.chat": bool(false, "on"),
    "focus.bell": bool(false, "on"),
    "focus.explore": bool(false, "on"),
    "focus.subs": bool(false, "on"),
    "focus.previews": bool(false, "on"),
    "focus.mixes": bool(false, "on"),
    "focus.counts": bool(false, "on"),
    "focus.titles": bool(false, "on"),
    "focus.thumbs": pick("normal", ["normal", "gray", "blur", "hide"], "order"),
    "focus.gray": bool(false, "on"),
    "focus.autoplay": bool(false, "on"),
    "focus.waitForPlay": bool(false, "on"),
    "focus.pauseHidden": bool(false, "on"),
    "focus.speed": pick("0", ["0", "1", "1.25", "1.5", "1.75", "2", "2.5", "3"]),
    notes: bool(true),

    voice: pick("funny", ["funny", "gentle", "commander", "grandma", "philosopher", "off"]),
    ownLines: lines(),
    onlyOwn: bool(false),
    scene: pick("auto", ["auto", "dawn", "day", "dusk", "night", "aurora", "neon"]),
    weather: pick("none", ["none", "rain", "snow", "surprise"]),
    life: bool(true),
    visitors: bool(true),
    clock: bool(true),
    calmMotion: bool(false),
    bigText: bool(false),
    sound: pick("off", ["off", "water", "rain", "night"]),
    volume: num(40, 0, 100),
    bell: bool(false),
    badge: pick("left", ["left", "today", "none"]),

    "timer.work": num(25, 5, 240),
    "timer.rest": num(5, 1, 60),
    "timer.rounds": num(4, 1, 12),
    "timer.openInRest": bool(true, "off"),
    "timer.notify": bool(false),
  };
  const LISTS = ["intents", "allow", "schedule"];

  const at = (o, path) => path.split(".").reduce((v, k) => (v && typeof v === "object" ? v[k] : undefined), o);
  function put(o, path, value) {
    const keys = path.split(".");
    const last = keys.pop();
    let node = o;
    for (const k of keys) node = node[k] = node[k] && typeof node[k] === "object" ? node[k] : {};
    node[last] = value;
    return o;
  }

  const clamp = (n, lo, hi, fallback) =>
    Number.isFinite(+n) && n !== "" && n !== null && typeof n !== "boolean" ? Math.min(hi, Math.max(lo, Math.round(+n))) : fallback;

  function clean([type, d, o], v) {
    if (type === "bool") return typeof v === "boolean" ? v : d;
    if (type === "num") return clamp(v, o.min, o.max, d);
    if (type === "pick") return o.options.includes(v) ? v : d;
    if (type === "text") return typeof v === "string" ? v.slice(0, o.max) : d;
    return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().slice(0, 140)).slice(0, o.max) : [...d];
  }

  const CHALLENGES = ["default", ...FIELDS.challenge[2].options];

  function normalizeIntents(list) {
    const saved = Array.isArray(list) ? list.filter((i) => i && typeof i.id === "string") : [];
    const byId = new Map(saved.map((i) => [i.id, i]));
    const shape = (s, d) => ({
      id: d.id,
      wait: clamp(s.wait, 0, 300, d.wait),
      minutes: clamp(s.minutes, 1, 240, d.minutes),
      urgent: typeof s.urgent === "boolean" ? s.urgent : !!d.urgent,
      one: typeof s.one === "boolean" ? s.one : !!d.one,
      challenge: CHALLENGES.includes(s.challenge) ? s.challenge : "default",
      hidden: !!s.hidden,
    });
    const out = INTENTS.map((d) => shape(byId.get(d.id) || {}, d));
    for (const s of saved.filter((i) => i.id.startsWith("c_")).slice(0, MAX_CUSTOM_INTENTS)) {
      out.push({ ...shape(s, { id: s.id, wait: 10, minutes: 20 }), label: String(s.label || "").slice(0, 40) });
    }
    return out;
  }

  const RULE_ACTS = ["free", "vacation", "study", "monk", "closed"];
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
  function normalizeSchedule(list) {
    return (Array.isArray(list) ? list : []).filter((r) => r && HHMM.test(r.from) && HHMM.test(r.to) && r.from !== r.to)
      .slice(0, 20)
      .map((r) => ({
        id: String(r.id || Math.random().toString(36).slice(2, 8)),
        on: r.on !== false,
        days: [...new Set((Array.isArray(r.days) ? r.days : []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(),
        from: r.from, to: r.to,
        act: RULE_ACTS.includes(r.act) ? r.act : "closed",
      }));
  }

  // Fill anything missing or malformed, so the rest of the code can trust the shape.
  function normalize(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const out = { v: 3 };
    for (const [path, field] of Object.entries(FIELDS)) put(out, path, clean(field, at(s, path)));
    out.allow = Array.isArray(s.allow)
      ? s.allow.filter((a) => a && typeof a.id === "string" && ["video", "playlist"].includes(a.type))
        .slice(0, 200).map((a) => ({ type: a.type, id: a.id, name: String(a.name || "").slice(0, 80) }))
      : [];
    out.intents = normalizeIntents(s.intents);
    out.schedule = normalizeSchedule(s.schedule);
    return out;
  }
  const DEFAULTS = normalize({});

  // ===== Does this change make things easier? =====
  function looser([, , o], from, to) {
    if (from === to) return false;
    switch (o.s) {
      case "on": return !to;
      case "off": return to;
      case "up": return to < from;
      case "down": return to > from;
      case "limit": return to === 0 || (from !== 0 && to > from);
      case "order": return o.options.indexOf(to) < o.options.indexOf(from);
      default: return false;
    }
  }

  function loosens(before, after) {
    for (const [path, field] of Object.entries(FIELDS)) if (looser(field, at(before, path), at(after, path))) return true;
    const old = new Map(before.intents.map((i) => [i.id, i]));
    for (const i of after.intents) {
      const o = old.get(i.id);
      if (!o) { if (!i.hidden) return true; continue; }
      if (i.wait < o.wait || i.minutes > o.minutes || (i.urgent && !o.urgent) || (o.one && !i.one) || (o.hidden && !i.hidden)) return true;
      if (i.challenge !== o.challenge && looser(FIELDS.challenge, realChallenge(o, before), realChallenge(i, after))) return true;
    }
    const allowed = new Set(before.allow.map((a) => a.id));
    if (after.allow.some((a) => !allowed.has(a.id))) return true;
    const strict = (r) => r.on && r.act !== "free" && r.act !== "vacation";
    const same = (a, b) => a.from === b.from && a.to === b.to && a.act === b.act && a.days.join() === b.days.join();
    if (before.schedule.some((r) => strict(r) && !after.schedule.some((n) => strict(n) && same(r, n)))) return true;
    return after.schedule.some((n) => n.on && !strict(n) && !before.schedule.some((r) => r.on && same(r, n)));
  }

  const realChallenge = (intent, settings) => (intent.challenge === "default" || !intent.challenge ? settings.challenge : intent.challenge);

  // ===== Modes =====
  // They sit on top of the person's settings and never overwrite them.
  const CLEAN_MAX = { shorts: true, feed: true, related: true, endscreen: true, comments: true, chat: true, bell: true, explore: true, previews: true, mixes: true, autoplay: true };
  const MODES = {
    vacation: { pace: 0.5, over: { finalChoice: false, challenge: "count", climb: 0 } },
    normal: { pace: 1, over: {} },
    study: { pace: 2, over: { finalChoice: true }, focus: { shorts: true, related: true, endscreen: true, autoplay: true } },
    monk: { pace: 3, over: { finalChoice: true, requireNote: true, noteAlways: true }, focus: CLEAN_MAX, closed: ["home", "shorts"], only: ["work", "learn"] },
  };

  const minuteOf = (d) => d.getHours() * 60 + d.getMinutes();
  const toMinutes = (hhmm) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3);

  // The strictest schedule rule in force now, and when it ends. A rule that ends
  // "before" it starts runs past midnight and belongs to the day it started on.
  function activeRule(settings, now = Date.now()) {
    const date = new Date(now);
    let best = null;
    for (const r of settings.schedule) {
      if (!r.on) continue;
      const from = toMinutes(r.from), to = toMinutes(r.to), t = minuteOf(date), day = date.getDay();
      const overnight = to < from;
      const startedToday = r.days.includes(day) && t >= from && (overnight || t < to);
      const startedYesterday = overnight && r.days.includes((day + 6) % 7) && t < to;
      if (!startedToday && !startedYesterday) continue;
      const addDay = startedToday && overnight ? 1 : 0;
      const until = new Date(date.getFullYear(), date.getMonth(), date.getDate() + addDay, Math.floor(to / 60), to % 60).getTime();
      if (!best || RULE_ACTS.indexOf(r.act) > RULE_ACTS.indexOf(best.act)) best = { act: r.act, until, id: r.id };
    }
    return best;
  }

  function effective(settings, now = Date.now()) {
    const rule = activeRule(settings, now);
    const modeName = rule && MODES[rule.act] ? rule.act : settings.mode;
    const mode = MODES[modeName];
    const focus = { ...settings.focus };
    for (const k in mode.focus || {}) focus[k] = focus[k] || mode.focus[k];
    return { ...settings, ...mode.over, focus, mode: modeName, pace: mode.pace, closed: mode.closed || [], only: mode.only || null, rule };
  }

  function waitSeconds(intent, settings, day, now = Date.now()) {
    if (intent.urgent) return intent.wait;
    const eff = effective(settings, now);
    const factor = overGoal(day, settings) ? settings.goalFactor : 1;
    const climb = eff.climb * ((day && day.entered) || 0);
    return Math.min(600, Math.round(intent.wait * eff.pace * factor + climb));
  }

  function reasons(settings, now = Date.now()) {
    const eff = effective(settings, now);
    return settings.intents.filter((i) => !i.hidden && (!eff.only || eff.only.includes(i.id) || i.id.startsWith("c_")));
  }

  // ===== Which YouTube page is this? =====
  const VIDEO = /^\/(watch|live|clip|embed|v)(\/|$)/;
  const SHORTS = /^\/shorts(\/|$)/;
  const FEEDS = /^\/(feed\/(trending|explore|subscriptions|shorts|recommended|storefront)|trending|gaming|podcasts|sports)(\/|$)/;
  const BROWSE = /^\/(@[^/]+|channel|c|user|playlist|results|hashtag|post|feed\/(you|library|history|playlists|channels|downloads))(\/|$)/;

  function parse(url) {
    try {
      const u = new URL(url);
      return u.protocol === "https:" || u.protocol === "http:" ? u : null;
    } catch {
      return null;
    }
  }

  // "tool" covers everything that isn't viewing: Studio, uploads, account
  // settings, Google sign-in, and youtube.com/redirect (links that leave YouTube).
  function classify(url) {
    const u = parse(url);
    if (!u) return null;
    const host = u.hostname;
    if (host !== "youtube.com" && !host.endsWith(".youtube.com")) return null;
    if (host === "music.youtube.com") return "music";
    if (!["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) return "tool";
    const p = u.pathname;
    if (p === "/" || FEEDS.test(p)) return "home";
    if (VIDEO.test(p)) return "video";
    if (SHORTS.test(p)) return "shorts";
    if (BROWSE.test(p)) return "browse";
    return "tool";
  }

  function idsOf(url) {
    const u = parse(url);
    if (!u) return {};
    const m = /^\/(?:shorts|live|embed|v)\/([\w-]{6,})/.exec(u.pathname);
    const short = u.hostname === "youtu.be" ? u.pathname.slice(1).split("/")[0] : null;
    return {
      video: u.searchParams.get("v") || (m && m[1]) || short || null,
      playlist: u.searchParams.get("list") || null,
    };
  }

  // A pasted link becomes an allow-list entry. Playlist wins over the single video in it.
  function allowEntry(input) {
    const url = /^https?:\/\//i.test(input.trim()) ? input.trim() : "https://" + input.trim();
    const u = parse(url);
    if (!u || (u.hostname !== "youtu.be" && !classify(url))) return null;
    const { video, playlist } = idsOf(url);
    // Mixes (RD...) and Watch Later/Liked are endless or personal feeds, not a list to approve.
    if (playlist && !/^(RD|WL$|LL$)/.test(playlist)) return { type: "playlist", id: playlist };
    if (video) return { type: "video", id: video };
    return null;
  }

  function isAllowListed(url, settings) {
    if (!settings.allow.length) return false;
    const { video, playlist } = idsOf(url);
    return settings.allow.some((a) => (a.type === "video" ? a.id === video : a.id === playlist));
  }

  // The gate only ever sends people to YouTube, whatever its address says.
  function safeTarget(raw) {
    if (!classify(raw || "")) return "https://www.youtube.com/";
    const u = parse(raw);
    u.protocol = "https:";
    return u.href;
  }

  const searchUrl = (q) => "https://www.youtube.com/results?search_query=" + encodeURIComponent(q);

  // ===== The one decision everything rests on =====
  // st: { settings, session, snoozeUntil, today, timer }
  // pass:   open (by says what let it through, until says when to look again)
  // gate:   ask first
  // closed: not now, whatever the reason (why, until)
  // spent:  the visit is still running but its own limit was reached
  function verdict(url, st, now = Date.now()) {
    const { settings, session } = st;
    const kind = classify(url);
    const pass = (by = null, until = 0) => ({ do: "pass", by, until });
    const closed = (why, until) => ({ do: "closed", why, until });
    if (!kind || kind === "tool" || !settings.enabled) return pass();
    if (isAllowListed(url, settings)) return pass();
    if (snoozed(st.snoozeUntil, now)) return pass("snooze", st.snoozeUntil);
    const active = sessionActive(session, now);
    if (active && session.skip) return pass("session", session.endsAt);

    const eff = effective(settings, now);
    const later = (t) => (eff.rule ? Math.min(t, eff.rule.until) : t);
    if (eff.closed.includes(kind)) return closed("monk", eff.rule?.until || 0);
    if (!settings.gate[kind]) return pass();
    const timer = timerPhase(st.timer, now);
    if (timer?.phase === "work") return closed("timer", timer.until);
    if (eff.rule?.act === "closed") return closed("schedule", eff.rule.until);

    const today = todayOf(st.today, settings, now);
    if (settings.hardMinutes && today.ms >= settings.hardMinutes * MIN) return closed("hard", dayEnd(settings, now));
    if (eff.rule?.act === "free") return pass("free", eff.rule.until);
    if (timer?.phase === "rest" && settings.timer.openInRest) return pass("rest", timer.until);
    if (active) {
      const { video } = idsOf(url);
      if (session.one && session.video && video && video !== session.video) return { do: "gate", why: "one" };
      if (kind === "shorts" && settings.shortsMax && (session.shorts || 0) > settings.shortsMax) return { do: "spent", why: "shorts" };
      if (kind === "video" && settings.videosMax && (session.videos || 0) > settings.videosMax) return { do: "spent", why: "videos" };
      return pass("session", later(session.endsAt));
    }
    if (settings.maxVisits && today.entered >= settings.maxVisits) return closed("visits", dayEnd(settings, now));
    if (settings.restMinutes && session && !session.skip && session.endsAt + settings.restMinutes * MIN > now) {
      return closed("rest", session.endsAt + settings.restMinutes * MIN);
    }
    return { do: "gate" };
  }

  // ===== Focus timer =====
  // timer: { startedAt, work, rest, rounds } in minutes. Phases follow from the clock alone.
  function timerPhase(timer, now = Date.now()) {
    if (!timer?.startedAt) return null;
    const cycle = (timer.work + timer.rest) * MIN;
    const end = timer.startedAt + cycle * timer.rounds - timer.rest * MIN;
    if (now >= end || now < timer.startedAt) return null;
    const round = Math.floor((now - timer.startedAt) / cycle);
    const start = timer.startedAt + round * cycle;
    const workEnds = start + timer.work * MIN;
    return now < workEnds
      ? { phase: "work", until: workEnds, round: round + 1, rounds: timer.rounds, end }
      : { phase: "rest", until: start + cycle, round: round + 1, rounds: timer.rounds, end };
  }

  // ===== Dates and stats =====
  const two = (n) => String(n).padStart(2, "0");
  const plainKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  // "startHour" lets a day end at, say, 4 in the morning instead of midnight.
  function dayKey(date = new Date(), startHour = 0) {
    const d = new Date(date);
    if (d.getHours() < startHour) d.setDate(d.getDate() - 1);
    return plainKey(d);
  }
  function dayEnd(settings, now = Date.now()) {
    const d = new Date(now);
    const add = d.getHours() < settings.dayStart ? 0 : 1;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, settings.dayStart).getTime();
  }
  function lastDays(n, from = new Date(), startHour = 0) {
    const base = new Date(dayKey(from, startHour) + "T12:00:00");
    const out = [];
    for (let i = n - 1; i >= 0; i--) out.push(plainKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() - i, 12)));
    return out;
  }

  // hours: milliseconds watched in each hour of the day. first: minute of the first entry.
  const emptyDay = () => ({ ms: 0, entered: 0, turned: 0, skips: 0, intents: {}, hours: {}, videos: 0, shorts: 0, yes: 0, no: 0, later: 0, first: null });
  const dayOf = (stats, key) => ({ ...emptyDay(), ...(stats?.days?.[key] || {}) });
  // "today" is a small copy of the current day, so pages don't load a whole year to decide.
  function todayOf(today, settings, now = Date.now()) {
    return today?.key === dayKey(new Date(now), settings.dayStart) ? { ...emptyDay(), ...today } : emptyDay();
  }
  const overGoal = (day, settings) => settings.goalMinutes > 0 && !!day && day.ms >= settings.goalMinutes * MIN;

  // Days in a row within the goal, counting back from today. Days before the
  // extension was installed don't count.
  function streak(stats, settings, now = Date.now()) {
    if (!settings.goalMinutes) return 0;
    const goal = settings.goalMinutes * MIN;
    const since = stats?.since || Object.keys(stats?.days || {}).sort()[0];
    if (!since) return 0;
    let n = 0;
    for (const key of lastDays(400, new Date(now), settings.dayStart).reverse()) {
      if (key < since || dayOf(stats, key).ms > goal) break;
      n += 1;
    }
    return n;
  }

  const sessionActive = (session, now = Date.now()) => !!session && session.endsAt > now;
  const snoozed = (until, now = Date.now()) => !!until && until > now;

  // A small readable copy of what decides a page, in one read.
  const STATE_KEYS = ["settings", "session", "snoozeUntil", "today", "timer", "lang"];
  const stateFrom = (data) => ({
    settings: normalize(data.settings), session: data.session || null, snoozeUntil: data.snoozeUntil || 0,
    today: data.today || null, timer: data.timer || null, lang: data.lang,
  });

  globalThis.Wait = {
    DAY_MS, MIN, MAX_CUSTOM_INTENTS, UNLOCK_FORGOT_MS, INTENTS, GENERAL_INTENT, FIELDS, LISTS, DEFAULTS, MODES, CHALLENGES, RULE_ACTS, STATE_KEYS,
    at, put, clean, clamp, normalize, loosens, realChallenge, effective, activeRule, waitSeconds, reasons, classify, idsOf, allowEntry, isAllowListed,
    safeTarget, searchUrl, verdict, timerPhase, dayKey, dayEnd, lastDays, emptyDay, dayOf, todayOf, overGoal, streak, sessionActive, snoozed, stateFrom,
  };
})();
