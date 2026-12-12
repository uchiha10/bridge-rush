/**
 * storage.test.js — Il checkpoint della run.
 *
 * `storage.js` parla solo con `window.localStorage`: qui c'è uno storage finto
 * in memoria, così i test girano senza browser.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { clearRun, readRun, writeRun } from '../docs/src/storage.js';

const memory = new Map();
const hadWindow = 'window' in globalThis;

globalThis.window = {
  localStorage: {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  },
};

beforeEach(() => memory.clear());

afterAll(() => {
  if (!hadWindow) delete globalThis.window;
});

describe('run salvata (checkpoint di inizio livello)', () => {
  test('senza niente salvato non c’è niente da riprendere', () => {
    expect(readRun()).toBeNull();
  });

  test('scritta e riletta torna identica', () => {
    writeRun({ level: 8, crowd: 42, relics: ['aegis', 'aegis', 'scope'], z: 137.5, shield: 1, won: true });
    expect(readRun()).toEqual({
      level: 8,
      crowd: 42,
      relics: ['aegis', 'aegis', 'scope'],
      z: 137.5,
      shield: 1,
      won: true,
    });

    // Senza `won` il livello non è vinto: vale solo per il vero `true`.
    writeRun({ level: 8, crowd: 42, won: 'sì' });
    expect(readRun().won).toBe(false);
  });

  test('i salvataggi vecchi ripartono dal via e con tutti gli scudi', () => {
    memory.set('bridgeRush.run', JSON.stringify({ level: 4, crowd: 9, relics: [] }));
    expect(readRun().z).toBe(0);
    expect(readRun().shield).toBeNull();

    memory.set('bridgeRush.run', JSON.stringify({ level: 4, crowd: 9, z: -3, shield: -1 }));
    expect(readRun().z).toBe(0);
    expect(readRun().shield).toBeNull();
  });

  test('game over o nuova partita la cancellano', () => {
    writeRun({ level: 3, crowd: 12 });
    clearRun();
    expect(readRun()).toBeNull();
  });

  test('dati rotti o impossibili non diventano una run', () => {
    for (const raw of ['non json', '{}', '{"level":0,"crowd":5}', '{"level":4,"crowd":0}', '{"level":"x"}']) {
      writeRun({ level: 1, crowd: 1 });
      memory.set('bridgeRush.run', raw);
      expect(readRun()).toBeNull();
    }
  });

  test('le reliquie non-stringa si scartano, il resto resta', () => {
    memory.set('bridgeRush.run', JSON.stringify({ level: 2, crowd: 7, relics: ['aegis', 3, null] }));
    expect(readRun()).toEqual({ level: 2, crowd: 7, relics: ['aegis'], z: 0, shield: null, won: false });
  });
});
