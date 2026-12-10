/**
 * install.test.js — L'installazione sul telefono: manifest, icone e link.
 *
 * Un percorso sbagliato qui non si vede aprendo il gioco in locale, ma sul
 * telefono manca l'icona o non parte l'installazione: meglio che lo dica
 * `bun test`.
 */
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const docs = join(import.meta.dir, '..', 'docs');
const html = readFileSync(join(docs, 'index.html'), 'utf8');
const manifest = JSON.parse(readFileSync(join(docs, 'manifest.webmanifest'), 'utf8'));
const sw = readFileSync(join(docs, 'sw.js'), 'utf8');

/** Percorso relativo del sito (con `./` e senza query) → file dentro `docs/`. */
const fileInDocs = (path) => {
  const relative = path.replace(/^\.\//, '').split(/[?#]/)[0];
  expect(relative.startsWith('..')).toBe(false);
  return join(docs, relative);
};

/** Dimensioni dichiarate nell'intestazione del PNG (larghezza × altezza). */
const pngSize = (file) => {
  const data = readFileSync(file);
  expect(data.subarray(1, 4).toString('latin1')).toBe('PNG');
  return `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`;
};

/** I file che il service worker mette in cache all'installazione (SHELL). */
const shell = [
  ...(sw.match(/const SHELL = \[([\s\S]*?)\];/)?.[1] ?? '').matchAll(/'([^']+)'/g),
].map((match) => match[1]);

const links = [...html.matchAll(/<link\b[^>]*>/g)].map(([tag]) => ({
  rel: tag.match(/\brel="([^"]*)"/)?.[1] ?? '',
  href: tag.match(/\bhref="([^"]*)"/)?.[1] ?? '',
}));

describe('installazione: manifest', () => {
  test('ha i campi che il telefono legge', () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
  });

  test('ogni icona esiste ed è del formato e della taglia dichiarati', () => {
    expect(manifest.icons.length).toBeGreaterThan(0);

    for (const icon of manifest.icons) {
      const file = fileInDocs(icon.src);
      expect(existsSync(file)).toBe(true);
      expect(icon.type).toBe('image/png');
      expect(pngSize(file)).toBe(icon.sizes);
    }
  });

  test('offre le taglie che il telefono chiede, mascherabile compresa', () => {
    const sizes = manifest.icons.map((icon) => icon.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
  });
});

describe('installazione: shell del service worker', () => {
  test('la lista si legge e non è vuota', () => {
    expect(shell.length).toBeGreaterThan(10);
    expect(shell).toContain('./index.html');
  });

  test('ogni file elencato in SHELL esiste, o l’offline si rompe', () => {
    for (const path of shell) expect(existsSync(fileInDocs(path))).toBe(true);
  });
});

describe('installazione: link in index.html', () => {
  test('collega il manifest che esiste', () => {
    const link = links.find((item) => item.rel === 'manifest');
    expect(link?.href).toBe('./manifest.webmanifest');
    expect(existsSync(fileInDocs(link.href))).toBe(true);
  });

  test("collega l'icona di iOS e quella del browser, e i file ci sono", () => {
    for (const rel of ['apple-touch-icon', 'icon']) {
      const link = links.find((item) => item.rel === rel);
      expect(link).toBeDefined();
      expect(existsSync(fileInDocs(link.href))).toBe(true);
    }
  });

  test('ogni file citato dalla pagina esiste', () => {
    // Stili, script, manifest e icone: tutti i percorsi relativi del documento.
    const assets = [...html.matchAll(/(?:href|src)="\.\/([^"]+)"/g)].map((match) => match[1]);
    expect(assets.length).toBeGreaterThan(0);

    for (const asset of assets) expect(existsSync(join(docs, asset))).toBe(true);
  });
});
