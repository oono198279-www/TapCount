const CACHE_NAME = "tapcount-shell-v5";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles-integrated.css",
  "./src/integrated.js",
  "./src/detector.js",
  "./src/storage.js",
  "./src/speech.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("tapcount-shell-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  const scope = self.registration.scope;
  if (!url.href.startsWith(scope)) return;
  // Serve one complete version of the shell until the next worker activates.
  const relative = url.href.slice(scope.length).split("?")[0];
  const key = event.request.mode === "navigate" && (relative === "" || relative === "index.html")
    ? "./index.html" : "./" + relative;
  if (!APP_SHELL.includes(key)) return;
  event.respondWith(caches.open(CACHE_NAME).then(cache => cache.match(key).then(cached => cached || fetch(event.request))));
});
