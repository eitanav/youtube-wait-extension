// Runs at the very start of every YouTube page. Decides whether the page needs
// the pause screen, ends the visit on time, reports viewing time, and adds the
// small helpers (minutes left, notebook, cleaner YouTube).
(() => {
  if (window.top !== window || globalThis.__waitGuard) return;
  globalThis.__waitGuard = true;

  const W = globalThis.Wait;
  const TICK_MS = 5000;
  const CAP = { capture: true };
  const root = document.documentElement;
  let st = null;            // settings, session, today and so on (see Wait.stateFrom)
  let look = null;          // settings with the current mode and schedule applied
  let i18n = globalThis.WaitI18n.maker("en");
  let allowedBy = null;     // what let this page through, or null when nothing had to
  let leaving = false;
  let warnedFor = 0;
  let checkedAt = 0;
  let endTimer = 0;
  let lastTick = performance.now();
  let arrivedAt = performance.now();
  let lastTouch = -1e9;
  let clicked = {};         // the title of the last video link that was clicked

  // After the extension updates, old copies of this script lose their connection.
  const alive = () => !!chrome.runtime?.id;
  const send = (msg) => (alive() ? chrome.runtime.sendMessage(msg).catch(() => null) : Promise.resolve(null));
  const kindNow = () => W.classify(location.href);
  const idNow = () => W.idsOf(location.href).video;
  const session = () => (W.sessionActive(st.session) ? st.session : null);

  // ===== Hide the page until we know =====
  const cover = document.createElement("style");
  cover.textContent = "html{visibility:hidden!important;background:#17333d!important}";
  const showCover = () => { if (!cover.isConnected) root.append(cover); };
  const hideCover = () => cover.remove();

  const videos = () => [...document.querySelectorAll("video")];
  const pauseAll = () => videos().forEach((v) => v.pause());
  const mainVideo = () => document.querySelector("video.html5-main-video") || videos()[0] || null;
  const adShowing = () => !!document.querySelector(".html5-video-player.ad-showing");
  const pageTitle = () => document.title.replace(/^\(\d+\)\s*/, "").replace(/ - YouTube$/, "");

  function goToGate() {
    if (leaving) return;
    leaving = true;
    showCover();
    pauseAll();
    // replace() swaps the YouTube entry for the pause screen, so Back still
    // leads to the page the person came from.
    const title = clicked.id && clicked.id === idNow() ? "&n=" + encodeURIComponent(clicked.title) : "";
    location.replace(chrome.runtime.getURL("pages/gate.html") + "?t=" + encodeURIComponent(location.href) + title);
  }

  // Called for every page the person arrives at, including moves inside YouTube
  // that don't load a new page.
  async function arrive() {
    if (!st || leaving || document.prerendering) return;
    arrivedAt = performance.now();
    closeLayer();
    look = W.effective(st.settings);
    applyFocus();
    if (kindNow() === "shorts" && idNow() && st.settings.enabled && look.focus.shortsToVideo) {
      leaving = true;
      showCover();
      return location.replace("https://www.youtube.com/watch?v=" + idNow());
    }
    const v = W.verdict(location.href, st);
    if (v.do === "pass") {
      allowedBy = v.by;
      hideCover();
      if (allowedBy === "session") countVideo();
      paintPill();
      return lookAgain(v);
    }
    if (v.do === "spent") {
      allowedBy = "session";
      hideCover();
      return openLayer(v);
    }
    (await steppingBack()) || goToGate();
  }

  function countVideo() {
    const kind = kindNow(), video = idNow();
    if (video && ["video", "shorts"].includes(kind)) send({ type: "seen", kind, video });
  }

  // Turning back from the pause screen can land on an older YouTube page in the
  // same tab. Asking again would trap the person, so leave the tab instead.
  async function steppingBack() {
    if (performance.getEntriesByType("navigation")[0]?.type !== "back_forward") return false;
    const { turnedBackAt = 0 } = await chrome.storage.local.get("turnedBackAt");
    if (Date.now() - turnedBackAt > 3000) return false;
    leaving = true;
    showCover();
    pauseAll();
    send({ type: "leave" });
    return true;
  }

  // ===== While the page is open =====
  // Look again when the permission runs out. Long timers drift when the computer
  // sleeps, so at least twice a minute.
  function lookAgain(v) {
    clearTimeout(endTimer);
    paintFade();
    if (!allowedBy) return;
    const left = v.until ? v.until - Date.now() : Infinity;
    const warn = st.settings.warnMinutes * W.MIN;
    if (allowedBy === "session" && warn && left <= warn && warnedFor !== v.until && st.session.minutes > st.settings.warnMinutes * 2) {
      warnedFor = v.until;
      const n = Math.max(1, Math.round(left / W.MIN));
      toast(i18n.t(n === 1 ? "up.soon" : "up.soon.n", { n }));
    }
    const next = allowedBy === "session" && warn && left > warn ? left - warn : left;
    endTimer = setTimeout(recheck, Math.max(50, Math.min(next + 20, 30_000)));
  }

  function recheck() {
    if (!st || leaving) return;
    look = W.effective(st.settings);
    const v = W.verdict(location.href, st);
    if (v.do === "pass") {
      if (layer) {
        closeLayer();
        if (document.visibilityState === "visible") wasPlaying.forEach((x) => x.play().catch(() => {}));
      }
      if (v.by) allowedBy = v.by;
      paintPill();
      return lookAgain(v);
    }
    paintPill();
    // Someone who was already here without needing permission keeps watching.
    if (allowedBy) openLayer(v);
  }

  // "Still here for this?" every so often.
  function checkIn() {
    const every = st.settings.checkEvery * W.MIN, s = session();
    if (!every || !s || s.skip || allowedBy !== "session" || document.visibilityState !== "visible") return;
    checkedAt = Math.max(checkedAt, s.startedAt);
    if (Date.now() - checkedAt < every || s.endsAt - Date.now() < W.MIN) return;
    checkedAt = Date.now();
    toast(i18n.t("check.ask", { x: reasonOf(s) }), [
      [i18n.t("check.yes"), () => {}],
      [i18n.t("check.no"), () => send({ type: "endSession" })],
    ]);
  }
  const reasonOf = (s) => s.note || i18n.intentName({ id: s.intent, label: s.label });

  // ===== Our own layers on the page =====
  const SHEET = new CSSStyleSheet();
  SHEET.replaceSync(`
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    dialog, .toast, .pill, .panel { font: 500 16px/1.5 "Segoe UI", Arial, "Noto Sans Hebrew", sans-serif; color: #eef5f4; }
    dialog { margin: auto; padding: 0; border: 0; width: 100vw; height: 100vh; max-width: none; max-height: none; font-size: 18px;
      background: linear-gradient(#17333d 0 62%, #0f252d 62%); }
    dialog::backdrop { background: #17333d; }
    .in { position: absolute; inset-inline: 0; bottom: 38%; padding: 0 max(8vw, 24px) 36px; max-width: 980px; margin-inline: auto; }
    h1 { font-size: clamp(30px, 5vw, 52px); line-height: 1.15; margin: 0 0 8px; font-weight: 700; }
    p { margin: 0; color: #b9d0d2; }
    .row { position: absolute; top: 62%; inset-inline: 0; padding: 32px max(8vw, 24px); max-width: 980px; margin-inline: auto;
      display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
    .row p { flex-basis: 100%; font-size: 15px; }
    .worth { display: flex; gap: 10px; align-items: center; margin-top: 18px; }
    button { font: inherit; font-weight: 700; color: #eef5f4; background: none; border: 1.5px solid #6f979f; border-radius: 8px; padding: 11px 20px; cursor: pointer; }
    button:hover { background: #ffffff14; }
    button.main { background: #ffc98a; border-color: #ffc98a; color: #14262c; }
    button.main:hover { background: #ffd7a8; }
    button.small { padding: 5px 14px; }
    button:focus-visible, textarea:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
    .toast { position: fixed; inset: auto auto 28px 28px; margin: 0; border: 0; padding: 14px 20px; border-radius: 8px; background: #17333d; font-weight: 700;
      box-shadow: 0 4px 24px #0006; }
    .toast[dir=rtl] { inset: auto 28px 28px auto; }
    .toast div { display: flex; gap: 8px; margin-top: 10px; }
    .pill { position: fixed; bottom: 18px; z-index: 2147483000; }
    .pill > button { border: 0; border-radius: 20px; background: #17333de6; padding: 7px 15px; font-size: 14px; box-shadow: 0 2px 10px #0005; }
    .pill > button:hover { background: #21505f; }
    .panel { position: absolute; bottom: 46px; width: 300px; background: #17333d; border-radius: 12px; padding: 16px 18px; box-shadow: 0 8px 36px #0008; display: grid; gap: 10px; }
    .side-end .panel { inset-inline-end: 0; }
    .side-start .panel { inset-inline-start: 0; }
    .panel p { font-size: 14px; }
    .panel b { font-size: 17px; }
    .panel > button { padding: 7px 14px; font-size: 14px; }
    textarea { font: inherit; font-size: 15px; width: 100%; resize: vertical; min-height: 64px; color: #eef5f4; background: #0f252d; border: 1.5px solid #3e6570; border-radius: 8px; padding: 8px 10px; }
    textarea::placeholder { color: #9fbabd; }
    ul { list-style: none; margin: 0; padding: 0; max-height: 200px; overflow: auto; display: grid; gap: 8px; }
    li { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; font-size: 14px; align-items: start; overflow-wrap: anywhere; }
    li button { border: 0; padding: 0 4px; font-size: 14px; font-weight: 500; text-decoration: underline; color: #ffc98a; }
    li button.x { color: #9fbabd; }
  `);
  function shadowHost(tag) {
    const host = document.createElement(tag);
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.adoptedStyleSheets = [SHEET];
    // YouTube's own keyboard shortcuts must not hear what is typed here.
    for (const type of ["keydown", "keyup", "keypress"]) host.addEventListener(type, (e) => e.stopPropagation());
    return { host, shadow };
  }
  function el(tag, props = {}, ...kids) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids.filter(Boolean));
    return node;
  }
  const button = (label, className, onclick) => el("button", { type: "button", textContent: label, className, onclick });

  // ===== When it's over =====
  let layer = null;
  let layerWhy = "";
  let wasPlaying = [];
  const keepPaused = (e) => { if (layer && e.target instanceof HTMLMediaElement) e.target.pause(); };

  async function openLayer(v) {
    const why = v.do + (v.why || "");
    if (leaving || (layer && layerWhy === why)) return;
    if (layer) closeLayer();
    document.querySelector("wait-toast")?.remove();
    const { host, shadow } = shadowHost("wait-layer");
    const t = i18n.t;
    const { settings } = st;
    const visit = allowedBy === "session" ? st.session : null;
    const closed = v.do === "closed", spent = v.do === "spent", one = v.why === "one";

    const phase = W.timerPhase(st.timer);
    const title = closed ? t("closed." + v.why) : spent ? t("up.spent." + v.why) : one ? t("up.one") : t(visit ? "up.title" : allowedBy === "snooze" ? "up.snooze" : "gate.why");
    let more = "";
    if (closed) more = t(v.why === "timer" && phase.round === phase.rounds ? "closed.timer.end" : `closed.${v.why}.more`, { time: v.until ? i18n.when(v.why === "timer" && phase.round === phase.rounds ? phase.end : v.until) : "", t: i18n.duration(st.today?.ms || 0), n: v.why === "timer" ? phase.round : st.today?.entered || 0, of: phase?.rounds });
    else if (spent) more = t("up.spent.more", { n: v.why === "shorts" ? settings.shortsMax : settings.videosMax });
    else if (visit) more = t("up.for", { x: reasonOf(visit) });
    const text = el("div", { className: "in" }, el("h1", { textContent: title }), more && el("p", { textContent: more }));

    if (visit && !visit.rated && !visit.skip && settings.askWorth) {
      const box = el("div", { className: "worth" }, el("span", { textContent: t("up.worth") }));
      const rate = (yes) => { send({ type: "worth", yes }); box.replaceChildren(el("span", { textContent: t("up.worth.thanks") })); };
      box.append(button(t("up.worth.yes"), "small", () => rate(true)), button(t("up.worth.no"), "small", () => rate(false)));
      text.append(box);
    }

    const done = button(t("up.done"), "main", () => { leaving = true; send({ type: "leave" }); });
    done.autofocus = true;
    const row = el("div", { className: "row" }, done);
    const video = mainVideo();
    const left = video && Number.isFinite(video.duration) ? (video.duration - video.currentTime) / (video.playbackRate || 1) : 0;
    const canExtend = visit && !closed && !spent && !one && !visit.skip;
    if (canExtend && settings.finishVideo && !visit.finished && kindNow() === "video" && left > 5 && left <= settings.finishMax * 60) {
      row.append(button(t("up.finish", { t: i18n.clockTime(left) }), "", () => send({ type: "finish", left: left * 1000 })));
    }
    const used = visit?.extended || 0;
    if (canExtend && used < settings.extensions) row.append(button(t("up.more.n", { n: settings.extendMinutes }), "", () => send({ type: "extend" })));
    if (!closed) row.append(button(t("up.again"), "", async () => { await send({ type: "endSession" }); closeLayer(); goToGate(); }));
    if (settings.later && kindNow() === "video" && idNow() && left > 60) {
      row.append(button(t("up.save"), "", async () => {
        await send({ type: "later", url: `https://www.youtube.com/watch?v=${idNow()}&t=${Math.floor(video.currentTime)}s`, title: pageTitle() });
        leaving = true;
        send({ type: "leave" });
      }));
    }
    if (canExtend && settings.extensions) row.append(el("p", { textContent: used < settings.extensions ? t("up.more.left", { n: settings.extensions - used }) : t("up.nomore.any") }));

    const dialog = el("dialog", { dir: i18n.dir, lang: i18n.lang }, text, row);
    dialog.addEventListener("cancel", (e) => e.preventDefault()); // Escape must not close it
    shadow.append(dialog);
    layer = host;
    layerWhy = why;
    wasPlaying = videos().filter((x) => !x.paused);
    document.addEventListener("play", keepPaused, CAP);
    pauseAll();
    paintPill();
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    if (layer !== host) return;
    root.append(host);
    dialog.showModal();
  }

  function closeLayer() {
    if (!layer) return;
    layer.remove();
    layer = null;
    layerWhy = "";
    document.removeEventListener("play", keepPaused, CAP);
  }

  function toast(message, actions = []) {
    document.querySelector("wait-toast")?.remove();
    const { host, shadow } = shadowHost("wait-toast");
    const box = el("div", { className: "toast", dir: i18n.dir, popover: "manual" }, el("span", { textContent: message }));
    box.setAttribute("role", "status");
    if (actions.length) box.append(el("div", {}, ...actions.map(([label, act]) => button(label, "small", () => { host.remove(); act(); }))));
    shadow.append(box);
    root.append(host);
    box.showPopover?.(); // top layer, so it also shows over a full-screen video
    setTimeout(() => host.remove(), actions.length ? 25_000 : 7000);
  }

  // ===== Minutes left, and the notebook =====
  let pill = null;
  let hiddenFor = 0;
  function paintPill() {
    const s = session();
    const { settings } = st;
    const counting = settings.pill && s && allowedBy === "session";
    const noting = settings.notes && kindNow() === "video";
    const want = settings.enabled && !layer && !leaving && (counting || noting) && (hiddenFor === 0 || hiddenFor !== (s?.id || 1));
    if (!want) { pill?.host.remove(); pill = null; return; }
    if (!pill) {
      const { host, shadow } = shadowHost("wait-pill");
      const face = button("", "", () => togglePanel());
      const box = el("div", { className: "pill" }, face);
      shadow.append(box);
      root.append(host);
      pill = { host, box, face, panel: null };
    }
    pill.box.dir = i18n.dir;
    pill.box.className = "pill side-" + settings.pillSide;
    pill.box.style.insetInlineStart = settings.pillSide === "start" ? "18px" : "auto";
    pill.box.style.insetInlineEnd = settings.pillSide === "end" ? "18px" : "auto";
    pill.face.textContent = counting ? i18n.t("pill.left", { n: Math.ceil((s.endsAt - Date.now()) / W.MIN) }) : i18n.t("pill.notes");
    pill.face.title = i18n.t("pill.title");
  }

  function closePanel() { pill?.panel?.remove(); if (pill) pill.panel = null; pill?.face.setAttribute("aria-expanded", "false"); }
  async function togglePanel() {
    if (pill.panel) return closePanel();
    const t = i18n.t;
    const s = session();
    const panel = el("div", { className: "panel" });
    if (s && allowedBy === "session") {
      panel.append(el("b", { textContent: reasonOf(s) }));
      if (s.videos) panel.append(el("p", { textContent: t("pill.video", { n: s.videos }) }));
    }
    const video = idNow();
    if (st.settings.notes && kindNow() === "video" && video) {
      const list = el("ul");
      const area = el("textarea", { placeholder: t("notes.ph"), rows: 2 });
      area.setAttribute("aria-label", t("notes.title"));
      let time = null;
      const now = () => Math.floor(mainVideo()?.currentTime || 0);
      const paint = async () => {
        const { notes = {} } = await chrome.storage.local.get("notes");
        const items = notes[video]?.items || [];
        list.replaceChildren(...(items.length ? items.map((n) => el("li", {},
          button(i18n.clockTime(n.t), "", () => { const v = mainVideo(); if (v) v.currentTime = n.t; }),
          el("span", { textContent: n.text }),
          Object.assign(button("×", "x", async () => { await send({ type: "noteRemove", video, at: n.at }); paint(); }), { title: t("notes.remove") }))) : [el("p", { textContent: t("notes.empty") })]));
        list.scrollTop = list.scrollHeight;
      };
      // The note belongs to the moment the person started writing it.
      area.addEventListener("input", () => { time ??= now(); if (!area.value) time = null; });
      area.addEventListener("keydown", async (e) => {
        if (e.key === "Escape") return closePanel();
        if (e.key !== "Enter" || e.shiftKey) return;
        e.preventDefault();
        if (!area.value.trim()) return;
        const text = area.value;
        area.value = "";
        await send({ type: "note", video, title: pageTitle(), t: time ?? now(), text });
        time = null;
        paint();
      });
      panel.append(list, area);
      paint();
      setTimeout(() => area.focus(), 0);
    }
    if (s && allowedBy === "session") panel.append(button(t("pill.end"), "", () => { closePanel(); send({ type: "endSession" }); }));
    panel.append(button(t("pill.hide"), "", () => { hiddenFor = s?.id || 1; closePanel(); paintPill(); }));
    pill.panel = panel;
    pill.box.append(panel);
    pill.face.setAttribute("aria-expanded", "true");
  }

  // Colors drain toward the end of the visit.
  function paintFade() {
    const s = session(), minutes = st.settings.fadeMinutes;
    const left = s && allowedBy === "session" ? (s.endsAt - Date.now()) / (minutes * W.MIN) : 1;
    const on = st.settings.enabled && minutes > 0 && left < 1;
    root.toggleAttribute("data-wait-fade", on);
    if (on) root.style.setProperty("--wait-color", Math.max(0, left).toFixed(2));
    else root.style.removeProperty("--wait-color");
  }

  // ===== Cleaner YouTube =====
  const HIDES = ["shorts", "feed", "related", "endscreen", "comments", "chat", "bell", "explore", "subs", "previews", "mixes", "counts", "titles", "gray"];
  function applyFocus() {
    const on = st.settings.enabled ? look.focus : {};
    for (const k of HIDES) root.toggleAttribute("data-wait-no-" + k, !!on[k]);
    if (on.thumbs && on.thumbs !== "normal") root.setAttribute("data-wait-thumbs", on.thumbs);
    else root.removeAttribute("data-wait-thumbs");
    if (on.feed) root.style.setProperty("--wait-feed-note", JSON.stringify(i18n.t("focus.feed")));
    else root.style.removeProperty("--wait-feed-note");
    if (on.autoplay) turnOffAutoplay();
  }

  // The toggle appears a little after the player, so try for a while.
  let autoplayTimer = 0;
  function turnOffAutoplay(tries = 20) {
    clearTimeout(autoplayTimer);
    if (kindNow() !== "video") return;
    const toggle = document.querySelector(".ytp-autonav-toggle-button");
    if (toggle?.getAttribute("aria-checked") === "true") toggle.click();
    if (toggle?.getAttribute("aria-checked") !== "false" && tries > 0) autoplayTimer = setTimeout(turnOffAutoplay, 750, tries - 1);
  }

  // ===== The player =====
  let spedFor = null;
  document.addEventListener("play", (e) => {
    const v = e.target;
    if (!(v instanceof HTMLMediaElement) || !st?.settings.enabled || layer) return;
    const kind = kindNow();
    if (kind !== "video" || v !== mainVideo()) return;
    // "Wait for a click": stop the start that YouTube does by itself.
    if (look.focus.waitForPlay && performance.now() - arrivedAt < 6000 && lastTouch < arrivedAt + 300) return v.pause();
    const speed = Number(look.focus.speed);
    if (speed && spedFor !== idNow() && !adShowing() && session()?.intent !== "music") {
      spedFor = idNow(); // once per video, so a change by hand stays
      v.playbackRate = speed;
    }
  }, CAP);
  document.addEventListener("ended", (e) => {
    if (!st || layer || adShowing() || e.target !== mainVideo() || kindNow() !== "video") return;
    const s = session();
    if (!s?.one || allowedBy !== "session" || (s.video && s.video !== idNow())) return;
    send({ type: "endSession" });
    openLayer({ do: "gate", why: "one" });
  }, CAP);
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, () => { lastTouch = performance.now(); }, CAP);
  document.addEventListener("click", (e) => {
    const a = e.composedPath().find((n) => n instanceof HTMLAnchorElement);
    const { video } = a ? W.idsOf(a.href) : {};
    if (!video) return;
    const card = a.closest("ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model, ytd-compact-video-renderer, ytd-playlist-video-renderer");
    const title = card?.querySelector("#video-title, .ytLockupMetadataViewModelTitle, h3")?.textContent || a.title || a.textContent || "";
    clicked = { id: video, title: title.replace(/\s+/g, " ").trim().slice(0, 160) };
  }, CAP);

  // ===== Viewing time =====
  function tick() {
    if (!alive()) return stop();
    const now = performance.now();
    const ms = Math.min(now - lastTick, TICK_MS * 2);
    lastTick = now;
    if (!st || leaving || layer || document.visibilityState !== "visible" || document.prerendering) return;
    const kind = kindNow();
    if (!kind || kind === "tool") return;
    paintPill();
    paintFade();
    checkIn();
    const playing = videos().some((v) => !v.paused && !v.ended && v.readyState > 2);
    if (document.hasFocus() || playing) send({ type: "tick", ms });
  }
  const ticker = setInterval(tick, TICK_MS);

  function stop() {
    clearInterval(ticker);
    clearTimeout(endTimer);
    clearTimeout(autoplayTimer);
    hideCover();
    closeLayer();
    pill?.host.remove();
    pill = null;
  }

  // ===== Start =====
  async function start() {
    const kind = kindNow();
    if (kind && kind !== "tool") showCover();
    try {
      st = W.stateFrom(await chrome.storage.local.get(W.STATE_KEYS));
    } catch {
      return hideCover();
    }
    i18n = globalThis.WaitI18n.maker(globalThis.WaitI18n.pick(st.lang));
    await arrive();
  }

  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "local" || !st) return;
    if (c.lang) i18n = globalThis.WaitI18n.maker(globalThis.WaitI18n.pick(c.lang.newValue));
    if (c.settings) st.settings = W.normalize(c.settings.newValue);
    if (c.session) st.session = c.session.newValue || null;
    if (c.snoozeUntil) st.snoozeUntil = c.snoozeUntil.newValue || 0;
    if (c.today) st.today = c.today.newValue || null;
    if (c.timer) st.timer = c.timer.newValue || null;
    if (!(c.settings || c.session || c.snoozeUntil || c.timer || c.today)) return;
    look = W.effective(st.settings);
    if (c.settings || c.lang) applyFocus();
    if (leaving) return;
    if (layerWhy === "gateone" && !(c.session && session())) return; // the one-video message stays
    // A visit that starts elsewhere also covers a page that was open without one.
    recheck();
  });

  // Moves inside YouTube (logo, a video in the feed, Back) don't load a new page.
  let lastUrl = location.href;
  function moved() {
    if (location.href === lastUrl) return;
    const same = W.idsOf(lastUrl).video && W.idsOf(lastUrl).video === idNow() && W.classify(lastUrl) === kindNow();
    lastUrl = location.href;
    if (!same) { closePanel(); arrive(); } // only the time or the playlist changed
  }
  window.navigation?.addEventListener("currententrychange", moved);
  document.addEventListener("yt-navigate-finish", moved, true);
  window.addEventListener("popstate", moved, true);

  // Chrome can load YouTube in advance (from the address bar or the new tab page)
  // and can bring back a frozen page on Back. Both count as arriving now.
  document.addEventListener("prerenderingchange", start);
  window.addEventListener("pageshow", (e) => { if (e.persisted) { leaving = false; start(); } });
  document.addEventListener("visibilitychange", () => {
    lastTick = performance.now();
    if (!st || leaving) return;
    if (document.visibilityState === "visible") recheck();
    else if (st.settings.enabled && look?.focus.pauseHidden && kindNow() === "video" && session()?.intent !== "music") pauseAll();
  });

  start();
})();
