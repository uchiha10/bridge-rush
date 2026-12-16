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
 * Il bot è dichiarato, non bravo: prende sempre il lato migliore del pannello,
 * schiva le corsie dello slam e quelle che crollano, e passa al centro dei
 * santuari. `--crash` lo fa puntare al barile più vicino solo negli ultimi
 * metri: prima resta fuori dalla linea di tiro (su tutto il raggio dei
 * proiettili), altrimenti il fuoco lo abbatte prima del contatto. `Math.random`
 * è quello del seed, quindi due giri con gli stessi argomenti danno gli stessi
 * numeri.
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
  if (!record || lost <= 0 || !cause) return;
  record.loss[cause] = (record.loss[cause] ?? 0) + lost;
  // Folla PRIMA del colpo: serve a confrontare la perdita con la frazione.
  if (cause === 'barile') record.contacts.push({ crowd: before, lost });
};

/* -------------------------------- bot -------------------------------- */

const LANE_X = { left: -3.66, center: 0, right: 3.66 };
const LANES = Object.values(LANE_X);
// Metri dal barile in cui `--crash` decide di puntarlo.
const CRASH_SWERVE = 5;

/** Il barile più vicino fra quelli passati. */
const nearest = (barrels) => barrels.reduce((a, b) => (b.z < a.z ? b : a));

/** Da che parte del ponte va la folla in questo frame. */
function steer() {
  const z = game.crowd.position.z;
  const attack = game.level.boss?.attack;

  // Slam in arrivo: corsia libera, la più lontana da quelle colpite.
  if (attack) return farFrom(LANES, attack.lanes.map((name) => LANE_X[name]));

  // Corsia che crolla: con l'avviso acceso (o il tratto già aperto) la folla
  // resta fuori da quella corsia finché non l'ha superata.
  const collapseX = (game.level.collapses ?? [])
    .filter((c) => c.state !== 'idle' && z < c.z + c.length / 2 + 1)
    .map((c) => c.laneX);

  // Con `--crash` conta tutto il raggio dei proiettili: un barile lontano è già
  // un bersaglio, quindi la folla deve restare fuori dalla sua linea di tiro
  // fin da subito, altrimenti lo abbatte prima di toccarlo.
  const range = crash ? CONFIG.combat.bulletSpeed * CONFIG.combat.bulletLife : 12;
  const ahead = game.level.barrels.filter((b) => b.alive && b.z - z > 0.5 && b.z - z < range);
  const near = ahead.filter((b) => b.z - z < CRASH_SWERVE);
  if (crash) {
    // Con `--crash` punta al barile vicino solo se la sua corsia non sta
    // crollando: se crolla, prima si mette in salvo e ci torna superato il
    // tratto.
    const clear = near.filter(
      (b) => !collapseX.some((x) => Math.abs(b.x - x) <= CONFIG.boss.laneWidth / 2)
    );
    if (clear.length) return nearest(clear).x;
  }
  const danger = near.length ? near : ahead;
  const dangers = [...collapseX, ...danger.map((b) => b.x)];
  if (dangers.length) return farFrom(LANES, dangers);

  const panel = game.level.panels.find(
    (pair) => pair.active && pair.z - z > 0 && pair.z - z < 9
  );
  if (panel) {
    // La scelta vera: con questo conteggio conviene il lato che lascia più
    // soldati (la stessa matematica del gioco, senza applicarla).
    const left = applyOperation(panel.leftOp, game.crowd.count, game.run);
    const right = applyOperation(panel.rightOp, game.crowd.count, game.run);
    return left >= right ? -2.7 : 2.7;
  }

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
console.log(
  `\nBarili travolti: ${barrelLosses} soldati persi · orde: ${hordeLosses}` +
    ` · crolli: ${collapseLosses} · livelli persi: ${defeated}/${rows.length}`
);

// Durata: quanto tempo passa da "inizia" a boss caduto, boss compresi.
const totalTime = rows.reduce((sum, row) => sum + row.time, 0);
const minutes = Math.floor(totalTime / 60);
console.log(
  `Durata: ${minutes} min ${fixed(totalTime - minutes * 60, 0)} s su ${rows.length} livelli` +
    ` (media ${fixed(totalTime / rows.length, 1)} s a livello, boss compreso)`
);
