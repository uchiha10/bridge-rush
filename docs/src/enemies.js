/**
 * enemies.js — Nemici e orde.
 *
 * Ogni nemico ha 1 punto vita: muore con un proiettile o, se tocca un
 * soldato, porta via un soldato (1 contro 1).
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { clamp, markShared, mergeColored } from './utils.js';

/**
 * Un nemico, due disegni: il corpo intero in una geometria con i colori nei
 * vertici (corpo, testa, corna, spalline, cintura, bocca, zanne) e i pezzi
 * accesi (occhi e brace sul petto) in una seconda geometria emissiva.
 * Si costruiscono qui una volta sola: prima ogni nemico creava i suoi.
 */
const ENEMY = (() => {
  const dark = '#7f1d1d';
  const spike = '#fde68a';
  const parts = [
    { geometry: new THREE.CapsuleGeometry(0.26, 0.55, 4, 10), color: '#dc2626', position: [0, 0.53, 0] },
    { geometry: new THREE.SphereGeometry(0.22, 12, 10), color: dark, position: [0, 1.1, 0] },
    { geometry: new THREE.ConeGeometry(0.09, 0.3, 6), color: spike, position: [0.17, 1.33, 0], rotation: [0, 0, -0.35] },
    { geometry: new THREE.ConeGeometry(0.09, 0.3, 6), color: spike, position: [-0.17, 1.33, 0], rotation: [0, 0, 0.35] },
    // Spalline: appoggiate al corpo, sporgono appena dalla sagoma.
    { geometry: new THREE.SphereGeometry(0.1, 8, 6), color: dark, position: [0.24, 0.82, 0] },
    { geometry: new THREE.SphereGeometry(0.1, 8, 6), color: dark, position: [-0.24, 0.82, 0] },
    { geometry: new THREE.BoxGeometry(0.4, 0.06, 0.3), color: '#450a0a', position: [0, 0.44, 0] },
    // Bocca: una fessura scura sul muso, sotto gli occhi.
    { geometry: new THREE.BoxGeometry(0.19, 0.055, 0.06), color: '#2a0505', position: [0, 1.0, 0.185] },
    // Quattro zanne appese alla bocca: inclinate in avanti, così la luce le
    // prende di lato e non restano nere controluce.
    ...[-0.1, -0.033, 0.033, 0.1].map((x) => ({
      geometry: new THREE.ConeGeometry(0.04, 0.11, 5),
      color: '#fef3c7',
      position: [x, 0.975, 0.2],
      rotation: [Math.PI - 0.3, 0, 0],
    })),
  ];

  // Pezzi accesi: il colore lo dà il materiale, quindi niente colore per vertice.
  const eyeShape = new THREE.BoxGeometry(0.085, 0.055, 0.05);
  const glowParts = [
    // Due occhi sulla faccia, fuori dalla superficie della testa: a quella
    // profondità la sfera è stretta, quindi si vedono sempre interi.
    { geometry: eyeShape, position: [0.075, 1.145, 0.205] },
    { geometry: eyeShape, position: [-0.075, 1.145, 0.205] },
    // Brace sul petto: un rombo, più leggibile di un quadratino piatto.
    {
      geometry: new THREE.BoxGeometry(0.1, 0.1, 0.05),
      position: [0, 0.8, 0.25],
      rotation: [0, 0, Math.PI / 4],
    },
  ];

  return {
    geometry: mergeColored(parts),
    material: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.1,
      // Rosso cupo di fondo: stacca il nemico dal ponte notturno.
      emissive: '#1a0505',
      emissiveIntensity: 0.45,
    }),
    glow: mergeColored(glowParts),
    glowMaterial: new THREE.MeshStandardMaterial({
      color: '#fff7b0',
      emissive: '#ffd60a',
      // Abbastanza da leggersi come luce anche di giorno sul ponte chiaro.
      emissiveIntensity: 2.4,
      roughness: 0.35,
    }),
  };
})();

// Geometrie di modulo: restano fra i livelli (vedi disposeObject3D).
markShared(ENEMY.geometry, ENEMY.glow);

/** Oggetti di lavoro per comporre le matrici, riusati a ogni nemico. */
const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _euler = new THREE.Euler();
const _quaternion = new THREE.Quaternion();
const _scale = new THREE.Vector3();

export class Enemy {
  constructor(x, z) {
    this.alive = true;
    this.death = 0;
    this.bob = Math.random() * Math.PI * 2;

    // Stato salvato: l'orda scrive le matrici delle istanze da qui.
    this.x = x;
    this.z = z;
    this.y = 0;
    this.rotY = 0;
    this.rotZ = 0;

    this.target = {
      x,
      z,
      radius: 0.62,
      active: true,
      // Solo i nemici si attraversano con Perforanti e cadono con Schegge:
      // barili e boss fermano sempre il colpo.
      enemy: true,
      hit: () => this.kill(),
    };
  }

  kill() {
    if (!this.alive) return;
    this.alive = false;
    this.target.active = false;
    this.death = 0;
  }

  update(dt, elapsed) {
    if (!this.alive) {
      this.death = Math.min(1, this.death + dt * 3.6);
      this.y = this.death * 0.9;
      return;
    }

    this.y = Math.sin(elapsed * 9 + this.bob) * 0.08;
    this.rotZ = Math.sin(elapsed * 10 + this.bob) * 0.08;
  }
}

export class Horde {
  constructor(parent, { z, count, spreadX, spreadZ, rng, flank = false }) {
    this.z = z;
    this.activated = false;
    this.enemies = [];
    // Orda laterale: i nemici partono da fuori il ponte e convergono ai fianchi
    // della folla. Il fuoco va dritto lungo Z, quindi chi arriva di lato buca
    // la prima raffica e obbliga a spostarsi.
    this.flank = flank;

    // Una coppia di mesh istanziate per l'orda: 2 disegni invece di 2 a nemico.
    this.body = this.createInstances(parent, ENEMY.geometry, ENEMY.material, count);
    this.glow = this.createInstances(parent, ENEMY.glow, ENEMY.glowMaterial, count);

    const halfDeck = CONFIG.bridge.deckWidth / 2;

    for (let i = 0; i < count; i += 1) {
      const row = Math.floor(i / (flank ? 2 : 4));
      const column = i % (flank ? 2 : 4);
      const enemyZ = z + row * spreadZ + (rng() - 0.5) * 0.6;

      let x;
      if (flank) {
        // Fuori dal bordo, alternati a destra e a sinistra.
        const side = column === 0 ? -1 : 1;
        x = side * (halfDeck + 1.4 + rng() * 2.4);
      } else {
        x = (column - 1.5) * (spreadX / 2) + (rng() - 0.5) * 0.7;
        // Le orde frontali restano dentro il ponte.
        const limit = halfDeck - 1.2;
        x = clamp(x, -limit, limit);
      }

      this.enemies.push(new Enemy(x, enemyZ));
    }

    this.writeInstances();
  }

  createInstances(parent, geometry, material, capacity) {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    // Le istanze si muovono: il volume va dichiarato a mano o spariscono.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parent.add(mesh);
    return mesh;
  }

  /** Scrive le matrici delle istanze per i nemici non ancora spariti. */
  writeInstances() {
    let slot = 0;
    for (const enemy of this.enemies) {
      // A morte finita (`death` = 1) il nemico non si disegna più.
      if (enemy.death >= 1) continue;
      _position.set(enemy.x, enemy.y, enemy.z);
      _euler.set(0, enemy.rotY, enemy.rotZ);
      _quaternion.setFromEuler(_euler);
      _scale.setScalar(Math.max(0.001, 1 - enemy.death));
      _matrix.compose(_position, _quaternion, _scale);
      this.body.setMatrixAt(slot, _matrix);
      this.glow.setMatrixAt(slot, _matrix);
      slot += 1;
    }
    this.body.count = slot;
    this.glow.count = slot;
    this.body.instanceMatrix.needsUpdate = true;
    this.glow.instanceMatrix.needsUpdate = true;
  }

  update(dt, elapsed, crowd, game) {
    const cfg = CONFIG.enemies;

    if (!this.activated && crowd.position.z > this.z - cfg.activationDistance) {
      this.activated = true;
    }

    for (const enemy of this.enemies) {
      if (enemy.alive && this.activated) {
        const dx = crowd.position.x - enemy.x;
        const dz = crowd.position.z - enemy.z;
        const distance = Math.hypot(dx, dz) || 0.0001;
        const step = Math.min(cfg.speed * dt, distance);

        enemy.x += (dx / distance) * step;
        enemy.z += (dz / distance) * step;
        enemy.rotY = Math.atan2(dx, dz);
        enemy.target.x = enemy.x;
        enemy.target.z = enemy.z;

        if (distance < crowd.radius + 0.55) {
          enemy.kill();
          game.damageCrowd(1, { x: enemy.x, z: enemy.z }, '-1', 'orda');
        }
      }
      enemy.update(dt, elapsed);
    }

    this.writeInstances();
  }

  /** Aggiunge i nemici ancora vivi alla lista dei bersagli. */
  collectTargets(out) {
    for (const enemy of this.enemies) {
      if (enemy.alive) out.push(enemy.target);
    }
  }
}
