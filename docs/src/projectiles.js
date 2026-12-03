/**
 * projectiles.js — Pool di proiettili.
 *
 * Tutte le mesh vengono create UNA volta all'avvio e riusate in ciclo.
 * Durante la partita non si allocano nuovi oggetti: con 48 soldati che
 * sparano il gioco resta fluido.
 */
import * as THREE from '../vendor/three.module.js';

export class BulletPool {
  constructor(scene, config) {
    this.config = config;
    // Danno corrente: il Game lo aggiorna in base alla potenza della folla.
    this.damage = config.bulletDamage;

    // Proiettile: capsula corta allineata all'asse Z (direzione di tiro).
    const geometry = new THREE.CapsuleGeometry(0.125, 0.5, 4, 8);
    geometry.rotateX(Math.PI / 2);

    const material = new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xff9f1c,
      emissiveIntensity: 2.2,
      roughness: 0.35,
      metalness: 0,
    });

    // Unica fonte di verità per la posizione è la mesh: niente copie da tenere
    // sincronizzate. `life` e `active` bastano come stato del proiettile.
    this.items = [];
    for (let i = 0; i < config.poolSize; i += 1) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.visible = false;
      mesh.frustumCulled = false; // i proiettili sono piccoli e velocissimi
      scene.add(mesh);
      this.items.push({ mesh, active: false, life: 0 });
    }

    this.cursor = 0;
  }

  /** Riattiva un proiettile dal pool (il più vecchio viene riciclato). */
  spawn(x, y, z) {
    const item = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;

    item.active = true;
    item.life = this.config.bulletLife;
    item.mesh.position.set(x, y, z);
    item.mesh.visible = true;
  }

  /**
   * Muove i proiettili e verifica le collisioni.
   * `targets` è un array riusato di { x, z, radius, active, hit(damage) }.
   * Il controllo usa il segmento percorso nel frame per non "bucare" i bersagli.
   */
  update(dt, targets) {
    const { bulletSpeed } = this.config;

    for (const item of this.items) {
      if (!item.active) continue;

      const position = item.mesh.position;
      const startZ = position.z;
      position.z += bulletSpeed * dt;
      item.life -= dt;

      let consumed = false;

      if (item.life > 0) {
        for (let i = 0; i < targets.length; i += 1) {
          const target = targets[i];
          if (!target.active) continue;
          if (target.z + target.radius < startZ - 0.2) continue;
          if (target.z - target.radius > position.z + 0.2) continue;
          if (Math.abs(target.x - position.x) > target.radius + 0.18) continue;

          target.hit(this.damage);
          consumed = true;
          break;
        }
      }

      if (consumed || item.life <= 0) {
        item.active = false;
        item.mesh.visible = false;
      }
    }
  }

  /** Nasconde tutti i proiettili (nuovo livello / menu). */
  reset() {
    for (const item of this.items) {
      item.active = false;
      item.mesh.visible = false;
    }
  }
}
