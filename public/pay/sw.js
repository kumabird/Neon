/* Neon Payment Handler Service Worker.
   This is a demonstration handler, not a real payment processor. */
"use strict";

self.addEventListener("canmakepayment", (event) => {
  event.respondWith(true);
});

self.addEventListener("paymentrequest", (event) => {
  event.respondWith((async () => {
    const data = event.methodData?.[0]?.data || {};
    const rawUrl = typeof data.url === "string" ? data.url : "https://example.com";

    let target;
    try {
      target = new URL(rawUrl);
      if (!["http:", "https:"].includes(target.protocol) || target.username || target.password) {
        throw new Error("Unsupported destination");
      }
    } catch {
      target = new URL("https://example.com");
    }

    // Keep the Payment Handler window alive while the destination is browsed.
    // The unresolved response promise is intentional and mirrors the observed
    // TransGem implementation. Browsers may impose their own timeout/behavior.
    const handlerClient = await event.openWindow("./navigate.html");
    if (!handlerClient) throw new Error("Could not open the handler window.");

    handlerClient.postMessage({ type: "NEON_NAVIGATE", url: target.href });

    return new Promise(() => {});
  })());
});

self.addEventListener("message", (event) => {
  // Reserved for future handler-to-page coordination.
  if (event.data?.type === "NEON_PING") {
    event.source?.postMessage({ type: "NEON_PONG" });
  }
});
