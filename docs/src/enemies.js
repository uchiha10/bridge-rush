/**
 * enemies.js — Nemici e orde.
 *
 * Ogni nemico ha 1 punto vita: muore con un proiettile o, se tocca un
 * soldato, porta via un soldato (1 contro 1).
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { clamp } from './utils.js';

export class Enemy {
  constructor(parent, x, z) {
    this.alive = true;
    this.death = 0;
    this.bob = Math.random() * Math.PI * 2;

    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    parent.add(this.group);

    const bodyMaterial = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.5 });
    const darkMaterial = new THREE.MeshStandardMaterial({ color: '#7f1d1d', roughness: 0.65 });
    const eyeMaterial = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#facc15',
      emissiveIntensity: 1.4,
      roughness: 0.4,
    });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.55, 4, 10), bodyMaterial);
    body.position.y = 0.53;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 10), darkMaterial);
    head.position.y = 1.1;

    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.06), eyeMaterial);
    eye.position.set(0, 1.12, 0.2);

    this.group.add(body, head, eye);

    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.3, 6),
        new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.5 })
      );
      horn.position.set(side * 0.17, 1.32, 0);
      horn.rotation.z = side * -0.35;
      this.group.add(horn);
    }

    this.target = {
      x,
      z,
      radius: 0.62,
      active: true,
      hit: () => this.kill(),
    };
  }

  kill() {
    if (!this.alive) return;
    this.alive = false;
    this.target.active = false;
    this.death = 0;
  }

  syncTarget() {
    this.target.x = this.group.position.x;
    this.target.z = this.group.position.z;
  }

  update(dt, elapsed) {
    if (!this.alive) {
      if (!this.group.visible) return;
      this.death = Math.min(1, this.death + dt * 3.6);
      this.group.scale.setScalar(Math.max(0.001, 1 - this.death));
      this.group.position.y = this.death * 0.9;
      if (this.death >= 1) this.group.visible = false;
      return;
    }

    this.group.position.y = Math.sin(elapsed * 9 + this.bob) * 0.08;
    this.group.rotation.z = Math.sin(elapsed * 10 + this.bob) * 0.08;
  }
}

export class Horde {
  constructor(parent, { z, count, spreadX, spreadZ, rng }) {
    this.z = z;
    this.activated = false;
    this.enemies = [];

    for (let i = 0; i < count; i += 1) {
      const row = Math.floor(i / 4);
      const column = i % 4;
      const x =
        (column - 1.5) * (spreadX / 2) + (rng() - 0.5) * 0.7;
      const enemyZ = z + row * spreadZ + (rng() - 0.5) * 0.6;
      // Le orde restano dentro il ponte, che ora è più largo.
      const limit = CONFIG.bridge.deckWidth / 2 - 1.2;
      this.enemies.push(new Enemy(parent, clamp(x, -limit, limit), enemyZ));
    }
  }

  update(dt, elapsed, crowd, game) {
    const cfg = CONFIG.enemies;

    if (!this.activated && crowd.position.z > this.z - cfg.activationDistance) {
      this.activated = true;
    }

    for (const enemy of this.enemies) {
      if (enemy.alive && this.activated) {
        const dx = crowd.position.x - enemy.group.position.x;
        const dz = crowd.position.z - enemy.group.position.z;
        const distance = Math.hypot(dx, dz) || 0.0001;
        const step = Math.min(cfg.speed * dt, distance);

        enemy.group.position.x += (dx / distance) * step;
        enemy.group.position.z += (dz / distance) * step;
        enemy.group.rotation.y = Math.atan2(dx, dz);
        enemy.syncTarget();

        if (distance < crowd.radius + 0.55) {
          enemy.kill();
          game.damageCrowd(1, enemy.group.position, '-1');
        }
      }
      enemy.update(dt, elapsed);
    }
  }

  /** Aggiunge i nemici ancora vivi alla lista dei bersagli. */
  collectTargets(out) {
    for (const enemy of this.enemies) {
      if (enemy.alive) out.push(enemy.target);
    }
  }
}
