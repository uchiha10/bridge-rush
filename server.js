/**
 * server.js — Server statico minimo per aprire il prototipo in locale.
 * Avvio:  bun server.js   →   http://127.0.0.1:5189
 *
 * Serve la cartella docs/, la stessa che GitHub Pages pubblica.
 * Non serve per il gioco: qualsiasi server statico va bene (ES modules
 * non funzionano con file://, quindi serve HTTP).
 */
const ROOT = `${import.meta.dir}/docs`;
// Nota: alcune shell esportano PORT=0, quindi usiamo una variabile dedicata.
const PORT = Number(process.env.BRIDGE_PORT || 5189);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

Bun.serve({
  hostname: '127.0.0.1',
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);
    let path = decodeURIComponent(url.pathname);
    if (path === '/') path = '/index.html';

    // Blocca tentativi di uscire dalla cartella del progetto.
    if (path.includes('..')) {
      return new Response('Forbidden', { status: 403 });
    }

    const file = Bun.file(`${ROOT}${path}`);
    if (!(await file.exists())) {
      return new Response('Not found', { status: 404 });
    }

    const extension = path.slice(path.lastIndexOf('.'));
    return new Response(file, {
      headers: {
        'Content-Type': MIME[extension] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      },
    });
  },
});

console.log(`Bridge Rush: http://127.0.0.1:${PORT}`);
