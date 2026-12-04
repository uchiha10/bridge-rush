/**
 * barrels.js — Barili con HP.
 *
 * - I proiettili tolgono il danno corrente della folla; sopra il barile
 *   compare la percentuale di HP residui (100%…1%), non gli HP assoluti:
 *   ai livelli alti il danno della folla rendeva quei numeri enormi
 *   ("131 k") e illeggibili.
 * - A 0 HP il barile esplode e rilascia un bonus (soldati o fuoco rapido).
 * - Se la folla lo tocca, perde tanti soldati quanti sono gli HP rimasti.
 */
import * as THREE from '../vendor/three.module.js';
import { LabelSprite, formatHpPercent } from './utils.js';

export class Barrel {
  constructor(parent, { z, x, hp, bonus, effects, radius, onDestroyed }) {
    this.z = z;
    this.x = x;
    this.hp = hp;
    this.alive = true;
    this.bonus = bonus;
    this.effects = effects;
    this.onDestroyed = onDestroyed;
    this.hitFlash = 0;

    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    parent.add(this.group);

    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: '#c2410c',
      roughness: 0.55,
      metalness: 0.15,
    });
    const bandMaterial = new THREE.MeshStandardMaterial({ color: '#7c2d12', roughness: 0.6 });

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, 1.5, 18),
      bodyMaterial
    );
    body.position.y = 0.75;

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.82, radius * 0.82, 0.12, 18),
      bandMaterial
    );
    cap.position.y = 1.52;

    this.group.add(body, cap);

    for (const y of [0.36, 1.14]) {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.9, radius * 0.9, 0.13, 18),
        bandMaterial
      );
      band.position.y = y;
      this.group.add(band);
    }

    // Anello a terra: oro = fuoco rapido, verde = +soldati, viola = reliquia.
    const ringColor =
      bonus.kind === 'relic' ? '#a855f7' : bonus.kind === 'rapidFire' ? '#fbbf24' : '#34d399';
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(radius * 1.02, radius * 1.28, 24),
      new THREE.MeshBasicMaterial({
        color: ringColor,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.03;
    this.group.add(this.ring);

    this.label = new LabelSprite({ height: 0.72, background: 'rgba(127, 29, 29, 0.92)' });
    this.maxHp = Math.max(1, hp);
    this.labelText = formatHpPercent(this.hp, this.maxHp);
    this.label.setText(this.labelText);
    // Il testo si aggiorna nel flush di fine frame, non a ogni proiettile.
    this.labelDirty = false;
    this.label.position.y = 2.3;
    this.group.add(this.label);

    // Bersaglio per il pool di proiettili.
    this.target = {
      x,
      z,
      radius: radius + 0.28,
      active: true,
      hit: (damage) => this.hit(damage),
    };
  }

  hit(damage) {
    if (!this.alive) return;

    this.hp -= damage;
    this.hitFlash = 0.09;

    if (this.hp <= 0) {
      this.hp = 0;
      this.destroy(true);
      return;
    }
    this.labelDirty = true;
  }

  /**
   * Ridisegna l'etichetta HP se serve: una volta per frame (Level.flushHud) e
   * solo quando la percentuale cambia davvero.
   */
  flushLabel() {
    if (!this.labelDirty) return;
    this.labelDirty = false;

    const text = formatHpPercent(this.hp, this.maxHp);
    if (text === this.labelText) return;

    this.labelText = text;
    this.label.setText(text);
  }

  /**
   * Distrugge il barile. `grantBonus = false` quando è la folla a
   * schiacciarlo: in quel caso niente ricompensa.
   */
  destroy(grantBonus = true) {
    if (!this.alive) return;

    this.alive = false;
    this.target.active = false;
    this.group.visible = false;
    this.effects.ring(this.x, this.z, grantBonus ? '#fbbf24' : '#ef4444');

    if (grantBonus) this.onDestroyed?.(this.bonus, { x: this.x, z: this.z });
  }

  update(dt, elapsed) {
    if (!this.alive) return;

    this.hitFlash = Math.max(0, this.hitFlash - dt);
    const bump = 1 + this.hitFlash * 2.2;
    this.group.scale.set(bump, 1 + this.hitFlash * 1.4, bump);
    this.ring.rotation.z = elapsed * 1.2;
    this.label.position.y = 2.3 + Math.sin(elapsed * 2.5) * 0.05;
  }
}
