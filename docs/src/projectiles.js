/**
 * projectiles.js — Pool di proiettili.
 *
 * Tutti i proiettili vivono in UN SOLO InstancedMesh, creato una volta
 * all'avvio: durante la partita non si allocano oggetti e i colpi in volo
 * costano una chiamata di disegno invece di una per proiettile. Con 600 mesh
 * separate (il tetto del pool) il telefono passava 600 chiamate di disegno a
 * ogni frame e gli fps scendevano a ~22 appena il pool si riempiva.
 *
 * L'InstancedMesh da solo non basta: disegnava tutte e `poolSize` le istanze
 * anche con pochi colpi in volo, quindi la scheda grafica lavorava 600 capsule
 * (163.200 triangoli) per frame. Ora `count` è il numero di colpi davvero in
 * volo e le istanze si scrivono in fila dallo slot 0 (vedi `update`), quindi il
 * lavoro cresce con i colpi sparati e non con la dimensione del pool.
 */
import * as THREE from '../vendor/three.module.js';

export class BulletPool {
  constructor(scene, config) {
    this.config = config;
    // Danno corrente: il Game lo aggiorna in base alla potenza della folla.
    this.damage = config.bulletDamage;
    // Regole delle reliquie: quanti nemici in più attraversa ogni proiettile
    // (Perforanti) e quanti nemici vicini cadono per ogni nemico colpito
    // direttamente (Schegge). Ogni proiettile ne prende una copia allo sparo:
    // cambiare reliquia non modifica i colpi già in volo.
    this.pierce = 0;
    this.splash = 0;

    // Proiettile: capsula corta allineata all'asse Z (direzione di tiro).
    // Pochi segmenti: a questa dimensione sullo schermo la sagoma non cambia,
    // ma 600 colpi passano da 163.200 a 36.000 triangoli.
    const geometry = new THREE.CapsuleGeometry(0.125, 0.5, 1, 6);
    geometry.rotateX(Math.PI / 2);

    const material = new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xff9f1c,
      emissiveIntensity: 2.2,
      roughness: 0.35,
      metalness: 0,
    });

    // Un solo oggetto da disegnare per tutti i colpi: `poolSize` istanze, di
    // cui `count` (aggiornato in `update`) sono quelle davvero disegnate.
    this.mesh = new THREE.InstancedMesh(geometry, material, config.poolSize);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; // i proiettili sono piccoli e velocissimi
    this.mesh.count = 0;
    scene.add(this.mesh);

    // Unica fonte di verità per la posizione sono `x`/`y`/`z`: `life` e
    // `active` bastano come stato del proiettile.
    this.items = [];
    this._matrix = new THREE.Matrix4();
    this._position = new THREE.Vector3();
    for (let i = 0; i < config.poolSize; i += 1) {
      this.items.push({
        active: false,
        aimed: false,
        life: 0,
        x: 0,
        y: 0,
        z: 0,
        pierce: 0,
        splash: 0,
      });
    }

    this.cursor = 0;
    // Ultima lista di bersagli vista da `update`: serve al momento dello sparo
    // per sapere se un proiettile è diretto a qualche cosa (vedi `pickSlot`).
    this.targets = [];
  }

  /** Scrive la posa di un'istanza disegnata (slot 0..count-1, scala 1). */
  writeInstance(index, x, y, z) {
    this._position.set(x, y, z);
    this._matrix.makeTranslation(this._position.x, this._position.y, this._position.z);
    this.mesh.setMatrixAt(index, this._matrix);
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
   * A cadenza piena il pool gira in meno di un secondo, quindi il proiettile
   * più vecchio viene riusato mentre è ancora in volo: senza accorgimenti si
   * butta via proprio quello che sta per arrivare a un bersaglio lontano,
   * accorciando la gittata utile da 54 a ~25 unità. Qui si ricicla prima un
   * proiettile che non ha niente davanti (`aimsAtTarget`), e solo se sono tutti
   * diretti a un bersaglio si torna al più vecchio.
   *
   * La posa la scrive `update` (che impacchetta le istanze attive): lo sparo
   * avviene prima dell'update nello stesso frame, quindi il colpo si vede
   * subito.
   */
  spawn(x, y, z) {
    const index = this.pickSlot();
    const item = this.items[index];
    this.cursor = (this.cursor + 1) % this.items.length;

    item.active = true;
    item.aimed = this.aimsAtTarget(x, z);
    item.life = this.config.bulletLife;
    item.x = x;
    item.y = y;
    item.z = z;
    item.pierce = this.pierce;
    item.splash = this.splash;
  }

  /** Nemico attivo più vicino a `origin`, entro il raggio delle Schegge. */
  nearestEnemy(targets, origin, exclude = null) {
    const radius = this.config.splashRadius ?? 0;
    let best = null;
    let bestDistance = radius;

    for (const target of targets) {
      if (target === exclude || !target.active || !target.enemy) continue;
      const distance = Math.hypot(target.x - origin.x, target.z - origin.z);
      if (distance > radius) continue;
      if (!best || distance < bestDistance) {
        best = target;
        bestDistance = distance;
      }
    }

    return best;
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
   * Muove i proiettili, verifica le collisioni e impacchetta le istanze attive
   * nelle prime `count` posizioni dell'InstancedMesh: quello che non è in volo
   * non viene disegnato.
   *
   * `targets` è un array riusato di { x, z, radius, active, hit(damage) }.
   * Il controllo usa il segmento percorso nel frame per non "bucare" i bersagli.
   */
  update(dt, targets) {
    const { bulletSpeed } = this.config;
    // Riusata dagli spari di questo frame: `Level.getTargets` ricicla lo stesso
    // array, quindi basta tenerne il riferimento (niente copie per frame).
    this.targets = targets;

    let drawn = 0;

    for (const item of this.items) {
      if (!item.active) continue;

      const startZ = item.z;
      item.z += bulletSpeed * dt;
      item.life -= dt;

      let consumed = false;

      if (item.life > 0) {
        for (let i = 0; i < targets.length; i += 1) {
          const target = targets[i];
          if (!target.active) continue;
          if (target.z + target.radius < startZ - 0.2) continue;
          if (target.z - target.radius > item.z + 0.2) continue;
          if (Math.abs(target.x - item.x) > target.radius + 0.18) continue;

          target.hit(this.damage);

          // Schegge: ogni nemico colpito direttamente fa cadere fino a
          // `item.splash` nemici attivi vicini. Le cariche non si esauriscono
          // sul primo nemico: valgono per ogni nemico raggiunto, anche quando
          // Perforanti fa continuare il proiettile.
          let waves = target.enemy ? item.splash : 0;
          while (waves > 0) {
            const nearby = this.nearestEnemy(targets, target, target);
            if (!nearby) break;
            nearby.hit(this.damage);
            waves -= 1;
          }

          // Perforanti: il proiettile continua dopo il nemico, una carica per
          // ogni nemico in più. Barili e boss fermano sempre il colpo.
          if (target.enemy && item.pierce > 0) {
            item.pierce -= 1;
            continue;
          }

          consumed = true;
          break;
        }
      }

      if (consumed || item.life <= 0) {
        item.active = false;
        continue;
      }

      this.writeInstance(drawn, item.x, item.y, item.z);
      drawn += 1;
    }

    // Una sola scrittura della matrice delle istanze per frame, e solo se
    // qualcosa è cambiato.
    if (drawn !== this.mesh.count) this.mesh.count = drawn;
    if (drawn > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Nasconde tutti i proiettili (nuovo livello / menu). */
  reset() {
    for (const item of this.items) item.active = false;
    this.mesh.count = 0;
  }
}
