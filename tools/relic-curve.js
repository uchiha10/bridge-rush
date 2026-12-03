#!/usr/bin/env bun
/**
 * relic-curve.js — Curva delle reliquie, ripetibile da terminale.
 *
 * Costruisce i livelli veri (`docs/src/level.js`, seed del livello) e usa le
 * offerte reali dei santuari: le stesse tre reliquie che il giocatore vede.
 * Poi simula una run prendendo a ogni santuario la reliquia che dà il guadagno
 * di DPS maggiore, con il codice vero del gioco:
 *  - docs/src/relics.js: catalogo, createRunStats, applyRelic (rendimenti
 *    decrescenti sulle copie della stessa reliquia);
 *  - docs/src/balance.js: levelDurability e bossHp (crescita degli HP);
 *  - docs/src/config.js: tutti i numeri, quindi basta cambiare stackDecay o
 *    hpGrowthPerLevel nel config e rilanciare.
 *
 * Le offerte vengono dal generatore del livello (nessun rng separato), quindi
 * la simulazione corrisponde alla partita; il 3D non serve e viene scartato
 * subito dopo aver letto i santuari (vedi tools/dom-stub.js per il canvas).
 *
 * Uso:
 *   bun tools/relic-curve.js
 *   bun tools/relic-curve.js --levels=20
 *   bun tools/relic-curve.js --decay=0.9 --hp-growth=0.8
 *   bun tools/relic-curve.js --hp-early=1 --hp-early-levels=1   # tratto unico
 *
 * Colonne:
 *   DPS×     moltiplicatore di danno × cadenza accumulato fino a quel livello
 *   Crescita quanto è cresciuto il DPS in quel livello (DPS× / DPS× prima)
 *   HP×      moltiplicatore degli HP rispetto al livello 1 (levelDurability)
 *   DPS/HP   rapporto tra i due: sopra 1 il livello è più facile del primo
 *   Boss HP  HP reali del boss di quel livello (bossHp, con i tetti del config)
 */
import './dom-stub.js';
import * as THREE from '../docs/vendor/three.module.js';
import { CONFIG } from '../docs/src/config.js';
import { applyRelic, createRunStats } from '../docs/src/relics.js';
import { bossHp, levelDurability } from '../docs/src/balance.js';
import { Level } from '../docs/src/level.js';
import { formatCompact } from '../docs/src/utils.js';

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
if (args.has('hp-growth')) CONFIG.balance.hpGrowthPerLevel = number('hp-growth', CONFIG.balance.hpGrowthPerLevel);
if (args.has('hp-early')) CONFIG.balance.hpEarlyGrowth = number('hp-early', CONFIG.balance.hpEarlyGrowth);
if (args.has('hp-early-levels')) CONFIG.balance.hpEarlyLevels = number('hp-early-levels', CONFIG.balance.hpEarlyLevels);

/* --------------------- offerte reali dei santuari --------------------- */

const scene = new THREE.Scene();
const effects = { popup() {}, ring() {}, update() {} };
const offers = [];

for (let level = 1; level <= levels; level += 1) {
  const built = new Level({ scene, effects, number: level });
  offers.push(built.shrines.map((shrine) => shrine.choices.map((choice) => choice.relic)));
  built.dispose();
}

/* ----------------------------- simulazione ---------------------------- */

const dpsOf = (stats) => stats.damageMul * stats.fireRateMul;
const scoreOf = (stats) => Math.log(dpsOf(stats));

const stats = createRunStats();
const rows = [];

for (let level = 1; level <= levels; level += 1) {
  const levelStartDps = dpsOf(stats);
  const picks = [];

  for (const choices of offers[level - 1]) {
    let best = choices[0];
    let bestGain = -Infinity;

    for (const relic of choices) {
      const trial = { ...stats, copies: { ...stats.copies } };
      applyRelic(trial, relic);
      const gain = scoreOf(trial) - scoreOf(stats);
      if (gain > bestGain) {
        bestGain = gain;
        best = relic;
      }
    }

    applyRelic(stats, best);
    picks.push(best.id);
  }

  const dps = dpsOf(stats);
  const hp = levelDurability(level);

  rows.push({
    level,
    picks,
    dps,
    growth: dps / levelStartDps,
    hp,
    ratio: dps / hp,
    boss: bossHp(level),
  });
}

/* ------------------------------- stampa ------------------------------- */

const pad = (value, width, right = false) =>
  right ? String(value).padStart(width) : String(value).padEnd(width);
const fixed = (value, digits = 2) => value.toFixed(digits);
const shrineCounts = [...new Set(offers.map((list) => list.length))];

// La crescita HP è per transizione: `hpEarlyLevels` conta i passaggi dal
// livello 1 a `hpEarlyLevels + 1`, non i "primi livelli".
const { hpEarlyGrowth, hpEarlyLevels, hpGrowthPerLevel } = CONFIG.balance;
console.log(
  `\nReliquie: stackDecay ${CONFIG.relics.stackDecay} (minimo ${CONFIG.relics.stackFloor})` +
    ` · HP +${Math.round(hpEarlyGrowth * 100)}% per transizione nelle prime ${hpEarlyLevels}` +
    ` (livelli 1→${hpEarlyLevels + 1}), poi +${Math.round(hpGrowthPerLevel * 100)}%`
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
    pad('Crescita', 10, true),
    pad('HP×', 9, true),
    pad('DPS/HP', 8, true),
    pad('Boss HP', 10, true),
  ].join(' ')
);

for (const row of rows) {
  console.log(
    [
      pad(row.level, 3, true),
      pad(row.picks.join(','), 34),
      pad(fixed(row.dps), 9, true),
      pad(`${fixed(row.growth)}×`, 10, true),
      pad(fixed(row.hp, 1), 9, true),
      pad(fixed(row.ratio), 8, true),
      pad(formatCompact(row.boss), 10, true),
    ].join(' ')
  );
}

const last = rows[rows.length - 1];
const peak = rows.reduce((max, row) => (row.ratio > max.ratio ? row : max), rows[0]);
const crossover = rows.find((row) => row.ratio < 1);
const averageGrowth = rows.reduce((sum, row) => sum * row.growth, 1) ** (1 / rows.length);
const copies = Object.entries(stats.copies)
  .sort((a, b) => b[1] - a[1])
  .map(([id, count]) => `${id} ${count}`);

console.log('');
console.log(`Picco DPS/HP: ${fixed(peak.ratio)} al livello ${peak.level}`);
console.log(
  crossover
    ? `Pareggio al livello ${crossover.level}: da lì gli HP crescono più del DPS`
    : 'Il DPS resta sopra gli HP per tutti i livelli simulati'
);
console.log(
  `Fine simulazione: DPS ×${fixed(last.dps)}, HP ×${fixed(last.hp, 1)}, rapporto ${fixed(last.ratio)}`
);
console.log(`Crescita media per livello: ${fixed(averageGrowth)}×`);
console.log(`Reliquie raccolte: ${copies.join(' · ') || 'nessuna'}`);
