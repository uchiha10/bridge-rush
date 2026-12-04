/**
 * level.js — Generatore e gestore del livello (300 m).
 *
 * Il layout è deterministico per livello (seed derivato dal numero): così
 * "Riprova" ripropone lo stesso tracciato, mentre ogni livello nuovo cambia.
 * Alterna pannelli matematici, barili e piccole orde, poi il boss in fondo.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { PanelPair } from './panels.js';
import { Barrel } from './barrels.js';
import { Shrine } from './shrine.js';
import { rollChoices } from './relics.js';
import { Horde } from './enemies.js';
import { Boss } from './boss.js';
import { barrelHp, bossEngagePower, bossHp } from './balance.js';
import { mulberry32, pick, randRange, disposeObject3D, formatCompact } from './utils.js';

export class Level {
  constructor({
    scene,
    effects,
    number,
    power = 1,
    onPanel,
    onBarrelDestroyed,
    onShrinePick,
    onBossEngaged,
    onBossDamaged,
    onBossDefeated,
  }) {
    // Tutto il livello vive in un unico gruppo: creazione, rimozione e
    // pulizia delle risorse si riducono a un solo oggetto.
    this.root = new THREE.Group();
    scene.add(this.root);

    this.effects = effects;
    this.number = number;
    // Potenza di fuoco della run all'inizio del livello (danno × cadenza
    // delle reliquie): è la base degli HP dei barili, vedi balance.js.
    this.power = power;
    this.onPanel = onPanel;
    this.onBarrelDestroyed = onBarrelDestroyed;
    this.onShrinePick = onShrinePick;
    this.onBossEngaged = onBossEngaged;
    this.onBossDamaged = onBossDamaged;
    this.onBossDefeated = onBossDefeated;

    this.rng = mulberry32(1337 + number * 977);
    this.panels = [];
    this.barrels = [];
    this.shrines = [];
    this.hordes = [];
    this.boss = null;
    // Gli HP del boss si ricalcolano una volta all'ingaggio, con la folla
    // effettiva (vedi l'update): non con quella di inizio livello.
    this.bossEngaged = false;
    this.prevCrowdZ = null;
    this.targets = [];

    this.build();
  }

  /* ------------------------------------------------------------------ */
  /* Costruzione                                                         */
  /* ------------------------------------------------------------------ */

  build() {
    const cfg = CONFIG;
    const width = cfg.bridge.deckWidth;
    const bossZ = cfg.bridge.length - cfg.boss.zClear;
    const endZ = bossZ - 18;

    // Santuari: le posizioni si scelgono PRIMA, così nessun ostacolo finisce
    // sopra un santuario e c'è spazio per leggere le tre reliquie.
    const shrineZs = [];
    for (
      let shrineZ = cfg.shrines.firstZ;
      shrineZ < endZ;
      shrineZ += randRange(this.rng, cfg.shrines.minGap, cfg.shrines.maxGap)
    ) {
      shrineZs.push(shrineZ);
    }

    // Sequenza che alterna gli ostacoli (facile da modificare).
    const sequence = ['panel', 'barrel', 'horde', 'panel', 'barrel', 'horde', 'panel', 'barrel', 'horde'];
    let z = cfg.panels.firstZ;
    let step = 0;
    let shrineIndex = 0;

    while (z < endZ) {
      const nextShrine = shrineZs[shrineIndex];
      if (nextShrine !== undefined && z > nextShrine - cfg.shrines.clearance) {
        this.addShrine(nextShrine);
        shrineIndex += 1;
        z = nextShrine + cfg.shrines.clearance;
        continue;
      }

      const type = sequence[step % sequence.length];

      if (type === 'panel') {
        // Il primo pannello è sempre "facile" (+10 contro -5): serve da tutorial.
        this.addPanelPair(z, width, step === 0);
        z += randRange(this.rng, cfg.panels.minGap, cfg.panels.maxGap);
      } else if (type === 'barrel') {
        this.addBarrel(z, width);
        if (this.rng() < 0.28) this.addBarrel(z + 2.6, width);
        z += randRange(this.rng, cfg.barrels.minGap, cfg.barrels.maxGap);
      } else {
        this.addHorde(z);
        z += randRange(this.rng, cfg.enemies.minGap, cfg.enemies.maxGap);
      }

      step += 1;
    }

    this.boss = new Boss(this.root, {
      z: bossZ,
      // Valore base (folla di riferimento): viene riscritto all'ingaggio.
      hp: bossHp(this.power),
      effects: this.effects,
      onDamage: this.onBossDamaged,
      onDefeated: this.onBossDefeated,
    });
  }

  addPanelPair(z, width, tutorial = false) {
    const good = tutorial ? { kind: 'add', value: 10 } : pick(this.rng, CONFIG.panels.good);
    const bad = tutorial ? { kind: 'sub', value: 5 } : pick(this.rng, CONFIG.panels.bad);
    // Il lato buono si alterna: bisogna leggere i cartelli, non correre a sinistra.
    const goodOnLeft = this.rng() < 0.5;

    const pair = new PanelPair(this.root, {
      z,
      width,
      height: CONFIG.panels.height,
      leftOp: goodOnLeft ? good : bad,
      rightOp: goodOnLeft ? bad : good,
    });

    this.panels.push(pair);
  }

  addShrine(z) {
    const relics = rollChoices(this.rng, CONFIG.shrines.choices);
    // Nessuna reliquia disponibile: un santuario senza piedistalli non avrebbe
    // senso (e `consume` non avrebbe nulla da dare).
    if (relics.length === 0) return;

    const shrine = new Shrine(this.root, {
      z,
      width: CONFIG.bridge.deckWidth,
      spread: CONFIG.shrines.spread,
      relics,
    });

    this.shrines.push(shrine);
  }

  addBarrel(z, width) {
    const cfg = CONFIG.barrels;
    // HP dalla durata obiettivo, con una piccola variazione per non avere
    // barili tutti identici.
    const targetHp = barrelHp(z / CONFIG.bridge.length, this.power);
    const hp = Math.round(targetHp * randRange(this.rng, 0.9, 1.1));
    const x = randRange(this.rng, -width / 2 + 1.3, width / 2 - 1.3);
    // Barile "tesoro" raro: al posto del solito bonus lascia una reliquia.
    const roll = this.rng();
    const bonus =
      roll < cfg.relicChance
        ? { kind: 'relic' }
        : roll < cfg.relicChance + cfg.rapidFireChance
          ? { kind: 'rapidFire' }
          : { kind: 'soldiers', value: cfg.bonusSoldiers };

    const barrel = new Barrel(this.root, {
      z,
      x,
      hp,
      bonus,
      effects: this.effects,
      radius: cfg.radius,
      onDestroyed: this.onBarrelDestroyed,
    });

    this.barrels.push(barrel);
  }

  addHorde(z) {
    const cfg = CONFIG.enemies;
    const count = Math.min(
      cfg.maxCount,
      Math.round(cfg.baseCount + (this.number - 1) * cfg.countPerLevel)
    );

    const horde = new Horde(this.root, {
      z,
      count,
      spreadX: cfg.spreadX,
      spreadZ: cfg.spreadZ,
      rng: this.rng,
    });

    this.hordes.push(horde);
  }

  /* ------------------------------------------------------------------ */
  /* Update                                                              */
  /* ------------------------------------------------------------------ */

  update(dt, elapsed, crowd, game) {
    const previousZ = this.prevCrowdZ ?? crowd.position.z;

    // --- Pannelli: si attivano quando il centro folla attraversa la soglia.
    for (const pair of this.panels) {
      pair.update(dt);

      if (previousZ < pair.z && crowd.position.z >= pair.z) {
        const operation = pair.consume(crowd.position.x);
        if (operation) this.onPanel?.(operation);
      }
    }

    // --- Barili: schiacciati se la folla li tocca.
    for (const barrel of this.barrels) {
      barrel.update(dt, elapsed);
      if (!barrel.alive) continue;

      const nearZ =
        Math.abs(barrel.z - crowd.position.z) < crowd.radius + 1.0;
      const nearX =
        Math.abs(barrel.x - crowd.position.x) < crowd.radius + CONFIG.barrels.radius;

      if (nearZ && nearX) {
        // Danno da contatto: gli HP residui del barile, con il tetto di
        // CONFIG.barrels.trampleFraction sulla folla (almeno 1 soldato).
        const cap = Math.max(1, Math.ceil(crowd.count * CONFIG.barrels.trampleFraction));
        const lost = Math.min(barrel.hp, cap);
        barrel.destroy(false); // nessun bonus: è stato travolto
        game.damageCrowd(lost, { x: barrel.x, z: barrel.z }, `-${formatCompact(lost)}`);
      }
    }

    // --- Santuari: come i pannelli, si attivano attraversando la soglia.
    for (const shrine of this.shrines) {
      shrine.update(dt, elapsed, crowd.position.z);

      if (previousZ < shrine.z && crowd.position.z >= shrine.z) {
        const relic = shrine.consume(crowd.position.x);
        if (relic) this.onShrinePick?.(relic);
      }
    }

    // --- Orde
    for (const horde of this.hordes) {
      horde.update(dt, elapsed, crowd, game);
    }

    // --- Boss: invulnerabile finché la folla non arriva nell'arena. Gli HP
    // vengono ricalcolati una volta sola qui, così contano la folla con cui si
    // arriva davvero allo scontro (trascinamento e pannelli compresi) e la
    // potenza corrente della run: le reliquie raccolte nei santuari del livello
    // alzano il DPS, quindi senza questo gli HP resterebbero tarati su una
    // potenza più bassa e il pavimento di bossMinSeconds non varrebbe. Il
    // livello 1 è il riferimento della curva e usa `referenceCrowdEnd`, quindi
    // tiene i valori di sempre: vedi bossHp.
    if (this.boss) {
      const engageZ = this.boss.z - CONFIG.movement.stopBeforeBoss - 1.5;
      const engaged = this.boss.alive && crowd.position.z >= engageZ;

      if (engaged && !this.bossEngaged) {
        this.bossEngaged = true;
        const bossCrowd = this.number === 1 ? CONFIG.balance.referenceCrowdEnd : crowd.count;
        // Livello 1: potenza e folla di riferimento, quindi valori sempre
        // identici anche se arrivassero reliquie prima del boss. Dagli altri
        // livelli conta la potenza corrente della run; la regola sta in
        // balance.js perché la usa anche la simulazione.
        const power = bossEngagePower(this.number, this.power, game?.run);
        this.boss.setMaxHp(bossHp(power, bossCrowd));
        this.onBossEngaged?.();
        this.onBossDamaged?.(this.boss.hp, this.boss.maxHp);
      }

      this.boss.target.active = engaged;
      this.boss.update(dt, elapsed, crowd, game);
    }

    this.prevCrowdZ = crowd.position.z;
  }

  /**
   * Aggiorna le etichette HP (boss e barili) una volta per frame, dopo che i
   * proiettili hanno fatto danno: i colpi di una salva si sommano in un solo
   * ridisegno invece di uno per proiettile.
   */
  flushHud() {
    if (this.boss) this.boss.flushHud();
    for (const barrel of this.barrels) barrel.flushLabel();
  }

  /** Lista riusata dei bersagli per il pool di proiettili. */
  getTargets() {
    const targets = this.targets;
    targets.length = 0;

    for (const barrel of this.barrels) {
      if (barrel.alive) targets.push(barrel.target);
    }
    for (const horde of this.hordes) {
      horde.collectTargets(targets);
    }
    if (this.boss?.alive) {
      // Il core, quando esposto, va controllato prima del corpo: i colpi che
      // lo centrano fanno danno maggiorato, gli altri colpiscono il boss.
      if (this.boss.weakPointOpen) targets.push(this.boss.coreTarget);
      targets.push(this.boss.target);
    }

    return targets;
  }

  /**
   * 0..1: quanto la camera deve inquadrare il santuario per la folla in z.
   * Sale nelle ultime `focusDistance` unità, resta alta attraversando il
   * cancello e rientra in `focusRelease` unità: serve a tenere interi i tre
   * cartelli anche quando la folla è tutta a destra o a sinistra.
   */
  shrineFocus(crowdZ) {
    let focus = 0;

    for (const shrine of this.shrines) {
      const ahead = shrine.z - crowdZ;
      const local =
        ahead >= 0
          ? 1 - Math.min(1, ahead / CONFIG.shrines.focusDistance)
          : 1 - Math.min(1, -ahead / CONFIG.shrines.focusRelease);

      focus = Math.max(focus, local);
    }

    return focus;
  }

  get bossZ() {
    return this.boss ? this.boss.z : CONFIG.bridge.length;
  }

  /** Pulizia completa quando si passa al livello successivo. */
  dispose() {
    this.root.removeFromParent();
    disposeObject3D(this.root);
  }
}
