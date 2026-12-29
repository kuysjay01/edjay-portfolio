---
layout: null
---
const CACHE_PREFIX = "family-app-shell-";
const CACHE_NAME = `${CACHE_PREFIX}{{ site.github.build_revision }}`;
const APP_SHELL_FILES = [
  "auth/login.html",
  "auth/family-home.html",
  "auth/member.html",
  "auth/members.html",
  "auth/profile.html",
  "auth/member-account-setup.html",
  "auth/super-admin.html",
  "manifest.webmanifest",
  "assets/pwa.js",
  "assets/supabase-config.js",
  "assets/password-visibility.css",
  "assets/password-visibility.js",
  "assets/family-session.js",
  "assets/family-social.js",
  "assets/site.js",
  "assets/pwa-icon-192.png",
  "assets/pwa-maskable-512.png",
  "assets/fanyawan-davi-fam-logo.png"
];
const APP_SHELL_PATHS = new Set(
  APP_SHELL_FILES.map((file) => new URL(file, self.registration.scope).pathname)
);
const SUPER_ADMIN_PATH = new URL("auth/super-admin.html", self.registration.scope).pathname;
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
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const urls = APP_SHELL_FILES.map((file) => new URL(file, self.registration.scope).href);
    await cache.addAll(urls);
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const isSuperAdminOpen = windows.some((client) => new URL(client.url).pathname === SUPER_ADMIN_PATH);
    if (isSuperAdminOpen) await self.skipWaiting();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let targetUrl = new URL(event.notification.data?.url || "auth/family-home.html", self.registration.scope);
  if (targetUrl.origin !== self.location.origin) {
    targetUrl = new URL("auth/family-home.html", self.registration.scope);
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const windowClient of windows) {
      if (new URL(windowClient.url).origin !== targetUrl.origin) continue;
      await windowClient.navigate(targetUrl.href);
      return windowClient.focus();
    }
    return self.clients.openWindow(targetUrl.href);
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (APP_SHELL_PATHS.has(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      let isSuperAdminRequest = url.pathname === SUPER_ADMIN_PATH;

      if (!isSuperAdminRequest && event.clientId) {
        const client = await self.clients.get(event.clientId);
        if (client) {
          isSuperAdminRequest = new URL(client.url).pathname === SUPER_ADMIN_PATH;
        }
      }

      if (isSuperAdminRequest) {
        try {
          const response = await fetch(request, { cache: "no-store" });
          if (response.ok) await cache.put(request, response.clone());
          return response;
        } catch (error) {
          const cached = await cache.match(request, { ignoreSearch: true });
          if (cached) return cached;
          throw error;
        }
      }

      const cached = await cache.match(request, { ignoreSearch: true });
      return cached || fetch(request);
    })());
    return;
  }

  if (request.mode !== "navigate") return;

  event.respondWith(fetch(request).catch(() => new Response(offlinePage, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8" }
  })));
});
