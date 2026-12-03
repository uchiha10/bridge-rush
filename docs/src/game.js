/**
 * game.js — Orchestratore: scena, camera, stati di gioco, tiro automatico,
 * progressione, applicazione delle operazioni dei pannelli e dei bonus.
 *
 * Stati: 'menu' → 'playing' → 'bossDefeated' → 'victory'
 *                          └→ 'defeat' → 'playing' (Riprova)
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { Crowd } from './crowd.js';
import { BulletPool } from './projectiles.js';
import { Effects } from './effects.js';
import { Level } from './level.js';
import { createWorld } from './world.js';
import { DragInput } from './input.js';
import { formatOperation } from './panels.js';
import { RARITIES, applyRelic, createRunStats, rollChoices } from './relics.js';
import { fireDamage } from './balance.js';
import { clamp, formatCompact, lerp } from './utils.js';

export class Game {
  constructor({ canvas, ui }) {
    this.canvas = canvas;
    this.ui = ui;

    /* ---------------------------- rendering --------------------------- */
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 420);

    /* ------------------------------ mondo ----------------------------- */
    createWorld(this.scene);
    this.crowd = new Crowd(this.scene);
    this.bullets = new BulletPool(this.scene, CONFIG.combat);
    this.effects = new Effects(this.scene);

    /* ------------------------------ stato ----------------------------- */
    this.state = 'menu';
    this.levelNumber = 1;
    this.level = null;
    // Statistiche e reliquie della run: azzerate a ogni nuova partita.
    this.run = createRunStats();
    this.relics = [];
    this.baseSpeed = CONFIG.movement.baseSpeed;
    this.elapsed = 0;
    this.fireTimer = 0;
    this.boostTimer = 0;
    this.victoryTimer = 0;
    this.bossFight = false;

    this._shotPoint = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._lastTime = performance.now();

    /* ------------------------------ input ----------------------------- */
    new DragInput(canvas, {
      onDrag: (deltaX) => this.drag(deltaX),
      onDragStart: () => this.ui.hideHint(),
    });

    window.addEventListener('resize', () => this.resize());
    this.resize();

    // Livello "vetrina" dietro il menu (createLevel imposta anche stopZ).
    this.createLevel(1);
    this.crowd.reset(CONFIG.crowd.startCount);
    this.ui.setLevel(1);
    this.snapCamera();

    this.tick = this.tick.bind(this);
    requestAnimationFrame(this.tick);
  }

  /* ------------------------------------------------------------------ */
  /* Ciclo di gioco                                                      */
  /* ------------------------------------------------------------------ */

  tick(now) {
    requestAnimationFrame(this.tick);

    const dt = Math.min(0.05, (now - this._lastTime) / 1000);
    this._lastTime = now;

    this.elapsed += dt;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  update(dt) {
    if (this.state === 'playing') {
      this.updatePlaying(dt);
    } else if (this.state === 'bossDefeated') {
      this.updateVictoryAnimation(dt);
    } else if (this.state === 'menu') {
      this.crowd.update(dt, this.elapsed);
      this.effects.update(dt);
    }

    this.updateCamera(dt);
  }

  updatePlaying(dt) {
    const crowd = this.crowd;

    // Avanzamento automatico fino all'arena del boss. La velocità del livello
    // viene moltiplicata dalle reliquie raccolte nella run.
    this.speed = this.baseSpeed * this.run.speedMul;
    if (crowd.position.z < this.stopZ) {
      crowd.position.z = Math.min(this.stopZ, crowd.position.z + this.speed * dt);
    }

    // Inizio scontro con il boss.
    if (!this.bossFight && this.level.boss?.alive && crowd.position.z >= this.stopZ - 1.5) {
      this.bossFight = true;
      this.ui.showBoss();
      this.ui.setBossHp(this.level.boss.hp, this.level.boss.maxHp);
      this.ui.hideHint();
    }

    // Bonus fuoco rapido temporaneo.
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      if (this.boostTimer <= 0) this.ui.setBoost(false);
    }

    // Salve automatiche: spara ogni soldato visibile.
    this.fireTimer -= dt;
    const boost = this.boostTimer > 0 ? CONFIG.combat.rapidFireMultiplier : 1;
    const interval = CONFIG.combat.fireInterval / (boost * this.run.fireRateMul);

    if (this.fireTimer <= 0) {
      this.volley();
      this.fireTimer = interval;
    }

    // Ostacoli e collisioni. Il danno è quello della folla attuale, così la
    // potenza continua a crescere anche oltre i soldati visibili.
    this.level.update(dt, this.elapsed, crowd, this);
    crowd.update(dt, this.elapsed);
    this.bullets.damage = fireDamage(crowd.count) * this.run.damageMul;
    this.bullets.update(dt, this.level.getTargets());
    // Un solo aggiornamento di etichette e barra HP per frame, con il danno
    // di tutti i proiettili già applicato.
    this.level.flushHud();
    this.effects.update(dt);

    // HUD
    this.ui.setCount(crowd.count);
    this.ui.setProgress(crowd.position.z / this.stopZ);
  }

  updateVictoryAnimation(dt) {
    this.victoryTimer -= dt;
    this.level.boss.update(dt, this.elapsed);
    this.crowd.update(dt, this.elapsed);
    this.bullets.update(dt, []);
    this.level.flushHud();
    this.effects.update(dt);

    if (this.victoryTimer <= 0) {
      this.state = 'victory';
      this.ui.hideBoss();
      this.ui.setVictory({
        level: this.levelNumber,
        soldiers: this.crowd.count,
        relics: this.relics.length,
      });
      this.ui.showScreen('victory');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Combattimento                                                       */
  /* ------------------------------------------------------------------ */

  /** Una salva: ogni soldato visibile spara, con dispersione orizzontale. */
  volley() {
    const visible = this.crowd.visibleCount;

    for (let i = 0; i < visible; i += 1) {
      this.crowd.getFiringPoint(i, this._shotPoint);

      const spread = (Math.random() - 0.5) * CONFIG.combat.bulletSpread;
      this.bullets.spawn(
        this._shotPoint.x + spread,
        this._shotPoint.y,
        this._shotPoint.z + 0.5
      );
    }
  }

  /* ------------------------------------------------------------------ */
  /* Callback degli ostacoli                                             */
  /* ------------------------------------------------------------------ */

  /** Applica l'operazione del pannello (fissa nel tutorial, percentuale poi). */
  applyOperation(operation) {
    if (this.state !== 'playing') return;

    const before = this.crowd.count;
    let next = before;

    switch (operation.kind) {
      case 'add':
        next = before + operation.value;
        break;
      case 'sub':
        next = before - operation.value;
        break;
      case 'addPercent':
        next = before * (1 + operation.value / 100);
        break;
      case 'subPercent':
        next = before * (1 - operation.value / 100);
        break;
      case 'mul':
        next = before * operation.value;
        break;
      case 'div':
        next = Math.floor(before / operation.value);
        break;
      default:
        break;
    }

    // Reliquie: i guadagni dei pannelli diventano più generosi (+20%, +3 fissi).
    if (next > before) {
      next = before + (next - before) * this.run.recruitMul + this.run.panelBonus;
    }

    this.crowd.setCount(next);
    const positive = this.crowd.count >= before;

    this.effects.popup(
      formatOperation(operation),
      this.crowd.position.x,
      // sopra il contatore della folla, per non coprirlo
      this.crowd.label.position.y + 0.8,
      this.crowd.position.z,
      {
        background: positive ? 'rgba(37, 99, 235, 0.94)' : 'rgba(220, 38, 38, 0.94)',
      }
    );

    if (this.crowd.count <= 0) this.handleGameOver();
  }

  /** Ricompensa di un barile distrutto. */
  grantBonus(bonus, position) {
    if (this.state !== 'playing') return;

    const x = position?.x ?? this.crowd.position.x;
    const z = position?.z ?? this.crowd.position.z;
    const y = 3.3; // sopra l'etichetta HP del barile

    // Saccheggio: ogni barile distrutto frutta soldati extra.
    if (this.run.lootBonus > 0) {
      this.crowd.setCount(this.crowd.count + this.run.lootBonus);
      this.ui.setCount(this.crowd.count);
      this.effects.popup(`+${this.run.lootBonus}`, x, y + 1.0, z, {
        background: 'rgba(22, 163, 74, 0.94)',
      });
    }

    // Barile tesoro: rilascia una reliquia casuale invece del solito bonus.
    if (bonus.kind === 'relic') {
      const [relic] = rollChoices(this.level.rng, 1);
      this.acquireRelic(relic, { x, z });
      return;
    }

    if (bonus.kind === 'rapidFire') {
      this.boostTimer = CONFIG.combat.rapidFireDuration;
      this.ui.setBoost(true);
      this.effects.popup('FUOCO ×2', x, y, z, {
        background: 'rgba(217, 119, 6, 0.95)',
      });
      return;
    }

    this.crowd.setCount(this.crowd.count + bonus.value);
    this.ui.setCount(this.crowd.count);
    this.effects.popup(`+${bonus.value}`, x, y, z, {
      background: 'rgba(22, 163, 74, 0.94)',
    });
  }

  /** Danno alla folla (barili travolti, nemici): 1 soldato per unità. */
  damageCrowd(amount, position = null, label = null) {
    if (this.state !== 'playing' || amount <= 0) return;

    // Scudo: la prima perdita viene annullata e consuma una carica.
    if (this.run.shieldCharges > 0) {
      this.run.shieldCharges -= 1;
      const shieldX = position?.x ?? this.crowd.position.x;
      const shieldZ = position?.z ?? this.crowd.position.z;
      this.effects.ring(shieldX, shieldZ, '#38bdf8');
      this.effects.popup('SCUDO', shieldX, 3.1, shieldZ, {
        background: 'rgba(14, 116, 144, 0.95)',
      });
      return;
    }

    const x = position?.x ?? this.crowd.position.x;
    const z = position?.z ?? this.crowd.position.z;

    this.crowd.setCount(this.crowd.count - amount);
    this.ui.setCount(this.crowd.count);

    const popupY = position ? 2.4 : this.crowd.label.position.y + 0.8;
    this.effects.popup(label ?? `-${formatCompact(amount)}`, x, popupY, z, {
      background: 'rgba(220, 38, 38, 0.94)',
    });

    if (this.crowd.count <= 0) this.handleGameOver();
  }

  /** Concede una reliquia: aggiorna le statistiche della run e l'HUD. */
  acquireRelic(relic, position = null) {
    if (!relic || this.state !== 'playing') return;

    applyRelic(this.run, relic);
    this.relics.push(relic);
    this.ui.setRelics(this.relics);

    const rarity = RARITIES[relic.rarity];
    const x = position?.x ?? this.crowd.position.x;
    const z = position?.z ?? this.crowd.position.z;

    this.effects.ring(x, z, rarity.color);
    this.effects.popup(relic.name, x, 3.6, z, { background: rarity.background });
  }

  handleBossDefeated() {
    if (this.state !== 'playing') return;
    this.state = 'bossDefeated';
    this.victoryTimer = 1.25;
    this.ui.setBossHp(0, this.level.boss.maxHp);
  }

  handleGameOver() {
    if (this.state !== 'playing') return;
    this.state = 'defeat';
    // Se la folla muore durante uno slam, il telegrafo non deve restare a terra.
    this.level?.boss?.cancelAttack();
    this.ui.hideBoss();
    this.ui.setBoost(false);
    this.ui.setDefeat({
      level: this.levelNumber,
      progress: clamp(this.crowd.position.z / this.stopZ, 0, 1),
    });
    this.ui.showScreen('defeat');
  }

  /* ------------------------------------------------------------------ */
  /* Progressione                                                        */
  /* ------------------------------------------------------------------ */

  createLevel(number) {
    if (this.level) this.level.dispose();

    this.level = new Level({
      scene: this.scene,
      effects: this.effects,
      number,
      onPanel: (operation) => this.applyOperation(operation),
      onBarrelDestroyed: (bonus, position) => this.grantBonus(bonus, position),
      onShrinePick: (relic) => this.acquireRelic(relic),
      onBossDamaged: (hp, maxHp) => this.ui.setBossHp(hp, maxHp),
      onBossDefeated: () => this.handleBossDefeated(),
    });

    this.stopZ = this.level.bossZ - CONFIG.movement.stopBeforeBoss;
  }

  startLevel(number) {
    this.levelNumber = number;
    this.createLevel(number);

    this.crowd.reset(CONFIG.crowd.startCount);
    this.bullets.reset();
    this.effects.reset();

    // Le statistiche della run arrivano già impostate: sopravvivono ai
    // livelli successivi e si azzerano solo quando la run finisce.
    this.baseSpeed = Math.min(
      CONFIG.movement.maxSpeed,
      CONFIG.movement.baseSpeed + (number - 1) * CONFIG.movement.speedPerLevel
    );
    this.speed = this.baseSpeed;
    this.fireTimer = 0;
    this.boostTimer = 0;
    this.victoryTimer = 0;
    this.bossFight = false;
    this.state = 'playing';

    this.ui.setLevel(number);
    this.ui.setCount(this.crowd.count);
    this.ui.setRelics(this.relics);
    this.ui.setProgress(0);
    this.ui.hideBoss();
    this.ui.setBoost(false);
    this.ui.showScreen(null);
    this.ui.showHint();
    this.snapCamera();
  }

  /** Azzera la run: statistiche e reliquie tornano ai valori di partenza. */
  resetRun() {
    this.run = createRunStats();
    this.relics = [];
  }

  start() {
    this.resetRun();
    this.startLevel(1);
  }

  restart() {
    // Il game over chiude la run: si riparte da zero, reliquie comprese.
    this.resetRun();
    this.startLevel(this.levelNumber);
  }

  nextLevel() {
    // Stesso run, livello successivo: reliquie e statistiche restano.
    this.startLevel(this.levelNumber + 1);
  }

  /* ------------------------------------------------------------------ */
  /* Input e camera                                                      */
  /* ------------------------------------------------------------------ */

  drag(deltaX) {
    if (this.state !== 'playing') return;

    const screenWidth = this.canvas.clientWidth || window.innerWidth || 1;
    const worldDelta = (deltaX / screenWidth) * CONFIG.crowd.dragWorldPerScreen;
    const limit = CONFIG.bridge.deckWidth / 2 - CONFIG.crowd.edgeMargin;

    // La camera guarda verso +Z, quindi la X del mondo è specchiata rispetto
    // allo schermo: sottraendo il delta la folla segue la stessa direzione
    // del cursore/dito (trascina a destra → la folla va a destra).
    this.crowd.targetX = clamp(this.crowd.targetX - worldDelta, -limit, limit);
  }

  updateCamera(dt) {
    const config = CONFIG.camera;
    const smoothing = 1 - Math.exp(-config.smooth * dt);
    const sway = this.state === 'menu' ? Math.sin(this.elapsed * 0.35) * 1.2 : 0;

    // Vicino a un santuario la camera centra il cancello e arretra un po'.
    // È l'unico modo per tenere interi i tre cartelli quando la folla è al
    // bordo del ponte: la folla resta visibile, ma spostata verso il lato.
    const focus =
      this.state === 'menu' ? 0 : (this.level?.shrineFocus?.(this.crowd.position.z) ?? 0);
    const pan = 1 - CONFIG.shrines.focusCenter * focus;

    // Il conteggio 3D coprirebbe la colonna dei cartelli del santuario:
    // sfuma quando la camera si centra sul cancello. L'HUD tiene il numero.
    const badge = clamp(1 - (focus - 0.5) / 0.35, 0, 1);
    this.crowd.setLabelOpacity(badge * badge * (3 - 2 * badge));

    this.camera.position.x = lerp(
      this.camera.position.x,
      this.crowd.position.x * config.followX * pan + sway,
      smoothing
    );
    this.camera.position.y = lerp(this.camera.position.y, config.height, smoothing);
    this.camera.position.z = lerp(
      this.camera.position.z,
      this.crowd.position.z - config.behind * (1 + CONFIG.shrines.focusZoom * focus),
      smoothing
    );

    const lookAhead = this.bossFight ? 10 : config.lookAhead;
    this._lookTarget.set(
      this.crowd.position.x * 0.8 * pan,
      config.lookHeight,
      this.crowd.position.z + lookAhead
    );
    this.camera.lookAt(this._lookTarget);
  }

  snapCamera() {
    // Con un dt enorme lo smoothing vale 1: stessa matematica, zero duplicazione.
    this.updateCamera(1e9);
  }

  resize() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }
}
