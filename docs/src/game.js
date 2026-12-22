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
import { biomeForLevel } from './biomes.js';
import { DragInput, KeyInput } from './input.js';
import { GameAudio } from './audio.js';
import {
  LOSS_CAUSES,
  clearRun,
  readBest,
  readLevelLoadout,
  readLevels,
  readQuality,
  readQualityPinned,
  readRun,
  writeBest,
  writeLevelResult,
  writeQuality,
  writeQualityPinned,
  writeRun,
} from './storage.js';
import { crowdOutcome, formatAmount, formatSlow, panelOutcome } from './panels.js';
import {
  LEVEL_ONE_EXCLUDE,
  RARITIES,
  RELICS,
  applyRelic,
  createRunStats,
  rollChoices,
} from './relics.js';
import {
  carriedCrowd,
  fireDamage,
  firePower,
  levelScore,
  overflowDamage,
  starsForLevel,
  volleyInterval,
} from './balance.js';
import { clamp, formatCompact, lerp } from './utils.js';

/** Secondi fra un checkpoint della run e il successivo (vedi `saveRun`). */
const SAVE_SECONDS = 2;

/** Secondi in cui il cartellino "Fuoco rapido ×2" resta a schermo. */
const BOOST_CHIP_SECONDS = 2;

/** Perdite della run per causa: le voci del riepilogo di fine run. */
function createLosses() {
  return Object.fromEntries(LOSS_CAUSES.map((cause) => [cause, 0]));
}

/** Secondi con la virgola e un decimale, per i popup dei bonus. */
function formatSeconds(seconds) {
  return `${seconds.toFixed(1).replace('.', ',')}s`;
}

export class Game {
  constructor({ canvas, ui, headless = false }) {
    // `headless` (per `tools/playtest-bot.js`): stesso ciclo di gioco senza
    // renderer, mondo 3D, input e HUD, così il bot gioca il codice vero.
    this.canvas = canvas;
    this.ui = ui;
    // Audio procedurale: il contesto WebAudio nasce al primo gesto dell'utente
    // (vedi audio.js), quindi qui c'è solo lo stato.
    this.audio = new GameAudio();
    // Qualità grafica scelta nel menu Opzioni (preferenza salvata).
    this.quality = readQuality();
    // Una scelta manuale (salvata) blocca la discesa automatica della qualità.
    this.qualityPinned = readQualityPinned();
    this.lowFpsSeconds = 0;

    /* ---------------------------- rendering --------------------------- */
    this.renderer = headless
      ? null
      : new THREE.WebGLRenderer({
          canvas,
          antialias: true,
          powerPreference: 'high-performance',
        });
    if (this.renderer) {
      this.applyPixelRatio();
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.2;
    }

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, 1, 0.1, 420);

    /* ------------------------------ mondo ----------------------------- */
    this.world = headless ? null : createWorld(this.scene);
    this.crowd = new Crowd(this.scene);
    this.bullets = new BulletPool(this.scene, CONFIG.combat);
    this.effects = new Effects(this.scene);

    /* ------------------------------ stato ----------------------------- */
    this.state = 'menu';
    this.levelNumber = 1;
    this.level = null;
    // Stato da cui si è aperta la pausa con le Opzioni (null = si era nel menu).
    this.optionsReturnState = null;
    // Statistiche e reliquie della run: azzerate a ogni nuova partita.
    this.run = createRunStats();
    this.relics = [];
    this.baseSpeed = CONFIG.movement.baseSpeed;
    // Penalità di velocità dei pannelli a rischio: vale fino a fine livello.
    this.levelSpeedMul = 1;
    this.elapsed = 0;
    this.fireTimer = 0;
    this.boostTimer = 0;
    this.boostNotice = 0;
    // Secondi dall'ultimo checkpoint della run (vedi `saveRun`).
    this.saveTimer = 0;
    // Secondi in cui la folla è a terra dopo uno slam: non spara (vedi
    // stunCrowd). Zero a ogni nuovo livello.
    this.stunTimer = 0;
    this.victoryTimer = 0;
    // Ultimo danno subito: serve al game over per dire DA COSA è morta la
    // folla (barile, orda, slam, pannello), invece della sola percentuale.
    this.lastCause = null;
    // Perdite per causa e danno dell'ultima salva: sono il riepilogo che si
    // legge nel game over (vedi setRunSummary). Le perdite sono della run e,
    // divise, del livello in corso (per la riga della vittoria).
    this.losses = createLosses();
    this.levelLosses = createLosses();
    // Punti della run: si sommano a ogni boss battuto (vedi levelScore).
    this.score = 0;
    this.shotDamage = 0;
    // Record salvato in localStorage (vedi storage.js).
    this.best = readBest();
    // Inizio del livello (folla e reliquie prima della partita nel livello) e
    // stelle appena vinte: servono a salvare stelle e carico da rigiocare.
    this.levelStartCrowd = CONFIG.crowd.startCount;
    this.levelStartRelics = [];
    this.levelStars = 0;
    this.levelBestStars = 0;

    this._shotPoint = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._lastTime = performance.now();
    // Campionamento del contatore di fluidità (fps e proiettili in volo).
    this._perfSeconds = 0;
    this._perfFrames = 0;

    /* ------------------------------ input ----------------------------- */
    // Tastiera (desktop): le frecce e A/D spostano la folla. `onAnyKey` sblocca
    // l'audio, che i browser tengono chiuso finché non c'è un gesto.
    this.keyAxis = 0;
    if (!headless) {
      new DragInput(canvas, {
        onDrag: (deltaX) => this.drag(deltaX),
        onDragStart: () => this.ui.hideHint(),
      });

      new KeyInput({
        onAxis: (axis) => {
          this.keyAxis = axis;
        },
        onAnyKey: () => this.audio.unlock(),
      });
      canvas.addEventListener('pointerdown', () => this.audio.unlock());

      window.addEventListener('resize', () => this.resize());
      this.resize();
    }

    // Livello "vetrina" dietro il menu (createLevel imposta anche stopZ).
    this.createLevel(1);
    this.crowd.reset(CONFIG.crowd.startCount);
    this.ui.setLevel(1);
    // Preferenze e record salvati: si applicano subito al menu.
    this.ui.setMuted(this.audio.muted);
    this.ui.setQuality(this.quality);
    this.ui.setRecord(this.best);
    // Una run salvata (scheda chiusa a metà) si riprende dal menu.
    this.ui.setResume(readRun());
    this.snapCamera();

    this.tick = this.tick.bind(this);
    if (!headless) requestAnimationFrame(this.tick);
  }

  /* ------------------------------------------------------------------ */
  /* Ciclo di gioco                                                      */
  /* ------------------------------------------------------------------ */

  tick(now) {
    requestAnimationFrame(this.tick);

    // `raw` è il tempo vero fra due frame, `dt` quello limitato a 50 ms che
    // muove il gioco: il contatore di fps vuole il primo.
    const raw = (now - this._lastTime) / 1000;
    const dt = Math.min(0.05, raw);
    this._lastTime = now;

    this.samplePerf(raw);
    this.elapsed += dt;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Contatore di fluidità per l'HUD: fps medi e proiettili in volo, aggiornati
   * ogni mezzo secondo invece che a ogni frame. La media su mezzo secondo è più
   * leggibile dell'ultimo frame (che oscilla di decine di fps) e scrive nel DOM
   * una volta ogni ~30 frame. I frame lunghi oltre mezzo secondo (cambio scheda,
   * blocco del telefono) azzerano il campione invece di falsarlo. La UI riceve
   * ogni campione e ne tiene anche il minimo di fps e il massimo di proiettili
   * (vedi UI.setPerf), così il caso peggiore resta scritto nello chip.
   */
  samplePerf(raw) {
    if (raw > 0.5) {
      this._perfSeconds = 0;
      this._perfFrames = 0;
      return;
    }

    this._perfSeconds += raw;
    this._perfFrames += 1;
    if (this._perfSeconds < 0.5) return;

    const seconds = this._perfSeconds;
    const fps = Math.round(this._perfFrames / seconds);
    this._perfSeconds = 0;
    this._perfFrames = 0;
    this.ui.setPerf(fps, this.bullets.activeCount);
    this.autoQualityStep(fps, seconds);
  }

  /**
   * Qualità automatica: dopo `autoQuality.seconds` di fila sotto
   * `autoQuality.minFps` scende di un gradino (alta → media → bassa) e salva
   * la scelta. Se il giocatore ha scelto la qualità a mano non la tocca.
   */
  autoQualityStep(fps, seconds) {
    if (this.qualityPinned || this.quality === 'low') {
      this.lowFpsSeconds = 0;
      return;
    }
    if (fps >= CONFIG.graphics.autoQuality.minFps) {
      this.lowFpsSeconds = 0;
      return;
    }
    this.lowFpsSeconds += seconds;
    if (this.lowFpsSeconds < CONFIG.graphics.autoQuality.seconds) return;
    this.lowFpsSeconds = 0;
    this.setQuality(this.quality === 'high' ? 'medium' : 'low', { auto: true });
  }

  update(dt) {
    // Il livello si costruisce un passo per frame (vedi Level.buildNext):
    // all'inizio di un round non c'è più un solo frame con tutti gli ostacoli,
    // le geometrie e le etichette del livello, che prima faceva calare gli fps.
    this.level?.buildNext();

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

    // Tastiera: si muove il bersaglio del trascinamento, così lo scorrimento e
    // la smorzatura restano quelli di sempre. Il segno è quello del drag
    // (vedi Game.drag): +1 = verso destra sullo schermo.
    if (this.keyAxis !== 0) {
      const limit = CONFIG.bridge.deckWidth / 2 - CONFIG.crowd.edgeMargin;
      crowd.targetX = clamp(
        crowd.targetX - this.keyAxis * CONFIG.crowd.keyboardSpeed * dt,
        -limit,
        limit
      );
    }

    // Regole delle reliquie: i proiettili sparati in questo frame le leggono
    // allo sparo (vedi BulletPool.spawn).
    this.bullets.pierce = this.run.pierce;
    this.bullets.splash = this.run.splash;

    // Avanzamento automatico fino all'arena del boss. La velocità del livello
    // viene moltiplicata dalle reliquie raccolte nella run e dalla penalità
    // dei pannelli a rischio (`levelSpeedMul`).
    this.speed = this.baseSpeed * this.run.speedMul * this.levelSpeedMul;
    if (crowd.position.z < this.stopZ) {
      crowd.position.z = Math.min(this.stopZ, crowd.position.z + this.speed * dt);
    }

    // Bonus fuoco rapido temporaneo.
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      if (this.boostTimer <= 0) this.ui.setBoost(false);
    }
    // Il cartellino resta solo per un attimo: il bonus può durare di più
    // senza coprire la visuale.
    if (this.boostNotice > 0) {
      this.boostNotice -= dt;
      if (this.boostNotice <= 0) this.ui.setBoost(false);
    }

    // Salve automatiche: spara ogni soldato visibile. Con la folla a terra per
    // uno slam il timer si azzera, altrimenti al rialzarsi partirebbe una
    // raffica arretrata di tutte le salve perse.
    this.fireTimer -= dt;
    const boost = this.boostTimer > 0 ? CONFIG.combat.rapidFireMultiplier : 1;
    const interval = volleyInterval(this.run.fireRateMul, boost);

    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      this.fireTimer = 0;
    } else if (this.fireTimer <= 0) {
      // Più salve per frame quando la cadenza delle reliquie supera quella che un
      // frame riesce a disegnare: si spara finché il timer non è di nuovo
      // avanti, così il rateo è quello del modello (con il tetto in
      // `CONFIG.combat.maxVolleysPerSecond`) e non quello del frame rate. Senza,
      // il fuoco si fermava al frame rate e il boss dei livelli alti si
      // allungava rispetto ai numeri.
      let due = 0;
      while (this.fireTimer <= 0 && due < 4) {
        this.volley();
        this.fireTimer += interval;
        due += 1;
      }
      if (this.fireTimer <= 0) this.fireTimer = interval;
    }

    // Ostacoli e collisioni. Il danno è quello della folla attuale, così la
    // potenza continua a crescere anche oltre i soldati visibili.
    this.level.update(dt, this.elapsed, crowd, this);
    crowd.update(dt, this.elapsed);
    // Danno per colpo: la cadenza delle reliquie oltre il tetto del motore
    // diventa danno di riporto (vedi overflowDamage), fuoco rapido compreso:
    // con le salve già al massimo il bonus conta come danno invece di sparire.
    // Gli HP di boss e barili ricevono lo stesso fattore (Level.overflow), e le
    // durate degli scontri restano quelle di progetto.
    const baseDamage = fireDamage(crowd.count) * this.run.damageMul;
    // Danno per colpo del riepilogo: senza fuoco rapido, come la cadenza che
    // gli sta accanto. Il bonus è temporaneo e non descrive la build.
    this.shotDamage = baseDamage * overflowDamage(this.run.fireRateMul);
    this.bullets.damage = baseDamage * overflowDamage(this.run.fireRateMul, boost);
    this.bullets.update(dt, this.level.getTargets());
    // Un solo aggiornamento di etichette e barra HP per frame, con il danno
    // di tutti i proiettili già applicato.
    this.level.flushHud();
    this.effects.update(dt);

    // HUD
    this.ui.setCount(crowd.count);
    this.ui.setProgress(crowd.position.z / this.stopZ);

    // Checkpoint ogni pochi secondi: chiudendo la scheda si riparte dal punto
    // raggiunto, non dal via del livello.
    this.saveTimer += dt;
    if (this.saveTimer >= SAVE_SECONDS) {
      this.saveTimer = 0;
      this.saveRun();
    }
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
      this.audio.play('victory');
      this.ui.hideBoss();
      this.showRunResult();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Combattimento                                                       */
  /* ------------------------------------------------------------------ */

  /** Una salva: ogni soldato visibile spara, con dispersione orizzontale. */
  volley() {
    const visible = this.crowd.visibleCount;
    // Il volume segue quanti soldati sparano: con pochi soldati è un tic, con
    // la folla piena una salva piena (il suono è limitato nel tempo da audio.js).
    this.audio.play('volley', { intensity: visible / CONFIG.crowd.maxVisibleSoldiers });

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

  /** Inizio scontro col boss: HUD e via il suggerimento (chiamata da Level). */
  startBossFight() {
    this.ui.showBoss();
    this.ui.hideHint();
  }

  /** Concede secondi di fuoco rapido e riaccende il cartellino per un attimo. */
  grantBoost(seconds) {
    this.boostTimer += seconds;
    this.boostNotice = BOOST_CHIP_SECONDS;
    this.ui.setBoost(true);
    this.audio.play('boost');
  }

  /**
   * Applica l'operazione del pannello (tutorial, percentuale/fisso oppure un
   * patto a rischio).
   *
   * La matematica sta in panels.js: la stessa funzione la usa la simulazione di
   * bilanciamento, così le due non possono divergere. Con la folla al tetto i
   * soldati che non entrano diventano secondi di fuoco rapido
   * (`panelOutcome`), altrimenti vicino al tetto i pannelli non davano più
   * niente. I patti a rischio aggiungono la penalità di velocità (`levelSpeedMul`)
   * o la reliquia scelta dal livello.
   */
  applyOperation(operation) {
    if (this.state !== 'playing') return;

    this.audio.play('panel');
    const before = this.crowd.count;
    const { count, rapidFireSeconds } = panelOutcome(operation, before, this.run);
    this.crowd.setCount(count);
    // Il pannello può anche essere la fine della run: i soldati che ha tolto
    // vanno nel riepilogo, come quelli dei barili.
    this.countLoss('pannello', before);
    // Lato "folla" dei pannelli a rischio: la folla va più piano fino alla
    // fine del livello (mai sotto `minSpeedMul`, anche con più lati lenti).
    if (operation.slow > 0) {
      this.levelSpeedMul = Math.max(
        CONFIG.panels.risk.minSpeedMul,
        this.levelSpeedMul * (1 - operation.slow)
      );
    }
    const positive = this.crowd.count >= before;
    const x = this.crowd.position.x;
    // sopra il contatore della folla, per non coprirlo
    const y = this.crowd.label.position.y + 0.8;
    const z = this.crowd.position.z;

    const slowText = operation.slow > 0 ? formatSlow(operation.slow) : null;
    if (rapidFireSeconds > 0) {
      // Folla al tetto: la ricompensa non si butta, cambia forma.
      this.grantBoost(rapidFireSeconds);
      this.effects.popup(`+${formatSeconds(rapidFireSeconds)} FUOCO ×2`, x, y, z, {
        background: 'rgba(217, 119, 6, 0.95)',
      });
    } else {
      const background = operation.relic
        ? 'rgba(126, 34, 206, 0.94)'
        : operation.slow
          ? 'rgba(180, 83, 9, 0.95)'
          : positive
            ? 'rgba(37, 99, 235, 0.94)'
            : 'rgba(220, 38, 38, 0.94)';
      // Popup del solo guadagno/costo: il rallentamento e la reliquia hanno il
      // loro popup separato, così il testo non si rimpicciolisce.
      this.effects.popup(formatAmount(operation), x, y, z, { background });
    }
    if (slowText) {
      this.effects.popup(slowText, x, y + 0.8, z, {
        background: 'rgba(180, 83, 9, 0.95)',
      });
    }

    // Lato "reliquia" dei pannelli a rischio: la reliquia scelta dal livello
    // arriva subito, con il suo popup.
    if (operation.relic) this.acquireRelic(operation.relic, { x, z });

    if (this.crowd.count <= 0) this.handleGameOver('pannello');
  }

  /**
   * Concede soldati rispettando il tetto della folla.
   *
   * Quello che non entra diventa fuoco rapido (`crowdOutcome`, la stessa
   * regola dei pannelli): con la folla al massimo un premio in soldati non si
   * butta.
   */
  addSoldiers(gain, x, y, z) {
    const { count, rapidFireSeconds } = crowdOutcome(this.crowd.count, this.crowd.count + gain);
    this.crowd.setCount(count);
    this.ui.setCount(this.crowd.count);

    if (rapidFireSeconds > 0) {
      this.grantBoost(rapidFireSeconds);
      this.effects.popup(`+${formatSeconds(rapidFireSeconds)} FUOCO ×2`, x, y, z, {
        background: 'rgba(217, 119, 6, 0.95)',
      });
      return;
    }

    this.audio.play('loot');
    this.effects.popup(`+${gain}`, x, y, z, {
      background: 'rgba(22, 163, 74, 0.94)',
    });
  }

  /** Ricompensa di un barile distrutto. */
  grantBonus(bonus, position) {
    if (this.state !== 'playing') return;

    const x = position?.x ?? this.crowd.position.x;
    const z = position?.z ?? this.crowd.position.z;
    const y = 3.3; // sopra l'etichetta HP del barile

    // Saccheggio: ogni barile distrutto frutta soldati extra (o fuoco rapido,
    // se la folla è al tetto).
    if (this.run.lootBonus > 0) {
      this.addSoldiers(this.run.lootBonus, x, y + 1.0, z);
    }

    // Barile tesoro: rilascia una reliquia casuale invece del solito bonus.
    // Al livello 1 restano fuori Perforanti e Schegge, come nei santuari.
    if (bonus.kind === 'relic') {
      const exclude = this.levelNumber === 1 ? LEVEL_ONE_EXCLUDE : [];
      const [relic] = rollChoices(this.level.rng, 1, exclude);
      this.acquireRelic(relic, { x, z });
      return;
    }

    if (bonus.kind === 'rapidFire') {
      // La durata arriva già dentro il bonus (`balance.barrelBonus`): i
      // corazzati danno il fuoco rapido più a lungo, vedi
      // CONFIG.barrels.armorRewardMul.
      // Somma invece di sovrascrivere: un fuoco rapido già attivo (o regalato
      // dal tetto della folla) non si perde.
      this.grantBoost(bonus.seconds);
      this.effects.popup('FUOCO ×2', x, y, z, {
        background: 'rgba(217, 119, 6, 0.95)',
      });
      return;
    }

    this.addSoldiers(bonus.value, x, y, z);
  }

  /**
   * Slam incassato: la folla finisce a terra e non spara per `seconds`.
   *
   * Non è solo un danno: uno slam che passa toglie soldati e fuoco insieme,
   * quindi lo scontro col boss si allunga e gli slam successivi arrivano
   * prima. Chi si sposta fuori dalla corsia non lo prende mai (vedi
   * `Boss.aimedPattern`), quindi la penalità è tutta per chi resta fermo.
   */
  stunCrowd(seconds) {
    if (this.state !== 'playing' || !(seconds > 0)) return;
    this.stunTimer = Math.max(this.stunTimer, seconds);
    this.effects.popup(
      'STESO',
      this.crowd.position.x,
      this.crowd.label.position.y + 0.8,
      this.crowd.position.z,
      { background: 'rgba(120, 53, 15, 0.95)' }
    );
  }

  /** Vibrazione breve sui colpi importanti; ignorata se il browser non la supporta. */
  vibrate(pattern) {
    try {
      globalThis.navigator?.vibrate?.(pattern);
    } catch {
      /* vibrazione negata o non disponibile: il gioco continua */
    }
  }

  /**
   * Danno alla folla (barili travolti, nemici, slam): 1 soldato per unità.
   * `cause` è chi ha fatto il danno, e finisce nel game over.
   */
  damageCrowd(amount, position = null, label = null, cause = null) {
    if (this.state !== 'playing' || amount <= 0) return;
    if (cause) this.lastCause = cause;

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

    const before = this.crowd.count;
    this.crowd.setCount(before - amount);
    this.countLoss(cause, before);
    this.ui.setCount(this.crowd.count);
    this.audio.play(cause === 'boss' ? 'slam' : 'damage');
    // Se il colpo uccide la folla, la vibrazione di sconfitta basta.
    if (this.crowd.count > 0 && (cause === 'barile' || cause === 'boss')) {
      this.vibrate(cause === 'boss' ? 70 : 35);
    }

    const popupY = position ? 2.4 : this.crowd.label.position.y + 0.8;
    this.effects.popup(label ?? `-${formatCompact(amount)}`, x, popupY, z, {
      background: 'rgba(220, 38, 38, 0.94)',
    });

    if (this.crowd.count <= 0) this.handleGameOver();
  }

  /**
   * Somma alla voce `cause` i soldati persi davvero: la folla non scende sotto
   * zero, quindi il danno di un colpo che la azzera non conta tutto. Le cause
   * senza voce (o senza causa) restano fuori dal riepilogo.
   */
  countLoss(cause, before) {
    if (!cause || this.losses[cause] === undefined) return;
    const lost = before - this.crowd.count;
    if (lost <= 0) return;
    this.losses[cause] += lost;
    this.levelLosses[cause] += lost;
  }

  /**
   * Concede una reliquia: aggiorna le statistiche della run e l'HUD. `cost` è
   * la frazione di folla del patto (solo le leggendarie dei santuari): si paga
   * subito, ma mai fino a restare senza soldati.
   */
  acquireRelic(relic, position = null, cost = 0) {
    if (!relic || this.state !== 'playing') return;

    applyRelic(this.run, relic);
    this.relics.push(relic);
    this.ui.setRelics(this.relics);
    this.ui.setBuild(this.run);
    this.audio.play('relic');

    const rarity = RARITIES[relic.rarity];
    const x = position?.x ?? this.crowd.position.x;
    const z = position?.z ?? this.crowd.position.z;

    this.effects.ring(x, z, rarity.color);
    this.effects.popup(relic.name, x, 3.6, z, { background: rarity.background });

    if (cost > 0) {
      // Il patto non azzera la folla: il prezzo è una scelta, non una condanna.
      const paid = Math.min(Math.max(0, this.crowd.count - 1), Math.ceil(this.crowd.count * cost));
      if (paid > 0) {
        this.crowd.setCount(this.crowd.count - paid);
        this.losses.patto += paid;
        this.ui.setCount(this.crowd.count);
        this.audio.play('pact');
        this.effects.popup(`PATTO -${paid}`, x, 2.8, z, {
          background: 'rgba(180, 83, 9, 0.96)',
        });
      }
    }
  }

  handleBossDefeated() {
    if (this.state !== 'playing') return;
    this.state = 'bossDefeated';
    this.victoryTimer = 1.25;
    this.score += levelScore(this.levelNumber, this.crowd.count, this.relics.length);
    this.ui.setScore(this.score);
    this.recordLevelWin();
    this.ui.setBossHp(0, this.level.boss.maxHp);
    // Sulla schermata di vittoria il gioco non aggiorna più i timer: il
    // cartellino del fuoco rapido va spento qui.
    this.ui.setBoost(false);
    this.boostNotice = 0;
    // Livello vinto: il checkpoint lo dice, così chi chiude la scheda sulla
    // schermata di vittoria la ritrova al riaprire invece del boss da rifare.
    this.saveRun({ won: true });
  }

  /** Fine livello: schermata di vittoria o, all'ultimo livello, di traguardo. */
  showRunResult() {
    if (this.levelNumber >= CONFIG.scoring.finalLevel) {
      this.showFinal();
      return;
    }
    this.showVictory();
  }

  /** Schermata di vittoria del livello: fine dell'animazione o ripresa. */
  showVictory() {
    this.ui.setVictory({
      level: this.levelNumber,
      soldiers: this.crowd.count,
      relics: this.relics.length,
      score: this.score,
      // Del solo livello vinto, non della run (vedi countLoss).
      losses: this.levelLosses,
      stars: this.levelStars,
      bestStars: this.levelBestStars,
    });
    this.ui.showScreen('victory');
  }

  /**
   * Traguardo: la run è finita. Niente più checkpoint, si riparte da capo con
   * "Nuova run".
   */
  showFinal() {
    this.state = 'final';
    clearRun();
    this.updateBestScore();
    this.ui.setFinal({
      score: this.score,
      level: this.levelNumber,
      best: this.best.score ?? 0,
      stars: this.levelStars,
      bestStars: this.levelBestStars,
    });
    this.ui.showScreen('final');
  }

  handleGameOver(cause = this.lastCause) {
    if (this.state !== 'playing') return;
    this.state = 'defeat';
    // Game over = fine della run: niente più checkpoint da riprendere. Se il
    // salvataggio è più avanti di questo punto l'ha scritto un'altra scheda:
    // resta lui (vedi clearRun).
    clearRun({ level: this.levelNumber, z: this.crowd.position.z });
    // Se la folla muore durante uno slam, il telegrafo non deve restare a terra.
    this.level?.boss?.cancelAttack();
    this.ui.hideBoss();
    this.ui.setBoost(false);
    this.boostNotice = 0;
    this.audio.play('defeat');
    this.vibrate([60, 50, 120]);
    // Il record dei punti si aggiorna qui: la run è finita.
    this.updateBestScore();
    this.ui.setDefeat({
      level: this.levelNumber,
      progress: clamp(this.crowd.position.z / this.stopZ, 0, 1),
      cause,
      score: this.score,
    });
    // Con che potenza si è arrivati e dove si è persa la folla: senza, il game
    // over dice solo dove ci si è fermati.
    this.ui.setRunSummary({
      damage: this.shotDamage,
      rate: 1 / volleyInterval(this.run.fireRateMul),
      relics: this.relics.length,
      losses: this.losses,
    });
    this.ui.showScreen('defeat');
  }

  /* ------------------------------------------------------------------ */
  /* Progressione                                                        */
  /* ------------------------------------------------------------------ */

  createLevel(number) {
    // Il bioma cambia ogni 4 livelli: palette, nebbia e sagome laterali.
    this.world?.setBiome(biomeForLevel(number));
    if (this.level) this.level.dispose();

    this.level = new Level({
      scene: this.scene,
      effects: this.effects,
      number,
      // Gli HP dei barili seguono il danno reale della run (reliquie comprese),
      // così durano gli stessi secondi a ogni livello: vedi barrelHp.
      power: firePower(this.run),
      // Danno di riporto della run: barili e boss lo usano per tenere le
      // durate ferme mentre il rateo oltre il tetto diventa danno.
      overflow: overflowDamage(this.run.fireRateMul),
      onPanel: (operation) => this.applyOperation(operation),
      onBarrelDestroyed: (bonus, position) => this.grantBonus(bonus, position),
      // Il santuario passa anche il prezzo del patto (0 per le altre reliquie).
      onShrinePick: (relic, cost) => this.acquireRelic(relic, null, cost),
      onWeakPoint: () => this.audio.play('weak'),
      // Lo scontro comincia quando Level ingaggia il boss: un solo punto in
      // cui si decide, con la folla reale di quel momento.
      onBossEngaged: () => this.startBossFight(),
      onBossDamaged: (hp, maxHp) => this.ui.setBossHp(hp, maxHp),
      onBossDefeated: () => this.handleBossDefeated(),
      // Costruzione diluita sui frame: il primo frame del round resta leggero.
      defer: true,
    });

    this.stopZ = this.level.bossZ - CONFIG.movement.stopBeforeBoss;
  }

  startLevel(number, startCount = CONFIG.crowd.startCount) {
    this.levelNumber = number;
    this.createLevel(number);
    // Le perdite del livello cominciano da zero: quelle della run restano.
    this.levelLosses = createLosses();
    // Carico di inizio livello (per rigiocarlo) e stelle del tentativo.
    this.levelStartCrowd = startCount;
    this.levelStartRelics = this.relics.map((relic) => relic.id);
    this.levelStars = 0;
    this.levelBestStars = 0;

    this.crowd.reset(startCount);
    this.bullets.reset();
    this.effects.reset();

    // Le statistiche della run arrivano già impostate: sopravvivono ai
    // livelli successivi e si azzerano solo quando la run finisce.
    this.baseSpeed = Math.min(
      CONFIG.movement.maxSpeed,
      CONFIG.movement.baseSpeed + (number - 1) * CONFIG.movement.speedPerLevel
    );
    this.levelSpeedMul = 1;
    this.speed = this.baseSpeed;
    this.fireTimer = 0;
    this.boostTimer = 0;
    this.boostNotice = 0;
    this.saveTimer = 0;
    this.stunTimer = 0;
    this.victoryTimer = 0;
    this.state = 'playing';

    this.ui.setLevel(number);
    this.ui.setScore(this.score);
    this.updateBest();
    this.ui.setCount(this.crowd.count);
    this.ui.setRelics(this.relics);
    this.ui.setBuild(this.run);
    this.ui.setProgress(0);
    this.ui.hideBoss();
    this.ui.setBoost(false);
    this.ui.showScreen(null);
    this.ui.showHint();
    this.snapCamera();
    // Checkpoint della run: chiudendo la scheda si riparte da qui.
    this.saveRun();
  }

  /**
   * Checkpoint: livello, folla, reliquie, scudi e punto del ponte. `won` dice
   * che il livello è vinto (vedi `handleBossDefeated`).
   */
  saveRun({
    level = this.levelNumber,
    crowd = this.crowd.count,
    z = this.crowd.position.z,
    won = false,
    startCrowd = this.levelStartCrowd,
    startRelics = this.levelStartRelics,
    stars = this.levelStars,
  } = {}) {
    writeRun({
      level,
      crowd,
      relics: this.relics.map((relic) => relic.id),
      z,
      slow: this.levelSpeedMul,
      shield: this.run.shieldCharges,
      score: this.score,
      lost: this.losses,
      levelLost: this.levelLosses,
      startCrowd,
      startRelics,
      stars,
      won,
    });
  }

  /**
   * Vittoria di un livello: salva le stelle del tentativo (tenendo il massimo)
   * e il carico di inizio livello, così il livello si può rigiocare dal menu.
   */
  recordLevelWin() {
    const stars = starsForLevel(this.levelLosses, this.crowd.count);
    const levels = writeLevelResult(this.levelNumber, stars, {
      crowd: this.levelStartCrowd,
      relics: this.levelStartRelics,
    });
    this.levelStars = stars;
    this.levelBestStars = levels.stars[this.levelNumber] ?? stars;
  }

  /** Menu Livelli: sbloccati i livelli già vinti (o superati secondo il record). */
  levelList() {
    const { stars } = readLevels();
    const bestLevel = this.best.level ?? 0;
    const list = [];
    for (let number = 1; number <= CONFIG.scoring.finalLevel; number += 1) {
      const count = stars[number] ?? 0;
      list.push({
        number,
        stars: count,
        unlocked: count > 0 || number < bestLevel,
      });
    }
    return list;
  }

  /** Apre la scelta livello dal menu principale. */
  openLevels() {
    if (this.state !== 'menu') return;
    this.best = readBest();
    this.ui.setLevels(this.levelList());
    this.ui.showScreen('levels');
  }

  /** Dalla scelta livello al menu principale. */
  closeLevels() {
    this.state = 'menu';
    this.ui.setResume(readRun());
    this.ui.showScreen('menu');
  }

  /**
   * Rigioca un livello già vinto: nuova run dal livello, con la folla e le
   * reliquie con cui lo si era vinto (vedi readLevelLoadout). La vittoria
   * aggiorna le stelle solo se fa meglio.
   */
  startSelectedLevel(level) {
    const number = Math.floor(Number(level));
    const entry = this.levelList().find((item) => item.number === number);
    if (!entry?.unlocked) return false;

    const loadout = readLevelLoadout(number);
    clearRun();
    this.resetRun();
    for (const id of loadout?.relics ?? []) {
      const relic = RELICS.find((item) => item.id === id);
      if (!relic) continue;
      applyRelic(this.run, relic);
      this.relics.push(relic);
    }
    this.startLevel(number, loadout?.crowd ?? CONFIG.crowd.startCount);
    return true;
  }

  /** Record dei punti: si salva a fine run, vittoria finale compresa. */
  updateBestScore() {
    if (this.score <= (this.best.score ?? 0)) return;
    this.best = { ...this.best, score: this.score };
    writeBest(this.best);
    this.ui.setRecord(this.best);
  }

  /**
   * Aggiorna il record (livello più alto raggiunto) e lo mostra nei menu. Il
   * salvataggio avviene quando si mette piede in un livello mai visto, così il
   * record è il punto più avanti raggiunto, non l'ultimo game over.
   */
  updateBest() {
    if (this.levelNumber > (this.best.level ?? 0)) {
      // Il record porta anche i punti: si tengono quelli già salvati.
      this.best = { ...this.best, level: this.levelNumber, soldiers: this.crowd.count };
      writeBest(this.best);
    }
    this.ui.setRecord(this.best);
  }

  /** Mute dell'audio (preferenza salvata): lo chiama il pulsante dell'HUD. */
  toggleMute() {
    const muted = this.audio.toggle();
    this.ui.setMuted(muted);
    return muted;
  }

  /** Tetto del pixel ratio secondo la qualità scelta (vedi CONFIG.graphics). */
  applyPixelRatio() {
    if (!this.renderer) return;
    const cap = CONFIG.graphics.pixelRatio[this.quality] ?? 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  }

  /**
   * Cambia la qualità grafica dalle opzioni: resta salvata per le partite
   * dopo e si applica subito, senza ricaricare la pagina.
   */
  setQuality(quality, { auto = false } = {}) {
    if (!(quality in CONFIG.graphics.pixelRatio)) return this.quality;
    // La scelta del giocatore ha sempre la precedenza sulla discesa automatica
    // e resta salvata anche dopo una ricarica.
    if (!auto) {
      this.qualityPinned = true;
      writeQualityPinned(true);
    }
    this.lowFpsSeconds = 0;
    this.quality = quality;
    writeQuality(quality);
    this.applyPixelRatio();
    this.resize();
    this.ui.setQuality(quality);
    return this.quality;
  }

  /**
   * Apre le Opzioni dal menu o dal pulsante dell'HUD. Durante la partita il
   * gioco va in pausa: nessun timer avanza (vedi update), quindi il boss non
   * attacca e la folla non si muove mentre si cambia audio o grafica.
   */
  openOptions() {
    const running = this.state === 'playing' || this.state === 'bossDefeated';
    this.optionsReturnState = running ? this.state : null;
    if (running) {
      this.state = 'paused';
      this.keyAxis = 0;
    }
    this.ui.openOptions({ fromGame: running });
  }

  /** Chiude le Opzioni: riprende la partita oppure torna al menu. */
  closeOptions() {
    if (this.optionsReturnState) {
      this.state = this.optionsReturnState;
      this.optionsReturnState = null;
      this.ui.showScreen(null);
    } else {
      this.state = 'menu';
      this.ui.showScreen('menu');
    }
  }

  /**
   * Esci dal gioco (pulsante delle opzioni). Il browser di solito non lascia
   * chiudere la scheda a uno script: se `window.close()` non fa niente, si
   * ferma il gioco e resta la schermata di congedo, da cui si può tornare al
   * menu.
   */
  exit() {
    try {
      window.close();
    } catch {
      /* la chiusura è bloccata: si mostra la schermata di congedo */
    }
    this.state = 'exit';
    this.ui.hideHint();
    this.ui.showScreen('exit');
  }

  /** Dalla schermata di congedo al menu principale. */
  backToMenu() {
    this.state = 'menu';
    this.ui.setResume(readRun());
    this.ui.showScreen('menu');
  }

  /**
   * Azzera la run: statistiche e reliquie tornano ai valori di partenza, e con
   * loro il caso peggiore del contatore (minimo di fps, massimo di proiettili),
   * che altrimenti resterebbe quello della partita precedente.
   */
  resetRun() {
    this.run = createRunStats();
    this.relics = [];
    this.losses = createLosses();
    this.levelLosses = createLosses();
    this.score = 0;
    this.shotDamage = 0;
    this.ui.resetPerf();
  }

  start() {
    // Nuova partita: il vecchio checkpoint non vale più, e senza cancellarlo il
    // confronto in `writeRun` lo terrebbe (è più avanti del livello 1).
    clearRun();
    this.resetRun();
    this.startLevel(1);
  }

  /**
   * Riprende la run salvata: livello, folla, reliquie, scudi e punto del ponte
   * del checkpoint. La scena 3D non c'è più: il livello si ricostruisce con un
   * tracciato nuovo, ma la folla riparte dal punto salvato e gli ostacoli
   * dietro non si riattivano. Se il livello era vinto, torna la schermata di
   * vittoria.
   */
  resume() {
    const saved = readRun();
    if (!saved) return false;

    this.resetRun();
    // Perdite e punti già avuti prima della ricarica: il riepilogo di fine run
    // li conta tutti, non solo quelli dopo la ripresa.
    this.losses = saved.lost;
    this.score = saved.score;

    for (const id of saved.relics) {
      const relic = RELICS.find((item) => item.id === id);
      if (!relic) continue;
      applyRelic(this.run, relic);
      this.relics.push(relic);
    }

    // Livello vinto: la schermata di vittoria, e "Avanti" riparte dal livello
    // dopo con la folla del riporto. Dietro lo schermo si costruisce il livello
    // vinto, con la folla all'arena e il boss già caduto: la stessa scena che si
    // vede quando si vince sul posto (al posto della vetrina del menu).
    if (saved.won) {
      this.levelNumber = saved.level;
      // Stelle del tentativo dal checkpoint; se mancano (checkpoint vecchio)
      // valgono quelle migliori del livello.
      const bestStars = readLevels().stars[saved.level] ?? 0;
      this.levelStars = saved.stars || bestStars;
      this.levelBestStars = bestStars;
      this.createLevel(saved.level);
      this.crowd.reset(saved.crowd);
      this.crowd.position.z = this.stopZ;
      this.state = 'victory';
      // Boss già caduto: `die()` chiama handleBossDefeated, che con lo stato
      // diverso da 'playing' non risalva niente; il passo grande lo fa sparire.
      const boss = this.level.boss;
      if (boss) {
        boss.die();
        boss.update(1, this.elapsed);
      }
      this.showRunResult();
      this.snapCamera();
      return true;
    }

    // Gli scudi consumati restano consumati: le reliquie ne danno il massimo,
    // il checkpoint dice quanti ne restavano.
    if (saved.shield !== null) {
      this.run.shieldCharges = Math.min(saved.shield, this.run.shieldCharges);
    }

    this.startLevel(saved.level, saved.crowd);
    // Il carico di inizio livello resta quello di prima della ripresa, non la
    // folla a metà ponte né le reliquie raccolte nel livello.
    if (saved.startCrowd != null) this.levelStartCrowd = saved.startCrowd;
    if (saved.startRelics != null) this.levelStartRelics = saved.startRelics;
    // La penalità di velocità dei pannelli a rischio resta quella salvata.
    this.levelSpeedMul = saved.slow;

    // Le perdite del livello in corso tornano come erano: la riga della
    // vittoria le mostra anche se il livello è stato ripreso.
    this.levelLosses = saved.levelLost;

    // La folla riparte dal punto salvato. I trigger di pannelli, barili e
    // santuari guardano il passaggio della folla, quindi quelli dietro non si
    // riattivano: il primo update parte già oltre.
    this.crowd.position.z = saved.z;
    this.snapCamera();
    this.saveRun();
    return true;
  }

  restart() {
    // Il game over chiude la run: si riparte da zero, reliquie comprese.
    this.resetRun();
    this.startLevel(this.levelNumber);
  }

  nextLevel() {
    // Stesso run, livello successivo: reliquie e statistiche restano.
    this.startLevel(this.levelNumber + 1, this.nextCrowd());
  }

  /**
   * Folla che passa al livello dopo: una parte di quella attuale, più un minimo
   * per ogni reliquia raccolta (vedi carriedCrowd). La usano sia "Avanti" sia il
   * checkpoint scritto a boss sconfitto, così non possono divergere.
   */
  nextCrowd() {
    return carriedCrowd(this.crowd.count, this.relics.length);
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

    // Il conteggio 3D coprirebbe la colonna dei cartelli del santuario o le
    // pillole larghe dei patti: sfuma quando la camera si centra sul cancello e
    // vicino ai pannelli a rischio. L'HUD tiene sempre il numero.
    const badge =
      clamp(1 - (focus - 0.5) / 0.35, 0, 1) *
      (this.level?.riskPanelFade?.(this.crowd.position.z) ?? 1);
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

    const lookAhead = this.level?.bossEngaged ? 10 : config.lookAhead;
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
    if (!this.renderer) return;
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;

    this.applyPixelRatio();
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }
}
