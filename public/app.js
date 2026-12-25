(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const input = $("targetUrl"), form = $("launchForm"), launchButton = $("launchButton");
  const favoritesEl = $("favorites"), historyEl = $("history");
  let favorites = [], history = [];
  const MAX_FAVORITES = 12;
  let toastTimer;
  function toast(message) {
    const el = $("toast"); el.textContent = message; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }
  async function api(path, options = {}) {
    const response = await fetch(path, { credentials: "same-origin", ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) { location.replace("/login.html"); throw new Error("ログインが必要です。"); }
    if (!response.ok) throw new Error(data.error || "処理に失敗しました。");
    return data;
  }
  function normalizeUrl(raw) {
    let value = raw.trim();
    if (!value) throw new Error("URLを入力してください。");
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = "https://" + value;
    let url;
    try { url = new URL(value); } catch { throw new Error("URLの形式が正しくありません。"); }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname) throw new Error("HTTPまたはHTTPSのURLを入力してください。");
    return url.href;
  }
  function labelFor(raw) {
    try { const u = new URL(raw); return u.hostname.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname); }
    catch { return raw; }
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function render() {
    $("favoriteCount").textContent = `${favorites.length} / ${MAX_FAVORITES}`;
    favoritesEl.classList.toggle("empty-state", favorites.length === 0);
    favoritesEl.innerHTML = favorites.length ? favorites.map(item => `
      <div class="item"><div class="item-main" data-open="${item.id}" title="${escapeHtml(item.url)}"><div class="item-title">${escapeHtml(labelFor(item.url))}</div><div class="item-url">${escapeHtml(item.url)}</div></div>
      <button class="item-action" data-fill="${item.id}" title="Put in input">↙</button><button class="item-action" data-remove="${item.id}" title="Remove favorite">×</button></div>`).join("") : "お気に入りはまだありません。";
    historyEl.classList.toggle("empty-state", history.length === 0);
    historyEl.innerHTML = history.length ? history.map(item => `
      <div class="item"><div class="item-main" data-history="${item.id}" title="${escapeHtml(item.url)}"><div class="item-title">${escapeHtml(labelFor(item.url))}</div><div class="item-url">${escapeHtml(item.url)}</div></div>
      <button class="item-action" data-fav-history="${item.id}" title="Add to favorites">☆</button></div>`).join("") : "履歴はまだありません。";
  }
  async function loadData() {
    const [f, h] = await Promise.all([api("/api/favorites"), api("/api/history")]);
    favorites = f.items; history = h.items; render();
  }
  async function saveHistory(url) {
    await api("/api/history", { method: "POST", body: JSON.stringify({ url }) });
    await loadData();
  }
  async function launch(url) {
    if (!("PaymentRequest" in window)) { toast("このブラウザではPayment Request APIを利用できません。"); return; }
    if (!window.isSecureContext) { toast("HTTPSの安全な接続が必要です。"); return; }
    const supportedMethods = `${location.origin}/payment-manifest.json`;
    const details = { total: { label: "Neon demo (no charge)", amount: { currency: "USD", value: "0.00" } } };
    try {
      launchButton.disabled = true; launchButton.querySelector("span:first-child").textContent = "Opening handler…";
      const request = new PaymentRequest([{ supportedMethods, data: { url } }], details);

      // Call show() before any network await so the browser's transient user
      // activation from the submit/click event is still available.
      const paymentPromise = request.show();
      saveHistory(url).catch(error => console.warn("Neon history save failed:", error));

      const response = await paymentPromise;
      await response.complete("success");
      toast("URLの引き渡しを開始しました。");
    } catch (error) {
      const name = error?.name || "Error";
      if (name === "AbortError") toast("リクエストが閉じられました。");
      else if (name === "NotSupportedError") toast("このブラウザは支払い方法を受け付けませんでした。");
      else toast(`ハンドラーを開けませんでした（${name}）。`);
      console.warn("Neon launch failed:", error);
    } finally {
      launchButton.disabled = false; launchButton.querySelector("span:first-child").textContent = "Open destination";
    }
  }
  form.addEventListener("submit", async event => {
    event.preventDefault(); $("urlError").textContent = "";
    try { const url = normalizeUrl(input.value); input.value = url; $("clearButton").hidden = false; await launch(url); }
    catch (error) { $("urlError").textContent = error.message; }
  });
  input.addEventListener("input", () => { $("clearButton").hidden = !input.value; $("urlError").textContent = ""; });
  $("clearButton").addEventListener("click", () => { input.value = ""; $("clearButton").hidden = true; input.focus(); });
  favoritesEl.addEventListener("click", async event => {
    const target = event.target.closest("button,[data-open]"); if (!target) return;
    try {
      if (target.dataset.open) { const item = favorites.find(x => String(x.id) === target.dataset.open); if (item) await launch(item.url); }
      if (target.dataset.fill) { const item = favorites.find(x => String(x.id) === target.dataset.fill); if (item) { input.value = item.url; $("clearButton").hidden = false; } }
      if (target.dataset.remove) { await api(`/api/favorites/${target.dataset.remove}`, { method: "DELETE" }); await loadData(); }
    } catch (error) { toast(error.message); }
  });
  historyEl.addEventListener("click", async event => {
    const target = event.target.closest("button,[data-history]"); if (!target) return;
    try {
      if (target.dataset.history) { const item = history.find(x => String(x.id) === target.dataset.history); if (item) { input.value = item.url; await launch(item.url); } }
      if (target.dataset.favHistory) {
        const item = history.find(x => String(x.id) === target.dataset.favHistory); if (!item) return;
        if (favorites.length >= MAX_FAVORITES) return toast("お気に入りは12件までです。");
        await api("/api/favorites", { method: "POST", body: JSON.stringify({ url: item.url }) }); await loadData(); toast("お気に入りに追加しました。");
      }
    } catch (error) { toast(error.message); }
  });
  $("clearHistory").addEventListener("click", async () => {
    try { await api("/api/history", { method: "DELETE" }); await loadData(); }
    catch (error) { toast(error.message); }
  });
  $("aboutButton").addEventListener("click", () => $("aboutDialog").showModal());
  $("closeAbout").addEventListener("click", () => $("aboutDialog").close());
  $("logoutButton").addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST", body: "{}" }).catch(() => {});
    location.replace("/login.html");
  });
  (async () => {
    try {
      const me = await api("/api/auth/me");
      if (me.user.role === "admin") {
        $("userName").textContent = me.user.username;
        $("apiStatus").textContent = "API connected";
        const adminLink = document.createElement("a"); adminLink.href = "/admin"; adminLink.className = "text-button"; adminLink.textContent = "管理画面"; $("userName").after(adminLink);
      } else {
        $("userName").textContent = me.user.username; $("apiStatus").textContent = "API connected";
      }
      $("apiStatus").closest(".status-pill").classList.add("ready");
      await loadData();
    } catch (error) { if (error.message) toast(error.message); }
  })();
})();
