/**
 * boss.js — Boss gigante a fine ponte.
 *
 * - Tre fasi in base agli HP: cambiano colore, frequenza e numero di corsie.
 * - Slam telegrafato: una o due corsie si accendono, poi colpiscono la folla
 *   con un danno percentuale. La corsia libera è sempre una.
 * - Dal livello `CONFIG.boss.aimFromLevel` lo slam punta anche la corsia della
 *   folla, e chi lo incassa resta steso `CONFIG.boss.stunSeconds` senza
 *   sparare: restare fermi non è più una strategia.
 * - Dopo ogni slam il core si espone per pochi secondi: è un bersaglio
 *   separato e più piccolo, e i colpi che lo centrano fanno danno ×3.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { LabelSprite, formatCompact, formatHpPercent, glowSprite, lerp, markShared, mergeColored } from './utils.js';

/**
 * Pezzi del boss che non si muovono, fusi una volta sola e riusati da ogni
 * livello: una geometria per gruppo, con il colore di ogni pezzo nei vertici.
 *
 * - `body`: corpo e testa, senza colore per vertice: a tingerli è il materiale,
 *   che cambia colore a ogni fase (vedi setPhase).
 * - `details`: pancia, mascella, corna, spalline con spuntoni, zampe, denti e
 *   sopracciglia. Il colore è quello vero, non cambia mai.
 * - `eyes`: i due occhi accesi.
 * - `bodyRim`, `armRim`: i gusci accesi, appena più grandi dei pezzi.
 *
 * Le braccia restano fuori: si alzano durante il colpo, quindi restano due mesh.
 */
const BOSS = (() => {
  const dark = '#4c0f16';
  const horn = '#fde68a';

  // Corpo e testa: le stesse due geometrie servono anche ai gusci accesi.
  const bodyShape = new THREE.CapsuleGeometry(1.45, 2.2, 8, 18);
  const headShape = new THREE.SphereGeometry(1.05, 20, 16);

  const body = mergeColored([
    { geometry: bodyShape, position: [0, 2.55, 0] },
    { geometry: headShape, position: [0, 5.15, 0] },
  ]);

  const bodyRim = mergeColored([
    { geometry: bodyShape, position: [0, 2.55, 0], scale: [1.04, 1.04, 1.04] },
    { geometry: headShape, position: [0, 5.15, 0], scale: [1.05, 1.05, 1.05] },
  ]);

  const details = mergeColored([
    // Pancia
    {
      geometry: new THREE.SphereGeometry(1.5, 20, 16),
      color: dark,
      position: [0, 2.6, -0.18],
      scale: [1, 0.86, 0.92],
    },
    // Mascella
    { geometry: new THREE.BoxGeometry(1.1, 0.34, 0.6), color: dark, position: [0, 4.7, -0.85] },
    ...[-1, 1].flatMap((side) => [
      // Corna
      {
        geometry: new THREE.ConeGeometry(0.3, 1.2, 8),
        color: horn,
        position: [side * 0.72, 6.05, -0.1],
        rotation: [0, 0, side * -0.38],
      },
      // Spalline, con uno spuntone che sporge verso l'alto.
      { geometry: new THREE.SphereGeometry(0.85, 16, 12), color: dark, position: [side * 1.55, 4.0, 0] },
      {
        geometry: new THREE.ConeGeometry(0.16, 0.46, 7),
        color: horn,
        position: [side * 1.92, 4.5, 0],
        rotation: [0, 0, side * -0.5],
      },
      // Zampe
      { geometry: new THREE.CapsuleGeometry(0.5, 0.85, 4, 12), color: dark, position: [side * 0.78, 0.72, 0] },
      // Sopracciglio, inclinato verso il centro: faccia arrabbiata.
      {
        geometry: new THREE.BoxGeometry(0.72, 0.16, 0.22),
        color: dark,
        position: [side * 0.45, 5.62, -0.86],
        rotation: [0, 0, side * 0.28],
      },
    ]),
    // Denti davanti alla mascella (z più avanti del suo bordo), appesi in giù.
    ...[-0.3, -0.1, 0.1, 0.3].map((x) => ({
      geometry: new THREE.ConeGeometry(0.1, 0.3, 5),
      color: '#fef3c7',
      position: [x, 4.66, -1.18],
      rotation: [Math.PI, 0, 0],
    })),
  ]);

  const eyeShape = new THREE.SphereGeometry(0.19, 12, 10);
  const eyes = mergeColored([
    { geometry: eyeShape, position: [0.4, 5.28, -0.96] },
    { geometry: eyeShape, position: [-0.4, 5.28, -0.96] },
  ]);

  // Braccio e suo guscio usano la stessa capsula: il guscio è solo un po' più
  // grande, e la scala la mette la mesh (vedi il costruttore).
  const armShape = new THREE.CapsuleGeometry(0.42, 1.5, 4, 12);

  return {
    body,
    bodyRim,
    details,
    eyes,
    armShape,
    detailMaterial: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.58,
      metalness: 0.18,
      // Rosso cupo di fondo: i dettagli non spariscono controluce.
      emissive: '#1a0508',
      emissiveIntensity: 0.35,
    }),
  };
})();

// Frecce a terra delle corsie: puntano verso l'impatto (+Z). Sono bianche,
// quindi la corsia si legge anche senza distinguere il rosso dai colori vicini.
const LANE_ARROW = (() => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.9, 0.55);
  shape.lineTo(0, -0.55);
  shape.lineTo(0.9, 0.55);
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
})();

// Geometrie di modulo: restano fra i livelli.
markShared(BOSS.body, BOSS.bodyRim, BOSS.details, BOSS.eyes, BOSS.armShape, LANE_ARROW);

export class Boss {
  constructor(parent, { z, hp, level = 1, effects, onDamage, onDefeated, onWeakPoint }) {
    this.z = z;
    // Da `aimFromLevel` lo slam punta la corsia della folla (vedi
    // `aimedPattern`). Il livello 1 e 2 restano come prima: si sta imparando.
    this.aim = level >= CONFIG.boss.aimFromLevel;
    this.maxHp = hp;
    this.hp = hp;
    this.alive = true;
    this.hitFlash = 0;
    this.deathTime = 0;
    this.effects = effects;
    this.onDamage = onDamage;
    this.onDefeated = onDefeated;
    this.onWeakPoint = onWeakPoint;

    this.phase = 1;
    this.attack = null;
    this.attackPattern = 0;
    this.attackCooldown = CONFIG.boss.firstAttackDelay;
    this.wasActive = false;
    this.weakPointOpen = false;
    this.weakPointTimer = 0;
    // Posizione X locale del core: 0 quando è chiuso, spostata verso la corsia
    // dell'ultimo slam quando si apre (CONFIG.boss.coreLaneOffset).
    this.coreTargetX = 0;

    this.group = new THREE.Group();
    this.group.position.set(0, 0, z);
    parent.add(this.group);

    const bodyMaterial = new THREE.MeshStandardMaterial({ color: '#a81c28', roughness: 0.45 });
    const eyeMaterial = new THREE.MeshStandardMaterial({
      color: '#fff7b0',
      emissive: '#facc15',
      emissiveIntensity: 2,
      roughness: 0.3,
    });

    this.bodyMaterial = bodyMaterial;
    this.eyeMaterial = eyeMaterial;

    // Corpo, dettagli e occhi: tre mesh invece di una per pezzo. Il corpo cambia
    // colore a ogni fase, i dettagli no.
    this.group.add(
      new THREE.Mesh(BOSS.body, bodyMaterial),
      new THREE.Mesh(BOSS.details, BOSS.detailMaterial),
      new THREE.Mesh(BOSS.eyes, eyeMaterial)
    );

    // Bordi accesi: un guscio appena più grande, visto da dentro e in somma.
    // Costa un disegno per pezzo e stacca il boss dal fondo notturno senza
    // aggiungere luci.
    const rimMaterial = new THREE.MeshBasicMaterial({
      color: '#ff4d5e',
      side: THREE.BackSide,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    // L'opacità la imposta setPhase da CONFIG.boss.phases[].rimOpacity, che
    // viene chiamato in fondo al costruttore: qui non serve un valore.
    this.rimMaterial = rimMaterial;

    this.group.add(new THREE.Mesh(BOSS.bodyRim, rimMaterial));

    // Braccia: sono le uniche parti che si muovono (alzano il colpo), quindi
    // restano una mesh per lato, con il loro guscio acceso.
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(BOSS.armShape, bodyMaterial);
      arm.position.set(side * 2.15, 2.75, 0);
      arm.rotation.z = side * 0.3;

      const armRim = new THREE.Mesh(BOSS.armShape, rimMaterial);
      armRim.position.copy(arm.position);
      armRim.rotation.copy(arm.rotation);
      armRim.scale.setScalar(1.08);

      this.group.add(arm, armRim);

      if (side < 0) this.armLeft = arm;
      else this.armRight = arm;
    }

    this.createLaneTelegraphs(parent);
    this.createCore();

    // Etichetta in mondo: percentuale, come i barili. Gli HP assoluti ai
    // livelli alti arrivano al milione e diventano illeggibili da lontano;
    // i valori precisi restano nella barra HP dell'HUD.
    this.label = new LabelSprite({ height: 1.0, background: 'rgba(127, 29, 29, 0.94)' });
    this.labelText = formatHpPercent(this.hp, this.maxHp);
    this.label.setText(this.labelText);
    // Al 100% il numero non dice nulla: compare dopo il primo colpo.
    this.label.visible = false;
    // Un colpo per proiettile: etichetta e barra si aggiornano nel flush di
    // fine frame (flushHud), non a ogni hit.
    this.hpDirty = false;
    this.label.position.y = 7.7;
    this.group.add(this.label);

    this.phaseLabel = new LabelSprite({
      height: 0.6,
      background: 'rgba(127, 29, 29, 0.94)',
    });
    this.phaseLabel.position.y = 8.9;
    this.group.add(this.phaseLabel);

    this.setPhase(1, false);

    this.target = {
      x: 0,
      z,
      radius: CONFIG.boss.radius,
      // Diventa colpibile solo quando la folla entra nell'arena (vedi Level).
      active: false,
      hit: (damage) => this.hit(damage),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Costruzione                                                         */
  /* ------------------------------------------------------------------ */

  /** Decal rossi a terra: uno per corsia, aggiunti al livello (non al boss). */
  createLaneTelegraphs(parent) {
    const { laneCenters, laneWidth, laneDepth } = CONFIG.boss;
    const laneZ = this.z - 8.0;

    this.laneMeshes = {};
    this.laneEdges = {};
    this.laneArrows = {};
    for (const [name, x] of Object.entries(laneCenters)) {
      // Rosso più scuro del bordo: sull'impalcato chiaro la tinta risalta
      // anche quando l'opacità scende nel punto basso del battito.
      const material = new THREE.MeshBasicMaterial({
        color: '#dc2626',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(laneWidth - 0.12, laneDepth),
        material
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.055, laneZ);
      mesh.renderOrder = 3;
      mesh.visible = false;
      parent.add(mesh);
      this.laneMeshes[name] = mesh;

      // Bordi luminosi: il solo decal rosso al 15-20% si perde sul ponte
      // chiaro, soprattutto con la folla che ci passa sopra. I due fili
      // laterali rendono la corsia leggibile anche mentre ci si sposta.
      const edges = [];
      for (const side of [-1, 1]) {
        const edgeMaterial = new THREE.MeshBasicMaterial({
          color: '#dc2626',
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });

        const edge = new THREE.Mesh(
          new THREE.PlaneGeometry(0.26, laneDepth),
          edgeMaterial
        );
        edge.rotation.x = -Math.PI / 2;
        edge.position.set(x + side * (laneWidth / 2 - 0.13), 0.06, laneZ);
        edge.renderOrder = 4;
        edge.visible = false;
        parent.add(edge);
        edges.push(edge);
      }
      this.laneEdges[name] = edges;

      // Tre frecce bianche lungo la corsia: danno una forma all'avviso, non
      // solo un colore, e pulsano insieme ai bordi durante il telegrafo.
      const arrowMaterial = new THREE.MeshBasicMaterial({
        color: '#f8fafc',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const arrows = [];
      for (const offset of [-4.4, 0, 4.4]) {
        const arrow = new THREE.Mesh(LANE_ARROW, arrowMaterial);
        arrow.position.set(x, 0.065, laneZ + offset);
        arrow.renderOrder = 5;
        arrow.visible = false;
        parent.add(arrow);
        arrows.push(arrow);
      }
      this.laneArrows[name] = { material: arrowMaterial, meshes: arrows };
    }
  }

  /** Mostra/nasconde una corsia (riempimento + bordi + frecce). */
  setLaneVisible(name, visible) {
    this.laneMeshes[name].visible = visible;
    for (const edge of this.laneEdges[name]) edge.visible = visible;
    for (const arrow of this.laneArrows[name].meshes) arrow.visible = visible;
  }

  /** Opacità di riempimento, bordi e frecce: i segnali restano più accesi del decal. */
  setLaneGlow(name, fillOpacity, edgeOpacity) {
    this.laneMeshes[name].material.opacity = fillOpacity;
    for (const edge of this.laneEdges[name]) edge.material.opacity = edgeOpacity;
    this.laneArrows[name].material.opacity = edgeOpacity;
  }

  /** Core sul petto, sempre visibile ma luminoso solo quando è esposto. */
  createCore() {
    this.coreMaterial = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#fbbf24',
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.1,
    });

    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.46, 20, 16), this.coreMaterial);
    this.core.position.set(0, 3.05, -1.48);
    this.group.add(this.core);

    this.coreRingMaterial = new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.coreRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.06, 8, 24),
      this.coreRingMaterial
    );
    this.coreRing.position.copy(this.core.position);
    this.group.add(this.coreRing);

    // Alone sul core: figlio del core, così segue lo spostamento di corsia e la
    // scala che si apre quando il punto debole è esposto.
    this.coreGlow = glowSprite('#fbbf24', 2.4, 0.4);
    this.core.add(this.coreGlow);

    // Bersaglio separato: i proiettili lo controllano prima del corpo.
    this.coreTarget = {
      x: 0,
      z: this.z - 1.4,
      radius: CONFIG.boss.weakPointRadius,
      active: false,
      hit: (damage) => this.hitCore(damage),
    };
  }

  /* ------------------------------------------------------------------ */
  /* Danno e fasi                                                        */
  /* ------------------------------------------------------------------ */

  get phaseConfig() {
    return CONFIG.boss.phases[this.phase - 1];
  }

  hit(damage) {
    if (!this.alive) return;

    this.hp = Math.max(0, this.hp - damage);
    this.hitFlash = 0.07;
    this.hpDirty = true;

    if (this.hp <= 0) {
      this.die();
      return;
    }

    const ratio = this.hp / this.maxHp;
    const [phase2, phase3] = CONFIG.boss.phaseThresholds;
    const nextPhase = ratio > phase2 ? 1 : ratio > phase3 ? 2 : 3;
    if (nextPhase !== this.phase) this.setPhase(nextPhase);
  }

  /**
   * Riscrive gli HP quando il boss viene ingaggiato: la folla con cui si
   * arriva davvero allo scontro entra nella scala degli HP (vedi bossHp).
   * Il boss è ancora intatto, quindi hp e maxHp tornano uguali (100%).
   */
  setMaxHp(hp) {
    this.maxHp = Math.max(1, Math.round(hp));
    this.hp = this.maxHp;
    this.hpDirty = true;
  }

  /**
   * Aggiorna etichetta e barra HP con lo stato attuale: la chiama Level una
   * volta per frame, così una salva da 48 colpi non ridisegna il canvas 48
   * volte né scrive 48 volte nel DOM. Il testo in mondo si ridisegna solo
   * quando la percentuale intera cambia: molti colpi lo lasciano identico.
   * I valori assoluti restano nella barra HP dell'HUD, che riceve `onDamage`.
   */
  flushHud() {
    if (!this.hpDirty) return;
    this.hpDirty = false;

    const text = formatHpPercent(this.hp, this.maxHp);
    this.label.visible = this.hp < this.maxHp;
    if (text !== this.labelText) {
      this.labelText = text;
      this.label.setText(text);
    }

    this.onDamage?.(this.hp, this.maxHp);
  }

  /** Un colpo che centra il core aperto vale il moltiplicatore. */
  hitCore(damage) {
    if (!this.alive || !this.weakPointOpen) return;
    this.hit(Math.round(damage * CONFIG.boss.weakPointMultiplier));
  }

  setPhase(phase, announce = true) {
    const changed = phase !== this.phase;
    this.phase = phase;
    const config = this.phaseConfig;

    this.bodyMaterial.color.set(config.color);
    this.bodyMaterial.emissive.set(config.color);
    this.bodyMaterial.emissiveIntensity = config.glow;
    this.rimMaterial.opacity = config.rimOpacity;
    this.eyeMaterial.emissiveIntensity = 2 + phase * 0.6;
    this.phaseLabel.setText(config.name);

    if (!changed) return;

    this.attackPattern = 0;
    if (!this.attack) {
      this.attackCooldown = Math.min(this.attackCooldown, config.attackInterval);
    }

    if (announce) {
      this.effects.ring(0, this.z, config.color);
      this.effects.popup(config.name, 0, 7.2, this.z, {
        background: 'rgba(127, 29, 29, 0.95)',
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Punto debole                                                        */
  /* ------------------------------------------------------------------ */

  openWeakPoint() {
    if (!this.alive) return;

    // Il core si apre dove il boss ha appena colpito: chi è rimasto fermo nella
    // corsia libera non lo centra più e deve riposizionarsi per sfruttare il
    // moltiplicatore. Con due corsie attaccate si usa il loro centro.
    const lanes = this.attack?.lanes ?? [];
    const right = CONFIG.boss.laneCenters.right || 1;
    const laneX = lanes.length
      ? lanes.reduce((sum, name) => sum + CONFIG.boss.laneCenters[name], 0) / lanes.length
      : 0;
    this.coreTargetX = (laneX / right) * CONFIG.boss.coreLaneOffset;

    this.weakPointOpen = true;
    this.weakPointTimer = CONFIG.boss.weakPointDuration;
    this.coreTarget.active = true;
    this.coreMaterial.color.set('#fde68a');
    this.coreMaterial.emissiveIntensity = 3.2;
    this.coreRingMaterial.opacity = 0.95;
    this.coreGlow.material.opacity = 0.85;
    this.core.scale.setScalar(1.25);

    this.effects.popup('PUNTO DEBOLE', this.coreTargetX, 4.4, this.z - 1.5, {
      background: 'rgba(217, 119, 6, 0.95)',
    });
    this.onWeakPoint?.();
  }

  closeWeakPoint() {
    this.weakPointOpen = false;
    this.weakPointTimer = 0;
    // Chiuso, il core rientra al centro: il prossimo slam lo sposterà di
    // nuovo, così lo spostamento si vede ogni volta e non solo la prima.
    this.coreTargetX = 0;
    this.coreTarget.active = false;
    this.coreMaterial.color.set('#f59e0b');
    this.coreMaterial.emissiveIntensity = 0.35;
    this.coreRingMaterial.opacity = 0.3;
    this.coreGlow.material.opacity = 0.3;
    this.core.scale.setScalar(0.82);
  }

  /* ------------------------------------------------------------------ */
  /* Attacchi a corsia                                                   */
  /* ------------------------------------------------------------------ */

  /** Nome della corsia più vicina alla X della folla. */
  laneForX(x) {
    let best = 'center';
    let bestDistance = Infinity;
    for (const [name, laneX] of Object.entries(CONFIG.boss.laneCenters)) {
      const distance = Math.abs(x - laneX);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = name;
      }
    }
    return best;
  }

  /**
   * Corsie dello slam. Con `aim` la corsia della folla entra sempre
   * nell'attacco: se il pattern non la prevede si sostituisce la sua ultima
   * corsia, così almeno una resta libera (i pattern ne coprono al massimo due
   * su tre). Chi si sposta esce sempre; chi resta fermo viene preso ogni volta.
   */
  aimedPattern(pattern, crowd) {
    if (!this.aim || !crowd) return pattern.slice();
    const lane = this.laneForX(crowd.position.x);
    if (pattern.includes(lane)) return pattern.slice();
    const aimed = pattern.slice(0, -1);
    aimed.push(lane);
    return aimed.length ? aimed : [lane];
  }

  startAttack(crowd = null) {
    const config = this.phaseConfig;
    const base = config.patterns[this.attackPattern % config.patterns.length];
    this.attackPattern += 1;
    const pattern = this.aimedPattern(base, crowd);

    this.attack = {
      lanes: pattern.slice(),
      phase: this.phase,
      time: 0,
      impact: false,
    };

    for (const name of Object.keys(this.laneMeshes)) {
      const active = pattern.includes(name);
      this.setLaneVisible(name, active);
      this.setLaneGlow(name, active ? 0.26 : 0, active ? 0.85 : 0);
    }
  }

  endAttack() {
    this.attack = null;
    this.hideLanes();
  }

  cancelAttack() {
    this.attack = null;
    this.hideLanes();
    this.closeWeakPoint();
  }

  hideLanes() {
    for (const name of Object.keys(this.laneMeshes)) {
      this.setLaneGlow(name, 0, 0);
      this.setLaneVisible(name, false);
    }
  }

  resolveAttack(config, crowd, game) {
    const laneHalf = CONFIG.boss.laneWidth / 2;
    const hit = this.attack.lanes.some((name) => {
      const laneX = CONFIG.boss.laneCenters[name];
      return Math.abs(crowd.position.x - laneX) <= laneHalf;
    });

    for (const name of this.attack.lanes) {
      this.effects.ring(CONFIG.boss.laneCenters[name], this.z - 8.0, '#ef4444');
    }

    if (!hit) return;

    const amount = Math.max(
      config.minDamage,
      Math.round(crowd.count * config.damageFraction)
    );
    game.damageCrowd(
      amount,
      { x: crowd.position.x, z: crowd.position.z },
      `-${formatCompact(amount)}`,
      'boss'
    );
    // Slam incassato: la folla finisce a terra e per un momento non spara.
    // Chi schiva non lo prende, quindi la penalità non tocca il gioco pulito.
    game.stunCrowd?.(CONFIG.boss.stunSeconds);
  }

  updateCombat(dt, elapsed, crowd, game) {
    // Il core scivola (mesh, anello e bersaglio insieme): muovere solo la mesh
    // lascerebbe i colpi agganciati alla vecchia posizione.
    const slide = 1 - Math.exp(-8 * dt);
    this.core.position.x = lerp(this.core.position.x, this.coreTargetX, slide);
    this.coreRing.position.x = this.core.position.x;
    this.coreTarget.x = this.group.position.x + this.core.position.x;

    if (this.weakPointOpen) {
      this.weakPointTimer -= dt;
      const pulse = 1.18 + Math.sin(elapsed * 12) * 0.12;
      this.core.scale.setScalar(pulse);
      this.coreRing.rotation.z += dt * 2.5;
      this.coreRing.scale.setScalar(1 + Math.sin(elapsed * 8) * 0.06);

      if (this.weakPointTimer <= 0) this.closeWeakPoint();
    } else {
      this.core.scale.setScalar(0.82 + Math.sin(elapsed * 2) * 0.02);
      this.coreRing.rotation.z += dt * 0.6;
    }

    if (this.attack) {
      const attack = this.attack;
      const config = CONFIG.boss.phases[attack.phase - 1];
      attack.time += dt;

      if (attack.time < config.telegraph) {
        const beat = Math.sin(attack.time * 20);
        const pulse = 0.34 + beat * 0.08;
        const edgePulse = 0.85 + beat * 0.1;
        for (const name of attack.lanes) {
          this.setLaneGlow(name, pulse, edgePulse);
        }
      } else {
        for (const name of attack.lanes) {
          this.setLaneGlow(name, 0.58, 0.95);
        }

        if (!attack.impact) {
          attack.impact = true;
          this.resolveAttack(config, crowd, game);

          // Se lo slam ha azzerato la folla, handleGameOver ha già annullato
          // l'attacco: non riaprire il core e non continuare a usarlo.
          if (this.attack !== attack || game.state !== 'playing') return;
          this.openWeakPoint();
        }

        if (this.attack !== attack) return;
        if (attack.time >= config.telegraph + CONFIG.boss.impactDuration) {
          this.endAttack();
          this.attackCooldown = this.phaseConfig.attackInterval;
        }
      }
      return;
    }

    this.attackCooldown -= dt;
    if (this.attackCooldown <= 0) this.startAttack(crowd);
  }

  /* ------------------------------------------------------------------ */
  /* Update                                                              */
  /* ------------------------------------------------------------------ */

  update(dt, elapsed, crowd, game) {
    if (this.alive) {
      this.group.position.y = Math.sin(elapsed * 1.5) * 0.14;
      this.group.rotation.z = Math.sin(elapsed * 0.9) * 0.02;

      this.hitFlash = Math.max(0, this.hitFlash - dt);
      this.group.scale.set(
        1 + this.hitFlash * 0.8,
        1 - this.hitFlash * 1.2,
        1 + this.hitFlash * 0.8
      );

      if (this.armLeft && this.armRight) {
        let lift = 0;
        if (this.attack) {
          const config = CONFIG.boss.phases[this.attack.phase - 1];
          const t = Math.min(1, this.attack.time / Math.max(0.001, config.telegraph));
          lift = -Math.sin(t * Math.PI) * 1.1;
        }
        this.armLeft.rotation.x = Math.sin(elapsed * 1.6) * 0.15 + lift;
        this.armRight.rotation.x = Math.sin(elapsed * 1.6 + Math.PI) * 0.15 + lift;
      }

      if (this.target.active && game?.state === 'playing') {
        this.wasActive = true;
        this.updateCombat(dt, elapsed, crowd, game);
      } else if (this.wasActive) {
        this.wasActive = false;
        this.cancelAttack();
      }
      return;
    }

    // Caduta all'indietro
    if (!this.group.visible) return;
    this.deathTime = Math.min(1, this.deathTime + dt / 0.9);
    const t = this.deathTime;
    this.group.rotation.x = t * 1.35;
    this.group.position.y = -t * 1.8;
    this.group.scale.setScalar(1 + t * 0.08);

    if (t >= 1) this.group.visible = false;
  }

  die() {
    if (!this.alive) return;
    this.alive = false;
    this.target.active = false;
    this.cancelAttack();
    this.effects.ring(0, this.z, '#f87171');
    this.onDefeated?.();
  }
}
