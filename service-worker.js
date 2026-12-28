const offlineLoginUrl = new URL("auth/login.html", self.registration.scope).href;
const offlinePage = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#7c3aed">
  <title>Internet connection required | Fanyawan &amp; Davi Fam</title>
  <style>
    body { margin: 0; padding: 2rem; background: #f5f3ff; color: #312e81; font: 16px/1.6 Arial, sans-serif; }
    main { max-width: 32rem; margin: 10vh auto; padding: 1.5rem; border: 1px solid #c4b5fd; border-radius: 1rem; background: #fff; }
    a { color: #6d28d9; }
  </style>
</head>
<body>
  <main>
    <h1>You’re offline</h1>
    <p>Connect to the internet to sign in and use family profiles, messages, and other app features.</p>
    <p><a href="${offlineLoginUrl}">Try again</a></p>
  </main>
</body>
</html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(fetch(request).catch(() => new Response(offlinePage, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8" }
  })));
});
