/**
 * math.test.js — Test della matematica pura del gioco (`bun test`).
 *
 * Nessun DOM, nessun canvas, nessun 3D: solo le funzioni che decidono numeri a
 * schermo e bilanciamento. Servono come rete per le prossime modifiche a
 * config.js, utils.js, balance.js e relics.js.
 */
import { describe, expect, test } from 'bun:test';
import { CONFIG } from '../docs/src/config.js';
import { levelDurability } from '../docs/src/balance.js';
import { RELICS, rollChoices, stackWeight } from '../docs/src/relics.js';
import { formatCompact, mulberry32 } from '../docs/src/utils.js';

describe('formatCompact', () => {
  test('sotto 1000 il numero resta identico', () => {
    expect(formatCompact(0)).toBe('0');
    expect(formatCompact(1)).toBe('1');
    expect(formatCompact(608)).toBe('608');
    expect(formatCompact(999)).toBe('999');
  });

  test('migliaia con virgola decimale e tre cifre utili', () => {
    expect(formatCompact(1000)).toBe('1 k');
    expect(formatCompact(1250)).toBe('1,25 k');
    expect(formatCompact(1500)).toBe('1,5 k');
    expect(formatCompact(12345)).toBe('12,3 k');
    expect(formatCompact(165000)).toBe('165 k');
  });

  test('999,7 k viene promosso a 1 M invece di "1000 k"', () => {
    expect(formatCompact(999700)).toBe('1 M');
    expect(formatCompact(1000000)).toBe('1 M');
  });

  test('milioni', () => {
    expect(formatCompact(1250000)).toBe('1,25 M');
    expect(formatCompact(1632088)).toBe('1,63 M');
  });

  test('il segno negativo resta davanti alla cifra compatta', () => {
    expect(formatCompact(-999)).toBe('-999');
    expect(formatCompact(-1250)).toBe('-1,25 k');
  });

  test('usa la virgola, mai il punto decimale', () => {
    expect(formatCompact(1250)).not.toContain('.');
    expect(formatCompact(1250000)).not.toContain('.');
  });
});

describe('levelDurability', () => {
  const { hpEarlyGrowth, hpEarlyLevels, hpGrowthPerLevel } = CONFIG.balance;
  const early = 1 + hpEarlyGrowth;
  const growth = 1 + hpGrowthPerLevel;

  test('il livello 1 vale 1: i valori originali non cambiano', () => {
    expect(levelDurability(1)).toBe(1);
  });

  test('cresce a ogni livello', () => {
    for (let level = 2; level <= 20; level += 1) {
      expect(levelDurability(level)).toBeGreaterThan(levelDurability(level - 1));
    }
  });

  test('primo tratto: i primi livelli crescono di hpEarlyGrowth', () => {
    expect(levelDurability(2)).toBeCloseTo(early, 10);
    expect(levelDurability(1 + hpEarlyLevels)).toBeCloseTo(early ** hpEarlyLevels, 10);
  });

  test('dopo hpEarlyLevels transizioni passa alla crescita di regime', () => {
    expect(levelDurability(2 + hpEarlyLevels)).toBeCloseTo(
      early ** hpEarlyLevels * growth,
      10
    );
  });
});

describe('stackWeight', () => {
  const { stackDecay, stackFloor } = CONFIG.relics;

  test('la prima copia vale pieno', () => {
    expect(stackWeight(1)).toBe(1);
  });

  test('le copie successive seguono stackDecay', () => {
    expect(stackWeight(2)).toBeCloseTo(stackDecay, 10);
    expect(stackWeight(3)).toBeCloseTo(stackDecay ** 2, 10);
  });

  test('non scende mai sotto stackFloor e non supera 1', () => {
    for (let copies = 1; copies <= 100; copies += 1) {
      const weight = stackWeight(copies);
      expect(weight).toBeGreaterThanOrEqual(stackFloor);
      expect(weight).toBeLessThanOrEqual(1);
    }
    expect(stackWeight(100)).toBe(stackFloor);
  });
});

describe('rollChoices', () => {
  test('tre scelte distinte, tutte reliquie vere', () => {
    const choices = rollChoices(mulberry32(7), 3);

    expect(choices).toHaveLength(3);
    for (const relic of choices) {
      expect(relic).toBeDefined();
      expect(RELICS).toContain(relic);
      expect(relic.id).toBeString();
    }
    expect(new Set(choices.map((relic) => relic.id)).size).toBe(3);
  });

  test('stesso seed = stesse offerte', () => {
    const first = rollChoices(mulberry32(7), 3).map((relic) => relic.id);
    const second = rollChoices(mulberry32(7), 3).map((relic) => relic.id);
    expect(first).toEqual(second);
  });

  test('catalogo esaurito: nessuna scelta undefined', () => {
    const choices = rollChoices(mulberry32(1), RELICS.length + 5);

    expect(choices.every(Boolean)).toBe(true);
    expect(choices).toHaveLength(RELICS.length);
    expect(new Set(choices.map((relic) => relic.id)).size).toBe(RELICS.length);
  });

  test('con quasi tutte le reliquie escluse non esce nulla di rotto', () => {
    const exclude = RELICS.slice(0, RELICS.length - 2);
    const choices = rollChoices(mulberry32(3), 3, exclude);

    expect(choices.every(Boolean)).toBe(true);
    expect(choices.length).toBeLessThanOrEqual(2);
    for (const relic of choices) expect(exclude).not.toContain(relic);
  });
});
