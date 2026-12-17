/**
 * utils.js — Funzioni condivise: clamp, lerp, PRNG deterministico,
 * etichette testuali in 3D (sprite su canvas) e pulizia delle risorse.
 */
import * as THREE from '../vendor/three.module.js';

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

/** PRNG veloce e deterministico (usato da bot, test e simulazioni). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randRange = (rng, min, max) => min + (max - min) * rng();
/**
 * Elemento casuale della lista. Con lista vuota restituisce `undefined`
 * senza consumare l'rng: chi chiama deve gestire il caso (vedi rollChoices),
 * invece di ricevere `list[-1]`.
 */
export const pick = (rng, list) =>
  list && list.length > 0
    ? list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
    : undefined;

/* ------------------------------- numeri ------------------------------- */

const COMPACT_UNITS = [
  { value: 1e9, suffix: ' G' },
  { value: 1e6, suffix: ' M' },
  { value: 1e3, suffix: ' k' },
];

const trimZeros = (text) => (text.includes('.') ? text.replace(/\.?0+$/, '') : text);
const compactDigits = (value) => (value >= 100 ? 0 : value >= 10 ? 1 : 2);

/**
 * Numeri compatti per HUD e cartelli 3D: sotto 1000 restano identici ("608"),
 * sopra diventano "12,5 k", "1,25 M", "3,4 G" con la virgola decimale e tre
 * cifre utili. È solo presentazione: i valori di gioco non cambiano.
 */
export function formatCompact(value) {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : '';

  if (abs < 1000) return sign + String(abs);

  for (let i = 0; i < COMPACT_UNITS.length; i += 1) {
    const unit = COMPACT_UNITS[i];
    if (abs < unit.value) continue;

    const scaled = abs / unit.value;
    const text = trimZeros(scaled.toFixed(compactDigits(scaled)));

    // 999,7 k arrotonderebbe a "1000 k": meglio passare a "1 M".
    if (Number(text) >= 1000 && i > 0) {
      const bigger = COMPACT_UNITS[i - 1];
      const scaledBigger = abs / bigger.value;
      const biggerText = trimZeros(scaledBigger.toFixed(compactDigits(scaledBigger)));
      return sign + biggerText.replace('.', ',') + bigger.suffix;
    }

    return sign + text.replace('.', ',') + unit.suffix;
  }

  return sign + String(abs);
}

/**
 * Percentuale di HP residui per le etichette dei barili: 100%…1%, 0% solo a
 * barile distrutto. Gli HP assoluti arrivavano a "131 k" mentre i proiettili
 * facevano qualche decina di danno; la percentuale resta corta e leggibile a
 * ogni livello. Arrotonda per eccesso: un barile vivo non scende mai a 0%.
 */
export function formatHpPercent(hp, maxHp) {
  if (!(maxHp > 0) || hp <= 0) return '0%';
  return `${clamp(Math.ceil((hp / maxHp) * 100), 1, 100)}%`;
}

const FONT_STACK = '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Pezzi diversi in una sola geometria, ognuno col suo colore scritto nei
 * vertici: un soldato o un nemico diventa una mesh sola, quindi un disegno
 * solo per ogni pezzo visibile invece di uno per parte. Le parti non indicizzate
 * non hanno bisogno di normali separate: `applyMatrix4` le ruota da solo.
 *
 * `parts` = [{ geometry, color, position?, rotation?, scale? }] (vettori [x,y,z])
 */
export function mergeColored(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  // Senza un colore da nessun pezzo (gusci accesi, occhi) il colore per vertice
  // non serve: il materiale non lo legge e non si scrive.
  const colored = parts.some((part) => part.color);
  const color = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();

  for (const part of parts) {
    const geometry = part.geometry.clone().toNonIndexed();
    euler.set(...(part.rotation ?? [0, 0, 0]));
    matrix.compose(
      new THREE.Vector3(...(part.position ?? [0, 0, 0])),
      quaternion.setFromEuler(euler),
      new THREE.Vector3(...(part.scale ?? [1, 1, 1]))
    );
    geometry.applyMatrix4(matrix);

    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    if (colored) color.set(part.color);
    for (let i = 0; i < position.count; i += 1) {
      positions.push(position.getX(i), position.getY(i), position.getZ(i));
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      if (colored) colors.push(color.r, color.g, color.b);
    }
    geometry.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (colored) merged.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return merged;
}

/**
 * LabelSprite — testo sempre rivolto verso la camera.
 * Usa un canvas 384×192: il testo viene rimpicciolito finché non entra nella pill.
 * Un'istanza per etichetta (numero folla, HP barili, boss, pannelli, popup).
 */
export class LabelSprite extends THREE.Sprite {
  constructor({
    height = 1,
    aspect = 2,
    background = 'rgba(15, 23, 42, 0.82)',
    color = '#ffffff',
    border = 'rgba(255, 255, 255, 0.22)',
  } = {}) {
    const canvas = document.createElement('canvas');
    // `aspect` allarga la tela (e quindi la pillola): con testi lunghi il
    // font resta grande invece di rimpicciolirsi per entrare in 2:1.
    canvas.width = Math.round(192 * aspect);
    canvas.height = 192;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;

    super(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
      })
    );

    this.userData.canvas = canvas;
    this.userData.ctx = canvas.getContext('2d');
    this.userData.texture = texture;
    this.userData.height = height;
    this.userData.aspect = aspect;
    this.userData.style = { background, color, border };
    this.renderOrder = 20;
    this.setText('');
  }

  /** Aggiorna il testo (e opzionalmente i colori) ridisegnando il canvas. */
  setText(text, style = {}) {
    const data = this.userData;
    data.style = { ...data.style, ...style };
    const value = String(text ?? '');

    if (!value) {
      this.visible = false;
      return;
    }
    data.text = value;
    this.visible = true;

    const { ctx, canvas } = data;
    const { background, color, border } = data.style;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    const boxX = 14;
    const boxY = 30;
    const boxW = w - 28;
    const boxH = h - 60;

    roundRect(ctx, boxX, boxY, boxW, boxH, 32);
    ctx.fillStyle = background;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = border;
    ctx.stroke();

    // Testo: parte grande e si riduce finché non entra.
    let fontSize = 92;
    ctx.font = `800 ${fontSize}px ${FONT_STACK}`;
    while (ctx.measureText(value).width > boxW - 44 && fontSize > 18) {
      fontSize -= 4;
      ctx.font = `800 ${fontSize}px ${FONT_STACK}`;
    }

    data.fontSize = fontSize;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, w / 2, h / 2 + 3);

    data.texture.needsUpdate = true;
    this.scale.set(data.height * data.aspect, data.height, 1);
  }
}

/* ----------------------------- bagliori ------------------------------ */

// Tela unica per tutti i bagliori: un cerchio morbido, disegnato una volta.
let glowTexture = null;

function getGlowTexture() {
  if (glowTexture) return glowTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.5)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);

  glowTexture = new THREE.CanvasTexture(canvas);
  // Una sola tela per tutti gli aloni: la pulizia dei livelli non deve
  // buttarla via, o il primo cambio livello lascerebbe gli aloni senza texture.
  glowTexture.userData.shared = true;
  return glowTexture;
}

/**
 * Alone luminoso da mettere dietro a cristalli, core e oggetti accesi. Somma il
 * colore invece di coprirlo, quindi su un fondo scuro legge come una luce.
 * Costa uno sprite: è il bloom senza i passaggi a schermo intero del bloom.
 */
export function glowSprite(color, size, opacity = 0.7) {
  const material = new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(size);
  return sprite;
}

/**
 * Segna geometrie condivise fra livelli: disposeObject3D non le smaltisce,
 * così i buffer restano pronti e non si ricaricano a ogni inizio livello.
 */
export function markShared(...geometries) {
  for (const geometry of geometries) geometry.userData.shared = true;
}

/**
 * Libera geometrie e texture di un sottoalbero (i materiali no, vedi sotto).
 * Usato quando si distrugge un livello per evitare perdite di memoria.
 * Le geometrie condivise (userData.shared) restano: le usano anche gli altri
 * livelli; le texture condivise come glowTexture restano per lo stesso motivo.
 */
export function disposeObject3D(root) {
  root.traverse((object) => {
    // Gli Sprite condividono una geometria interna: non va mai distrutta.
    if (object.geometry && !object.isSprite && !object.geometry.userData.shared) {
      object.geometry.dispose();
    }
    // material.dispose() non si chiama: rilascerebbe il programma shader, che
    // andrebbe ricompilato (e bloccato) a ogni inizio livello.
    for (const material of [].concat(object.material ?? [])) {
      if (material.map && !material.map.userData.shared) material.map.dispose();
    }
  });
}
