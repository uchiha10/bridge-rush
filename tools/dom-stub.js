/**
 * dom-stub.js — Il minimo di DOM per far girare il generatore di livelli in bun.
 *
 * `tools/relic-curve.js` costruisce i livelli veri (`docs/src/level.js`) per
 * leggere le reliquie offerte dai santuari, così la simulazione usa le stesse
 * offerte della partita. Il 3D non serve, ma le etichette (`utils.js`
 * LabelSprite) disegnano il testo su un canvas: qui il canvas non produce
 * pixel, espone solo le API usate per misurare e disegnare.
 *
 * Va importato PRIMA di livello: quando c'è già un DOM (browser) non fa nulla.
 */

class StubContext {
  constructor(canvas) {
    this.canvas = canvas;
    this.font = '10px sans-serif';
    this.fillStyle = '#000';
    this.strokeStyle = '#000';
    this.lineWidth = 1;
    this.textAlign = 'start';
    this.textBaseline = 'alphabetic';
  }

  /** Larghezza approssimata: finita e proporzionale al testo e al corpo. */
  measureText(text) {
    const match = /(\d+(?:\.\d+)?)px/.exec(String(this.font));
    const size = match ? Number(match[1]) : 12;
    return { width: String(text).length * size * 0.58 };
  }

  // Gradienti degli sprite di barili e folla: nessun pixel, solo le API.
  createRadialGradient() {
    return { addColorStop() {} };
  }

  // Gradiente verticale del cielo del mondo (world.js).
  createLinearGradient() {
    return { addColorStop() {} };
  }

  clearRect() {}
  fillRect() {}
  fillText() {}
  beginPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  arc() {}
  arcTo() {}
  fill() {}
  stroke() {}
  save() {}
  restore() {}
}

class StubCanvas {
  constructor() {
    this.width = 300;
    this.height = 150;
    this.style = {};
  }

  getContext() {
    this.context ??= new StubContext(this);
    return this.context;
  }
}

if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    createElement: (tag) =>
      String(tag).toLowerCase() === 'canvas' ? new StubCanvas() : { style: {} },
  };
}

// `Game` e `storage.js` leggono `window` (localStorage, WebAudio, input). In un
// ambiente senza DOM basta che l'oggetto esista: tutto il resto è opzionale.
if (typeof globalThis.window === 'undefined') {
  globalThis.window = {};
}
