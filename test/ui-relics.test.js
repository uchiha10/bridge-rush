/**
 * ui-relics.test.js — Le pill delle reliquie nell'HUD.
 *
 * Sul telefono il tooltip del mouse non si apre, quindi il tocco sulla pill
 * deve mostrare l'effetto della reliquia giusta, e la riga sotto le pill deve
 * scrivere i moltiplicatori della run (danno e cadenza).
 *
 * La pagina vera è la fonte: si legge `docs/index.html`, e il DOM finto qui
 * sotto costruisce solo gli id che la pagina ha davvero. Un id rinominato non
 * viene inventato, quindi il test fallisce invece di coprire il vuoto.
 *
 * `tools/dom-stub.js` non serve: quello dà un `document` senza pagina (solo
 * `createElement`, per il generatore di livelli). Qui la pagina è il punto.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELICS } from '../docs/src/relics.js';

const html = readFileSync(join(import.meta.dir, '..', 'docs', 'index.html'), 'utf8');

/**
 * Gli elementi della pagina che hanno un id, in ordine di documento.
 * Serve sia ai controlli sull'HTML sia al DOM finto.
 */
const pageIds = new Map();
for (const [, tag, attributes] of html.matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)) {
  const id = attributes.match(/\bid="([^"]+)"/)?.[1];
  if (!id) continue;
  pageIds.set(id, { tagName: tag, hidden: /\shidden(?:[\s=]|$)/.test(attributes) });
}

/**
 * Un elemento finto: solo quello che il tocco sulle pill usa (figli, testo,
 * attributi e gestori del click).
 */
class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.textContent = '';
    this.hidden = false;
    this.attributes = new Map();
    this.listeners = [];
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.children = [...nodes];
  }

  addEventListener(type, handler) {
    if (type === 'click') this.listeners.push(handler);
  }

  /** Un tocco vero e proprio: chiama i gestori come farebbe il browser. */
  click() {
    for (const handler of this.listeners) handler({ preventDefault() {} });
  }
}

/**
 * Documento minimo, fatto solo degli id della pagina vera. Un id assente non
 * diventa un elemento finto: è un errore, come il `null` che l'HUD troverebbe
 * nel browser.
 */
function createDocument() {
  const elements = new Map();

  return {
    getElementById(id) {
      const page = pageIds.get(id);
      if (!page) throw new Error(`index.html non ha un elemento con id "${id}"`);

      if (!elements.has(id)) {
        const element = new FakeElement(page.tagName);
        element.hidden = page.hidden;
        elements.set(id, element);
      }
      return elements.get(id);
    },
    querySelectorAll: () => [],
    createElement: (tag) => new FakeElement(tag),
  };
}

const previousDocument = globalThis.document;

/** UI nuova: ogni test parte da una pagina fresca (elementi tutti nuovi). */
const newUI = () => {
  globalThis.document = createDocument();
  return new UI({});
};

const { UI } = await import('../docs/src/ui.js');

afterAll(() => {
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
});

const heavy = RELICS[0];
const trigger = RELICS[1];

describe('pagina delle reliquie nell’HUD', () => {
  test('ha i tre id che l’HUD cerca', () => {
    for (const id of ['relics', 'build-line', 'relic-tip']) {
      expect(pageIds.has(id)).toBe(true);
    }
  });

  test('il contenitore delle reliquie è un div vuoto, e le due righe nascono nascoste', () => {
    expect(pageIds.get('relics').tagName.toLowerCase()).toBe('div');

    // Vuoto nella pagina: le pill le scrive l'HUD. Gli spazi non contano.
    const content = /<div\b[^>]*\bid="relics"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1];
    expect(content?.trim()).toBe('');

    expect(pageIds.get('build-line').hidden).toBe(true);
    expect(pageIds.get('relic-tip').hidden).toBe(true);
  });

  test('le due righe stanno sotto le pill, in quest’ordine', () => {
    const order = [...pageIds.keys()];
    const positions = ['relics', 'build-line', 'relic-tip'].map((id) => order.indexOf(id));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe('pill delle reliquie', () => {
  test('ogni pill è un pulsante con il conteggio e l’effetto nel nome accessibile', () => {
    const ui = newUI();
    ui.setRelics([heavy, heavy, trigger]);

    const chips = ui.relicsElement.children;
    expect(chips.length).toBe(2);

    const [first, second] = chips;
    expect(first.tagName).toBe('BUTTON');
    expect(first.type).toBe('button');
    expect(first.textContent).toBe(`${heavy.chip} ×2`);
    expect(second.textContent).toBe(trigger.chip);

    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(first.getAttribute('aria-controls')).toBe('relic-tip');
    expect(first.getAttribute('aria-label')).toBe(`${heavy.name}: ${heavy.effect}`);
  });

  test('il tocco apre l’effetto giusto e un secondo tocco lo chiude', () => {
    const ui = newUI();
    ui.setRelics([heavy, heavy, trigger]);
    const [heavyChip, triggerChip] = ui.relicsElement.children;

    heavyChip.click();
    expect(ui.relicTip.hidden).toBe(false);
    expect(ui.relicTip.textContent).toBe(`${heavy.name} — ${heavy.effect} · 2 copie`);
    expect(heavyChip.getAttribute('aria-expanded')).toBe('true');

    // Un'altra pill sostituisce l'effetto, e la prima torna chiusa.
    triggerChip.click();
    expect(ui.relicTip.textContent).toBe(`${trigger.name} — ${trigger.effect}`);
    expect(heavyChip.getAttribute('aria-expanded')).toBe('false');
    expect(triggerChip.getAttribute('aria-expanded')).toBe('true');

    // Secondo tocco sulla stessa pill: l'effetto si chiude.
    triggerChip.click();
    expect(ui.relicTip.hidden).toBe(true);
    expect(triggerChip.getAttribute('aria-expanded')).toBe('false');
  });

  test('la riga della build mostra i moltiplicatori della run', () => {
    const ui = newUI();

    // Senza reliquie la riga non si vede, con una reliquia sì.
    ui.setRelics([]);
    expect(ui.buildLine.hidden).toBe(true);

    ui.setRelics([heavy]);
    expect(ui.buildLine.hidden).toBe(false);

    ui.setBuild({ damageMul: 2.4, fireRateMul: 1.25 });
    expect(ui.buildLine.textContent).toBe('Danno ×2,4 · Cadenza ×1,25');

    ui.setBuild({ damageMul: 1, fireRateMul: 1 });
    expect(ui.buildLine.textContent).toBe('Danno ×1 · Cadenza ×1');
  });
});
