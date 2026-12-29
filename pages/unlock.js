// The unlock window, shared by the popup and the settings page.
// WaitUnlock(i18n, locked) resolves to true once the lock is open.
globalThis.WaitUnlock = (() => {
  const W = globalThis.Wait;
  const ask = (msg) => chrome.runtime.sendMessage(msg).catch(() => ({ ok: false }));
  const el = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids.filter(Boolean));
    return node;
  };

  return async function open(i18n, locked) {
    const t = i18n.t;
    const dialog = el("dialog", { className: "unlock" });
    const error = el("p", { className: "error" });
    error.setAttribute("role", "alert");
    const box = el("form", { method: "dialog" }, el("h2", { textContent: t("lock.title") }));
    dialog.append(box);
    let result = false;
    let collect = () => ({});
    let wrong = "lock.wrong";
    const openButton = el("button", { className: "button main", textContent: t("lock.open"), type: "submit" });
    const cancel = el("button", { className: "button quiet", textContent: t("lock.cancel"), type: "button", onclick: () => dialog.close() });

    if (locked.by === "contract") {
      box.append(el("p", { textContent: t("lock.contract", { date: i18n.when(locked.until) }) }));
      openButton.hidden = true;
    } else {
      box.append(el("p", { textContent: t("lock.why") }));
      if (locked.by === "password") {
        const input = el("input", { type: "password", autocomplete: "current-password", required: true });
        const readyAt = locked.forgotAt ? locked.forgotAt + W.UNLOCK_FORGOT_MS : 0;
        const forgot = el("button", { type: "button", className: "button quiet", textContent: t("lock.forgot"), onclick: async () => {
          const r = await ask({ type: "forgot" });
          if (r.ok) forgot.replaceWith(el("p", { textContent: t("lock.forgot.more", { time: i18n.when(r.readyAt) }) }));
        } });
        const forgotten = !readyAt ? forgot
          : readyAt > Date.now() ? el("p", { textContent: t("lock.forgot.more", { time: i18n.when(readyAt) }) })
          : el("div", {}, el("p", { textContent: t("lock.forgot.ready") }), el("button", { type: "button", className: "button", textContent: t("lock.forgot.do"), onclick: async () => { result = (await ask({ type: "unlock", forgot: true })).ok; if (result) dialog.close(); } }));
        box.append(el("label", {}, el("span", { textContent: t("lock.password") }), input), error, el("div", { className: "buttons" }, openButton, cancel), forgotten);
        collect = () => ({ password: input.value });
      } else if (locked.by === "type") {
        const text = t("lock.type.text");
        await ask({ type: "unlockTask", text });
        const area = el("textarea", { rows: 5, spellcheck: false, required: true });
        area.setAttribute("aria-label", t("lock.type.ask"));
        for (const type of ["paste", "drop"]) area.addEventListener(type, (e) => e.preventDefault());
        box.append(el("p", { textContent: t("lock.type.ask") }), el("blockquote", { textContent: text }), area, error);
        collect = () => ({ typed: area.value });
        wrong = "lock.wrong.type";
      } else if (locked.by === "math") {
        const inputs = [];
        const list = el("div", { className: "exercises" });
        const deal = async () => {
          const { ask: tasks = [] } = await ask({ type: "unlockTask" });
          inputs.length = 0;
          list.replaceChildren(...tasks.map((q) => {
            const input = el("input", { type: "text", inputMode: "numeric", autocomplete: "off", dir: "ltr", required: true });
            inputs.push(input);
            return el("label", { dir: "ltr" }, el("span", { textContent: q + " =" }), input);
          }));
        };
        await deal();
        box.append(el("p", { textContent: t("lock.math.ask") }), list, error);
        collect = () => ({ answers: inputs.map((x) => (x.value.trim() === "" ? NaN : Number(x.value.trim().replace("−", "-")))) });
        wrong = "lock.wrong.math";
        dialog.addEventListener("wrong", () => deal());
      } else {
        const readyAt = locked.requestAt ? locked.requestAt + locked.minutes * W.MIN : 0;
        const status = el("p", { textContent: readyAt ? t("lock.wait.until", { time: i18n.when(readyAt) }) : t("lock.wait.ask", { n: locked.minutes }) });
        openButton.disabled = !readyAt || readyAt > Date.now();
        const start = el("button", { type: "button", className: "button", textContent: t("lock.wait.start"), hidden: !!readyAt, onclick: async () => {
          const r = await ask({ type: "unlockTask" });
          if (r.ok) { status.textContent = t("lock.wait.until", { time: i18n.when(r.readyAt) }); start.hidden = true; }
        } });
        box.append(status, start, error);
      }
    }
    if (!openButton.parentElement) box.append(el("div", { className: "buttons" }, openButton, cancel));

    box.addEventListener("submit", async (e) => {
      e.preventDefault();
      openButton.disabled = true;
      const r = await ask({ type: "unlock", ...collect() });
      openButton.disabled = false;
      if (r.ok) { result = true; return dialog.close(); }
      error.textContent = r.retryAt ? t("lock.retry", { time: i18n.time(r.retryAt) }) : t(wrong);
      dialog.dispatchEvent(new Event("wrong"));
      (box.querySelector("input, textarea"))?.select?.();
    });
    document.body.append(dialog);
    dialog.showModal();
    await new Promise((done) => dialog.addEventListener("close", done, { once: true }));
    dialog.remove();
    return result;
  };
})();

// Send something the lock may refuse. If it does, ask to unlock and try again.
globalThis.WaitSend = async (i18n, msg) => {
  let r = await chrome.runtime.sendMessage(msg).catch(() => ({ ok: false }));
  if (r?.locked && (await globalThis.WaitUnlock(i18n, r.locked))) r = await chrome.runtime.sendMessage(msg).catch(() => ({ ok: false }));
  return r || { ok: false };
};
