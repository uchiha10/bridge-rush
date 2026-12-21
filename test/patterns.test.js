/**
 * patterns.test.js — Schemi curati, vincoli anti-ripetizione e livello 1 fermo.
 *
 * Dal livello 2 il generatore non usa più la sequenza fissa: sceglie schemi
 * dalla libreria, senza ripetere gli ultimi, senza due focus uguali di fila e
 * senza attaccare due ostacoli uguali. Il livello 1 deve restare identico:
 * qui c'è anche uno snapshot del suo tracciato per due seed.
 */
import '../tools/dom-stub.js';
import { describe, expect, test } from 'bun:test';
import * as THREE from '../docs/vendor/three.module.js';
import { CONFIG } from '../docs/src/config.js';
import { Level } from '../docs/src/level.js';
import { PATTERNS, selectPattern } from '../docs/src/patterns.js';
import { mulberry32 } from '../docs/src/utils.js';

const TYPES = new Set(['panel', 'barrel', 'horde']);
const byId = new Map(PATTERNS.map((pattern) => [pattern.id, pattern]));
const round = (value) => Math.round(value * 1000) / 1000;

function makeLevel(number, seed) {
  const originalRandom = Math.random;
  Math.random = mulberry32(seed);
  try {
    const scene = new THREE.Scene();
    const effects = { popup() {}, ring() {}, update() {} };
    return new Level({ scene, effects, number, power: 1 });
  } finally {
    Math.random = originalRandom;
  }
}

function obstacleTypes(level) {
  // Uno sbarramento mette due barili alla stessa z: per l'ordine degli schemi
  // conta un solo passo 'barrel'.
  const barrels = new Map(level.barrels.map((barrel) => [round(barrel.z), barrel]));
  return [
    ...level.panels.map((object) => ({ z: object.z, type: 'panel' })),
    ...[...barrels.values()].map((object) => ({ z: object.z, type: 'barrel' })),
    ...level.hordes.map((object) => ({ z: object.z, type: 'horde' })),
  ]
    .sort((a, b) => a.z - b.z)
    .map((object) => object.type);
}

function snapshot(level) {
  return {
    patternIds: level.patternIds,
    panels: level.panels.map((panel) => [round(panel.z), panel.leftOp, panel.rightOp]),
    barrels: level.barrels.map((barrel) => [round(barrel.z), round(barrel.x)]),
    hordes: level.hordes.map((horde) => [round(horde.z), horde.runnerCount]),
    shrines: level.shrines.map((shrine) => [
      round(shrine.z),
      shrine.relics.map((relic) => relic.id),
    ]),
    collapses: level.collapses.length,
  };
}

const ADD_10 = { kind: 'add', value: 10 };
const SUB_5 = { kind: 'sub', value: 5 };

describe('Libreria di pattern', () => {
  test('schemi validi, senza ostacoli uguali di fila e con tipi bilanciati', () => {
    expect(PATTERNS.length).toBeGreaterThanOrEqual(8);
    const ids = new Set(PATTERNS.map((pattern) => pattern.id));
    expect(ids.size).toBe(PATTERNS.length);
    const counts = { panel: 0, barrel: 0, horde: 0 };

    for (const pattern of PATTERNS) {
      expect(TYPES.has(pattern.focus)).toBe(true);
      expect(pattern.steps.length).toBeGreaterThanOrEqual(3);
      for (const [index, type] of pattern.steps.entries()) {
        expect(TYPES.has(type)).toBe(true);
        counts[type] += 1;
        if (index > 0) expect(type).not.toBe(pattern.steps[index - 1]);
      }
      // Le aperture sono sicure: pannello per primo, mai un'orda.
      if (pattern.opening) {
        expect(pattern.steps[0]).toBe('panel');
        expect(pattern.focus).not.toBe('horde');
      }
    }

    expect(counts.panel).toBe(counts.barrel);
    expect(counts.barrel).toBe(counts.horde);
  });

  test('selectPattern rispetta apertura, focus, memoria e bordo', () => {
    const library = [
      { id: 'apri', focus: 'panel', opening: true, steps: ['panel', 'barrel'] },
      { id: 'barili', focus: 'barrel', steps: ['barrel', 'panel'] },
      { id: 'orde', focus: 'horde', steps: ['horde', 'barrel'] },
      { id: 'barili2', focus: 'barrel', steps: ['barrel', 'horde'] },
    ];

    // Prima scelta: solo un'apertura.
    expect(
      selectPattern({ library, history: [], lastType: null, rng: () => 0 }).id
    ).toBe('apri');

    // Dopo due schemi: niente stesso focus, niente id recenti, niente primo
    // ostacolo uguale all'ultimo piazzato. Resta solo 'orde'.
    expect(
      selectPattern({ library, history: ['apri', 'barili'], lastType: 'panel', rng: () => 0 }).id
    ).toBe('orde');
  });

  test('dal livello 2 gli ostacoli seguono gli schemi e i vincoli', () => {
    const seen = new Set();

    for (const seed of [1, 2, 3, 4, 5, 6]) {
      for (const number of [2, 5, 9]) {
        const level = makeLevel(number, seed);
        const ids = level.patternIds;
        const actual = obstacleTypes(level);
        expect(ids.length).toBeGreaterThan(0);
        expect(actual.length).toBeGreaterThan(0);

        // Primo ostacolo del livello: sempre il pannello dell'apertura.
        expect(actual[0]).toBe('panel');
        expect(byId.get(ids[0]).opening).toBe(true);

        // La sequenza reale è la concatenazione degli schemi scelti (l'ultimo
        // può essere tagliato a fine ponte), senza ostacoli uguali di fila.
        const expected = ids.flatMap((id) => byId.get(id).steps);
        expect(actual).toEqual(expected.slice(0, actual.length));
        for (let i = 1; i < actual.length; i += 1) {
          expect(actual[i]).not.toBe(actual[i - 1]);
        }

        expect(new Set(ids).size).toBe(ids.length);
        for (const [index, id] of ids.entries()) {
          const pattern = byId.get(id);
          expect(pattern).toBeDefined();
          seen.add(id);
          if (number < CONFIG.patterns.hordeFocusFromLevel) {
            expect(pattern.focus).not.toBe('horde');
          }
          if (index > 0) {
            const previous = byId.get(ids[index - 1]);
            expect(pattern.focus).not.toBe(previous.focus);
            expect(pattern.steps[0]).not.toBe(previous.steps.at(-1));
          }
          const recent = ids.slice(Math.max(0, index - CONFIG.patterns.avoidRecent), index);
          expect(recent).not.toContain(id);
        }

        level.dispose();
      }
    }

    // La libreria viene davvero usata, non è sempre lo stesso schema.
    expect(seen.size).toBeGreaterThanOrEqual(6);
  });

  test('il livello 1 resta identico: stesso tracciato di prima, nessuno schema', () => {
    const first = makeLevel(1, 1);
    expect(snapshot(first)).toEqual({
      patternIds: [],
      panels: [
        [26, ADD_10, SUB_5],
        [126.914, { kind: 'addPercent', value: 40 }, { kind: 'add', value: 4 }],
        [216.5, { kind: 'addPercent', value: 40 }, { kind: 'add', value: 5 }],
      ],
      barrels: [
        [65, -4],
        [65, -2.1],
        [149.175, 3.608],
        [239.101, 0.752],
      ],
      hordes: [
        [86.47, 0],
        [185.479, 0],
        [264.322, 0],
      ],
      shrines: [
        [54, ['boots', 'trigger', 'veteran']],
        [115.914, ['boots', 'shield', 'veteran']],
        [174.479, ['berserk', 'boots', 'heavy']],
        [228.101, ['heavy', 'veteran', 'trigger']],
      ],
      collapses: 0,
    });
    first.dispose();

    const second = makeLevel(1, 2);
    expect(snapshot(second)).toEqual({
      patternIds: [],
      panels: [
        [26, ADD_10, SUB_5],
        [128.66, { kind: 'add', value: 4 }, { kind: 'addPercent', value: 40 }],
        [213.069, { kind: 'add', value: 5 }, { kind: 'addPercent', value: 25 }],
      ],
      barrels: [
        [65, -2.8],
        [152.324, 2.583],
        [243.948, -1.671],
      ],
      hordes: [
        [89.109, 0],
        [182.443, 0],
        [266.208, 0],
      ],
      shrines: [
        [54, ['veteran', 'shield', 'heavy']],
        [117.66, ['veteran', 'heavy', 'trigger']],
        [171.443, ['veteran', 'boots', 'aegis']],
        [232.948, ['heavy', 'shield', 'berserk']],
      ],
      collapses: 0,
    });
    second.dispose();
  });
});
