/**
 * panels.js — Coppie di pannelli matematici affiancati.
 *
 * Ogni coppia è una SCELTA fra due guadagni diversi, non fra un premio e una
 * punizione: una percentuale (blu) e una quantità fissa (verde). La percentuale
 * cresce con la folla, la quantità fissa no (cresce con il livello): con pochi
 * soldati conviene la seconda, con una folla grande la prima. Il lato non è
 * fisso, quindi vanno letti i cartelli.
 *
 * La prima coppia del livello 1 resta "premio contro punizione" (+10 / −5): il
 * pannello rosso si impara una volta sola e poi non compare più, invece di
 * essere un lato che nessuno sceglie mai. Il primo pannello dei livelli 2+ ha
 * una coppia sua: il fisso vale una quota della folla tipica di quel punto e la
 * percentuale è solo +25% o +40% (mai ×2), così i due lati restano vicini
 * invece di essere decisi in partenza (vedi CONFIG.panels.firstPanel).
 *
 * Quando la folla attraversa la coppia, si applica UNA sola operazione (quella
 * del lato in cui si trova il centro folla) e la coppia si spegne, così non si
 * può attivare due volte.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { LabelSprite } from './utils.js';

/** Un'operazione è positiva se aumenta (o moltiplica) la folla. */
export function isPositive(op) {
  return op.kind === 'add' || op.kind === 'addPercent' || op.kind === 'mul';
}

/**
 * "Tono" del pannello: decide colore e sfondo dell'etichetta. Non è più
 * buono/cattivo, perché in una coppia i due lati sono entrambi guadagni: il
 * colore dice DI CHE TIPO è il guadagno (percentuale, quantità fissa) oppure
 * che è una perdita (solo la coppia tutorial).
 */
export function panelTone(op) {
  if (!isPositive(op)) return 'loss';
  return op.kind === 'add' ? 'flat' : 'percent';
}

const TONES = {
  percent: { fill: '#3b82f6', edge: '#bfdbfe', label: 'rgba(37, 99, 235, 0.94)' },
  flat: { fill: '#22c55e', edge: '#bbf7d0', label: 'rgba(22, 163, 74, 0.94)' },
  loss: { fill: '#ef4444', edge: '#fecaca', label: 'rgba(220, 38, 38, 0.94)' },
};

/**
 * Soldati della quantità fissa di un pannello, al livello dato. Cresce con il
 * livello: se restasse costante, appena la folla supera qualche decina la
 * percentuale sarebbe sempre la scelta giusta e il dilemma sparirebbe.
 */
export function flatPanelValue(level) {
  const { base, perLevel } = CONFIG.panels.flat;
  return Math.round(base + perLevel * Math.max(0, level - 1));
}

/**
 * Folla tipica con cui si arriva al primo pannello di un livello (z =
 * `panels.firstZ`: prima non c'è nessun ostacolo). È un modello dichiarato in
 * `CONFIG.panels.firstPanel.crowd`, non una misura: serve a dare una taglia al
 * fisso del primo pannello, che altrimenti resterebbe tarato su una folla
 * cresciuta di dieci volte nel frattempo.
 */
export function typicalCrowdAtFirstPanel(level) {
  const { start, growth, max } = CONFIG.panels.firstPanel.crowd;
  return Math.min(max, start * Math.pow(growth, Math.max(0, level - 2)));
}

/**
 * Quantità fissa del PRIMO pannello dei livelli 2+: una quota
 * (`flatCrowdShare`) della folla tipica a quel punto del ponte.
 *
 * Con il fisso dei pannelli normali (8 + 4 a livello) il lato fisso era
 * sempre perdente o sempre vincente a seconda del livello, quindi non era una
 * scelta. Con la quota in mezzo alle due percentuali i due lati restano entro
 * un margine ragionevole e vince chi conviene sul numero che si ha addosso.
 */
export function firstPanelFlat(level) {
  const { flatCrowdShare } = CONFIG.panels.firstPanel;
  return Math.max(1, Math.round(typicalCrowdAtFirstPanel(level) * flatCrowdShare));
}

/**
 * Percentuali ammesse nel primo pannello: le stesse del catalogo tranne ×2,
 * che su una folla intera raddoppierebbe la folla senza contropartita.
 */
export function firstPanelPercents() {
  return CONFIG.panels.percent.filter((op) => op.kind !== 'mul');
}

/**
 * Applica un'operazione al numero di soldati: è la matematica dei pannelli,
 * condivisa con `Game.applyOperation` e con la simulazione di bilanciamento
 * (`tools/balance-sim.js`), così gioco e strumenti non possono divergere.
 *
 * `run` fornisce i bonus delle reliquie (più generosi sui guadagni: +20% e +3
 * fissi); senza `run` resta un pannello senza reliquie. Non applica i limiti
 * della folla: quelli restano a `Crowd.setCount`, che è l'unico punto in cui
 * il conteggio diventa uno stato di gioco.
 */
export function applyOperation(operation, count, run = {}) {
  const recruitMul = run.recruitMul ?? 1;
  const panelBonus = run.panelBonus ?? 0;
  let next = count;

  switch (operation.kind) {
    case 'add':
      next = count + operation.value;
      break;
    case 'sub':
      next = count - operation.value;
      break;
    case 'addPercent':
      next = count * (1 + operation.value / 100);
      break;
    case 'subPercent':
      next = count * (1 - operation.value / 100);
      break;
    case 'mul':
      next = count * operation.value;
      break;
    case 'div':
      next = Math.floor(count / operation.value);
      break;
    default:
      break;
  }

  // Reliquie: i guadagni dei pannelli diventano più generosi (+20%, +3 fissi).
  if (next > count) {
    next = count + (next - count) * recruitMul + panelBonus;
  }

  return next;
}

export function formatOperation(op) {
  switch (op.kind) {
    case 'add':
      return `+${op.value}`;
    case 'sub':
      return `-${op.value}`;
    case 'addPercent':
      return `+${op.value}%`;
    case 'subPercent':
      return `-${op.value}%`;
    case 'mul':
      return `×${op.value}`;
    case 'div':
      return `÷${op.value}`;
    default:
      return '?';
  }
}

export class PanelPair {
  constructor(parent, { z, width, height, leftOp, rightOp }) {
    this.z = z;
    this.height = height;
    this.active = true;
    this.fade = 1;
    this.leftOp = leftOp;
    this.rightOp = rightOp;
    this.fadeMaterials = [];
    this.sides = {};

    this.group = new THREE.Group();
    this.group.position.z = z;
    parent.add(this.group);

    const panelWidth = width / 2 - 0.12;
    this.createPanel('left', -width / 4, panelWidth, leftOp);
    this.createPanel('right', width / 4, panelWidth, rightOp);
  }

  createPanel(side, x, width, op) {
    const tone = TONES[panelTone(op)];
    const panelHeight = this.height;

    const material = new THREE.MeshStandardMaterial({
      color: tone.fill,
      transparent: true,
      opacity: 0.34,
      emissive: tone.fill,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const fill = { material, base: 0.34 };
    this.fadeMaterials.push(fill);

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, panelHeight, 0.12), material);
    mesh.position.set(x, panelHeight / 2, 0);
    this.group.add(mesh);

    // Cornice luminosa (alto, basso e bordo interno)
    const edgeMaterial = new THREE.MeshStandardMaterial({
      color: tone.edge,
      transparent: true,
      opacity: 0.9,
      roughness: 0.4,
    });
    const edge = { material: edgeMaterial, base: 0.9 };
    this.fadeMaterials.push(edge);

    const top = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.2), edgeMaterial);
    top.position.set(x, panelHeight - 0.04, 0);
    this.group.add(top);

    const bottom = top.clone();
    bottom.position.y = 0.06;
    this.group.add(bottom);

    const innerEdge = new THREE.Mesh(new THREE.BoxGeometry(0.1, panelHeight, 0.2), edgeMaterial);
    innerEdge.position.set(x + (x < 0 ? width / 2 : -width / 2), panelHeight / 2, 0);
    this.group.add(innerEdge);

    // Operazione scritta in grande: dice DI CHE TIPO è il guadagno.
    const label = new LabelSprite({
      height: 0.88,
      background: tone.label,
    });
    label.setText(formatOperation(op));
    label.position.set(x, panelHeight * 0.66, -0.24);
    this.group.add(label);
    this.fadeMaterials.push({ material: label.material, base: 1 });

    this.sides[side] = { x, op, tone, fill, edge, edgeMaterial, label };
  }

  /**
   * Consuma la coppia: restituisce l'operazione del lato attraversato e avvia
   * la dissolvenza di entrambi i pannelli. `null` se già usata.
   */
  consume(crowdX) {
    if (!this.active) return null;
    this.active = false;
    return crowdX < 0 ? this.leftOp : this.rightOp;
  }

  update(dt) {
    if (this.active || this.fade <= 0) return;

    this.fade = Math.max(0, this.fade - dt * 2.2);
    for (const entry of this.fadeMaterials) {
      entry.material.opacity = entry.base * this.fade;
    }

    if (this.fade <= 0) this.group.visible = false;
  }
}
