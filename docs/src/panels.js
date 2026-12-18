/**
 * panels.js — Coppie di pannelli matematici affiancati.
 *
 * Ogni coppia è una SCELTA fra due guadagni diversi, non fra un premio e una
 * punizione: una percentuale (blu) e una quantità fissa (verde). La percentuale
 * cresce con la folla, la quantità fissa con la folla tipica a quel punto del
 * ponte: con pochi soldati conviene la seconda, con una folla grande la prima.
 * Il lato non è fisso, quindi vanno letti i cartelli.
 *
 * La prima coppia del livello 1 resta "premio contro punizione" (+10 / −5): il
 * pannello rosso si impara una volta sola e poi non compare più, invece di
 * essere un lato che nessuno sceglie mai. Dai livelli 2+ ogni coppia affianca
 * +25% o +40% a un fisso che vale una quota della folla tipica a quel punto del
 * ponte (primo pannello e centrali compresi), così i due lati restano vicini
 * invece di essere decisi in partenza (vedi CONFIG.panels.panelCrowd). Alcune
 * coppie sono a rischio (CONFIG.panels.risk): un lato dà più folla ma rallenta
 * la folla fino a fine livello, l'altro toglie folla e regala una reliquia.
 *
 * Quando la folla attraversa la coppia, si applica UNA sola operazione (quella
 * del lato in cui si trova il centro folla) e la coppia si spegne, così non si
 * può attivare due volte.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { LabelSprite, mergeColored } from './utils.js';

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
  if (op.relic) return 'relic';
  if (op.slow) return 'risk';
  if (!isPositive(op)) return 'loss';
  return op.kind === 'add' ? 'flat' : 'percent';
}

const TONES = {
  percent: { fill: '#3b82f6', edge: '#bfdbfe', label: 'rgba(37, 99, 235, 0.94)' },
  flat: { fill: '#22c55e', edge: '#bbf7d0', label: 'rgba(22, 163, 74, 0.94)' },
  loss: { fill: '#ef4444', edge: '#fecaca', label: 'rgba(220, 38, 38, 0.94)' },
  risk: { fill: '#f59e0b', edge: '#fde68a', label: 'rgba(180, 83, 9, 0.95)' },
  relic: { fill: '#a855f7', edge: '#e9d5ff', label: 'rgba(126, 34, 206, 0.94)' },
};

/**
 * Folla tipica con cui si arriva a un pannello del livello. L'indice 0 è il
 * primo pannello (z = `panels.firstZ`: prima non c'è nessun ostacolo), i
 * pannelli centrali vengono più avanti sul ponte, quindi `growthPerPanel` per
 * ogni coppia già passata: dopo ogni pannello restano ~+32% di soldati (fisso
 * o percentuale), e la folla che si incontra dopo è quella cresciuta.
 *
 * È un modello dichiarato in `CONFIG.panels.panelCrowd`, non una misura: serve
 * a dare una taglia al fisso, che altrimenti resterebbe tarato su una folla
 * cresciuta di dieci volte nel frattempo.
 */
export function typicalCrowdAtPanel(level, index = 0) {
  const { start, growth, max, growthPerPanel } = CONFIG.panels.panelCrowd;
  const entry = Math.min(max, start * Math.pow(growth, Math.max(0, level - 2)));
  return entry * Math.pow(growthPerPanel, Math.max(0, index));
}

/**
 * Quantità fissa di un pannello: una quota (`flatShare`) della folla tipica a
 * quel punto del ponte.
 *
 * Con il vecchio fisso (8 + 4 a livello) il lato verde era sempre perdente o
 * sempre vincente a seconda del livello, quindi non era una scelta. Con la
 * quota in mezzo alle due percentuali i due lati restano entro un margine
 * ragionevole e vince chi conviene sul numero che si ha addosso.
 */
export function panelFlat(level, index = 0) {
  const { flatShare } = CONFIG.panels.panelCrowd;
  return Math.max(1, Math.round(typicalCrowdAtPanel(level, index) * flatShare));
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

/**
 * Soldati effettivamente aggiunti, tetto della folla compreso.
 *
 * `wanted` è il conteggio che si vorrebbe raggiungere: oltre `crowd.maxCount`
 * non si sale, e i soldati che non entrano (`overflow`) non si perdono:
 * diventano secondi di fuoco rapido, 1 s ogni
 * `panels.overflowSecondsPerSoldiers`, mai meno di `overflowMinSeconds`.
 * Vale per i pannelli e per ogni altro premio in soldati (barili, saccheggio):
 * vicino al tetto un premio in soldati non si butta.
 */
export function crowdOutcome(count, wanted) {
  const cap = CONFIG.crowd.maxCount;
  const next = Math.max(0, Math.min(cap, wanted));
  // Solo i guadagni possono sbattere sul tetto: una perdita resta una perdita.
  const overflow = wanted > count ? Math.max(0, wanted - cap) : 0;
  const rapidFireSeconds =
    overflow > 0
      ? Math.max(
          CONFIG.panels.overflowMinSeconds,
          overflow / CONFIG.panels.overflowSecondsPerSoldiers
        )
      : 0;

  return { count: next, overflow, rapidFireSeconds };
}

/**
 * Esito di un pannello, tetto della folla compreso (la matematica sta in
 * `crowdOutcome`, la stessa dei premi di barili e saccheggio).
 *
 * Finché la folla cresce è solo `applyOperation` più il taglio a
 * `crowd.maxCount`; quando il tetto morde i soldati in eccesso diventano
 * fuoco rapido. Senza, vicino al tetto ogni pannello non dava più niente e la
 * scelta spariva proprio con la folla più forte.
 */
export function panelOutcome(operation, count, run = {}) {
  return crowdOutcome(count, applyOperation(operation, count, run));
}

/** Un patto a rischio ha il rallentamento o la reliquia. */
function isRisk(op) {
  return Boolean(op.relic || op.slow);
}

/** Testo del costo di velocità dei patti a rischio (es. "-25% VEL"). */
export function formatSlow(slow) {
  return `-${Math.round(slow * 100)}% VEL`;
}

/** Testo base di un'operazione: i pannelli parlano sempre di SOLDATI. */
export function formatAmount(op) {
  switch (op.kind) {
    case 'add':
      return `+${op.value} SOLDATI`;
    case 'sub':
      return `-${op.value} SOLDATI`;
    case 'addPercent':
      return `+${op.value}% SOLDATI`;
    case 'subPercent':
      return `-${op.value}% SOLDATI`;
    case 'mul':
      return `×${op.value} SOLDATI`;
    case 'div':
      return `÷${op.value} SOLDATI`;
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
    this.risk = isRisk(leftOp) || isRisk(rightOp);
    this.fadeMaterials = [];

    this.group = new THREE.Group();
    this.group.position.z = z;
    parent.add(this.group);

    const panelWidth = width / 2 - 0.12;
    this.createPanel(-width / 4, panelWidth, leftOp);
    this.createPanel(width / 4, panelWidth, rightOp);
  }

  createPanel(x, width, op) {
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
    this.fadeMaterials.push({ material, base: 0.34 });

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
    this.fadeMaterials.push({ material: edgeMaterial, base: 0.9 });

    // Bordo alto, basso e interno in una mesh sola.
    const innerX = x + (x < 0 ? width / 2 : -width / 2);
    const edges = new THREE.Mesh(
      mergeColored([
        { geometry: new THREE.BoxGeometry(width, 0.12, 0.2), position: [x, panelHeight - 0.04, 0] },
        { geometry: new THREE.BoxGeometry(width, 0.12, 0.2), position: [x, 0.06, 0] },
        { geometry: new THREE.BoxGeometry(0.1, panelHeight, 0.2), position: [innerX, panelHeight / 2, 0] },
      ]),
      edgeMaterial
    );
    this.group.add(edges);

    // Operazione scritta in grande: i pannelli normali dicono sempre SOLDATI,
    // così si capisce su cosa agisce il numero. I patti a rischio usano due
    // righe: sopra il guadagno (o l'effetto della reliquia), sotto il costo.
    const special = isRisk(op);
    const labelHeight = special ? 1.1 : 0.95;
    const labelAspect = special ? 4.8 : 3.6;
    const label = new LabelSprite({
      height: labelHeight,
      aspect: labelAspect,
      background: tone.label,
    });
    label.setText(op.relic?.shortEffect ?? formatAmount(op));
    // Sopra il contatore della folla: le pillole larghe dei patti arrivano
    // vicino al centro e non devono coprire il testo.
    if (special) label.renderOrder = 21;
    const labelY = special ? panelHeight - 0.08 - labelHeight / 2 : panelHeight * 0.66;
    label.position.set(x, labelY, -0.24);
    this.group.add(label);
    this.fadeMaterials.push({ material: label.material, base: 1 });

    if (special) {
      const detailHeight = 0.95;
      const detail = new LabelSprite({
        height: detailHeight,
        aspect: 5.2,
        background: tone.label,
      });
      detail.setText(
        op.relic
          ? `${formatAmount(op)} · ${op.relic.short ?? op.relic.name}`
          : formatSlow(op.slow)
      );
      detail.renderOrder = 21;
      detail.position.set(x, labelY - labelHeight / 2 - 0.06 - detailHeight / 2, -0.24);
      this.group.add(detail);
      this.fadeMaterials.push({ material: detail.material, base: 1 });
    }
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
