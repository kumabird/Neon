(() => {
  const $ = id => document.getElementById(id);
  async function api(path, options = {}) {
    const response = await fetch(path, { credentials: "same-origin", ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 || response.status === 404) location.replace("/login.html");
      throw new Error(data.error || "処理に失敗しました。");
    }
    return data;
  }
  function toast(message) {
    const el = $("toast"); el.textContent = message; el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 2600);
  }
  async function loadUsers() {
    const data = await api("/api/admin/users");
    $("usersList").innerHTML = data.users.map(user => `
      <div class="user-row">
        <div class="user-main"><div class="item-title">${escapeHtml(user.username)}</div><div class="item-url">${user.role === "admin" ? "管理者" : "一般利用者"} · ${user.status === "active" ? "利用中" : "停止中"}</div></div>
        <div class="user-actions">
          <button class="item-action" data-toggle="${user.id}" data-status="${user.status === "active" ? "disabled" : "active"}">${user.status === "active" ? "停止" : "再開"}</button>
          <button class="item-action danger" data-delete="${user.id}">削除</button>
        </div>
      </div>`).join("") || "アカウントはありません。";
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  $("createUserForm").addEventListener("submit", async event => {
    event.preventDefault(); $("createError").textContent = "";
    try {
      await api("/api/admin/users", { method: "POST", body: JSON.stringify({
        username: $("newUsername").value, password: $("newPassword").value, role: $("newRole").value
      })});
      event.target.reset(); toast("アカウントを作成しました。"); await loadUsers();
    } catch (error) { $("createError").textContent = error.message; }
  });
  $("usersList").addEventListener("click", async event => {
    const toggle = event.target.closest("[data-toggle]");
    const del = event.target.closest("[data-delete]");
    try {
      if (toggle) {
        await api(`/api/admin/users/${toggle.dataset.toggle}`, { method: "PATCH", body: JSON.stringify({ status: toggle.dataset.status }) });
        toast("利用状態を更新しました。"); await loadUsers();
      } else if (del) {
        if (!confirm("このアカウントを削除しますか？お気に入りと履歴も削除されます。")) return;
        await api(`/api/admin/users/${del.dataset.delete}`, { method: "DELETE" });
        toast("アカウントを削除しました。"); await loadUsers();
      }
    } catch (error) { toast(error.message); }
  });
  $("refreshUsers").addEventListener("click", () => loadUsers().catch(e => toast(e.message)));
  $("logoutButton").addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST", body: "{}" }).catch(() => {});
    location.replace("/login.html");
  });
  loadUsers().catch(error => toast(error.message));
})();
