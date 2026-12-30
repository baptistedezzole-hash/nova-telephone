// Nova sur le téléphone, version « adresse fixe » (GitHub Pages) : service worker de la coquille.
// 2026-11-12 : la page vit à une adresse qui ne change jamais ; elle seule est gardée en cache.
//  - réseau d'abord (3 s), sinon le cache, sinon une copie de secours : l'appli s'ouvre toujours, même hors ligne ;
//  - ne touche JAMAIS une autre adresse (le PC, la boîte aux lettres, les images) : appli.js s'en occupe.
// Publié par outils/telephone_pages.py sous le nom « sw.js » (portée = le dossier de l'appli).
const VERSION = "nova-pages-1";
const REVISION = "2026-12-30-marvel";   // changer cette ligne = les téléphones reprennent la coquille (le cache garde son nom)
const RACINE = new URL("./", self.location.href).pathname;
const COQUILLE = ["", "index.html", "appli.js", "reveil.html", "video.js", "bureau.js", "montrer.js", "manifest.webmanifest",
  "icone-180.png", "icone-192.png", "icone-512.png", "icone-masquable-192.png", "icone-masquable-512.png",
  "cartable-tel.js", "applis.js", "mode-coach.js", "lecture.html", "lecture-vue.html", "sans-piano.html", "partition.html", "doigtes-partition.json", "niveaux-partition.json", "labo.html", "dates.html", "coach-piano.html", "morceaux-en-travail.json", "wifi.html", "nova-wifi.apk", "marvel.html"].map(f => RACINE + f);   // 25/11 (5) : tiroir Applis + Lecture de notes hors ligne
// 15/12 : Wi-Fi du conservatoire : wifi.html (aide) + nova-wifi.apk (41 Ko) gardés pour installer l'appli sans réseau.
// 25/11 : le Cartable (cartable/…) est gardé en entier pour s'ouvrir hors ligne ; sa liste est dans cartable/liste.json.
const CARTABLE = RACINE + "cartable/";

function garder(c, u) {
  return fetch(u, { cache: "no-cache" }).then(r => { if (r.ok) { c.put(u, r.clone()); return c.put("~secours" + u, r); } }).catch(() => null);
}

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => Promise.all(COQUILLE.map(u => garder(c, u)).concat([
      fetch(CARTABLE + "liste.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : [])
        .then(l => Promise.all((Array.isArray(l) ? l : []).map(f => garder(c, CARTABLE + f)))).catch(() => null)])))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(cles => Promise.all(cles.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function avecDelai(p, ms) {
  return new Promise((ok, ko) => {
    const t = setTimeout(() => ko(new Error("délai")), ms);
    p.then(r => { clearTimeout(t); ok(r); }, x => { clearTimeout(t); ko(x); });
  });
}

async function servir(e, cle) {
  const c = await caches.open(VERSION);
  const frais = fetch(e.request.mode === "navigate" ? cle : e.request, { cache: "no-cache" }).then(r => {
    if (r.ok && r.type === "basic") { c.put(cle, r.clone()); c.put("~secours" + cle, r.clone()); }
    return r;
  });
  try {
    const r = await avecDelai(frais, 3000);
    if (r.ok) return r;
    throw new Error("http " + r.status);
  } catch (x) {
    e.waitUntil(frais.catch(() => null));
    const v = (await c.match(cle)) || (await c.match("~secours" + cle));
    if (v) return v;
    try { return await frais; } catch (y) {}
    return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<meta http-equiv="refresh" content="10"><body style="margin:0;padding:40px 22px;background:#07041a;color:#f4efff;font:19px/1.45 system-ui,sans-serif">' +
      '<h1 style="font-weight:300;letter-spacing:.2em">NOVA</h1><p>Pas de réseau pour l\'instant, nouvel essai dans 10 secondes.</p></body>',
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
}

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin !== location.origin || !u.pathname.startsWith(RACINE)) return;   // le PC, la boîte, le reste : jamais touchés
  if (u.pathname === RACINE + "sw.js" || u.pathname === RACINE + "version.json") return;
  if (r.mode === "navigate") {
    const p = u.pathname === RACINE || u.pathname === RACINE + "index.html" ? RACINE : u.pathname;
    if (p === RACINE || p === RACINE + "reveil.html" || p === RACINE + "lecture.html" || p === RACINE + "lecture-vue.html" || p === RACINE + "sans-piano.html" || p === RACINE + "partition.html" || p === RACINE + "coach-piano.html" || p === RACINE + "dates.html" || p === RACINE + "labo.html" || p === RACINE + "wifi.html" || p === RACINE + "marvel.html") e.respondWith(servir(e, p));
    else if (p.startsWith(CARTABLE + "interface/")) e.respondWith(servir(e, p.endsWith("/") ? p + "index.html" : p));
    return;
  }
  if (COQUILLE.includes(u.pathname) || /\/demarrage-\d+x\d+\.png$/.test(u.pathname) || u.pathname.startsWith(CARTABLE))
    e.respondWith(servir(e, u.pathname));
});

// 2026-12-05 : notifications (Web Push). Le PC envoie {titre, corps, cible, tag} chiffré ; rien n'est affiché si
// l'appli est déjà sous les yeux (anti-doublon). Toucher la notification ouvre le fil (#notif=fil) ou la page à voir (#notif=vN).
function novaCible(c) { return (typeof c === "string" && /^(avoir:v\d{1,6}|dates(:[a-z0-9]{8}(:(mails|prep|factures))?)?)$/.test(c)) ? c : "fil"; }
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  const titre = String(d.titre || "Nova").slice(0, 120), corps = String(d.corps || "").slice(0, 300);
  const cible = novaCible(d.cible), tag = String(d.tag || "nova").slice(0, 64);
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    if (!cible.startsWith("dates") && cs.some(c => c.visibilityState === "visible" || c.focused)) return null;   // déjà au premier plan : pas de doublon
    return self.registration.showNotification(titre, { body: corps, tag: tag, renotify: true,
      icon: new URL("./icone-192.png", self.location.href).href, badge: new URL("./icone-192.png", self.location.href).href,
      data: { cible: cible } });
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const cible = novaCible(e.notification.data && e.notification.data.cible);
  const hash = "#notif=" + (cible.startsWith("avoir:") ? cible.slice(6) : cible);
  const racine = new URL("./", self.location.href).pathname;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => { try { const p = new URL(x.url).pathname; return p === racine || p === racine + "index.html"; } catch (y) { return false; } });
    if (c) { try { c.postMessage({ nova: "notif", cible: cible }); } catch (x) {} return c.focus ? c.focus().catch(() => null) : null; }
    return self.clients.openWindow(self.registration.scope + hash);
  }));
});
