const key = "growdoro-shell-v1";
const shell = ["./", "./index.html", "./style.css", "./app.js", "./renderer.js", "./blocks.js", "./icon.svg", "./manifest.webmanifest"];
self.addEventListener("install", event => event.waitUntil(caches.open(key).then(cache => cache.addAll(shell))));
self.addEventListener("activate", event => event.waitUntil(caches.keys().then(keys => Promise.all(
  keys.filter(name => name.startsWith("growdoro-shell-") && name !== key).map(name => caches.delete(name))
))));
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  const relative = url.href.slice(self.registration.scope.length);
  if (!shell.includes("./" + relative) && !relative.startsWith("sprites/")) return;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok) caches.open(key).then(cache => cache.put(event.request, response.clone()));
    return response;
  }).catch(async () => (await caches.match(event.request)) || new Response("Offline",{status:503})));
});
