/**
 * level.js — Generatore e gestore del livello (300 m).
 *
 * Il layout cambia a ogni tentativo: posizioni, scelte e premi di pannelli,
 * barili, orde, santuari e crolli sono estratti a caso con `Math.random`.
 * Dal livello 2 gli ostacoli seguono gli schemi curati di `patterns.js`; il
 * livello 1 resta sulla sequenza fissa. Il boss è sempre in fondo al ponte.
 */
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { PanelPair, panelFlat } from './panels.js';
import { Barrel } from './barrels.js';
import { Collapse } from './collapse.js';
import { Shrine } from './shrine.js';
import { LEVEL_ONE_EXCLUDE, rollChoices } from './relics.js';
import { Horde } from './enemies.js';
import { selectPattern } from './patterns.js';
import { Boss } from './boss.js';
import { themeForLevel } from './biomes.js';
import {
  barrelBonus,
  barrelHp,
  barrelHpForCrowd,
  bossEngageOverflow,
  bossEngagePower,
  bossHpForLevel,
  collapseCount,
  trampleLoss,
} from './balance.js';
import { mulberry32, pick, randRange, disposeObject3D, formatCompact, clamp } from './utils.js';

// Il conteggio 3D della folla sparisce avvicinandosi ai patti: le pillole
// larghe dei pannelli a rischio arrivano al centro e lo coprirebbero. Resta
// visibile fino a 12 unità dal patto, poi sfuma fino a sparire a 8.
const RISK_BADGE_FADE = 4;
const RISK_BADGE_HIDE = 8;

export class Level {
  constructor({
    scene,
    effects,
    number,
    power = 1,
    overflow = 1,
    onPanel,
    onBarrelDestroyed,
    onShrinePick,
    onBossEngaged,
    onBossDamaged,
    onBossDefeated,
    onWeakPoint,
    // `defer`: la costruzione avviene un passo per frame (vedi buildNext)
    // invece di colpo. Il Game lo usa per non avere un frame lungo all'inizio
    // di ogni round; test e strumenti lasciano il valore di partenza.
    defer = false,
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
    // Danno di riporto all'inizio del livello (vedi overflowDamage): insieme a
    // `power` tara gli HP dei barili, così durano gli stessi secondi anche
    // quando il rateo delle reliquie è oltre il tetto del motore.
    this.overflow = overflow;
    // Potenza e danno di riporto correnti, aggiornati a ogni frame: sono il
    // riferimento con cui si ritarano gli HP dei corazzati all'apertura e del
    // boss all'ingaggio (bossEngagePower, bossEngageOverflow), così una regola
    // sola per entrambi.
    this.engagePower = power;
    this.engageOverflow = overflow;
    this.onPanel = onPanel;
    this.onBarrelDestroyed = onBarrelDestroyed;
    this.onShrinePick = onShrinePick;
    this.onBossEngaged = onBossEngaged;
    this.onBossDamaged = onBossDamaged;
    this.onBossDefeated = onBossDefeated;
    this.onWeakPoint = onWeakPoint;

    // Ogni tentativo estrae un seme nuovo da `Math.random` e costruisce il
    // proprio tracciato con un generatore dedicato: così il layout non dipende
    // da cosa succede in partita (spari compresi). Bot e test sostituiscono
    // `Math.random` con un generatore a seed, quindi i loro giri restano uguali.
    this.rng = mulberry32(Math.floor(Math.random() * 0x100000000));
    this.panels = [];
    this.barrels = [];
    this.shrines = [];
    this.hordes = [];
    this.collapses = [];
    // Schemi scelti dal generatore (vuoto nel livello 1, che resta sulla
    // sequenza fissa): serve a test e bot per controllare l'alternanza.
    this.patternIds = [];
    this.boss = null;
    // Gli HP del boss si ricalcolano una volta all'ingaggio, con la folla
    // effettiva (vedi l'update): non con quella di inizio livello.
    this.bossEngaged = false;
    this.prevCrowdZ = null;
    this.targets = [];
    // Passi di costruzione ancora da fare (vedi buildSteps e buildNext).
    // Il boss si crea subito: la sua z decide la fine del ponte, che serve al
    // Game già all'inizio del round.
    this.boss = this.createBoss();
    this.building = this.buildSteps();
    this.built = false;

    if (!defer) this.buildAll();
  }

  /* ------------------------------------------------------------------ */
  /* Costruzione                                                         */
  /* ------------------------------------------------------------------ */

  /**
   * Costruzione del livello: un ostacolo per passo.
   *
   * È un generatore e non un ciclo: `yield` sospende la costruzione e la
   * riprende al frame dopo (vedi buildNext). Estrazioni casuali e distanze
   * restano nello stesso ordine di un ciclo intero: sospendere e riprendere
   * non cambia il tracciato di quel tentativo.
   */
  *buildSteps() {
    const cfg = CONFIG;
    const width = cfg.bridge.deckWidth;
    const endZ = this.boss.z - 18;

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

    // Il livello 1 tiene la sequenza fissa di sempre, per non cambiarne il
    // tracciato; dal livello 2 si usano gli schemi curati di `patterns.js`.
    const legacySequence = ['panel', 'barrel', 'horde', 'panel', 'barrel', 'horde', 'panel', 'barrel', 'horde'];
    const usePatterns = this.number >= CONFIG.patterns.fromLevel;
    let patternSteps = [];
    let lastType = null;
    let z = cfg.panels.firstZ;
    let step = 0;
    let panelIndex = 0;
    let shrineIndex = 0;

    const nextObstacleType = () => {
      if (!usePatterns) return legacySequence[step % legacySequence.length];
      if (patternSteps.length === 0) {
        const pattern = selectPattern({
          history: this.patternIds,
          lastType,
          rng: this.rng,
          level: this.number,
        });
        this.patternIds.push(pattern.id);
        patternSteps = pattern.steps.slice();
      }
      const type = patternSteps.shift();
      lastType = type;
      return type;
    };

    while (z < endZ) {
      const nextShrine = shrineZs[shrineIndex];
      if (nextShrine !== undefined && z > nextShrine - cfg.shrines.clearance) {
        const shrine = this.addShrine(nextShrine);
        shrineIndex += 1;
        z = nextShrine + cfg.shrines.clearance;
        if (shrine) {
          // Un piedistallo per passo: ognuno crea i suoi cartelli (canvas).
          for (let i = 0; i < shrine.relics.length; i += 1) {
            shrine.addPedestal(i);
            yield;
          }
        }
        continue;
      }

      const type = nextObstacleType();

      if (type === 'panel') {
        // Il primo pannello del livello 1 è il tutorial (+10 contro −5); tutti
        // gli altri alternano +25%/+40% a una quantità fissa che segue la folla
        // tipica di quel punto del ponte, primo pannello e centrali compresi
        // (vedi CONFIG.panels.panelCrowd).
        const mode = step === 0 && this.number === 1 ? 'tutorial' : 'normal';
        this.addPanelPair(z, width, mode, panelIndex);
        panelIndex += 1;
        z += randRange(this.rng, cfg.panels.minGap, cfg.panels.maxGap);
      } else if (type === 'barrel') {
        this.addBarrel(z, width);
        z += randRange(this.rng, cfg.barrels.minGap, cfg.barrels.maxGap);
      } else {
        this.addHorde(z);
        z += randRange(this.rng, cfg.enemies.minGap, cfg.enemies.maxGap);
      }

      step += 1;
      // Un ostacolo per passo: il frame può chiudersi qui (vedi buildNext).
      yield;
    }

    // Corsie che crollano: dal livello 2, in tratti liberi. Il livello 1 non ne
    // ha e non consuma nemmeno un numero casuale in più.
    if (this.number >= CONFIG.collapses.fromLevel) {
      this.addCollapses(endZ);
      yield;
    }

    this.built = true;
  }

  /**
   * Aggiunge le corsie che crollano del livello, distribuite lungo il ponte e
   * messe in tratti liberi. Usa il generatore del livello, estratto da
   * `Math.random`: posizione e corsia cambiano a ogni tentativo.
   */
  addCollapses(endZ) {
    const cfg = CONFIG.collapses;
    const count = collapseCount(this.number);
    const half = cfg.length / 2;
    const lanes = Object.values(CONFIG.boss.laneCenters);
    const scales = [1, cfg.relaxedScale];

    const neighbors = [
      [this.panels, cfg.panelClearance],
      [this.barrels, cfg.obstacleClearance],
      [this.hordes, cfg.obstacleClearance],
      [this.shrines, cfg.shrineClearance],
    ];
    const isFree = (z, scale) => {
      if (z - half < cfg.minZ || z + half > endZ) return false;
      const clear = (objects, extra) =>
        objects.every((object) => Math.abs(z - object.z) >= half + extra * scale);
      return (
        neighbors.every(([objects, extra]) => clear(objects, extra)) &&
        // La distanza tra due crolli non si accorcia mai: l'avviso del secondo
        // deve partire dopo che la folla ha superato il primo.
        this.collapses.every(
          (object) => Math.abs(z - object.z) >= half + cfg.collapseClearance
        )
      );
    };

    for (let i = 0; i < count; i += 1) {
      // Ogni crollo ha la sua fascia del ponte e pesca a caso un punto libero
      // al suo interno; se non ce ne sono, il più vicino fuori fascia.
      const slot = (cfg.lastTarget - cfg.firstTarget) / count;
      const from = endZ * (cfg.firstTarget + i * slot);
      const to = endZ * (cfg.firstTarget + (i + 1) * slot);
      const target = randRange(this.rng, from, to);

      // Una corsia per crollo finché ce ne sono di libere: con tutte e tre
      // usate (quarto crollo), si sceglie tra le due diverse dall'ultima.
      const used = new Set(this.collapses.map((collapse) => collapse.laneX));
      const free = lanes.filter((x) => !used.has(x));
      const previous = this.collapses[this.collapses.length - 1]?.laneX;
      const choices = free.length > 0 ? free : lanes.filter((x) => x !== previous);
      const laneX = pick(this.rng, choices);

      let chosen = null;
      // Prima i margini pieni, poi quelli dimezzati se il ponte è affollato.
      for (const scale of scales) {
        const spots = [];
        for (let z = from; z <= to; z += 1) {
          if (isFree(z, scale)) spots.push(z);
        }
        if (spots.length > 0) {
          chosen = spots[Math.floor(this.rng() * spots.length)];
          break;
        }
      }
      // Fascia senza posti liberi: si prende il più vicino fuori fascia.
      for (const scale of scales) {
        for (let step = 1; step <= endZ && chosen === null; step += 1) {
          for (const z of [target + step, target - step]) {
            if (isFree(z, scale)) {
              chosen = z;
              break;
            }
          }
        }
        if (chosen !== null) break;
      }
      if (chosen === null) continue;

      this.collapses.push(
        new Collapse(this.root, {
          z: chosen,
          laneX,
          laneWidth: CONFIG.boss.laneWidth,
          effects: this.effects,
          theme: themeForLevel(this.number),
        })
      );
    }
  }

  /** Boss in fondo al ponte. */
  createBoss() {
    return new Boss(this.root, {
      z: CONFIG.bridge.length - CONFIG.boss.zClear,
      // Deciding se lo slam punta la corsia della folla (CONFIG.boss.aimFromLevel).
      level: this.number,
      // Valore base (folla di riferimento): viene riscritto all'ingaggio.
      hp: bossHpForLevel(
        this.number,
        this.power,
        CONFIG.balance.referenceCrowdEnd,
        this.overflow
      ),
      effects: this.effects,
      onDamage: this.onBossDamaged,
      onDefeated: this.onBossDefeated,
      onWeakPoint: this.onWeakPoint,
    });
  }

  /** Costruisce tutto subito: è il modo usato da test e strumenti. */
  buildAll() {
    this.buildNext(Infinity);
  }

  /**
   * Costruisce i prossimi ostacoli entro un piccolo budget di tempo (almeno
   * uno, così la costruzione finisce anche se un passo è lento).
   *
   * Il Game lo chiama una volta per frame: all'inizio del round non c'è più un
   * solo frame con tutte le geometrie e le etichette del livello (era il calo
   * di fps all'inizio di ogni round), ma tanti frame leggeri. I passi sono in
   * ordine di z, quindi il pezzo di ponte davanti alla folla esiste subito.
   * Restituisce true se resta ancora qualcosa da costruire.
   */
  buildNext(budgetMs = 2) {
    if (this.built || !this.building) return false;

    const start = performance.now();
    do {
      if (this.building.next().done) {
        this.built = true;
        return false;
      }
    } while (performance.now() - start < budgetMs);

    return true;
  }

  addPanelPair(z, width, mode = 'normal', index = 0) {
    const cfg = CONFIG.panels;
    let leftOp;
    let rightOp;

    if (mode === 'tutorial') {
      // Prima coppia della run: +10 contro −5, cioè premio contro punizione.
      // È l'unica coppia con un lato rosso e serve una volta sola a imparare
      // che il rosso è un costo; dai livelli successivi resterebbe ferma a
      // quei valori mentre la folla cresce, quindi lì non si usa.
      leftOp = cfg.tutorial.good;
      rightOp = cfg.tutorial.bad;
    } else if (this.number >= cfg.risk.fromLevel && this.rng() < cfg.risk.chance) {
      // Pannello a rischio: più folla ma più lenta fino a fine livello, oppure
      // meno folla con una reliquia. La reliquia si estrae con il generatore
      // del livello, così il tracciato del tentativo resta ripetibile.
      const [relic] = rollChoices(this.rng, 1);
      const gamble = {
        kind: 'addPercent',
        value: cfg.risk.crowdPercent,
        slow: cfg.risk.slowFraction,
      };
      const bargain = { kind: 'subPercent', value: cfg.risk.relicPercent, relic };
      const gambleOnLeft = this.rng() < 0.5;
      leftOp = gambleOnLeft ? gamble : bargain;
      rightOp = gambleOnLeft ? bargain : gamble;
    } else {
      // Percentuale contro quantità fissa: la scelta si risolve con il
      // conteggio che si ha addosso in quel momento. Il lato si alterna, così
      // non c'è un lato da prendere a memoria. Il fisso vale una quota della
      // folla tipica a quel punto del ponte (cresce con i livelli e con i
      // pannelli già passati) e il ×2 non esiste (CONFIG.panels.panelCrowd).
      const percent = pick(this.rng, cfg.percent);
      const flat = { kind: 'add', value: panelFlat(this.number, index) };
      const percentOnLeft = this.rng() < 0.5;
      leftOp = percentOnLeft ? percent : flat;
      rightOp = percentOnLeft ? flat : percent;
    }

    const pair = new PanelPair(this.root, {
      z,
      width,
      height: cfg.height,
      leftOp,
      rightOp,
    });

    this.panels.push(pair);
  }

  addShrine(z) {
    const exclude = this.number === 1 ? LEVEL_ONE_EXCLUDE : [];
    const relics = rollChoices(this.rng, CONFIG.shrines.choices, exclude);
    // Nessuna reliquia disponibile: un santuario senza piedistalli non avrebbe
    // senso (e `consume` non avrebbe nulla da dare).
    if (relics.length === 0) return null;

    const shrine = new Shrine(this.root, {
      z,
      width: CONFIG.bridge.deckWidth,
      spread: CONFIG.shrines.spread,
      relics,
      // I piedistalli li aggiunge il generatore, uno per passo.
      deferPedestals: true,
    });

    this.shrines.push(shrine);
    return shrine;
  }

  /**
   * Un barile, oppure uno sbarramento: con una certa probabilità due barili
   * affiancati sullo stesso lato, che chiudono metà ponte e obbligano a
   * passare dall'altra parte.
   */
  addBarrel(z, width) {
    const cfg = CONFIG.barrels;

    if (this.rng() < cfg.barricadeChance) {
      const side = this.rng() < 0.5 ? -1 : 1;
      const edge = side * (width / 2 - 1.5);
      this.createBarrel(z, edge);
      this.createBarrel(z, edge - side * cfg.barricadeSpread);
      return;
    }

    this.createBarrel(z, randRange(this.rng, -width / 2 + 1.3, width / 2 - 1.3));
  }

  createBarrel(z, x) {
    const cfg = CONFIG.barrels;
    // HP dalla durata obiettivo, con una piccola variazione per non avere
    // barili tutti identici.
    const targetHp = barrelHp(z / CONFIG.bridge.length, this.power, this.overflow);
    const hp = Math.round(targetHp * randRange(this.rng, 0.9, 1.1));
    // Barili corazzati: non colpibili da lontano, la corazza si apre solo
    // quando la folla è dentro `armorDistance`. Da `armorFromLevel` in poi: ai
    // primi livelli la folla è sotto la consistenza di riferimento e un
    // contatto costerebbe una fetta di soldati mentre si sta imparando.
    const armor =
      this.number >= cfg.armorFromLevel && this.rng() < cfg.armorChance
        ? cfg.armorDistance
        : 0;

    // Premio del barile (CONFIG.barrels): barile "tesoro" raro che lascia una
    // reliquia, altrimenti fuoco rapido o soldati. Un corazzato paga di più
    // (`armorRewardMul`): senza premio extra converrebbe sempre schivarlo,
    // visto che la corazza lascia una finestra di fuoco più corta.
    const bonus = barrelBonus(this.rng(), armor > 0);

    this.barrels.push(
      new Barrel(this.root, {
        z,
        x,
        hp,
        bonus,
        armor,
        // Corazzato: gli HP si ricalcolano all'apertura sulla folla presente e
        // sulla potenza corrente della run, con la stessa regola del boss
        // all'ingaggio (`engagePower`), altrimenti con una folla grande o con
        // una build forte il barile morirebbe nei pochi istanti della
        // finestra. Il livello entra solo nel fattore degli HP (vedi
        // armorHpFactorFromLevel): ai primi livelli resta da schivare.
        armorHp:
          armor > 0
            ? (crowdCount) =>
                barrelHpForCrowd(
                  z / CONFIG.bridge.length,
                  this.engagePower,
                  crowdCount,
                  this.number,
                  this.engageOverflow
                )
            : null,
        effects: this.effects,
        onDestroyed: this.onBarrelDestroyed,
      })
    );
  }

  addHorde(z) {
    const cfg = CONFIG.enemies;
    const count = Math.min(
      cfg.maxCount,
      Math.round(cfg.baseCount + (this.number - 1) * cfg.countPerLevel)
    );

    const flank = this.number >= cfg.flankFromLevel && this.rng() < cfg.flankChance;
    const horde = new Horde(this.root, {
      z,
      count,
      spreadX: cfg.spreadX,
      spreadZ: cfg.spreadZ,
      rng: this.rng,
      // Dai livelli indicati in config alcune orde arrivano da fuori il ponte:
      // convergono di lato, dove il fuoco frontale non le copre subito.
      flank,
      // Corridore: dal livello 2, un nemico veloce in testa all'orda. Al
      // livello 1 non si aggiunge nulla e non si consuma nessun numero in più.
      runners: this.number >= cfg.runnerFromLevel ? cfg.runnerPerHorde : 0,
      // Il primo corridore di ogni orda alterna il lato, senza estrarre numeri.
      runnerSide: this.hordes.length % 2 === 0 ? -1 : 1,
      // Esplosivo: dal livello 2, uno per orda. Il livello 1 resta senza e
      // non consuma nessun numero casuale in più.
      explosives: this.number >= cfg.explosiveFromLevel ? cfg.explosivePerHorde : 0,
    });

    this.hordes.push(horde);
  }

  /**
   * Opacità del conteggio 3D vicino ai patti (0 = nascosto). Dopo il
   * passaggio rientra piano, mentre il pannello finisce di sfumare.
   */
  riskPanelFade(z) {
    let fade = 1;
    for (const pair of this.panels) {
      if (!pair.risk || pair.fade <= 0) continue;
      if (!pair.active) {
        fade = Math.min(fade, 1 - pair.fade);
        continue;
      }
      const distance = pair.z - z;
      if (distance < 0) continue;
      fade = Math.min(fade, clamp((distance - RISK_BADGE_HIDE) / RISK_BADGE_FADE, 0, 1));
    }
    return fade;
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

    // Potenza corrente della run: barili corazzati e boss si tarano con la
    // stessa regola (bossEngagePower), così le reliquie raccolte a metà livello
    // contano per entrambi. Al livello 1 resta quella di inizio livello.
    this.engagePower = bossEngagePower(this.number, this.power, game?.run);
    this.engageOverflow = bossEngageOverflow(this.number, game?.run, this.overflow);

    // --- Barili: schiacciati se la folla li tocca.
    for (const barrel of this.barrels) {
      // La folla serve alla corazza: si apre avvicinandosi, e a quel punto gli
      // HP si ritarano sulla sua consistenza (vedi armorHp).
      barrel.update(dt, elapsed, crowd.position.z, crowd.count);
      if (!barrel.alive) continue;

      const nearZ =
        Math.abs(barrel.z - crowd.position.z) < crowd.radius + 1.0;
      const nearX =
        Math.abs(barrel.x - crowd.position.x) < crowd.radius + CONFIG.barrels.radius;

      if (nearZ && nearX) {
        // Danno da contatto: una frazione della folla proporzionale agli HP
        // rimasti (almeno 1 soldato), che cala con il livello (trampleLoss).
        // Un barile indebolito fa meno male, e uno intatto non azzera la run.
        const ratio = barrel.hp / barrel.maxHp;
        const lost = trampleLoss(crowd.count, ratio, this.number);
        barrel.destroy(false); // nessun bonus: è stato travolto
        game.damageCrowd(lost, { x: barrel.x, z: barrel.z }, `-${formatCompact(lost)}`, 'barile');
      }
    }

    // --- Corsie che crollano: avviso, poi il tratto cede.
    for (const collapse of this.collapses) {
      collapse.update(dt, elapsed, crowd, game);
    }

    // --- Santuari: come i pannelli, si attivano attraversando la soglia.
    for (const shrine of this.shrines) {
      shrine.update(dt, elapsed, crowd.position.z);

      if (previousZ < shrine.z && crowd.position.z >= shrine.z) {
        const choice = shrine.consume(crowd.position.x);
        // Anche il prezzo (patto) arriva da qui: la scelta è una sola, con il
        // suo costo eventuale. Vedi CONFIG.shrines.pactCost.
        if (choice) this.onShrinePick?.(choice.relic, choice.cost);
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
    // livello 1 usa `referenceCrowdEnd` e la sua riduzione
    // (`bossFirstLevelScale`), perché ci si arriva con meno folla: vedi
    // bossHpForLevel.
    if (this.boss) {
      const engageZ = this.boss.z - CONFIG.movement.stopBeforeBoss - 1.5;
      const engaged = this.boss.alive && crowd.position.z >= engageZ;

      if (engaged && !this.bossEngaged) {
        this.bossEngaged = true;
        const bossCrowd = this.number === 1 ? CONFIG.balance.referenceCrowdEnd : crowd.count;
        // Livello 1: potenza e folla di riferimento, quindi valori sempre
        // identici anche se arrivassero reliquie prima del boss. Dagli altri
        // livelli conta la potenza corrente della run; la regola sta in
        // balance.js perché la usa anche la simulazione, e lo stesso valore
        // (`engagePower`) è quello con cui si ritarano i corazzati.
        const power = this.engagePower;
        this.boss.setMaxHp(
          bossHpForLevel(this.number, power, bossCrowd, this.engageOverflow)
        );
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
    // La costruzione può essere ancora a metà (livello lasciato prima della
    // fine dei passi): fermarla, altrimenti aggiungerebbe oggetti a un gruppo
    // già tolto dalla scena.
    this.building = null;
    this.built = true;
    this.root.removeFromParent();
    disposeObject3D(this.root);
  }
}
