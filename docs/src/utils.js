/**
 * utils.js — Funzioni condivise: clamp, lerp, PRNG deterministico,
 * etichette testuali in 3D (sprite su canvas) e pulizia delle risorse.
 */
import * as THREE from '../vendor/three.module.js';

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

/** PRNG veloce e deterministico (stesso seed = stesso livello). */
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
export const pick = (rng, list) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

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
 * LabelSprite — testo sempre rivolto verso la camera.
 * Usa un canvas 384×192: il testo viene rimpicciolito finché non entra nella pill.
 * Un'istanza per etichetta (numero folla, HP barili, boss, pannelli, popup).
 */
export class LabelSprite extends THREE.Sprite {
  constructor({
    height = 1,
    background = 'rgba(15, 23, 42, 0.82)',
    color = '#ffffff',
    border = 'rgba(255, 255, 255, 0.22)',
  } = {}) {
    const canvas = document.createElement('canvas');
    canvas.width = 384;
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

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, w / 2, h / 2 + 3);

    data.texture.needsUpdate = true;
    this.scale.set(data.height * 2, data.height, 1);
  }
}

/**
 * Libera geometrie, materiali e texture di un sottoalbero.
 * Usato quando si distrugge un livello per evitare perdite di memoria.
 */
export function disposeObject3D(root) {
  root.traverse((object) => {
    // Gli Sprite condividono una geometria interna: non va mai distrutta.
    if (object.geometry && !object.isSprite) object.geometry.dispose();
    const materials = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];
    for (const material of materials) {
      if (material.map) material.map.dispose();
      material.dispose();
    }
  });
}
