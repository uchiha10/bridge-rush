/**
 * crowd.js — La folla giocabile.
 *
 * - `position` è il centro della squadra (avanza lungo Z, si sposta su X).
 * - I soldati sono mesh riciclate disposte in una formazione circolare
 *   compatta (spirale a angolo aureo) attorno al centro.
 * - Il numero vero (`count`) può superare le mesh visibili: il limite
 *   `maxVisibleSoldiers` protegge le prestazioni, il totale resta nel label.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { LabelSprite, clamp, lerp, easeOutCubic, mergeColored } from './utils.js';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Tre toni di divisa, alternati fra i soldati per non avere un blocco unico. */
const BODY_COLORS = ['#2563eb', '#3b82f6', '#60a5fa'];

/** Corpo del soldato: è l'unico pezzo che cambia con il tono della divisa. */
const SOLDIER_BODY = new THREE.CapsuleGeometry(0.23, 0.48, 4, 10);

/** Pezzi uguali per tutti i soldati: le geometrie si creano una volta sola. */
const UNIFORM_PARTS = [
  // Casco: mezza sfera schiacciata sopra la testa.
  {
    geometry: new THREE.SphereGeometry(0.2, 10, 8),
    color: '#1e3a8a',
    position: [0, 1.1, 0],
    scale: [1, 0.6, 1],
  },
  // Visiera verso +Z (direzione di marcia).
  { geometry: new THREE.BoxGeometry(0.26, 0.09, 0.06), color: '#1e293b', position: [0, 1.04, 0.17] },
  { geometry: new THREE.SphereGeometry(0.095, 8, 6), color: '#1e40af', position: [0.225, 0.82, 0] },
  { geometry: new THREE.SphereGeometry(0.095, 8, 6), color: '#1e40af', position: [-0.225, 0.82, 0] },
  // Cintura: un anello attorno al corpo (raggio appena più grande), così si
  // vede da ogni lato. Un cubo restava dentro il corpo e spariva da dietro.
  {
    geometry: new THREE.CylinderGeometry(0.245, 0.245, 0.055, 12, 1, true),
    color: '#111827',
    position: [0, 0.4, 0],
  },
  // Zaino alto sul dorso, così la cintura resta scoperta.
  { geometry: new THREE.BoxGeometry(0.28, 0.3, 0.17), color: '#1d4ed8', position: [0, 0.68, -0.22] },
  { geometry: new THREE.BoxGeometry(0.1, 0.1, 0.5), color: '#1e293b', position: [0.18, 0.6, 0.3] },
];

/**
 * La divisa di un soldato in una sola geometria, col colore di ogni pezzo nei
 * vertici. La testa sta fuori, con un materiale suo: con l'emissione unica
 * della divisa la pelle diventava grigia.
 */
function buildUniform(bodyColor) {
  return mergeColored([
    { geometry: SOLDIER_BODY, color: bodyColor, position: [0, 0.47, 0] },
    ...UNIFORM_PARTS,
  ]);
}

/** Offset locali (x, z) dei soldati in una spirale circolare compatta. */
function buildFormation(count, cfg) {
  const points = [];
  let naturalRadius = 0;

  for (let i = 0; i < count; i += 1) {
    const radius = cfg.spacing * Math.sqrt(i);
    const angle = i * GOLDEN_ANGLE;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    naturalRadius = Math.max(naturalRadius, radius);
    points.push(new THREE.Vector2(x, z));
  }

  // La formazione cresce con la radice del numero, ma resta dentro maxRadius.
  const wantedRadius = Math.min(cfg.maxRadius, 0.55 + 0.36 * Math.sqrt(count));
  const scale = naturalRadius > 0.0001 ? Math.min(1, wantedRadius / naturalRadius) : 1;
  for (const point of points) point.multiplyScalar(scale);

  return { points, radius: naturalRadius * scale };
}

export class Crowd {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    // Il gruppo è direttamente la posizione della folla (x, 0, z).
    this.position = this.group.position;

    this.count = 0;
    this.visibleCount = 0;
    this.targetX = 0;
    this.radius = 0.5;
    this.soldiers = [];

    /* ----------------------------- soldati ------------------------------ */
    // Tre geometrie, una per tono di divisa: il colore è nei vertici.
    this.soldierGeometry = BODY_COLORS.map((color) => buildUniform(color));
    this.soldierMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      // Un filo di emissione: di notte le divise restano leggibili sul ponte
      // scuro senza aggiungere luci alla scena.
      emissive: '#0a1730',
      emissiveIntensity: 0.4,
      roughness: 0.5,
      metalness: 0.15,
    });
    // Testa e pelle: materiale a parte, caldo, senza la tinta blu della divisa.
    this.headGeometry = new THREE.SphereGeometry(0.185, 12, 10);
    // L'emissione è calda e un po' alta: la luce della notte è blu e senza
    // questa la faccia andava al viola.
    this.headMaterial = new THREE.MeshStandardMaterial({
      color: '#ffd9b3',
      emissive: '#4a2410',
      emissiveIntensity: 0.45,
      roughness: 0.85,
    });

    /* ------------------------- ombra e contatore ------------------------ */
    // Ombra "morbida" con gradiente radiale: senza il bordo netto del cerchio
    // pieno, che a schermo sembrerebbe una banda grigia sul ponte.
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const shadowContext = shadowCanvas.getContext('2d');
    const shadowGradient = shadowContext.createRadialGradient(64, 64, 4, 64, 64, 62);
    shadowGradient.addColorStop(0, 'rgba(15, 23, 42, 0.34)');
    shadowGradient.addColorStop(0.55, 'rgba(15, 23, 42, 0.18)');
    shadowGradient.addColorStop(1, 'rgba(15, 23, 42, 0)');
    shadowContext.fillStyle = shadowGradient;
    shadowContext.fillRect(0, 0, 128, 128);

    const shadowTexture = new THREE.CanvasTexture(shadowCanvas);
    shadowTexture.colorSpace = THREE.SRGBColorSpace;

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        depthWrite: false,
      })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.03;
    this.group.add(this.shadow);

    this.label = new LabelSprite({ height: 1.15, background: 'rgba(15, 23, 42, 0.88)' });
    this.label.position.set(0, 2.6, 0);
    this.group.add(this.label);

    this.reset(CONFIG.crowd.startCount);
  }

  /* ------------------------------------------------------------------ */
  /* Stato                                                               */
  /* ------------------------------------------------------------------ */

  reset(count) {
    this.group.position.set(0, 0, 0);
    this.targetX = 0;
    this.count = clamp(Math.floor(count), 0, CONFIG.crowd.maxCount);

    for (const soldier of this.soldiers) {
      soldier.group.visible = false;
      soldier.appear = 0;
      soldier.initialized = false;
    }

    this.refreshFormation();
  }

  /** Imposta il numero totale (0..maxCount) e ricostruisce la formazione. */
  setCount(value) {
    const next = clamp(Math.floor(value), 0, CONFIG.crowd.maxCount);
    if (next === this.count) return this.count;
    this.count = next;
    this.refreshFormation();
    return this.count;
  }

  refreshFormation() {
    const cfg = CONFIG.crowd;
    const visible = Math.min(this.count, cfg.maxVisibleSoldiers);
    this.visibleCount = visible;

    while (this.soldiers.length < visible) {
      this.soldiers.push(this.createSoldier(this.soldiers.length));
    }

    const { points, radius } = buildFormation(visible, cfg);

    for (let i = 0; i < this.soldiers.length; i += 1) {
      const soldier = this.soldiers[i];
      const isVisible = i < visible;

      if (soldier.group.visible !== isVisible) {
        soldier.group.visible = isVisible;
        if (isVisible) {
          soldier.appear = 0;
        } else {
          // Quando torna visibile, riparte dalla posizione corretta della formazione.
          soldier.initialized = false;
        }
      }
      if (!isVisible) continue;

      soldier.target.copy(points[i]);
      if (!soldier.initialized) {
        soldier.group.position.set(points[i].x, 0, points[i].y);
        soldier.initialized = true;
      }
    }

    this.radius = radius + 0.5;

    this.label.setText(String(this.count));
    // Se il badge è sfumato dal santuario, un cambio di conteggio non deve
    // farlo riapparire per un frame.
    this.label.visible = this.label.material.opacity > 0.01;
    this.label.position.y = 2.55 + radius * 0.3;

    const shadowSize = Math.max(2.2, (radius + 0.9) * 2);
    this.shadow.scale.set(shadowSize, shadowSize, 1);
  }

  createSoldier(index) {
    const group = new THREE.Group();

    // Due mesh per soldato: divisa e testa. La geometria della divisa cambia
    // solo per il tono.
    const geometry = this.soldierGeometry[index % this.soldierGeometry.length];
    const head = new THREE.Mesh(this.headGeometry, this.headMaterial);
    head.position.y = 1.04;
    group.add(new THREE.Mesh(geometry, this.soldierMaterial), head);
    this.group.add(group);

    return {
      group,
      target: new THREE.Vector2(0, 0),
      appear: 0,
      initialized: false,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Aggiornamento                                                       */
  /* ------------------------------------------------------------------ */

  update(dt, elapsed) {
    const cfg = CONFIG.crowd;
    const limit = CONFIG.bridge.deckWidth / 2 - cfg.edgeMargin;

    // Segue il target impostato dal drag con un leggero smoothing.
    this.targetX = clamp(this.targetX, -limit, limit);
    const follow = 1 - Math.exp(-cfg.followSmoothing * dt);
    this.position.x = clamp(lerp(this.position.x, this.targetX, follow), -limit, limit);

    const smoothing = 1 - Math.exp(-10 * dt);

    for (let i = 0; i < this.visibleCount; i += 1) {
      const soldier = this.soldiers[i];
      soldier.appear = Math.min(1, soldier.appear + dt * 5);
      const appearEase = easeOutCubic(soldier.appear);
      const bob = Math.sin(elapsed * 7 + i * 1.7) * 0.045;

      soldier.group.position.x = lerp(soldier.group.position.x, soldier.target.x, smoothing);
      soldier.group.position.z = lerp(soldier.group.position.z, soldier.target.y, smoothing);
      soldier.group.position.y = bob + (1 - appearEase) * -0.5;
      soldier.group.scale.setScalar(Math.max(0.001, appearEase));
      soldier.group.rotation.z = Math.sin(elapsed * 6 + i) * 0.05;
    }
  }

  /**
   * Opacità del conteggio 3D sopra la folla (0 = nascosto). Serve al
   * santuario: con la camera inquadrata sul cancello il badge coprirebbe i
   * cartelli delle reliquie. Il numero resta sempre nella pill dell'HUD.
   */
  setLabelOpacity(value) {
    const opacity = clamp(value, 0, 1);
    this.label.material.opacity = opacity;
    this.label.visible = opacity > 0.01 && this.count > 0;
  }

  /* ------------------------------------------------------------------ */
  /* Helper per il combattimento                                         */
  /* ------------------------------------------------------------------ */

  /** Posizione di tiro del soldato `index` (0..visibleCount-1), scritta in `out`. */
  getFiringPoint(index, out) {
    const soldier = this.soldiers[index];
    return out.set(
      this.position.x + soldier.group.position.x,
      0.84,
      this.position.z + soldier.group.position.z
    );
  }
}
