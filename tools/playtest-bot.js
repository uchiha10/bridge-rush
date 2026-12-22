#!/usr/bin/env bun
/**
 * playtest-bot.js — Un giro completo di livelli giocato da un bot, senza browser.
 *
 * Gira lo STESSO ciclo di gioco del browser: `Game` in modalità headless
 * (vedi `headless` in `game.js`), con `Level`, `Crowd`, `BulletPool`, reliquie,
 * pannelli, barili, boss e trascinamento della folla. Nessuna copia da tenere
 * allineata a mano: se `game.js` cambia, il bot gioca la versione nuova.
 * Senza renderer, mondo 3D, input, audio e HUD, che non toccano i numeri.
 *
 * Il bot è dichiarato, non bravo: sceglie il lato migliore del pannello (con
 * `--crash` quello più lontano dalle linee di tiro dei barili), schiva le
 * corsie dello slam, quelle che crollano e i cerchi d'avviso degli Esplosivi,
 * passa al centro dei santuari e si sposta sulla colonna del Corridore quando
 * è vicino, perché è la priorità.
 * `--crash` lo fa puntare al barile più vicino solo negli ultimi metri: prima
 * resta fuori dalla linea di tiro (su tutto il raggio dei proiettili),
 * altrimenti il fuoco lo abbatte prima del contatto. `Math.random` è quello
 * del seed, quindi due giri con gli stessi argomenti danno gli stessi numeri.
 *
 * Uso:
 *   bun tools/playtest-bot.js                 # fino al traguardo, barili schivati
 *   bun tools/playtest-bot.js --crash         # travolge i barili apposta
 *   bun tools/playtest-bot.js --levels=20 --crash
 *   bun tools/playtest-bot.js --seed=7
 */
import './dom-stub.js';
import { Game } from '../docs/src/game.js';
import { CONFIG } from '../docs/src/config.js';
import { applyOperation } from '../docs/src/panels.js';
import { formatCompact, mulberry32 } from '../docs/src/utils.js';

/* ----------------------------- argomenti ----------------------------- */

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, '').split('=');
    return [key, value ?? 'true'];
  })
);

const number = (key, fallback) => (args.has(key) ? Number(args.get(key)) : fallback);
// Di default un giro intero fino al traguardo (CONFIG.scoring.finalLevel).
const levels = Math.max(1, Math.round(number('levels', CONFIG.scoring.finalLevel)));
const crash = args.has('crash');
const seed = Math.round(number('seed', 1));

const DT = 1 / 60;
const MAX_FRAMES = 9000; // 150 s per livello: il boss è incluso

/* ------------------------------- gioco ------------------------------- */

// Dispersione delle salve: seedata, così il giro è ripetibile.
Math.random = mulberry32(seed);

// L'HUD non serve: ogni metodo è un no-op.
const ui = new Proxy({}, { get: () => () => {} });
const game = new Game({ canvas: document.createElement('canvas'), ui, headless: true });

// Perdite per causa: si legge il danno vero del gioco, scudo compreso.
let record = null;
const damageCrowd = game.damageCrowd.bind(game);
game.damageCrowd = (amount, position = null, label = null, cause = null) => {
  const before = game.crowd.count;
  damageCrowd(amount, position, label, cause);
  const lost = before - game.crowd.count;
  if (!record || !cause) return;
  // Un barile travolto è un contatto anche se lo scudo assorbe la perdita
  // (lost = 0): così i barili colpiti restano contati davvero.
  if (cause === 'barile') record.contacts.push({ crowd: before, lost });
  if (lost <= 0) return;
  record.loss[cause] = (record.loss[cause] ?? 0) + lost;
};

/* -------------------------------- bot -------------------------------- */

const LANE_X = { left: -3.66, center: 0, right: 3.66 };
const LANES = Object.values(LANE_X);
// Metri in più (oltre al contatto) entro cui `--crash` punta il barile.
const CRASH_SWERVE = 2;
// Il Corridore diventa la priorità quando è davanti entro questa distanza.
const RUNNER_PRIORITY = 30;

/** Il barile più vicino fra quelli indicati. */
const nearest = (barrels) => barrels.reduce((a, b) => (b.z < a.z ? b : a));

/** Vero se `x` è nella corsia di un crollo attivo che inizia prima di `untilZ`. */
function collapseBlocks(x, collapsing, untilZ) {
  return collapsing.some(
    (c) =>
      Math.abs(x - c.laneX) <= CONFIG.boss.laneWidth / 2 &&
      c.z - c.length / 2 <= untilZ
  );
}

/** Il corridore vivo più vicino davanti alla folla, entro la priorità. */
function runnerAhead(z) {
  let best = null;
  for (const horde of game.level.hordes) {
    for (const enemy of horde.enemies) {
      if (!enemy.alive || !enemy.runner) continue;
      const ahead = enemy.z - z;
      if (ahead <= 0 || ahead > RUNNER_PRIORITY) continue;
      if (!best || ahead < best.ahead) best = { enemy, ahead };
    }
  }
  return best?.enemy ?? null;
}

/** X dell'Esplosivo in avviso che può ancora prendere la folla, o null. */
function explosiveDangerX(z) {
  const radius = CONFIG.enemies.explosiveRadius;
  const speed = game.speed ?? CONFIG.movement.maxSpeed;
  // Oltre questa distanza la folla non fa in tempo ad arrivare nel cerchio
  // prima dello scoppio.
  const horizon = radius + speed * CONFIG.enemies.explosiveFuseSeconds;
  let danger = null;
  for (const horde of game.level.hordes) {
    for (const enemy of horde.enemies) {
      if (!enemy.alive || !enemy.explosive || !enemy.fusing) continue;
      const ahead = enemy.z - z;
      // Cerchio a terra: pericoloso finché la folla non lo ha superato.
      if (ahead > horizon || ahead < -radius) continue;
      if (!danger || Math.abs(ahead) < Math.abs(danger.z - z)) danger = enemy;
    }
  }
  return danger?.x ?? null;
}

/** Da che parte del ponte va la folla in questo frame. */
function steer() {
  const z = game.crowd.position.z;
  const attack = game.level.boss?.attack;

  // Slam in arrivo: corsia libera, la più lontana da quelle colpite.
  if (attack) return farFrom(LANES, attack.lanes.map((name) => LANE_X[name]));

  // Corsie dei crolli già in avviso (o aperti) e non ancora superate.
  const collapsing = (game.level.collapses ?? []).filter(
    (c) => c.state !== 'idle' && z < c.z + c.length / 2 + 1
  );
  const collapseX = collapsing.map((c) => c.laneX);

  // Esplosivo in avviso: si esce dal suo cerchio a terra, anche se c'è un
  // altro bersaglio in linea.
  const blastX = explosiveDangerX(z);
  if (blastX !== null) return farFrom(LANES, [...collapseX, blastX]);

  // Barili vivi davanti. In modalità normale guarda 12 metri; con `--crash`
  // conta anche oltre il raggio dei proiettili, così la folla esce dalla linea
  // di tiro prima che i colpi arrivino al barile.
  const bulletRange = CONFIG.combat.bulletSpeed * CONFIG.combat.bulletLife;
  const range = crash ? bulletRange + 4 : 12;
  const ahead = game.level.barrels.filter(
    (b) => b.alive && b.z - z > 0.5 && b.z - z < range
  );

  // Corridore vicino: si va sulla sua colonna per abbatterlo subito, anche
  // con `--crash`. Se non lo si ferma arriva alla folla e porta via più di un
  // soldato, e il bot dei barili non deve morire per questo.
  const runner = runnerAhead(z);
  if (runner) return runner.x;

  if (crash) {
    // Con `--crash` si punta al barile più vicino solo quando è vicino al
    // contatto: prima la folla resta fuori dalla sua linea di tiro. Un crollo
    // prima del barile blocca la corsia finché non è superato.
    const swerve = game.crowd.radius + 1 + CRASH_SWERVE;
    const targets = ahead.filter(
      (b) => b.z - z < swerve && !collapseBlocks(b.x, collapsing, b.z)
    );
    if (targets.length) return nearest(targets).x;
  }

  // Pannello vicino: si sceglie un lato, mai uno bloccato da un crollo prima
  // del pannello. Con `--crash` e barili davanti si preferisce il lato più
  // lontano dalle loro linee di tiro, se non lascia la folla a zero.
  const panel = game.level.panels.find(
    (pair) => pair.active && pair.z - z > 0 && pair.z - z < 9
  );
  if (panel) {
    const sides = [
      { x: -2.7, count: applyOperation(panel.leftOp, game.crowd.count, game.run) },
      { x: 2.7, count: applyOperation(panel.rightOp, game.crowd.count, game.run) },
    ].filter((side) => !collapseBlocks(side.x, collapsing, panel.z));
    if (sides.length === 0) return farFrom(LANES, collapseX);

    if (crash && ahead.length > 0) {
      const alive = sides.filter((side) => Math.floor(side.count) > 0);
      const choices = alive.length > 0 ? alive : sides;
      return farFrom(
        choices.map((side) => side.x),
        ahead.map((barrel) => barrel.x)
      );
    }

    return sides.reduce((a, b) => (b.count > a.count ? b : a)).x;
  }

  const dangers = [...collapseX, ...ahead.map((b) => b.x)];
  if (dangers.length) return farFrom(LANES, dangers);

  return game.crowd.targetX;
}

/** Punto dei `places` più lontano da tutti i pericoli `danger`. */
function farFrom(places, danger) {
  let best = 0;
  let bestGap = -Infinity;
  for (const place of places) {
    const gap = Math.min(...danger.map((x) => Math.abs(place - x)));
    if (gap > bestGap) {
      bestGap = gap;
      best = place;
    }
  }
  return best;
}

/* ------------------------------- giro ------------------------------- */

game.start();

const rows = [];
let defeated = 0;

for (let played = 0; played < levels; played += 1) {
  record = { level: game.levelNumber, start: game.crowd.count, loss: {}, contacts: [], boss: null };
  let frames = 0;

  while (game.state === 'playing' && frames < MAX_FRAMES) {
    game.crowd.targetX = Math.max(-4.4, Math.min(4.4, steer()));
    game.elapsed += DT;
    game.update(DT);
    frames += 1;

    if (!record.boss && game.level.bossEngaged) {
      record.boss = { crowd: game.crowd.count, hp: game.level.boss.maxHp, at: frames * DT };
    }
  }

  record.end = game.crowd.count;
  record.time = frames * DT;
  record.fight = record.boss ? Math.max(0, frames * DT - record.boss.at) : 0;
  record.barrels = game.level.barrels.length;
  record.explosives = game.level.hordes.reduce((sum, horde) => sum + horde.explosiveCount, 0);
  record.explosions = game.level.hordes.reduce(
    (sum, horde) => sum + horde.enemies.filter((enemy) => enemy.explosive && enemy.exploded).length,
    0
  );
  record.patterns = [...game.level.patternIds];
  record.result =
    game.state === 'bossDefeated' ? 'vinto' : game.state === 'defeat' ? 'perso' : 'tempo';

  rows.push(record);
  if (record.result !== 'vinto') {
    defeated += 1;
    break;
  }

  // Trascinamento e reliquie li calcola il gioco (`nextLevel`).
  record = null;
  game.nextLevel();
}

/* ------------------------------ stampa ------------------------------ */

const pad = (value, width, right = false) =>
  right ? String(value).padStart(width) : String(value).padEnd(width);
const fixed = (value, digits = 2) => value.toFixed(digits);

console.log(
  `\nPlaytest bot · ${rows.length} livelli · ${crash ? 'barili travolti' : 'barili schivati'}` +
    ` · trampleFalloff ${CONFIG.barrels.trampleFalloff} · pavimento ${CONFIG.barrels.trampleFractionMin}` +
    ` · seed ${seed}\n`
);
console.log(
  [
    pad('Lv', 3, true),
    pad('inizio', 7, true),
    pad('fine', 6, true),
    pad('boss', 6, true),
    pad('HP boss', 10, true),
    pad('scontro', 8, true),
    pad('tempo', 7, true),
    pad('schemi', 38, true),
    pad('barili', 7, true),
    pad('perdite barile', 15, true),
    pad('orde', 5, true),
    pad('slam', 5, true),
    pad('crolli', 6, true),
    pad('esito', 6, true),
  ].join(' ')
);

for (const row of rows) {
  const contacts = row.contacts.map((c) => `${c.crowd}→${c.lost}`).join(' + ') || '—';
  console.log(
    [
      pad(row.level, 3, true),
      pad(row.start, 7, true),
      pad(row.end, 6, true),
      pad(row.boss ? row.boss.crowd : '—', 6, true),
      pad(row.boss ? formatCompact(row.boss.hp) : '—', 10, true),
      pad(row.boss ? fixed(row.fight) : '—', 8, true),
      pad(fixed(row.time, 1), 7, true),
      pad(row.patterns.length > 0 ? row.patterns.join('+') : '—', 38, true),
      pad(`${row.contacts.length}/${row.barrels}`, 7, true),
      pad(contacts, 15, true),
      pad(row.loss.orda ?? 0, 5, true),
      pad(row.loss.boss ?? 0, 5, true),
      pad(row.loss.crollo ?? 0, 6, true),
      pad(row.result, 6, true),
    ].join(' ')
  );
}

const barrelLosses = rows.reduce((sum, row) => sum + (row.loss.barile ?? 0), 0);
const hordeLosses = rows.reduce((sum, row) => sum + (row.loss.orda ?? 0), 0);
const collapseLosses = rows.reduce((sum, row) => sum + (row.loss.crollo ?? 0), 0);
const barrelsHit = rows.reduce((sum, row) => sum + row.contacts.length, 0);
const barrelsTotal = rows.reduce((sum, row) => sum + row.barrels, 0);
const explosions = rows.reduce((sum, row) => sum + row.explosions, 0);
const explosives = rows.reduce((sum, row) => sum + row.explosives, 0);
console.log(
  `\nBarili travolti: ${barrelLosses} soldati persi · barili: ${barrelsHit}/${barrelsTotal}` +
    ` · orde: ${hordeLosses} · crolli: ${collapseLosses} · esplosivi: ${explosions}/${explosives}` +
    ` · livelli persi: ${defeated}/${rows.length}`
);

const patternCounts = new Map();
for (const row of rows) {
  for (const id of row.patterns) patternCounts.set(id, (patternCounts.get(id) ?? 0) + 1);
}
if (patternCounts.size > 0) {
  const list = [...patternCounts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id, count]) => `${id} ${count}`)
    .join(' · ');
  console.log(`Schemi usati: ${list}`);
}

// Durata: quanto tempo passa da "inizia" a boss caduto, boss compresi.
const totalTime = rows.reduce((sum, row) => sum + row.time, 0);
const minutes = Math.floor(totalTime / 60);
console.log(
  `Durata: ${minutes} min ${fixed(totalTime - minutes * 60, 0)} s su ${rows.length} livelli` +
    ` (media ${fixed(totalTime / rows.length, 1)} s a livello, boss compreso)`
);
