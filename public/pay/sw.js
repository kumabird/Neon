/* Neon Payment Handler Service Worker.
   Demonstration only: this is not a real payment processor. */
"use strict";

const pendingRequests = new Map();
const HANDLER_TIMEOUT_MS = 20000;

self.addEventListener("canmakepayment", (event) => {
  event.respondWith(true);
});

self.addEventListener("paymentrequest", (event) => {
  event.respondWith(handlePaymentRequest(event));
});

async function handlePaymentRequest(event) {
  const methodData = event.methodData?.[0] || {};
  const rawUrl = typeof methodData.data?.url === "string"
    ? methodData.data.url
    : "https://example.com";

  let target;
  try {
    target = new URL(rawUrl);
    if (!["http:", "https:"].includes(target.protocol) || target.username || target.password) {
      throw new Error("Unsupported destination");
    }
  } catch {
    throw new Error("Invalid destination URL");
  }

  const methodName = typeof methodData.supportedMethods === "string"
    ? methodData.supportedMethods
    : self.location.origin;
  const requestId = crypto.randomUUID();
  const handlerUrl = new URL("./navigate.html", self.registration.scope);
  handlerUrl.searchParams.set("requestId", requestId);
  const handlerClient = await event.openWindow(handlerUrl.href);
  if (!handlerClient) throw new Error("Could not open the handler window.");

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error("The handler window did not complete the navigation handoff."));
    }, HANDLER_TIMEOUT_MS);

    pendingRequests.set(requestId, {
      clientId: handlerClient.id,
      targetUrl: target.href,
      methodName,
      resolve,
      reject,
      timeout,
      sent: false
    });
  });
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  const request = pendingRequests.get(data.requestId);
  if (!request || event.source?.id !== request.clientId) return;

  if (data.type === "NEON_HANDLER_READY" && !request.sent) {
    request.sent = true;
    event.source.postMessage({
      type: "NEON_NAVIGATE",
      requestId: data.requestId,
      url: request.targetUrl
    });
    return;
  }

  if (data.type === "NEON_NAVIGATION_STARTED") {
    clearTimeout(request.timeout);
    pendingRequests.delete(data.requestId);
    // Payment Handler requires a PaymentResponse. This zero-value response
    // only acknowledges that the URL handoff started; no payment is processed.
    request.resolve({
      methodName: request.methodName,
      details: { navigationStarted: true }
    });
    return;
  }

  if (data.type === "NEON_NAVIGATION_FAILED") {
    clearTimeout(request.timeout);
    pendingRequests.delete(data.requestId);
    request.reject(new Error("The destination could not be opened."));
  }
});
