#!/usr/bin/env bun
/**
 * relic-curve.js — Curva delle reliquie, ripetibile da terminale.
 *
 * Costruisce i livelli veri (`docs/src/level.js`) con un seed fisso per
 * livello, così la curva è ripetibile, e usa le offerte reali dei santuari:
 * le stesse tre reliquie che il giocatore vede.
 * Poi simula una run prendendo a ogni santuario la reliquia con il valore
 * maggiore (DPS × beneficio delle orde, pesato sul bisogno reale del livello),
 * con il codice vero del gioco:
 *  - docs/src/relics.js: catalogo, createRunStats, applyRelic (rendimenti
 *    decrescenti sulle copie della stessa reliquia);
 *  - docs/src/balance.js: bossHp (HP del boss dalla potenza della run),
 *    combatPower e hordeKillsPerShot (DPS e Perforanti/Schegge);
 *  - docs/src/config.js: tutti i numeri, quindi basta cambiare stackDecay nel
 *    config e rilanciare.
 *
 * Le offerte vengono dal generatore del livello (nessun rng separato), quindi
 * la simulazione corrisponde alla partita; il 3D non serve e viene scartato
 * subito dopo aver letto i santuari (vedi tools/dom-stub.js per il canvas).
 *
 * Uso:
 *   bun tools/relic-curve.js
 *   bun tools/relic-curve.js --levels=20
 *   bun tools/relic-curve.js --decay=0.9
 *
 * Colonne:
 *   DPS×     moltiplicatore di danno × cadenza accumulato fino a quel livello
 *   Orda×    nemici abbattibili per colpo contro le orde (Perforanti/Schegge)
 *   Crescita quanto è cresciuto il DPS in quel livello (DPS× / DPS× prima)
 *   Boss HP  HP del boss con la potenza accumulata fino a quel livello
 *            (bossHp = base × danno × cadenza, con i tetti del config)
 */
import './dom-stub.js';
import * as THREE from '../docs/vendor/three.module.js';
import { CONFIG } from '../docs/src/config.js';
import { applyRelic, createRunStats } from '../docs/src/relics.js';
import {
  bossHp,
  combatPower,
  firePower,
  hordeCapacity,
  hordeContactTime,
  runnerContactTime,
  hordeKillsPerShot,
  hordeShortfall,
  referenceCrowd,
} from '../docs/src/balance.js';
import { Level } from '../docs/src/level.js';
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

// Le manopole che si vogliono provare senza toccare il file di config.
if (args.has('decay')) CONFIG.relics.stackDecay = number('decay', CONFIG.relics.stackDecay);
if (args.has('floor')) CONFIG.relics.stackFloor = number('floor', CONFIG.relics.stackFloor);

/* --------------------- offerte reali dei santuari --------------------- */

const scene = new THREE.Scene();
const effects = { popup() {}, ring() {}, update() {} };
const offers = [];
const hordesByLevel = [];

for (let level = 1; level <= levels; level += 1) {
  // Il gioco estrae un tracciato nuovo a ogni tentativo; qui il seme fisso
  // rende la curva ripetibile.
  Math.random = mulberry32(1337 + level * 977);
  const built = new Level({ scene, effects, number: level });
  offers.push(built.shrines.map((shrine) => shrine.choices.map((choice) => choice.relic)));
  hordesByLevel.push(
    built.hordes.map((horde) => ({
      z: horde.z,
      count: horde.enemies.length,
      runners: horde.runnerCount,
    }))
  );
  built.dispose();
}

/**
 * Bisogno reale delle orde nel livello, con la folla di riferimento: quota
 * media (pesata sui nemici) che la capacità di fuoco attuale non ferma. Se le
 * orde sono già sotto controllo vale 0, quindi Perforanti e Schegge non
 * battono il danno.
 */
function hordeNeed(level, stats) {
  const hordes = hordesByLevel[level - 1];
  if (hordes.length === 0) return 0;

  const baseSpeed = Math.min(
    CONFIG.movement.maxSpeed,
    CONFIG.movement.baseSpeed + (level - 1) * CONFIG.movement.speedPerLevel
  );
  const levelSpeed = baseSpeed * stats.speedMul;
  const contact = hordeContactTime(levelSpeed, CONFIG.enemies.speed);
  const runnerContact = runnerContactTime(levelSpeed);
  let enemies = 0;
  let shortfall = 0;

  for (const horde of hordes) {
    const crowd = referenceCrowd(horde.z / CONFIG.bridge.length);
    const runners = Math.min(horde.count, Math.max(0, horde.runners ?? 0));
    const grunts = horde.count - runners;
    const capacity = hordeCapacity(crowd, stats, contact);
    const runnerCapacity = hordeCapacity(crowd, stats, runnerContact, CONFIG.enemies.runnerHits);
    enemies += horde.count;
    shortfall +=
      hordeShortfall(capacity, grunts) * grunts +
      hordeShortfall(runnerCapacity, runners) * runners;
  }

  return enemies > 0 ? shortfall / enemies : 0;
}

/* ----------------------------- simulazione ---------------------------- */

const scoreOf = (stats, need) => Math.log(combatPower(stats, need));

const stats = createRunStats();
const rows = [];

for (let level = 1; level <= levels; level += 1) {
  const levelStartDps = firePower(stats);
  const picks = [];

  for (const choices of offers[level - 1]) {
    let best = choices[0];
    let bestGain = -Infinity;
    const need = hordeNeed(level, stats);

    for (const relic of choices) {
      const trial = { ...stats, copies: { ...stats.copies } };
      applyRelic(trial, relic);
      const gain = scoreOf(trial, need) - scoreOf(stats, need);
      if (gain > bestGain) {
        bestGain = gain;
        best = relic;
      }
    }

    applyRelic(stats, best);
    picks.push(best.id);
  }

  const dps = firePower(stats);

  rows.push({
    level,
    picks,
    dps,
    horde: hordeKillsPerShot(stats),
    growth: dps / levelStartDps,
    boss: bossHp(dps),
  });
}

/* ------------------------------- stampa ------------------------------- */

const pad = (value, width, right = false) =>
  right ? String(value).padStart(width) : String(value).padEnd(width);
const fixed = (value, digits = 2) => value.toFixed(digits);
const shrineCounts = [...new Set(offers.map((list) => list.length))];

console.log(
  `\nReliquie: stackDecay ${CONFIG.relics.stackDecay} (minimo ${CONFIG.relics.stackFloor})`
);
console.log(
  `Offerte: santuari generati da level.js` +
    (shrineCounts.length === 1
      ? ` · ${shrineCounts[0]} per livello`
      : ` · ${offers.map((list) => list.length).join(',')} per livello`) +
    ` · ${CONFIG.shrines.choices} reliquie a santuario\n`
);
console.log(
  [
    pad('Lv', 3, true),
    pad('Scelte', 34),
    pad('DPS×', 9, true),
    pad('Orda×', 7, true),
    pad('Crescita', 10, true),
    pad('Boss HP', 10, true),
  ].join(' ')
);

for (const row of rows) {
  console.log(
    [
      pad(row.level, 3, true),
      pad(row.picks.join(','), 34),
      pad(fixed(row.dps), 9, true),
      pad(`${fixed(row.horde)}×`, 7, true),
      pad(`${fixed(row.growth)}×`, 10, true),
      pad(formatCompact(row.boss), 10, true),
    ].join(' ')
  );
}

const last = rows[rows.length - 1];
const averageGrowth = rows.reduce((sum, row) => sum * row.growth, 1) ** (1 / rows.length);
const copies = Object.entries(stats.copies)
  .sort((a, b) => b[1] - a[1])
  .map(([id, count]) => `${id} ${count}`);

console.log('');
console.log(
  `Fine simulazione: DPS ×${fixed(last.dps)}, orda ×${fixed(last.horde)} per colpo, ` +
    `boss ${formatCompact(last.boss)} HP`
);
console.log(`Crescita media per livello: ${fixed(averageGrowth)}×`);
console.log(`Reliquie raccolte: ${copies.join(' · ') || 'nessuna'}`);
