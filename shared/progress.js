// Streaks, ranks, achievements, weekly challenges and insights.
// Everything here is worked out from the saved daily totals.
(() => {
  const W = globalThis.Wait;
  const MIN = W.MIN;

  function summary(stats, settings, extra = {}, now = Date.now()) {
    const days = Object.entries(stats?.days || {}).map(([key, d]) => ({ key, ...W.emptyDay(), ...d }));
    const sum = (k) => days.reduce((s, d) => s + (d[k] || 0), 0);
    const week = W.lastDays(7, new Date(now), settings.dayStart).map((key) => ({ key, ...W.dayOf(stats, key) }));
    return {
      days, week, ms: sum("ms"), entered: sum("entered"), turned: sum("turned"), later: sum("later"),
      yes: sum("yes"), no: sum("no"), weekTurned: week.reduce((s, d) => s + d.turned, 0),
      streak: W.streak(stats, settings, now), since: stats?.since || null,
      notes: extra.notes || 0, kept: extra.kept || 0, stones: extra.stones || 0, timers: extra.timers || 0, dares: extra.dares || 0,
      locked: !!extra.locked, contract: !!extra.contract,
    };
  }

  // Ranks grow with the number of times someone turned back.
  const RANKS = [["drop", 0], ["puddle", 5], ["pond", 20], ["lake", 60], ["sea", 150], ["ocean", 400]];
  function rank(turned) {
    const i = RANKS.findLastIndex(([, n]) => turned >= n);
    return { id: RANKS[i][0], from: RANKS[i][1], next: RANKS[i + 1]?.[0] || null, to: RANKS[i + 1]?.[1] || null };
  }

  const best = (s, k) => Math.max(0, ...s.days.map((d) => d[k] || 0));
  // [id, test]. Without a test it is a secret, given when something is found.
  const BADGES = [
    ["first", (s) => s.turned >= 1],
    ["ten", (s) => s.turned >= 10],
    ["fifty", (s) => s.turned >= 50],
    ["hundred", (s) => s.turned >= 100],
    ["fiveInDay", (s) => best(s, "turned") >= 5],
    ["streak3", (s) => s.streak >= 3],
    ["streak7", (s) => s.streak >= 7],
    ["streak30", (s) => s.streak >= 30],
    ["streak100", (s) => s.streak >= 100],
    ["dayOff", (s) => s.days.length > 1 && s.week.slice(0, -1).some((d) => s.since && d.key > s.since && !d.ms && !d.entered)],
    ["honest", (s) => s.days.some((d) => d.intents.waste?.n)],
    ["worth20", (s) => s.yes >= 20],
    ["later5", (s) => s.later >= 5],
    ["scribe", (s) => s.notes >= 10],
    ["focused", (s) => s.timers >= 1],
    ["focused20", (s) => s.timers >= 20],
    ["locked", (s) => s.locked],
    ["signed", (s) => s.contract || s.kept > 0],
    ["kept", (s) => s.kept >= 1],
    ["dare", (s) => s.dares >= 1],
    ["stone5", (s) => s.stones >= 5],
    ["stone10", (s) => s.stones >= 10],
    ["stone15"], ["konami"], ["moon"], ["sun"], ["duck"], ["nessie"], ["relativity"], ["owl"], ["roll"], ["answer"], ["zen"], ["pi"], ["maker"],
  ];
  const SECRETS = new Set(BADGES.filter(([, test]) => !test).map(([id]) => id));
  const earned = (s) => BADGES.filter(([, test]) => test && test(s)).map(([id]) => id);

  // ===== Weekly challenges =====
  // Each day after the start either passes or fails. ok(day, isToday)
  const DARES = {
    noShorts: { of: 7, ok: (d) => !d.shorts },
    half: { of: 5, ok: (d) => d.ms <= 30 * MIN },
    morning: { of: 7, ok: (d) => d.first === null || d.first >= 600 },
    night: { of: 7, ok: (d) => ![23, 0, 1, 2, 3, 4].some((h) => d.hours[h]) },
    honestWeek: { of: 7, ok: (d) => !d.intents.waste?.n },
    turner: { of: 10, count: (d) => d.turned, within: 7 },
  };
  function dareProgress(dare, stats, settings, now = Date.now()) {
    const def = DARES[dare?.id];
    if (!def) return null;
    const today = W.dayKey(new Date(now), settings.dayStart);
    const keys = W.lastDays(60, new Date(now), settings.dayStart).filter((k) => k >= dare.from);
    if (def.count) {
      const n = keys.slice(0, def.within).reduce((s, k) => s + def.count(W.dayOf(stats, k)), 0);
      return { n: Math.min(n, def.of), of: def.of, done: n >= def.of, failed: n < def.of && keys.length > def.within };
    }
    let n = 0;
    for (const k of keys) {
      if (!def.ok(W.dayOf(stats, k))) return { n, of: def.of, done: n >= def.of, failed: n < def.of };
      if (k !== today) n += 1; // today counts once it is over
      if (n >= def.of) break;
    }
    return { n, of: def.of, done: n >= def.of, failed: false };
  }

  // ===== Insights =====
  // Each is a text key and its values. Only shown when there is enough data to say it.
  function insights(stats, settings, now = Date.now()) {
    const out = [];
    const month = W.lastDays(30, new Date(now), settings.dayStart).map((key) => ({ key, ...W.dayOf(stats, key) }));
    const seen = month.filter((d) => d.ms > 0);
    if (seen.length < 4) return out;
    const total = seen.reduce((s, d) => s + d.ms, 0);

    const byDay = Array.from({ length: 7 }, () => ({ ms: 0, n: 0 }));
    for (const d of month) if (d.key >= (stats.since || "")) { const w = new Date(d.key + "T12:00:00").getDay(); byDay[w].ms += d.ms; byDay[w].n += 1; }
    const avg = byDay.map((x) => (x.n ? x.ms / x.n : 0));
    const top = avg.indexOf(Math.max(...avg));
    if (seen.length >= 8 && avg[top] > (total / month.filter((d) => d.key >= (stats.since || "")).length) * 1.4) out.push(["ins.weekday", { day: top, t: avg[top] }]);

    const hours = Array(24).fill(0);
    for (const d of seen) for (const [h, ms] of Object.entries(d.hours)) hours[h] += ms;
    const known = hours.reduce((a, b) => a + b, 0);
    if (known > 60 * MIN) {
      const late = [22, 23, 0, 1, 2, 3].reduce((s, h) => s + hours[h], 0) / known;
      if (late >= 0.3) out.push(["ins.late", { p: Math.round(late * 100) }]);
      const h = hours.indexOf(Math.max(...hours));
      out.push(["ins.hour", { from: `${h}:00`, to: `${(h + 1) % 24}:00`, p: Math.round((hours[h] / known) * 100) }]);
    }
    const waste = seen.reduce((s, d) => s + (d.intents.waste?.ms || 0), 0) / total;
    if (waste >= 0.15) out.push(["ins.waste", { p: Math.round(waste * 100) }]);
    const yes = month.reduce((s, d) => s + d.yes, 0), no = month.reduce((s, d) => s + d.no, 0);
    if (yes + no >= 5) out.push(["ins.worth", { p: Math.round((yes / (yes + no)) * 100), n: yes + no }]);
    const last = month.slice(-7).reduce((s, d) => s + d.ms, 0), before = month.slice(-14, -7).reduce((s, d) => s + d.ms, 0);
    if (before > 30 * MIN && month.at(-14).key >= (stats.since || "")) {
      const change = Math.round((last / before - 1) * 100);
      if (Math.abs(change) >= 5) out.push([change < 0 ? "ins.less" : "ins.more", { p: Math.abs(change) }]);
    }
    const tried = month.reduce((s, d) => s + d.turned + d.entered, 0), turned = month.reduce((s, d) => s + d.turned, 0);
    if (tried >= 10 && turned / tried >= 0.2) out.push(["ins.turned", { p: Math.round((turned / tried) * 100) }]);
    return out;
  }

  // Whole days a year at the pace of the last seven days.
  function yearPace(stats, settings, now = Date.now()) {
    const keys = W.lastDays(7, new Date(now), settings.dayStart).filter((k) => k >= (stats?.since || "9"));
    if (keys.length < 3) return null;
    const perDay = keys.reduce((s, k) => s + W.dayOf(stats, k).ms, 0) / keys.length;
    return (perDay * 365) / W.DAY_MS;
  }

  globalThis.WaitProgress = { summary, RANKS, rank, BADGES, SECRETS, earned, DARES, dareProgress, insights, yearPace };
})();
