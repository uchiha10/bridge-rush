/**
 * page-dom.js — Gli id veri di `docs/index.html`, per i test dell'HUD.
 *
 * La pagina è la fonte: il DOM finto costruisce solo gli id che la pagina ha
 * davvero. Un id rinominato non viene inventato, quindi il test fallisce invece
 * di coprire il vuoto (l'HUD troverebbe `null` nel browser).
 *
 * La pagina vera è il punto. `tools/dom-stub.js` resta come DOM di riserva
 * dopo i test: i file dei Game e dei livelli usano `document.createElement` e
 * non devono restare senza `document` quando questa pagina finta viene tolta.
 */
import '../tools/dom-stub.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UI } from '../docs/src/ui.js';

export const html = readFileSync(join(import.meta.dir, '..', 'docs', 'index.html'), 'utf8');

/**
 * Gli elementi della pagina che hanno un id, in ordine di documento.
 * Serve sia ai controlli sull'HTML sia al DOM finto.
 */
export const pageIds = new Map();
for (const [, tag, attributes] of html.matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)) {
  const id = attributes.match(/\bid="([^"]+)"/)?.[1];
  if (!id) continue;
  pageIds.set(id, { tagName: tag, hidden: /\shidden(?:[\s=]|$)/.test(attributes) });
}

/**
 * Un elemento finto: solo quello che l'HUD usa (figli, testo, attributi e
 * gestori del click).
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
export function newUI(options = {}) {
  globalThis.document = createDocument();
  return new UI(options);
}

/** Rimette a posto il `document` di prima della pagina finta. */
export function restoreDocument() {
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
}
