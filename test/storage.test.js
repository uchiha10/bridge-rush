/**
 * storage.test.js — Il checkpoint della run.
 *
 * `storage.js` parla solo con `window.localStorage`: qui c'è uno storage finto
 * in memoria, così i test girano senza browser.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  clearLastError,
  clearRun,
  readLastError,
  readRun,
  writeLastError,
  writeRun,
} from '../docs/src/storage.js';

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
    memory.clear();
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

describe('ultimo errore salvato', () => {
  test('scritto e riletto torna uguale', () => {
    writeLastError('Bridge Rush v43\n\nError: rotto');
    expect(readLastError()).toBe('Bridge Rush v43\n\nError: rotto');
  });

  test('senza niente salvato non c’è niente da mostrare', () => {
    expect(readLastError()).toBeNull();
    // Testo vuoto o che non è testo: non si scrive, non si legge.
    writeLastError('');
    writeLastError(null);
    writeLastError(42);
    expect(readLastError()).toBeNull();
  });

  test('un testo lunghissimo si taglia, non riempie lo storage', () => {
    writeLastError('x'.repeat(10000));
    expect(readLastError().length).toBe(4000);
  });

  test('si cancella quando non serve più', () => {
    writeLastError('Bridge Rush v43\n\nError: rotto');
    clearLastError();
    expect(readLastError()).toBeNull();
  });
});

describe('due schede sullo stesso salvataggio', () => {
  test('una scheda rimasta indietro non cancella il checkpoint più avanti', () => {
    writeRun({ level: 4, crowd: 20, z: 180 });
    writeRun({ level: 4, crowd: 20, z: 60 });
    expect(readRun().z).toBe(180);
  });

  test('un livello più avanti vince anche con meno ponte fatto', () => {
    writeRun({ level: 3, crowd: 25, z: 250 });
    writeRun({ level: 4, crowd: 12, z: 5 });
    expect(readRun().level).toBe(4);
    expect(readRun().crowd).toBe(12);
  });

  test('un livello non ancora vinto non cancella la vittoria salvata', () => {
    writeRun({ level: 5, crowd: 40, z: 280, won: true });
    writeRun({ level: 5, crowd: 40, z: 120, won: false });
    expect(readRun().won).toBe(true);
  });

  test('a parità di avanzamento vince l’ultima scritta', () => {
    writeRun({ level: 2, crowd: 10, z: 50, relics: [], shield: 2 });
    writeRun({ level: 2, crowd: 30, z: 50, relics: ['aegis'], shield: 1 });
    expect(readRun()).toMatchObject({ crowd: 30, relics: ['aegis'], shield: 1 });
  });

  test('dopo il game over il salvataggio può ripartire da capo', () => {
    writeRun({ level: 5, crowd: 40, z: 200 });
    clearRun();
    writeRun({ level: 1, crowd: 1, z: 0 });
    expect(readRun()).toMatchObject({ level: 1, crowd: 1, z: 0 });
  });

  test('il game over di una scheda non cancella il checkpoint più avanti', () => {
    writeRun({ level: 9, crowd: 50, z: 120 });
    clearRun({ level: 3, z: 60 });
    expect(readRun()).toMatchObject({ level: 9, crowd: 50, z: 120 });

    // Stesso livello, ma la scheda morta era più indietro sul ponte.
    memory.clear();
    writeRun({ level: 3, crowd: 12, z: 90 });
    clearRun({ level: 3, z: 60 });
    expect(readRun()).toMatchObject({ level: 3, z: 90 });
  });

  test('il game over cancella quando è lui il più avanti', () => {
    writeRun({ level: 3, crowd: 12, z: 60 });
    clearRun({ level: 3, z: 90 });
    expect(readRun()).toBeNull();

    writeRun({ level: 3, crowd: 12, z: 60 });
    clearRun({ level: 4, z: 0 });
    expect(readRun()).toBeNull();
  });

  test('senza stato (nuova partita) la cancellazione non salta mai', () => {
    writeRun({ level: 9, crowd: 50, z: 300 });
    clearRun();
    expect(readRun()).toBeNull();
  });
});
