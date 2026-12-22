/**
 * sw.js — Service worker del gioco installato sul telefono.
 *
 * La cache porta la versione della build (la stessa di `config.js`): ogni
 * pubblicazione cambia `VERSION` (vedi `tools/bump-version.js`), quindi il
 * browser installa un service worker nuovo, riempie la cache nuova e cancella la
 * vecchia. Così il gioco installato non resta sulla copia vecchia.
 *
 * Tutto va prima in rete e la cache serve solo all'offline: una pagina nuova non
 * arriva mai con moduli vecchi. `main.js` ricarica una volta, solo dal menu,
 * quando il service worker nuovo prende il controllo.
 */
const VERSION = 'v63';
const CACHE = `bridge-rush-${VERSION}`;

// La shell: quello che serve per aprire il gioco senza rete.
const SHELL = [
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './vendor/three.module.js',
  './src/main.js',
  './src/errors.js',
  './src/game.js',
  './src/config.js',
  './src/biomes.js',
  './src/balance.js',
  './src/level.js',
  './src/world.js',
  './src/crowd.js',
  './src/projectiles.js',
  './src/enemies.js',
  './src/boss.js',
  './src/panels.js',
  './src/barrels.js',
  './src/collapse.js',
  './src/effects.js',
  './src/relics.js',
  './src/shrine.js',
  './src/audio.js',
  './src/storage.js',
  './src/ui.js',
  './src/input.js',
  './src/utils.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // Anche qui la rete conta: `addAll` userebbe la copia HTTP (max-age=600
      // di GitHub Pages) e l'offline resterebbe sulla build vecchia. Ogni file
      // passa da una Request con `no-cache`, quindi si ricontrolla l'ETag.
      .then((cache) =>
        Promise.all(SHELL.map((path) => cache.add(new Request(path, { cache: 'no-cache' }))))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

/**
 * Rete prima; se manca, la copia in cache (per le pagine: `index.html`).
 *
 * `cache: 'no-cache'` obbliga il browser a ricontrollare il file sul server
 * (ETag) invece di riusare la copia HTTP: GitHub Pages manda `max-age=600`,
 * quindi senza questo una scheda già aperta restava sulla build vecchia fino
 * a dieci minuti. Il server risponde "non cambiato" se il file è uguale, e la
 * risposta nuova finisce comunque in cache per l'offline.
 */
async function fromNetwork(request) {
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    return request.mode === 'navigate' ? caches.match('./index.html') : Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fromNetwork(request));
});
