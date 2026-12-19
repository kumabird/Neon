(() => {
  "use strict";
  const status = document.getElementById("status");
  let navigated = false;

  function navigate(raw) {
    if (navigated || typeof raw !== "string") return;
    let url;
    try {
      url = new URL(raw);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
    } catch { return; }

    navigated = true;
    status.textContent = "Destination accepted · Redirecting";
    // Replace the handler page rather than adding a second history entry.
    location.replace(url.href);
  }

  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type === "NEON_NAVIGATE") navigate(event.data.url);
  });
})();
