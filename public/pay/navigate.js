(() => {
  "use strict";
  const status = document.getElementById("status");
  let navigated = false;
  let readyTimer = null;

  function postToWorker(message) {
    const controller = navigator.serviceWorker.controller;
    if (controller) {
      controller.postMessage(message);
      return;
    }
    navigator.serviceWorker.ready.then(registration => {
      registration.active?.postMessage(message);
    }).catch(() => {});
  }

  function navigate(raw, requestId) {
    if (navigated || typeof raw !== "string" || typeof requestId !== "string") return;
    let url;
    try {
      url = new URL(raw);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
        throw new Error("Unsupported destination");
      }
    } catch {
      status.textContent = "Invalid destination URL";
      postToWorker({ type: "NEON_NAVIGATION_FAILED", requestId });
      return;
    }

    navigated = true;
    if (readyTimer !== null) clearInterval(readyTimer);
    status.textContent = "Destination accepted · Redirecting";

    // Start navigation before acknowledging the handoff to the Payment Handler.
    location.replace(url.href);
    postToWorker({ type: "NEON_NAVIGATION_STARTED", requestId });
  }

  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type === "NEON_NAVIGATE") {
      navigate(event.data.url, event.data.requestId);
    }
  });

  // Retry until the Service Worker has registered this page as ready. This
  // avoids losing the first postMessage while the handler page is initializing.
  const requestId = new URLSearchParams(location.search).get("requestId");
  // The request ID is supplied in the URL by the Service Worker in newer builds.
  // For compatibility, the worker can also send it in the first READY message.
  if (requestId) {
    const ready = () => postToWorker({ type: "NEON_HANDLER_READY", requestId });
    ready();
    readyTimer = setInterval(ready, 400);
  } else {
    status.textContent = "Waiting for handler handshake…";
  }
})();
