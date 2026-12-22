#!/usr/bin/env bun
/**
 * balance-sim.js — Simulazione di bilanciamento con orde e schivate.
 *
 * Estende la curva di `relic-curve.js`: oltre a potenza e HP, simula la folla
 * che arriva davvero al boss. Usa i layout veri (`Level`: pannelli, barili,
 * orde, santuari) e il codice del gioco per la matematica:
 *  - `balance.js` per DPS, HP di barili e boss, trascinamento tra livelli;
 *  - `relics.js` per le reliquie (stesse offerte dei santuari, resi decrescenti);
 *  - `config.js` per tutti i numeri, quindi basta cambiare una manopola e
 *    rilanciare.
 *
 * Il modello (dichiarato, così i numeri sono interpretabili):
 *  - la folla avanza alla velocità del livello e attraversa i pannelli veri;
 *    `panelSkill` è la probabilità di scegliere il lato migliore: le coppie
 *    affiancano una percentuale e una quantità fissa, quindi quale convenga
 *    dipende dal conteggio di quel momento. Nei pannelli a rischio i patti si
 *    confrontano per folla × potenza di fuoco × velocità (proxy dichiarato): il
 *    lato lento moltiplica la velocità del livello (usata da barili e orde), il
 *    lato reliquia applica subito la reliquia con il peso atteso dalla
 *    `panelSkill` e la conta nel trascinamento;
 *  - barili e orde si ingaggiano a `bulletSpeed × bulletLife` (raggio utile) e
 *    possono essere abbattuti prima del contatto: il tempo di abbattimento è
 *    HP / (DPS × efficienza), quello di arrivo è distanza / velocità;
 *  - i barili corazzati sono colpibili solo dentro `armorDistance`: il tempo
 *    utile è quello da lì al contatto, non tutto l'avvicinamento;
 *  - un barile travolto toglie una frazione di folla proporzionale agli HP
 *    residui (`trampleLoss`, la stessa del gioco): il margine minimo stampato
 *    è quindi un dato che può arrivare a zero, e il "ritardo massimo" dice di
 *    quanto;
 *  - la folla di arrivo dipende quindi da pannelli e trascinamento, non dai
 *    pericoli: è la conclusione della simulazione, non un'ipotesi;
 *    un nemico normale che arriva tocca toglie 1 soldato; il Corridore, più
 *    veloce, ne toglie `runnerLoss` (3);
 *  - le orde non hanno un asse: i nemici normali hanno 1 HP, il Corridore ne
 *    chiede `runnerHits`, quindi si calcola la capacità di fuoco nel tempo di
 *    avvicinamento (`hordeContactTime` / `hordeCapacity`). Perforanti e Schegge
 *    moltiplicano i nemici abbattuti per colpo (`hordeKillsPerShot`), come nel
 *    gioco; l'esito resta calcolato e la simulazione stampa il margine minimo,
 *    così lo "0" è un dato. Il Corridore chiude più in fretta (`runnerSpeed`),
 *    chiede `runnerHits` colpi e arriva di lato (`runnerFromSide`): il
 *    modello gli conta solo la quota `runnerSideExposure` del tempo di
 *    avvicinamento (`runnerContactTime`). L'Esplosivo si ferma a
 *    `explosiveTriggerDistance` e accende un cerchio a terra per
 *    `explosiveFuseSeconds`: la finestra di fuoco è avvicinamento più miccia
 *    (`explosiveContactTime`). Se sopravvive scoppia e toglie
 *    `explosiveLoss` soldati (frazione della folla), come nel gioco. Nella
 *    scelta delle reliquie il loro valore conta solo per la quota di orde che
 *    rischia davvero di non essere fermata (`hordeNeed`);
 *  - durante lo scontro `bossDodge` è la frazione di attacchi schivati: ogni
 *    colpo toglie `damageFraction` della folla, quindi il DPS cala mentre il
 *    boss è ancora in piedi.
 *
 * Le scelte casuali (pannello, schivata) entrano come VALORI ATTESI, non
 * campionati: un ÷2 pescato a sfavore non deve far sembrare "distratto" meglio
 * di "attento" in un livello su cinque pannelli. Così la simulazione è
 * deterministica e i delta per livello misurano il sistema, non il seme.
 *
 *  - il punto debole: dopo ogni slam il core resta esposto per
 *    `weakPointDuration` e i colpi che lo centrano fanno ×`weakPointMultiplier`.
 *    La quota di colpi che lo centra è geometrica (raggio del core / raggio del
 *    boss, ~28%): il resto della folla continua a colpire il corpo. Il ciclo
 *    degli attacchi include telegrafo, impatto e cooldown, come in `boss.js`.
 *
 * Uso:
 *   bun tools/balance-sim.js
 *   bun tools/balance-sim.js --levels=14
 *   bun tools/balance-sim.js --seed=7       # tracciato di un altro giro
 *   bun tools/balance-sim.js --riskCrowd=40 --riskSlow=0.2 --riskRelic=10
 *   bun tools/balance-sim.js --hp=0.8 --crowd=0.6
 *   bun tools/balance-sim.js --core=0        # modello senza punto debole
 */
import './dom-stub.js';
import * as THREE from '../docs/vendor/three.module.js';
import { CONFIG } from '../docs/src/config.js';
import { applyRelic, createRunStats } from '../docs/src/relics.js';
import { Level } from '../docs/src/level.js';
import {
  barrelHpForCrowd,
  bossEngagePower,
  bossHpForLevel,
  carriedCrowd,
  combatPower,
  crowdDps,
  fireDamage,
  firePower,
  explosiveContactTime,
  explosiveLoss,
  hordeCapacity,
  hordeContactTime,
  hordeShortfall,
  runnerContactTime,
  trampleFraction,
  trampleLoss,
  volleyInterval,
} from '../docs/src/balance.js';
import { applyOperation as applyPanelOperation } from '../docs/src/panels.js';
import { formatCompact, mulberry32 } from '../docs/src/utils.js';

/* ----------------------------- argomenti ----------------------------- */

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, '').split('=');
    return [key, value ?? 'true'];
  })
);

const number = (key, fallback) => (args.has(key) ? Number(args.get(key)) : fallback);

const levels = Math.max(1, Math.round(number('levels', 14)));
// Seme del tracciato: 1337 è quello storico della simulazione.
const baseSeed = Math.round(number('seed', 1337));

// Le manopole si possono provare senza toccare il file di config.
if (args.has('hp')) CONFIG.balance.hpPowerExponent = number('hp', CONFIG.balance.hpPowerExponent);
if (args.has('crowd')) CONFIG.balance.bossCrowdExponent = number('crowd', CONFIG.balance.bossCrowdExponent);
if (args.has('riskCrowd')) CONFIG.panels.risk.crowdPercent = number('riskCrowd', CONFIG.panels.risk.crowdPercent);
if (args.has('riskSlow')) CONFIG.panels.risk.slowFraction = number('riskSlow', CONFIG.panels.risk.slowFraction);
if (args.has('riskRelic')) CONFIG.panels.risk.relicPercent = number('riskRelic', CONFIG.panels.risk.relicPercent);
if (args.has('riskMinSpeed')) {
  CONFIG.panels.risk.minSpeedMul = number('riskMinSpeed', CONFIG.panels.risk.minSpeedMul);
}
if (args.has('riskChance')) CONFIG.panels.risk.chance = number('riskChance', CONFIG.panels.risk.chance);

// Quota di colpi che centra il core esposto. Di default è la geometria: il
// core è largo `weakPointRadius` contro il corpo di raggio `radius`. Con
// `--core=0` si ottiene il modello senza punto debole, utile per confrontare.
const CORE_SHARE = args.has('core')
  ? number('core', 0)
  : CONFIG.boss.weakPointRadius / CONFIG.boss.radius;

/* ----------------------------- scenari ------------------------------- */

/**
 * Tre profili di gioco. Le percentuali sono ipotesi dichiarate, non misure:
 * delimitano il caso "gioco pulito" e quello "gioco distratto".
 */
const SCENARIOS = [
  {
    id: 'teorico',
    label: 'teorico',
    panelSkill: 1, // prende sempre il lato migliore
    bossDodge: 1, // schiva ogni attacco
  },
  {
    id: 'attento',
    label: 'attento',
    panelSkill: 0.9,
    bossDodge: 0.85,
  },
  {
    id: 'distratto',
    label: 'distratto',
    panelSkill: 0.55, // quasi un pannello sbagliato su due
    bossDodge: 0.5,
  },
];

/* --------------------------- layout dei livelli --------------------------- */

function buildLayout(level, power) {
  // Il gioco estrae un tracciato nuovo a ogni tentativo; qui il seme scelto
  // (default fisso) rende la simulazione ripetibile (vedi il test "due
  // esecuzioni identiche").
  Math.random = mulberry32(baseSeed + level * 977);
  const scene = new THREE.Scene();
  const effects = { popup() {}, ring() {}, update() {} };
  const built = new Level({ scene, effects, number: level, power });

  const events = [];

  for (const panel of built.panels) {
    // Entrambi i lati: non esiste più un lato "buono" a priori, la scelta
    // dipende dal conteggio (percentuale contro quantità fissa).
    events.push({ kind: 'panel', z: panel.z, left: panel.leftOp, right: panel.rightOp });
  }

  for (const barrel of built.barrels) {
    events.push({
      kind: 'barrel',
      z: barrel.z,
      hp: barrel.hp,
      maxHp: barrel.maxHp,
      progress: barrel.z / CONFIG.bridge.length,
      armor: barrel.armorDistance,
      bonus: barrel.bonus,
    });
  }

  for (const horde of built.hordes) {
    events.push({
      kind: 'horde',
      z: horde.z,
      count: horde.enemies.length,
      runners: horde.runnerCount,
      explosives: horde.explosiveCount,
    });
  }

  for (const [index, shrine] of built.shrines.entries()) {
    events.push({ kind: 'shrine', z: shrine.z, index });
  }

  events.sort((a, b) => a.z - b.z);

  const layout = {
    events,
    bossZ: built.bossZ,
    // Offerte reali dei santuari: una reliquia per santuario attraversato.
    shrineOffers: built.shrines.map((shrine) => shrine.choices.map((choice) => choice.relic)),
  };

  built.dispose();
  return layout;
}

/** Limiti della folla della simulazione (il gioco li applica in setCount). */
const clampCrowd = (value) =>
  Math.max(1, Math.min(CONFIG.crowd.maxCount, Math.round(value)));

/**
 * Quanto le orde del livello sono una minaccia reale: quota media (pesata sui
 * nemici) che la capacità di fuoco attuale non riesce a fermare. Se tutte le
 * orde vengono abbattute vale 0, quindi Perforanti e Schegge non battono il
 * danno; se qualcuna arriva alla folla sale verso 1.
 */
function hordeNeed(events, crowd, runStats, speed) {
  const contact = hordeContactTime(speed, CONFIG.enemies.speed);
  const runnerContact = runnerContactTime(speed);
  const explosiveContact = explosiveContactTime(speed);
  const capacity = hordeCapacity(crowd, runStats, contact);
  const runnerCapacity = hordeCapacity(crowd, runStats, runnerContact, CONFIG.enemies.runnerHits);
  const explosiveCapacity = hordeCapacity(
    crowd,
    runStats,
    explosiveContact,
    CONFIG.enemies.explosiveHits
  );
  let enemies = 0;
  let shortfall = 0;

  for (const event of events) {
    if (event.kind !== 'horde' || event.count <= 0) continue;
    const runners = Math.min(event.count, Math.max(0, event.runners ?? 0));
    const explosives = Math.min(
      event.count - runners,
      Math.max(0, event.explosives ?? 0)
    );
    const grunts = event.count - runners - explosives;
    enemies += event.count;
    shortfall +=
      hordeShortfall(capacity, grunts) * grunts +
      hordeShortfall(runnerCapacity, runners) * runners +
      hordeShortfall(explosiveCapacity, explosives) * explosives;
  }

  return enemies > 0 ? shortfall / enemies : 0;
}

/**
 * Folla attesa dopo la coppia: media pesata dei due lati con `skill`. La
 * matematica dell'operazione è quella di `panels.js` (la stessa del gioco).
 */
function expectedPanel(count, event, skill, stats) {
  const left = clampCrowd(applyPanelOperation(event.left, count, stats));
  const right = clampCrowd(applyPanelOperation(event.right, count, stats));
  // "Leggere il pannello" = prendere il lato che lascia più soldati con QUESTO
  // conteggio: con 20 soldati la quantità fissa batte +40%, con 200 no.
  return skill * Math.max(left, right) + (1 - skill) * Math.min(left, right);
}

const cloneStats = (stats) => ({ ...stats, copies: { ...stats.copies } });
const RELIC_MULTIPLIERS = new Set(['damageMul', 'fireRateMul', 'speedMul', 'recruitMul']);
const isRiskPanel = (event) =>
  Boolean(event.left?.relic || event.left?.slow || event.right?.relic || event.right?.slow);

/**
 * Applica una reliquia con peso `weight`: 1 = presa piena (come il gioco), tra 0
 * e 1 = effetto atteso di una scelta che il giocatore fa solo con probabilità
 * `weight`. Sui moltiplicatori si interpola l'esponente (come `applyScaled`),
 * sui bonus piatti si interpola linearmente; le copie crescono di `weight`.
 */
function applyRelicWeight(stats, relic, weight) {
  if (weight <= 0) return;
  if (weight >= 1) {
    applyRelic(stats, relic);
    return;
  }

  const trial = cloneStats(stats);
  applyRelic(trial, relic);
  for (const key of Object.keys(stats)) {
    if (key === 'copies') continue;
    const before = stats[key];
    const after = trial[key];
    if (after === before) continue;
    if (RELIC_MULTIPLIERS.has(key) && before > 0 && after > 0) {
      stats[key] = before * Math.pow(after / before, weight);
    } else {
      stats[key] = before + (after - before) * weight;
    }
  }
  stats.copies[relic.id] = (stats.copies[relic.id] ?? 0) + weight;
}

/**
 * Pannello a rischio: un lato dà più folla ma rallenta il livello, l'altro dà
 * meno folla e una reliquia. Il lato migliore si sceglie con un punteggio
 * dichiarato (folla × potenza di combattimento × velocità effettiva), non solo
 * con la folla: il lato lento paga la penalità e il lato reliquia conta la
 * reliquia.
 * `panelSkill` resta la probabilità di prendere il lato migliore; l'altro esito
 * entra come valore atteso, così la simulazione resta deterministica.
 */
function expectedRiskPanel(count, event, skill, stats, levelSpeedMul, need) {
  const options = [event.left, event.right].map((op) => {
    const nextStats = cloneStats(stats);
    if (op.relic) applyRelic(nextStats, op.relic);
    const slowMul =
      op.slow > 0
        ? Math.max(CONFIG.panels.risk.minSpeedMul, levelSpeedMul * (1 - op.slow))
        : levelSpeedMul;
    const nextCount = clampCrowd(applyPanelOperation(op, count, stats));
    const value =
      nextCount * combatPower(nextStats, need) * nextStats.speedMul * slowMul;
    return { op, count: nextCount, slowMul, value };
  });

  const better = options[0].value >= options[1].value ? options[0] : options[1];
  const worse = better === options[0] ? options[1] : options[0];
  const betterWeight = skill;
  const worseWeight = 1 - skill;
  const relicOption = better.op.relic ? better : worse.op.relic ? worse : null;
  const relicWeight = relicOption
    ? relicOption === better
      ? betterWeight
      : worseWeight
    : 0;

  if (relicOption && relicWeight > 0) {
    applyRelicWeight(stats, relicOption.op.relic, relicWeight);
  }

  return {
    crowd: betterWeight * better.count + worseWeight * worse.count,
    speedMul: betterWeight * better.slowMul + worseWeight * worse.slowMul,
    relicProbability: relicWeight,
    // Solo il teorico (skill 1) sceglie una reliquia in modo deterministico:
    // serve a riportare la scelta nella run globale per i livelli successivi.
    pickedRelic: skill >= 1 && relicWeight >= 1 ? relicOption.op.relic : null,
  };
}

/* --------------------------- scontro col boss ---------------------------- */

/**
 * Scontro col boss con una certa quota di attacchi schivati. La folla cala a
 * ogni colpo incassato, quindi il DPS scende mentre il boss è in piedi.
 *
 * Restituisce anche l'esito: se la folla si azzera prima che il boss cada,
 * `seconds` non è una durata ma il momento della sconfitta e `left` è la quota
 * di HP che il boss aveva ancora. Senza questa distinzione una sconfitta
 * sembrerebbe uno scontro più veloce (bug visto a Lv 1: 30 soldati "battevano"
 * il boss in 7 s perché la folla moriva).
 */
function bossFight(hp, crowd, power, dodge, { coreShare = 0, realCycle = true } = {}) {
  const {
    phases,
    phaseThresholds,
    firstAttackDelay,
    impactDuration,
    weakPointDuration,
    weakPointMultiplier,
  } = CONFIG.boss;
  const efficiency = CONFIG.balance.bossHitEfficiency;
  // Quota di DPS che, a core esposto, passa da ×1 a ×multiplier.
  const coreBonus = coreShare * (weakPointMultiplier - 1);

  let health = hp;
  let soldiers = crowd;
  let time = 0;
  // Con `realCycle` il primo slam arriva dopo ritardo e telegrafo, e tra due
  // impatti passano cooldown + telegrafo + impatto (come boss.js). Senza, il
  // periodo è il solo cooldown: è il modello precedente, tenuto per isolare
  // l'effetto della correzione del ciclo.
  let attackTimer = realCycle ? firstAttackDelay + phases[0].telegraph : firstAttackDelay;
  let coreTimer = 0;
  const dt = 0.01;

  while (health > 0 && time < 600 && soldiers > 0.5) {
    const ratio = health / hp;
    const phase =
      ratio > phaseThresholds[0] ? phases[0] : ratio > phaseThresholds[1] ? phases[1] : phases[2];

    health -=
      crowdDps(soldiers, power, 1) * efficiency * (coreTimer > 0 ? 1 + coreBonus : 1) * dt;
    coreTimer = Math.max(0, coreTimer - dt);

    attackTimer -= dt;
    if (attackTimer <= 0) {
      // Ciclo vero di boss.js: impatto → cooldown → telegrafo → impatto. Il core
      // si espone subito dopo l'impatto e resta aperto per la sua durata.
      attackTimer = realCycle
        ? phase.attackInterval + phase.telegraph + impactDuration
        : phase.attackInterval;
      coreTimer = weakPointDuration;

      const hit = Math.max(phase.minDamage, soldiers * phase.damageFraction);
      soldiers = Math.max(0, soldiers - (1 - dodge) * hit);
    }

    time += dt;
  }

  return {
    seconds: time,
    won: health <= 0 && soldiers > 0.5,
    left: Math.max(0, health) / hp,
  };
}

/* ------------------------ scontro a salve discrete ----------------------- */

/**
 * Stesso scontro, ma con le salve che escono davvero a intervalli: ogni
 * `volleyInterval` tutti i soldati visibili sparano, quindi il danno arriva a
 * scatti e il core aperto vale per le salve che cadono nella sua finestra.
 *
 * Il modello continuo sopra assume che il danno scorra: qui si contano le
 * salve arrivate a segno, quelle che centrano il core e il momento della morte.
 * `offset` è il ritardo della prima salva dall'ingaggio: in partita il timer
 * delle salve è già avviato quando il boss diventa attivo, quindi la fase non
 * è nota e va provata su tutto l'intervallo.
 */
function bossFightVolleys(
  hp,
  crowd,
  damageMul,
  fireRateMul,
  dodge,
  { coreShare = 0, offset = 0 } = {}
) {
  const {
    phases,
    phaseThresholds,
    firstAttackDelay,
    impactDuration,
    weakPointDuration,
    weakPointMultiplier,
  } = CONFIG.boss;
  const efficiency = CONFIG.balance.bossHitEfficiency;
  const interval = volleyInterval(fireRateMul);
  // Danno medio di una salva a core aperto: la quota che lo centra vale ×3.
  const coreMul = 1 + coreShare * (weakPointMultiplier - 1);

  let health = hp;
  let soldiers = crowd;
  let time = 0;
  let nextVolley = offset;
  let attackTimer = firstAttackDelay + phases[0].telegraph;
  let coreTimer = 0;
  let volleys = 0;
  let coreVolleys = 0;
  const dt = 0.005;

  while (health > 0 && time < 600 && soldiers > 0.5) {
    const ratio = health / hp;
    const phase =
      ratio > phaseThresholds[0] ? phases[0] : ratio > phaseThresholds[1] ? phases[1] : phases[2];

    if (time >= nextVolley) {
      // Una salva: sparano i visibili, ognuno con `fireDamage` (le reliquie
      // moltiplicano il danno per colpo, non il numero di colpi).
      const shooters = Math.min(soldiers, CONFIG.crowd.maxVisibleSoldiers);
      health -= shooters * fireDamage(soldiers) * damageMul * efficiency *
        (coreTimer > 0 ? coreMul : 1);
      volleys += 1;
      if (coreTimer > 0) coreVolleys += 1;
      nextVolley += interval;
    }

    attackTimer -= dt;
    if (attackTimer <= 0) {
      attackTimer = phase.attackInterval + phase.telegraph + impactDuration;
      coreTimer = weakPointDuration;
      const hit = Math.max(phase.minDamage, soldiers * phase.damageFraction);
      soldiers = Math.max(0, soldiers - (1 - dodge) * hit);
    }
    coreTimer = Math.max(0, coreTimer - dt);
    time += dt;
  }

  return { seconds: time, volleys, coreVolleys };
}

/* ---------------------------- simulazione run ---------------------------- */

const stats = createRunStats();
const rows = [];

// Folla su cui si tarano gli HP del boss: al livello 1 resta quella di
// riferimento, come in `Level`.
const bossCrowdFor = (level, crowd) =>
  level === 1 ? CONFIG.balance.referenceCrowdEnd : crowd;

let startCrowd = CONFIG.crowd.startCount;
let relics = 0;

for (let level = 1; level <= levels; level += 1) {
  const power = firePower(stats); // potenza a inizio livello: è quella che usa Level
  const layout = buildLayout(level, power);
  const baseSpeed = Math.min(
    CONFIG.movement.maxSpeed,
    CONFIG.movement.baseSpeed + (level - 1) * CONFIG.movement.speedPerLevel
  );
  const range = CONFIG.combat.bulletSpeed * CONFIG.combat.bulletLife;

  const row = {
    level,
    power,
    start: startCrowd,
    barrels: layout.events.filter((event) => event.kind === 'barrel').length,
    stops: {},
  };

  // Le reliquie si scelgono una volta per livello (miglior valore: DPS ×
  // beneficio delle orde, pesato sul bisogno reale del livello) e sono uguali
  // per tutti gli scenari: i delta misurano la folla, non le scelte di build.
  const need = hordeNeed(layout.events, startCrowd, stats, baseSpeed * stats.speedMul);
  const picks = [];
  for (const choices of layout.shrineOffers) {
    let best = choices[0];
    let bestGain = -Infinity;
    for (const relic of choices) {
      const trial = { ...stats, copies: { ...stats.copies } };
      applyRelic(trial, relic);
      const gain = Math.log(combatPower(trial, need));
      if (gain > bestGain) {
        bestGain = gain;
        best = relic;
      }
    }
    picks.push(best);
  }

  // Reliquie dei pannelli a rischio prese dal teorico: entrano nella run
  // globale come le scelte dei santuari, per il trascinamento del livello dopo.
  const panelRelics = [];

  for (const scenario of SCENARIOS) {
    // Ogni scenario parte dalle stesse reliquie della run e le applica mano a
    // mano che attraversa i santuari: gli scenari non si influenzano tra loro.
    const local = cloneStats(stats);
    let crowd = startCrowd;
    let levelSpeedMul = 1; // penalità dei pannelli a rischio, fino a fine livello
    let margin = Infinity; // secondi di fuoco in più prima del contatto, minimo del livello
    let hordeMargin = Infinity; // capacità di fuoco / nemici, minimo del livello
    const losses = { horde: 0, barrel: 0 };
    const risk = { pairs: 0, relicSide: 0, crowdSide: 0, minSpeedMul: 1 };

    for (const event of layout.events) {
      if (event.kind === 'shrine') {
        const relic = picks[event.index];
        if (relic) {
          applyRelic(local, relic);
          // Patto delle leggendarie: una frazione di folla pagata subito, come
          // nel gioco (e mai sotto un soldato).
          if (relic.rarity === 'legendary') {
            crowd = Math.max(1, crowd - Math.ceil(crowd * CONFIG.shrines.pactCost));
          }
        }
        continue;
      }

      if (event.kind === 'panel') {
        if (isRiskPanel(event)) {
          const need = hordeNeed(
            layout.events,
            crowd,
            local,
            baseSpeed * local.speedMul * levelSpeedMul
          );
          const outcome = expectedRiskPanel(
            crowd,
            event,
            scenario.panelSkill,
            local,
            levelSpeedMul,
            need
          );
          crowd = outcome.crowd;
          levelSpeedMul = outcome.speedMul;
          risk.pairs += 1;
          risk.relicSide += outcome.relicProbability;
          risk.crowdSide += 1 - outcome.relicProbability;
          risk.minSpeedMul = Math.min(risk.minSpeedMul, levelSpeedMul);
          if (scenario.id === 'teorico' && outcome.pickedRelic) {
            panelRelics.push(outcome.pickedRelic);
          }
        } else {
          crowd = expectedPanel(crowd, event, scenario.panelSkill, local);
        }
        continue;
      }

      // Come in partita: velocità del livello, reliquie della run (anche
      // quelle prese in questo livello) e penalità dei pannelli a rischio.
      const speed = baseSpeed * local.speedMul * levelSpeedMul;

      if (event.kind === 'barrel') {
        const dps =
          crowdDps(crowd, local.damageMul, local.fireRateMul) *
          CONFIG.balance.barrelHitEfficiency;
        // Un barile corazzato diventa bersaglio solo dentro `armorDistance`:
        // il tempo di fuoco utile parte da lì, non dal raggio dei proiettili.
        const reach = event.armor > 0 ? Math.min(range, event.armor) : range;
        const reachTime = Math.max(0, (reach - 1.6) / speed);
        // Un barile corazzato ricalcola gli HP sulla folla presente quando si
        // apre (barrelHpForCrowd, come fa Level/Barrel): prima non è un
        // bersaglio, quindi gli HP di costruzione non contano.
        const hp = event.armor > 0 ? barrelHpForCrowd(event.progress, power, crowd) : event.hp;
        const killTime = hp / Math.max(1e-6, dps);
        margin = Math.min(margin, reachTime - killTime);

        if (killTime <= reachTime) {
          // Abbattuto prima del contatto: bonus soldati (le reliquie dei barili
          // "tesoro" e il fuoco rapido non entrano in questo modello).
          if (event.bonus.kind === 'soldiers') {
            crowd = Math.min(CONFIG.crowd.maxCount, crowd + event.bonus.value + local.lootBonus);
          }
        } else {
          // Contatto: la perdita è proporzionale agli HP rimasti, come in
          // barrels.js, quindi sparare durante l'avvicinamento conta.
          const remaining = Math.max(0, hp - dps * reachTime);
          const ratio = Math.min(1, remaining / Math.max(1, hp));
          const lost = trampleLoss(crowd, ratio, row.level);
          crowd = Math.max(1, crowd - lost);
          losses.barrel += lost;
        }
        continue;
      }

      // Orda: capacità di fuoco nel tempo di avvicinamento dall'attivazione.
      // I nemici normali hanno 1 HP, i corridori `runnerHits`, gli esplosivi
      // `explosiveHits`; ogni proiettile abbatte fino a `hordeKillsPerShot`
      // nemici (Perforanti e Schegge compresi), quindi i superstiti sono quelli
      // che la folla non fa in tempo a colpire. I corridori hanno una finestra
      // più corta (`runnerSpeed`) e, se arrivano, tolgono più soldati
      // (`runnerLoss`). Gli esplosivi hanno avvicinamento più miccia
      // (`explosiveContactTime`) e se arrivano allo scoppio tolgono una
      // frazione di folla (`explosiveLoss`).
      const runners = Math.min(event.count, Math.max(0, event.runners ?? 0));
      const explosives = Math.min(
        event.count - runners,
        Math.max(0, event.explosives ?? 0)
      );
      const grunts = event.count - runners - explosives;
      const contact = hordeContactTime(speed, CONFIG.enemies.speed);
      const runnerContact = runnerContactTime(speed);
      const explosiveContact = explosiveContactTime(speed);
      const gruntCapacity = hordeCapacity(crowd, local, contact);
      const runnerCapacity = hordeCapacity(crowd, local, runnerContact, CONFIG.enemies.runnerHits);
      const explosiveCapacity = hordeCapacity(
        crowd,
        local,
        explosiveContact,
        CONFIG.enemies.explosiveHits
      );
      const gruntSurvivors = Math.max(0, grunts - gruntCapacity);
      const runnerSurvivors = Math.max(0, runners - runnerCapacity);
      const explosiveSurvivors = Math.max(0, explosives - explosiveCapacity);
      if (grunts > 0) hordeMargin = Math.min(hordeMargin, gruntCapacity / grunts);
      if (runners > 0) hordeMargin = Math.min(hordeMargin, runnerCapacity / runners);
      if (explosives > 0) {
        hordeMargin = Math.min(hordeMargin, explosiveCapacity / explosives);
      }
      let lost = gruntSurvivors + runnerSurvivors * CONFIG.enemies.runnerLoss;
      let left = Math.max(1, crowd - lost);
      for (let i = 0; i < explosiveSurvivors; i += 1) {
        const hit = explosiveLoss(left);
        lost += hit;
        left = Math.max(1, left - hit);
      }
      crowd = Math.max(1, crowd - lost);
      losses.horde += lost;
    }

    const engageCrowd = crowd;
    // HP del boss come nel gioco (`bossHpForLevel`): al livello 1 folla di
    // riferimento e scala del primo livello.
    const hpCrowd = bossCrowdFor(level, engageCrowd);
    // Gli HP all'ingaggio usano la potenza corrente (reliquie del livello
    // comprese), come fa Level.update: `hpStart` resta per il confronto col
    // modello che usava la potenza di inizio livello.
    const bossPower = bossEngagePower(level, power, local);
    const hpStart = bossHpForLevel(level, power, hpCrowd);
    const hp = bossHpForLevel(level, bossPower, hpCrowd);
    const fight = bossFight(hp, engageCrowd, bossPower, scenario.bossDodge, {
      coreShare: CORE_SHARE,
    });
    // Confronti per livello: stesso scontro senza core, e con il periodo degli
    // attacchi del modello precedente (solo cooldown).
    const noCore = bossFight(hp, engageCrowd, bossPower, scenario.bossDodge);
    const legacy = bossFight(hp, engageCrowd, bossPower, scenario.bossDodge, { realCycle: false });

    row.stops[scenario.id] = {
      crowd: engageCrowd,
      hp,
      hpStart,
      bossPower,
      // Potenza a inizio livello (vecchia base degli HP) e potenza reale
      // all'ingaggio, che ora tara gli HP come fa Level.update.
      startDamageMul: stats.damageMul,
      startFireRateMul: stats.fireRateMul,
      bossDamageMul: local.damageMul,
      bossFireRateMul: local.fireRateMul,
      ...fight,
      losses,
      margin,
      hordeMargin,
      risk,
      noCore,
      legacy,
    };
  }

  if (args.has('debug')) {
    for (const scenario of SCENARIOS) {
      const stop = row.stops[scenario.id];
      console.log(
        `debug lv${level} ${scenario.id}: folla ${stop.crowd.toFixed(2)} · ` +
          `hp ${stop.hp} · ${stop.won ? 'vinto' : 'perso'} ${stop.seconds.toFixed(2)}s · ` +
          `perdite ${stop.losses.horde.toFixed(2)}/${stop.losses.barrel.toFixed(2)}`
      );
    }
  }

  // Le reliquie del livello entrano nella run per il trascinamento successivo,
  // comprese quelle prese dal teorico nei pannelli a rischio.
  for (const relic of picks) applyRelic(stats, relic);
  for (const relic of panelRelics) applyRelic(stats, relic);
  relics += picks.length + panelRelics.length;

  // Lo scenario "teorico" è quello che passa il livello: è la folla che si
  // porta avanti. Gli altri due sono controfattuali sullo stesso livello.
  startCrowd = carriedCrowd(row.stops.teorico.crowd, relics);
  rows.push(row);
}

/* ------------------------------- stampa ------------------------------- */

const pad = (value, width, right = false) =>
  right ? String(value).padStart(width) : String(value).padEnd(width);
const fixed = (value, digits = 2) => value.toFixed(digits);
const delta = (value, base) => `${value >= base ? '+' : ''}${fixed((value / base - 1) * 100, 1)}%`;
const saturated = (value) => value >= CONFIG.crowd.maxCount * 0.99;

console.log(
  `\nSimulazione bilanciamento · ${levels} livelli · seed ${baseSeed} · ` +
    `hpPowerExponent ${CONFIG.balance.hpPowerExponent} · ` +
    `bossCrowdExponent ${CONFIG.balance.bossCrowdExponent}\n`
);
console.log('Scenari (ipotesi dichiarate, non misure):');
for (const s of SCENARIOS) {
  console.log(
    `  ${pad(s.label, 9)} pannello migliore ${pad(`${fixed(s.panelSkill * 100, 0)}%`, 4, true)} · ` +
      `attacchi schivati ${fixed(s.bossDodge * 100, 0)}%`
  );
}

console.log('\nFolla (valori attesi; * = tetto maxCount)');
console.log(
  [
    pad('Lv', 3, true),
    pad('inizio', 7, true),
    pad('teo', 6, true),
    pad('att', 6, true),
    pad('dist', 6, true),
    pad('Boss HP teo', 12, true),
  ].join(' ')
);

for (const row of rows) {
  const cell = (value) => pad(`${Math.round(value)}${saturated(value) ? '*' : ''}`, 6, true);
  console.log(
    [
      pad(row.level, 3, true),
      pad(Math.round(row.start), 7, true),
      cell(row.stops.teorico.crowd),
      cell(row.stops.attento.crowd),
      cell(row.stops.distratto.crowd),
      pad(formatCompact(row.stops.teorico.hp), 12, true),
    ].join(' ')
  );
}

console.log('\nPannelli a rischio (valori attesi; velocità minima = moltiplicatore del livello)');
for (const s of SCENARIOS) {
  let pairs = 0;
  let relicSide = 0;
  let crowdSide = 0;
  let minSpeed = 1;
  for (const row of rows) {
    const risk = row.stops[s.id].risk;
    pairs += risk.pairs;
    relicSide += risk.relicSide;
    crowdSide += risk.crowdSide;
    minSpeed = Math.min(minSpeed, risk.minSpeedMul);
  }
  console.log(
    `  ${pad(s.label, 9)} coppie ${pad(pairs, 2, true)} · ` +
      `lato folla ${pad(fixed(crowdSide, 1), 4, true)} · ` +
      `lato reliquia ${pad(fixed(relicSide, 1), 4, true)} · ` +
      `velocità minima ${fixed(minSpeed, 2)}×`
  );
}

console.log('\nDurata boss (s) e delta rispetto al teorico');
console.log(
  [
    pad('Lv', 3, true),
    pad('teorico', 8, true),
    pad('attento', 8, true),
    pad('Δ att', 8, true),
    pad('distratto', 9, true),
    pad('Δ dist', 8, true),
  ].join(' ')
);

let worst = { attento: 0, distratto: 0 };
const defeats = { attento: 0, distratto: 0 };

const shown = (stop) => (stop.won ? fixed(stop.seconds) : `perso ${fixed(stop.left * 100, 0)}%`);
const change = (stop, base) => (stop.won && base.won ? delta(stop.seconds, base.seconds) : '—');

for (const row of rows) {
  const base = row.stops.teorico;
  const att = row.stops.attento;
  const dis = row.stops.distratto;

  if (att.won && base.won) {
    worst.attento = Math.max(worst.attento, Math.abs(att.seconds / base.seconds - 1));
  }
  if (dis.won && base.won) {
    worst.distratto = Math.max(worst.distratto, Math.abs(dis.seconds / base.seconds - 1));
  }
  if (!att.won) defeats.attento += 1;
  if (!dis.won) defeats.distratto += 1;

  console.log(
    [
      pad(row.level, 3, true),
      pad(shown(base), 8, true),
      pad(shown(att), 8, true),
      pad(change(att, base), 8, true),
      pad(shown(dis), 9, true),
      pad(change(dis, base), 8, true),
    ].join(' ')
  );
}

// Salve discrete: il danno non scorre, arriva ogni `volleyInterval`. Qui si
// contano le salve che cadono nella finestra del core e la durata reale, con la
// fase della prima salva provata su tutto l'intervallo (in partita il timer è
// già avviato quando il boss diventa attivo).
const offsets = Array.from({ length: 10 }, (_, i) => i / 10);
const volleyRows = rows.filter((row) => row.level >= Math.min(7, levels));
const attentoScenario = SCENARIOS.find((s) => s.id === 'attento');

console.log(
  '\nSalve discrete (attento): prima con gli HP tarati a inizio livello, ora con gli ' +
    'HP ricalcolati all\'ingaggio (reliquie comprese). Core aperto 2,0 s dopo lo slam'
);
console.log(
  [
    pad('Lv', 3, true),
    pad('folla', 7, true),
    pad('HP (prima → ora)', 17, true),
    pad('salve (I → B)', 14, true),
    pad('core', 8, true),
    pad('durata (I → B)', 16, true),
    pad('Δ durata', 9, true),
  ].join(' ')
);

const fightRuns = (hp, stop, damageMul, fireRateMul) =>
  offsets.map((offset) =>
    bossFightVolleys(hp, stop.crowd, damageMul, fireRateMul, attentoScenario.bossDodge, {
      coreShare: CORE_SHARE,
      offset: offset * volleyInterval(fireRateMul),
    })
  );

const summarize = (runs) => ({
  volleys: runs.reduce((sum, run) => sum + run.volleys, 0) / runs.length,
  core: Math.min(...runs.map((run) => run.coreVolleys)),
  seconds: runs.reduce((sum, run) => sum + run.seconds, 0) / runs.length,
  earliest: Math.min(...runs.map((run) => run.seconds)),
});

const slamAt = CONFIG.boss.firstAttackDelay + CONFIG.boss.phases[0].telegraph;
let leastCore = Infinity;
const earlyLevels = [];

for (const row of volleyRows) {
  const stop = row.stops.attento;
  const start = summarize(fightRuns(stop.hpStart, stop, stop.startDamageMul, stop.startFireRateMul));
  const boss = summarize(fightRuns(stop.hp, stop, stop.bossDamageMul, stop.bossFireRateMul));
  leastCore = Math.min(leastCore, boss.core);
  if (boss.earliest < slamAt) earlyLevels.push(row.level);

  console.log(
    [
      pad(row.level, 3, true),
      pad(Math.round(stop.crowd), 7, true),
      pad(`${formatCompact(stop.hpStart)} → ${formatCompact(stop.hp)}`, 17, true),
      pad(`${fixed(start.volleys, 1)} → ${fixed(boss.volleys, 1)}`, 14, true),
      pad(`${start.core} → ${boss.core}`, 8, true),
      pad(`${fixed(start.seconds)} → ${fixed(boss.seconds)}`, 16, true),
      pad(delta(boss.seconds, start.seconds), 9, true),
    ].join(' ')
  );
}
console.log(
  `Minimo salve sul core dopo la correzione: ${leastCore} · prima salva fino a ` +
    `${fixed(volleyInterval(1), 2)} s di ritardo`
);
if (earlyLevels.length) {
  console.log(
    `Durata minima sotto il primo slam (${fixed(slamAt)} s) dopo la correzione: Lv ${earlyLevels.join(', ')}`
  );
}

// Il tetto degli HP non deve tagliare il pavimento: se lo supera, si segnala
// da quale livello, così un clamp che riabbassa la durata non passa inosservato.
const overCap = rows
  .filter((row) => row.stops.attento.hp > CONFIG.balance.bossHpMax)
  .map((row) => row.level);
if (overCap.length) {
  console.log(
    `Tetto HP (${formatCompact(CONFIG.balance.bossHpMax)}) superato dal pavimento da Lv ${overCap[0]}`
  );
}

console.log(
  `\nDelta massimo sulle vittorie: attento ${fixed(worst.attento * 100, 1)}% · ` +
    `distratto ${fixed(worst.distratto * 100, 1)}%`
);
console.log(
  `Scontri persi: attento ${defeats.attento}/${rows.length} · ` +
    `distratto ${defeats.distratto}/${rows.length}`
);

// Decomposizione per livello (attento): base (solo cooldown) → ciclo vero →
// ciclo + punto debole. Così i due effetti restano separati.
console.log('\nAttacchi e punto debole (attento): base → ciclo → con core');
console.log(
  [
    pad('Lv', 3, true),
    pad('base', 11, true),
    pad('ciclo', 16, true),
    pad('con core', 16, true),
    pad('totale', 13, true),
  ].join(' ')
);

const cycleDeltas = [];
const coreDeltas = [];
const totalDeltas = [];

const withDelta = (stop, base) =>
  `${shown(stop)}${stop.won && base.won ? ` (${delta(stop.seconds, base.seconds)})` : ''}`;

for (const row of rows) {
  const stop = row.stops.attento;
  const cycle = stop.noCore;
  const previous = stop.legacy;

  if (previous.won && cycle.won) cycleDeltas.push(cycle.seconds / previous.seconds - 1);
  if (cycle.won && stop.won) coreDeltas.push(stop.seconds / cycle.seconds - 1);
  const total = previous.won && stop.won ? stop.seconds / previous.seconds - 1 : null;
  if (total !== null) totalDeltas.push(total);

  console.log(
    [
      pad(row.level, 3, true),
      pad(shown(previous), 11, true),
      pad(withDelta(cycle, previous), 16, true),
      pad(withDelta(stop, cycle), 16, true),
      pad(total === null ? '—' : delta(stop.seconds, previous.seconds), 13, true),
    ].join(' ')
  );
}

const mean = (values) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
console.log(
  `\nCiclo degli attacchi: ${fixed(mean(cycleDeltas) * 100, 1)}% · ` +
    `punto debole: ${fixed(mean(coreDeltas) * 100, 1)}% · ` +
    `insieme: ${fixed(mean(totalDeltas) * 100, 1)}% ` +
    `(core ${fixed(CORE_SHARE * 100, 0)}% dei colpi, ×${CONFIG.boss.weakPointMultiplier})`
);

// Sconfitte del distratto per livello: il numero da solo nasconde dove.
const lostLevels = rows.filter((row) => !row.stops.distratto.won).map((row) => row.level);
console.log(
  `Sconfitte del distratto: ${lostLevels.length}/${rows.length}` +
    (lostLevels.length ? ` (Lv ${lostLevels.join(', ')})` : '')
);

// I barili non hanno un asse di scenario: il dato è l'esito calcolato. Il
// margine dice quanti secondi di fuoco avanzano prima del contatto: se resta
// positivo, nessun barile può essere travolto con questi numeri.
const margin = rows.reduce(
  (best, row) => {
    for (const s of SCENARIOS) {
      const stop = row.stops[s.id];
      if (stop.margin < best.value) best = { value: stop.margin, level: row.level, scenario: s.label };
    }
    return best;
  },
  { value: Infinity, level: 0, scenario: '-' }
);
const trampled = rows.reduce(
  (sum, row) => sum + row.stops.attento.losses.barrel + row.stops.distratto.losses.barrel,
  0
);

console.log(
  `\nBarili: ${fixed(trampled, 1)} soldati persi in ${rows.length} livelli · ` +
    `margine minimo ${fixed(Math.max(0, margin.value))} s (Lv ${margin.level}, ${margin.scenario})` +
    // Il margine si stampa senza segno: un ritardo al contatto è un dato
    // positivo espresso al contrario, e la simulazione non deve produrre
    // numeri negativi (il test li vieta come segnale di modello rotto).
    (margin.value < 0 ? ` · ritardo massimo ${fixed(-margin.value)} s` : '')
);

// Costo di UN contatto per livello: la riga aggregata non lo mostra quando il
// modello abbatte tutti i barili prima del contatto. La folla è quella che
// arriva al boss nello scenario attento.
console.log(
  '\nCosto di un contatto (barile intatto / già a metà HP) e caso peggiore, ' +
    'folla al boss (attento)'
);
console.log(
  [
    pad('Lv', 3, true),
    pad('folla', 7, true),
    pad('frazione', 9, true),
    pad('intatto', 9, true),
    pad('metà', 9, true),
    pad('barili', 7, true),
    pad('max', 6, true),
  ].join(' ')
);

/** Tutti i barili del livello travolti intatti, uno dopo l'altro. */
const worstCase = (crowd, level, barrels) => {
  let left = crowd;
  let total = 0;
  for (let i = 0; i < barrels && left > 1; i += 1) {
    const lost = trampleLoss(left, 1, level);
    total += lost;
    left = Math.max(1, left - lost);
  }
  return total;
};

for (const row of rows) {
  const crowd = Math.round(row.stops.attento.crowd);
  console.log(
    [
      pad(row.level, 3, true),
      pad(crowd, 7, true),
      pad(fixed(trampleFraction(row.level), 3), 9, true),
      pad(trampleLoss(crowd, 1, row.level), 9, true),
      pad(trampleLoss(crowd, 0.5, row.level), 9, true),
      pad(row.barrels, 7, true),
      pad(worstCase(crowd, row.level, row.barrels), 6, true),
    ].join(' ')
  );
}

// Stessa cosa per le orde: rapporto minimo tra capacità di fuoco e nemici. Con
// i numeri attuali il margine è ampio, quindi anche questo "0" è un dato.
const horde = rows.reduce(
  (best, row) => {
    for (const s of SCENARIOS) {
      const stop = row.stops[s.id];
      if (stop.hordeMargin < best.value) {
        best = { value: stop.hordeMargin, level: row.level, scenario: s.label };
      }
    }
    return best;
  },
  { value: Infinity, level: 0, scenario: '-' }
);
const hordeLosses = rows.reduce((sum, row) => sum + row.stops.attento.losses.horde, 0);

console.log(
  `Orde: ${fixed(hordeLosses, 1)} soldati persi in ${rows.length} livelli (attento) · ` +
    `capacità minima ${fixed(horde.value, 1)}× l'orda (Lv ${horde.level}, ${horde.scenario})`
);

/* ------------------- sensibilità degli esponenti ------------------- */

console.log(
  '\nEsponenti con le stesse folle di arrivo (durata media delle vittorie, s; ' +
    'tra parentesi gli scontri persi)'
);

const exponents = [0.8, 0.85, 0.9, 1];
const originalHp = CONFIG.balance.hpPowerExponent;
const table = [];

for (const value of exponents) {
  CONFIG.balance.hpPowerExponent = value;
  const perScenario = {};

  for (const scenario of SCENARIOS) {
    let total = 0;
    let wins = 0;
    let lost = 0;

    for (const row of rows) {
      const stop = row.stops[scenario.id];
      const hpCrowd = bossCrowdFor(row.level, stop.crowd);
      const fight = bossFight(
        bossHpForLevel(row.level, stop.bossPower, hpCrowd),
        stop.crowd,
        stop.bossPower,
        scenario.bossDodge,
        { coreShare: CORE_SHARE }
      );
      if (fight.won) {
        total += fight.seconds;
        wins += 1;
      } else {
        lost += 1;
      }
    }

    perScenario[scenario.id] = { mean: wins > 0 ? total / wins : NaN, lost };
  }

  table.push({ value, ...perScenario });
}

CONFIG.balance.hpPowerExponent = originalHp;

console.log([pad('hpExp', 5, true), ...SCENARIOS.map((s) => pad(s.label, 12, true))].join(' '));
for (const row of table) {
  console.log(
    [
      pad(fixed(row.value, 2), 5, true),
      ...SCENARIOS.map((s) => pad(`${fixed(row[s.id].mean)} (${row[s.id].lost})`, 12, true)),
    ].join(' ')
  );
}

const spread = (values) => Math.max(...values) / Math.min(...values) - 1;
console.log(
  `\nEscursione tra 0,80 e 1,00: ` +
    SCENARIOS.map(
      (s) => `${s.label} ${fixed(spread(table.map((row) => row[s.id].mean)) * 100, 0)}%`
    ).join(' · ')
);
