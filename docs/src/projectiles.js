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
    // Ultima lista di bersagli vista da `update`: serve al momento dello sparo
    // per sapere se un proiettile è diretto a qualcosa (vedi `pickSlot`).
    this.targets = [];
  }

  /**
   * Quanti proiettili sono in volo: lo legge il contatore dell'HUD, campionato
   * due volte al secondo, quindi il costo (una scansione del pool) è trascurabile.
   */
  get activeCount() {
    let active = 0;
    for (const item of this.items) {
      if (item.active) active += 1;
    }
    return active;
  }

  /**
   * Riattiva un proiettile dal pool.
   *
   * A cadenza piena (30 salve × 48 soldati) il pool gira in ~0,4 s, quindi il
   * proiettile più vecchio viene riusato mentre è ancora in volo: senza
   * accorgimenti si butta via proprio quello che sta per arrivare a un
   * bersaglio lontano, accorciando la gittata utile da 54 a ~25 unità. Qui si
   * ricicla prima un proiettile che non ha niente davanti (`aimsAtTarget`), e
   * solo se sono tutti diretti a un bersaglio si torna al più vecchio.
   */
  spawn(x, y, z) {
    const item = this.items[this.pickSlot()];
    this.cursor = (this.cursor + 1) % this.items.length;

    item.active = true;
    item.aimed = this.aimsAtTarget(x, z);
    item.life = this.config.bulletLife;
    item.mesh.position.set(x, y, z);
    item.mesh.visible = true;
  }

  /**
   * Slot da riusare: il cursore se è spento o non punta a niente, altrimenti il
   * primo proiettile che non punta a un bersaglio. Riciclare quelli "a vuoto"
   * non toglie danno, perché avrebbero mancato comunque.
   */
  pickSlot() {
    const start = this.cursor;
    const oldest = this.items[start];
    if (!oldest.active || !oldest.aimed) return start;

    for (let k = 1; k < this.items.length; k += 1) {
      const index = (start + k) % this.items.length;
      const item = this.items[index];
      if (!item.active || !item.aimed) return index;
    }

    // Tutti diretti a un bersaglio: si perde il più vecchio, come prima.
    return start;
  }

  /**
   * Vero se un bersaglio attivo è davanti al proiettile, nella sua corsia e
   * dentro la gittata (`bulletLife` × `bulletSpeed`), con la stessa tolleranza
   * della collisione: quel colpo non va buttato via.
   */
  aimsAtTarget(x, z) {
    const reach = this.config.bulletLife * this.config.bulletSpeed;

    for (const target of this.targets) {
      if (!target.active) continue;
      if (target.z + target.radius < z - 0.2) continue;
      if (target.z - target.radius > z + reach + 0.2) continue;
      if (Math.abs(target.x - x) > target.radius + 0.18) continue;
      return true;
    }

    return false;
  }

  /**
   * Muove i proiettili e verifica le collisioni.
   * `targets` è un array riusato di { x, z, radius, active, hit(damage) }.
   * Il controllo usa il segmento percorso nel frame per non "bucare" i bersagli.
   */
  update(dt, targets) {
    const { bulletSpeed } = this.config;
    // Riusata dagli spari di questo frame: `Level.getTargets` ricicla lo stesso
    // array, quindi basta tenerne il riferimento (niente copie per frame).
    this.targets = targets;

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
