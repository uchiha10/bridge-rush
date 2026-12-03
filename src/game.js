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
import { fireDamage } from './balance.js';
import { clamp, lerp } from './utils.js';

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

    // Avanzamento automatico fino all'arena del boss.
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
    const interval =
      CONFIG.combat.fireInterval / (this.boostTimer > 0 ? CONFIG.combat.rapidFireMultiplier : 1);

    if (this.fireTimer <= 0) {
      this.volley();
      this.fireTimer = interval;
    }

    // Ostacoli e collisioni. Il danno è quello della folla attuale, così la
    // potenza continua a crescere anche oltre i soldati visibili.
    this.level.update(dt, this.elapsed, crowd, this);
    crowd.update(dt, this.elapsed);
    this.bullets.damage = fireDamage(crowd.count);
    this.bullets.update(dt, this.level.getTargets());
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
    this.effects.update(dt);

    if (this.victoryTimer <= 0) {
      this.state = 'victory';
      this.ui.hideBoss();
      this.ui.setVictory({ level: this.levelNumber, soldiers: this.crowd.count });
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

    const x = position?.x ?? this.crowd.position.x;
    const z = position?.z ?? this.crowd.position.z;

    this.crowd.setCount(this.crowd.count - amount);
    this.ui.setCount(this.crowd.count);

    const popupY = position ? 2.4 : this.crowd.label.position.y + 0.8;
    this.effects.popup(label ?? `-${amount}`, x, popupY, z, {
      background: 'rgba(220, 38, 38, 0.94)',
    });

    if (this.crowd.count <= 0) this.handleGameOver();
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

    this.speed = Math.min(
      CONFIG.movement.maxSpeed,
      CONFIG.movement.baseSpeed + (number - 1) * CONFIG.movement.speedPerLevel
    );
    this.fireTimer = 0;
    this.boostTimer = 0;
    this.victoryTimer = 0;
    this.bossFight = false;
    this.state = 'playing';

    this.ui.setLevel(number);
    this.ui.setCount(this.crowd.count);
    this.ui.setProgress(0);
    this.ui.hideBoss();
    this.ui.setBoost(false);
    this.ui.showScreen(null);
    this.ui.showHint();
    this.snapCamera();
  }

  start() {
    this.startLevel(1);
  }

  restart() {
    this.startLevel(this.levelNumber);
  }

  nextLevel() {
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

    this.camera.position.x = lerp(
      this.camera.position.x,
      this.crowd.position.x * config.followX + sway,
      smoothing
    );
    this.camera.position.y = lerp(this.camera.position.y, config.height, smoothing);
    this.camera.position.z = lerp(
      this.camera.position.z,
      this.crowd.position.z - config.behind,
      smoothing
    );

    const lookAhead = this.bossFight ? 10 : config.lookAhead;
    this._lookTarget.set(
      this.crowd.position.x * 0.8,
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
