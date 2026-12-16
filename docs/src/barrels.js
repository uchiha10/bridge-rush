/**
 * barrels.js — Barili con HP.
 *
 * - I proiettili tolgono il danno corrente della folla; sopra il barile
 *   compare la percentuale di HP residui (100%…1%), non gli HP assoluti:
 *   ai livelli alti il danno della folla rendeva quei numeri enormi
 *   ("131 k") e illeggibili.
 * - Alcuni barili sono corazzati: la corazza si apre solo quando la folla è
 *   vicina (`armorDistance`), quindi non si possono abbattere da lontano.
 *   Diventano un ostacolo da schivare oppure da finire negli ultimi secondi.
 *   In cambio pagano il premio doppio (`armorRewardMul`), e il cartellino oro
 *   "×2" sopra il barile lo dice subito, così si sa che vale la pena sfondarlo.
 * - A 0 HP il barile esplode e rilascia un bonus (soldati, fuoco rapido o
 *   reliquia). Un simbolo sopra il barile dice quale, oltre al colore.
 * - Se la folla lo tocca, perde una frazione della folla proporzionale agli
 *   HP rimasti (vedi CONFIG.barrels.trampleFraction).
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { LabelSprite, formatHpPercent, markShared, mergeColored } from './utils.js';

/** Colore del bonus: viola reliquia, oro fuoco rapido, verde soldati. */
function bonusColor(kind) {
  return kind === 'relic' ? '#a855f7' : kind === 'rapidFire' ? '#fbbf24' : '#34d399';
}

const R = CONFIG.barrels.radius;

/**
 * Corpo del barile: fusto, coperchio e due fasce in una mesh sola, col colore
 * nei vertici. Uguale per tutti i barili, si costruisce una volta sola.
 */
const BARREL_BODY = mergeColored([
  { geometry: new THREE.CylinderGeometry(R * 0.86, R * 0.86, 1.5, 18), color: '#c2410c', position: [0, 0.75, 0] },
  { geometry: new THREE.CylinderGeometry(R * 0.82, R * 0.82, 0.12, 18), color: '#7c2d12', position: [0, 1.52, 0] },
  { geometry: new THREE.CylinderGeometry(R * 0.9, R * 0.9, 0.13, 18), color: '#7c2d12', position: [0, 0.36, 0] },
  { geometry: new THREE.CylinderGeometry(R * 0.9, R * 0.9, 0.13, 18), color: '#7c2d12', position: [0, 1.14, 0] },
]);

const BARREL_BODY_MATERIAL = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.58,
  metalness: 0.08,
});

/**
 * Corazza del barile corazzato: guscio metallico trasparente e bordo dorato.
 * Restano due mesh separate perché il bordo deve brillare; geometrie e
 * materiali sono gli stessi per tutti i barili corazzati.
 */
const ARMOR_SHELL = new THREE.CylinderGeometry(R * 1.12, R * 1.12, 1.78, 18, 1, true);
const ARMOR_SHELL_MATERIAL = new THREE.MeshStandardMaterial({
  color: '#94a3b8',
  metalness: 0.85,
  roughness: 0.3,
  transparent: true,
  opacity: 0.72,
  side: THREE.DoubleSide,
});
const ARMOR_TRIM = new THREE.CylinderGeometry(R * 1.17, R * 1.17, 0.11, 18);
const ARMOR_TRIM_MATERIAL = new THREE.MeshStandardMaterial({
  color: '#fbbf24',
  emissive: '#b45309',
  emissiveIntensity: 0.7,
  roughness: 0.35,
  metalness: 0.6,
});

/** Materiale acceso del simbolo: stesso colore del suo anello. */
function symbolMaterial(kind) {
  const color = bonusColor(kind);
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 1.4,
    roughness: 0.3,
    metalness: 0.2,
  });
}

/**
 * Simbolo del bonus: geometria e materiale una volta sola, uno per tipo.
 * La reliquia è l'ottamero dei cristalli dei santuari.
 */
const SYMBOLS = {
  soldiers: {
    geometry: mergeColored([
      { geometry: new THREE.BoxGeometry(0.14, 0.46, 0.14) },
      { geometry: new THREE.BoxGeometry(0.46, 0.14, 0.14) },
    ]),
    material: symbolMaterial('soldiers'),
  },
  rapidFire: {
    geometry: mergeColored([
      { geometry: new THREE.ConeGeometry(0.15, 0.32, 4), position: [0, -0.11, 0], rotation: [Math.PI, 0, 0] },
      { geometry: new THREE.BoxGeometry(0.12, 0.16, 0.12), position: [0, 0.15, 0], rotation: [0, 0, 0.55] },
    ]),
    material: symbolMaterial('rapidFire'),
  },
  relic: {
    geometry: new THREE.OctahedronGeometry(0.24, 0).scale(1, 1.3, 1),
    material: symbolMaterial('relic'),
  },
};

// Geometrie di modulo: restano fra i livelli (vedi disposeObject3D).
markShared(BARREL_BODY, ARMOR_SHELL, ARMOR_TRIM);
for (const symbol of Object.values(SYMBOLS)) markShared(symbol.geometry);

export class Barrel {
  constructor(parent, { z, x, hp, bonus, effects, onDestroyed, armor = 0, armorHp = null }) {
    this.z = z;
    this.x = x;
    this.hp = hp;
    this.alive = true;
    this.bonus = bonus;
    this.effects = effects;
    this.onDestroyed = onDestroyed;
    this.hitFlash = 0;
    // Corazza: 0 = barile normale. Sopra zero è la distanza (unità) a cui la
    // folla fa aprire il barile, che fino ad allora è intoccabile.
    this.armorDistance = armor;
    this.open = armor <= 0;
    // HP ricalcolati all'apertura (balance.barrelHpForCrowd): un barile
    // corazzato deve durare lo stesso fuoco anche con una folla grande.
    this.armorHp = armorHp;

    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    parent.add(this.group);

    this.group.add(new THREE.Mesh(BARREL_BODY, BARREL_BODY_MATERIAL));

    // Anello a terra, stesso colore del simbolo (bonusColor).
    const ringColor = bonusColor(bonus.kind);
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(R * 1.02, R * 1.28, 24),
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

    // Simbolo del bonus: oltre al colore dell'anello, che da lontano si perde.
    this.symbol = this.createSymbol(bonus);

    // Premio doppio dei corazzati: un cartellino oro "×2" accanto al simbolo,
    // così si capisce a colpo d'occhio che conviene sfondarlo invece di
    // schivarlo. Resta anche dopo l'apertura della corazza: il premio è ancora
    // doppio finché il barile è vivo.
    this.premiumBadge = null;
    if (armor > 0) {
      this.premiumBadge = new LabelSprite({
        height: 0.46,
        aspect: 1.7,
        background: 'rgba(251, 191, 36, 0.97)',
        color: '#111827',
        border: 'rgba(255, 255, 255, 0.65)',
      });
      this.premiumBadge.setText('×2');
      this.premiumBadge.position.set(0.66, 2.02, -0.05);
      this.group.add(this.premiumBadge);
    }

    // Corazza: guscio metallico che sparisce quando il barile si apre.
    this.armorMesh = null;
    this.armorTrim = null;
    if (!this.open) {
      this.armorMesh = new THREE.Mesh(ARMOR_SHELL, ARMOR_SHELL_MATERIAL);
      this.armorMesh.position.y = 0.85;
      this.group.add(this.armorMesh);

      // Bordo dorato sulla corazza: secondo segnale, leggibile anche a
      // distanza quando il cartellino "×2" è troppo piccolo.
      this.armorTrim = new THREE.Mesh(ARMOR_TRIM, ARMOR_TRIM_MATERIAL);
      this.armorTrim.position.y = 1.7;
      this.group.add(this.armorTrim);
    }

    this.label = new LabelSprite({ height: 0.72, background: 'rgba(127, 29, 29, 0.92)' });
    this.maxHp = Math.max(1, hp);
    this.labelText = formatHpPercent(this.hp, this.maxHp);
    this.label.setText(this.labelText);
    // Al 100% il numero non dice nulla: compare dopo il primo colpo.
    this.label.visible = false;
    // Il testo si aggiorna nel flush di fine frame, non a ogni proiettile.
    this.labelDirty = false;
    this.label.position.y = 2.75;
    this.group.add(this.label);

    // Bersaglio per il pool di proiettili. Un barile corazzato non è un
    // bersaglio finché la corazza non si apre: i colpi gli passano accanto.
    this.target = {
      x,
      z,
      radius: R + 0.28,
      active: this.open,
      hit: (damage) => this.hit(damage),
    };
  }

  /** Simbolo geometrico del bonus, sopra il barile. */
  createSymbol(bonus) {
    const shape = SYMBOLS[bonus.kind] ?? SYMBOLS.relic;
    const mesh = new THREE.Mesh(shape.geometry, shape.material);
    mesh.position.y = 2.05;
    this.group.add(mesh);
    return mesh;
  }

  hit(damage) {
    if (!this.alive || !this.open) return;

    this.hp -= damage;
    this.hitFlash = 0.09;

    if (this.hp <= 0) {
      this.hp = 0;
      this.destroy(true);
      return;
    }
    this.labelDirty = true;
  }

  /** HP ricalcolati: il barile torna integro nel momento in cui si scopre. */
  setMaxHp(hp) {
    this.maxHp = Math.max(1, Math.round(hp));
    this.hp = this.maxHp;
    this.labelDirty = true;
  }

  /**
   * Apre la corazza: da qui in poi il barile è colpibile. Non c'è ritorno: una
   * volta scoperto resta scoperto, così il fuoco degli ultimi secondi conta.
   */
  openArmor() {
    if (this.open || !this.alive) return;

    this.open = true;
    this.target.active = true;
    if (this.armorMesh) this.armorMesh.visible = false;
    if (this.armorTrim) this.armorTrim.visible = false;
    this.effects.ring(this.x, this.z, '#cbd5e1');
  }

  /**
   * Ridisegna l'etichetta HP se serve: una volta per frame (Level.flushHud) e
   * solo quando la percentuale cambia davvero.
   */
  flushLabel() {
    if (!this.labelDirty) return;
    this.labelDirty = false;

    const text = formatHpPercent(this.hp, this.maxHp);
    this.label.visible = this.hp < this.maxHp;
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

  update(dt, elapsed, crowdZ = null, crowdCount = null) {
    if (!this.alive) return;

    // La corazza si apre quando la folla entra nel raggio utile: prima di
    // allora i proiettili non hanno bersaglio (target.active è false).
    if (!this.open && Number.isFinite(crowdZ) && this.z - crowdZ <= this.armorDistance) {
      if (this.armorHp && Number.isFinite(crowdCount)) this.setMaxHp(this.armorHp(crowdCount));
      this.openArmor();
    }

    this.hitFlash = Math.max(0, this.hitFlash - dt);
    const bump = 1 + this.hitFlash * 2.2;
    this.group.scale.set(bump, 1 + this.hitFlash * 1.4, bump);
    this.ring.rotation.z = elapsed * 1.2;
    this.label.position.y = 2.75 + Math.sin(elapsed * 2.5) * 0.05;
    this.symbol.rotation.y = elapsed * (this.open ? 2.2 : 0.7);
    // Simbolo e cartellino "×2" oscillano insieme: una sola sinusoide, con il
    // cartellino un filo più in basso.
    const bob = Math.sin(elapsed * 2.2) * 0.06;
    this.symbol.position.y = 2.05 + bob;
    if (this.premiumBadge) this.premiumBadge.position.y = 2.02 + bob;
  }
}
