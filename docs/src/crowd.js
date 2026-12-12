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
import { LabelSprite, clamp, lerp, easeOutCubic } from './utils.js';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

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

    /* ----------------------------- materiali ---------------------------- */
    this.geometry = {
      body: new THREE.CapsuleGeometry(0.23, 0.48, 4, 10),
      head: new THREE.SphereGeometry(0.185, 12, 10),
      gun: new THREE.BoxGeometry(0.1, 0.1, 0.5),
      pack: new THREE.BoxGeometry(0.3, 0.32, 0.16),
      visor: new THREE.BoxGeometry(0.26, 0.09, 0.06),
    };

    this.material = {
      // Un filo di emissione: di notte le divise restano leggibili sul ponte
      // scuro senza aggiungere luci alla scena.
      bodies: [
        new THREE.MeshStandardMaterial({
          color: '#2563eb',
          emissive: '#1e40af',
          emissiveIntensity: 0.35,
          roughness: 0.5,
          metalness: 0.15,
        }),
        new THREE.MeshStandardMaterial({
          color: '#3b82f6',
          emissive: '#1e40af',
          emissiveIntensity: 0.35,
          roughness: 0.5,
          metalness: 0.15,
        }),
        new THREE.MeshStandardMaterial({
          color: '#60a5fa',
          emissive: '#1d4ed8',
          emissiveIntensity: 0.35,
          roughness: 0.5,
          metalness: 0.15,
        }),
      ],
      head: new THREE.MeshStandardMaterial({ color: '#ffd9b3', roughness: 0.8 }),
      dark: new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.4 }),
      pack: new THREE.MeshStandardMaterial({
        color: '#1d4ed8',
        emissive: '#172554',
        emissiveIntensity: 0.4,
        roughness: 0.7,
      }),
    };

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

    const body = new THREE.Mesh(this.geometry.body, this.material.bodies[index % 3]);
    body.position.y = 0.47;

    const head = new THREE.Mesh(this.geometry.head, this.material.head);
    head.position.y = 1.04;

    // Visiera verso +Z (direzione di marcia): la camera è dietro, quindi
    // si vede soprattutto lo zaino. Dettagli piccoli ma leggibili.
    const visor = new THREE.Mesh(this.geometry.visor, this.material.dark);
    visor.position.set(0, 1.06, 0.16);

    const pack = new THREE.Mesh(this.geometry.pack, this.material.pack);
    pack.position.set(0, 0.62, -0.22);

    const gun = new THREE.Mesh(this.geometry.gun, this.material.dark);
    gun.position.set(0.18, 0.6, 0.3);

    group.add(body, head, visor, pack, gun);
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
