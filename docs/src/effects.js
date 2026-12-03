/**
 * effects.js — Effetti leggeri: testi fluttuanti (es. "+10", "-5")
 * e onde di impatto per i barili. Anche qui tutto è in pool.
 */
import * as THREE from '../vendor/three.module.js';
import { LabelSprite, clamp } from './utils.js';

const POPUP_LIFE = 1.05;
const RING_LIFE = 0.45;

export class Effects {
  constructor(scene) {

    // Pool di popup testuali
    this.popups = [];
    for (let i = 0; i < 14; i += 1) {
      const label = new LabelSprite({
        height: 0.8,
        background: 'rgba(15, 23, 42, 0.85)',
      });
      label.visible = false;
      scene.add(label);
      this.popups.push({ label, life: 0, baseY: 0 });
    }
    this.popupCursor = 0;

    // Pool di onde circolari
    this.rings = [];
    for (let i = 0; i < 8; i += 1) {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.6, 0.88, 28),
        new THREE.MeshBasicMaterial({
          color: 0xffc93c,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.07;
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({ mesh, life: 0 });
    }
    this.ringCursor = 0;
  }

  /** Testo che sale e svanisce, ancorato a una posizione del mondo. */
  popup(text, x, y, z, { background = 'rgba(15, 23, 42, 0.85)' } = {}) {
    const entry = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popups.length;

    entry.label.setText(text, { background });
    entry.label.position.set(x, y, z);
    entry.label.material.opacity = 1;
    entry.label.visible = true;
    entry.life = POPUP_LIFE;
    entry.baseY = y;
  }

  /** Onda di impatto sul ponte. */
  ring(x, z, color = '#fbbf24') {
    const entry = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;

    entry.mesh.material.color.set(color);
    entry.mesh.position.set(x, 0.08, z);
    entry.mesh.scale.setScalar(1);
    entry.mesh.material.opacity = 0.8;
    entry.mesh.visible = true;
    entry.life = RING_LIFE;
  }

  update(dt) {
    for (const entry of this.popups) {
      if (entry.life <= 0) continue;
      entry.life -= dt;
      const progress = 1 - entry.life / POPUP_LIFE;

      if (entry.life <= 0) {
        entry.label.visible = false;
        continue;
      }

      entry.label.position.y = entry.baseY + progress * 1.9;
      entry.label.material.opacity = clamp(1 - progress * progress, 0, 1);
    }

    for (const entry of this.rings) {
      if (entry.life <= 0) continue;
      entry.life -= dt;

      if (entry.life <= 0) {
        entry.mesh.visible = false;
        continue;
      }

      const progress = 1 - entry.life / RING_LIFE;
      entry.mesh.scale.setScalar(1 + progress * 4.5);
      entry.mesh.material.opacity = 0.8 * (1 - progress);
    }
  }

  reset() {
    for (const entry of this.popups) {
      entry.life = 0;
      entry.label.visible = false;
    }
    for (const entry of this.rings) {
      entry.life = 0;
      entry.mesh.visible = false;
    }
  }
}
