(() => {
  const form = document.getElementById("loginForm");
  const errorEl = document.getElementById("loginError");
  const button = document.getElementById("loginButton");
  async function request(path, options = {}) {
    const response = await fetch(path, { credentials: "same-origin", ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "処理に失敗しました。");
    return data;
  }
  fetch("/api/auth/me").then(r => r.ok ? r.json() : null).then(data => {
    if (data?.user) location.replace(data.user.role === "admin" ? "/admin" : "/");
  }).catch(() => {});
  form.addEventListener("submit", async event => {
    event.preventDefault(); errorEl.textContent = ""; button.disabled = true;
    try {
      const username = document.getElementById("username").value;
      const password = document.getElementById("password").value;
      const data = await request("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
      location.replace(data.user.role === "admin" ? "/admin" : "/");
    } catch (error) { errorEl.textContent = error.message; button.disabled = false; }
  });
})();
