/**
 * storage.test.js — Il checkpoint della run.
 *
 * `storage.js` parla solo con `window.localStorage`: qui c'è uno storage finto
 * in memoria, così i test girano senza browser.
 */
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { CONFIG } from '../docs/src/config.js';
import {
  clearLastError,
  clearRun,
  compactStack,
  readLastError,
  readQuality,
  readQualityPinned,
  readRun,
  shortenPaths,
  writeLastError,
  writeQuality,
  writeQualityPinned,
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
    const lost = { barile: 30, orda: 4, boss: 120, pannello: 0, patto: 12, crollo: 3 };
    const levelLost = { barile: 9, boss: 40 };
    writeRun({
      level: 8,
      crowd: 42,
      relics: ['aegis', 'aegis', 'scope'],
      z: 137.5,
      shield: 1,
      score: 2400,
      lost,
      levelLost,
      won: true,
    });
    expect(readRun()).toEqual({
      level: 8,
      crowd: 42,
      relics: ['aegis', 'aegis', 'scope'],
      z: 137.5,
      shield: 1,
      slow: 1,
      score: 2400,
      lost,
      levelLost: { barile: 9, orda: 0, boss: 40, pannello: 0, patto: 0, crollo: 0 },
      startCrowd: null,
      startRelics: [],
      stars: 0,
      won: true,
    });

    // Senza `won` il livello non è vinto: vale solo per il vero `true`.
    memory.clear();
    writeRun({ level: 8, crowd: 42, won: 'sì' });
    expect(readRun().won).toBe(false);
  });

  test('la folla e le reliquie di inizio livello si salvano nel checkpoint', () => {
    writeRun({ level: 3, crowd: 27, startCrowd: 14, startRelics: ['aegis', 'aegis'] });
    expect(readRun()).toMatchObject({ startCrowd: 14, startRelics: ['aegis', 'aegis'] });

    // Checkpoint vecchio senza i campi: restano vuoti (null), non zero.
    memory.set('bridgeRush.run', JSON.stringify({ level: 3, crowd: 27 }));
    expect(readRun().startCrowd).toBeNull();
    expect(readRun().startRelics).toBeNull();
    expect(readRun().stars).toBe(0);
  });

  test('le stelle del tentativo si salvano nel checkpoint', () => {
    writeRun({ level: 3, crowd: 27, won: true, stars: 2 });
    expect(readRun().stars).toBe(2);

    // Valori impossibili: restano tra zero e il massimo.
    writeRun({ level: 3, crowd: 27, won: true, stars: 9 });
    expect(readRun().stars).toBe(CONFIG.scoring.maxStars);
    memory.set('bridgeRush.run', JSON.stringify({ level: 3, crowd: 27, won: true, stars: -2 }));
    expect(readRun().stars).toBe(0);
  });

  test('la penalità di velocità dei pannelli a rischio si salva', () => {
    writeRun({ level: 4, crowd: 20, slow: 0.75 });
    expect(readRun().slow).toBe(0.75);

    // Valori impossibili: la penalità resta nell'intervallo del gioco.
    memory.set('bridgeRush.run', JSON.stringify({ level: 4, crowd: 20, slow: 0.01 }));
    expect(readRun().slow).toBe(CONFIG.panels.risk.minSpeedMul);
    memory.set('bridgeRush.run', JSON.stringify({ level: 4, crowd: 20, slow: 2 }));
    expect(readRun().slow).toBe(1);

    // Salvataggi vecchi senza `slow`: nessuna penalità.
    memory.set('bridgeRush.run', JSON.stringify({ level: 4, crowd: 20 }));
    expect(readRun().slow).toBe(1);
  });

  test('i salvataggi vecchi ripartono dal via e con tutti gli scudi', () => {
    memory.set('bridgeRush.run', JSON.stringify({ level: 4, crowd: 9, relics: [] }));
    expect(readRun().z).toBe(0);
    expect(readRun().shield).toBeNull();
    // Senza perdite salvate il riepilogo parte da zero su ogni voce.
    expect(readRun().lost).toEqual({ barile: 0, orda: 0, boss: 0, pannello: 0, patto: 0, crollo: 0 });
    expect(readRun().levelLost).toEqual({ barile: 0, orda: 0, boss: 0, pannello: 0, patto: 0, crollo: 0 });

    memory.set('bridgeRush.run', JSON.stringify({ level: 4, crowd: 9, z: -3, shield: -1 }));
    expect(readRun().z).toBe(0);
    expect(readRun().shield).toBeNull();
  });

  test('un checkpoint vecchio riparte dai punti dei livelli già vinti', () => {
    // Prima della v54 il checkpoint non aveva `score`: 0 punti a metà run
    // sembrava un errore. Si riparte dal minimo dei livelli vinti.
    memory.set('bridgeRush.run', JSON.stringify({ level: 5, crowd: 90 }));
    expect(readRun().score).toBe(4 * 10 + (1 + 2 + 3 + 4) * 500);

    // Con il livello già vinto conta anche quello.
    memory.set('bridgeRush.run', JSON.stringify({ level: 3, crowd: 40, won: true }));
    expect(readRun().score).toBe(3 * 10 + (1 + 2 + 3) * 500);

    // Un salvataggio nuovo dice i suoi punti, anche zero.
    writeRun({ level: 5, crowd: 90, score: 0 });
    expect(readRun().score).toBe(0);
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
    // Il resto del checkpoint non c'entra con questa prova: bastano i tre campi.
    expect(readRun()).toMatchObject({ level: 2, crowd: 7, relics: ['aegis'] });
  });

  test('le perdite salvate si rileggono, e il resto si scarta', () => {
    memory.set(
      'bridgeRush.run',
      JSON.stringify({ level: 3, crowd: 9, lost: { barile: 7, patto: -4, boss: 'x', muro: 9 } })
    );

    expect(readRun().lost).toEqual({ barile: 7, orda: 0, boss: 0, pannello: 0, patto: 0, crollo: 0 });
  });
});

describe('qualità grafica salvata', () => {
  test('senza preferenze la qualità è alta e non bloccata', () => {
    expect(readQuality()).toBe('high');
    expect(readQualityPinned()).toBe(false);
  });

  test('scritta e riletta resta quella scelta; i valori estranei si scartano', () => {
    writeQuality('medium');
    expect(readQuality()).toBe('medium');
    writeQuality('bassissima');
    expect(readQuality()).toBe('medium');
  });

  test('la scelta manuale resta salvata anche dopo una ricarica', () => {
    writeQualityPinned(true);
    expect(readQualityPinned()).toBe(true);
    writeQualityPinned(false);
    expect(readQualityPinned()).toBe(false);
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

  test('una riga lunghissima si taglia, non riempie lo storage', () => {
    writeLastError('x'.repeat(10000));
    // Tutto lo spazio del pannello: 13 × 34 - 1, senza riga di conteggio.
    expect(readLastError()).toBe(`${'x'.repeat(441)}…`);
  });

  test('con tante righe tiene le prime e dice quante ne restano fuori', () => {
    const righe = [
      'Error: inizio',
      ...Array.from({ length: 99 }, (_, i) => `    at frame${i} (game.js:${i}:1)`),
    ];
    writeLastError(righe.join('\n'));

    const text = readLastError();
    const lines = text.split('\n');
    expect(lines[0]).toBe('Error: inizio');
    // Una riga di messaggio, undici di stack e quella del conteggio: 13 righe
    // di pannello, quindi 88 delle 100 restano fuori.
    expect(lines).toHaveLength(13);
    expect(lines[12]).toBe('  … altre 88 righe');
  });

  test('un testo senza stack resta com’è', () => {
    const corto = 'Bridge Rush v44\n\nError: rotto';
    writeLastError(corto);
    expect(readLastError()).toBe(corto);
  });

  test('i percorsi dello stack perdono l’origine della pagina', () => {
    const riga = '    at Game.volley (http://127.0.0.1:5189/src/game.js:301:13)';
    expect(shortenPaths(riga, 'http://127.0.0.1:5189/')).toBe(
      '    at Game.volley (./src/game.js:301:13)'
    );

    // Il sito pubblicato vive sotto /bridge-rush/.
    const sito = '    at Game.volley (https://uchiha10.github.io/bridge-rush/src/game.js:301:13)';
    expect(shortenPaths(sito, 'https://uchiha10.github.io/bridge-rush/')).toBe(
      '    at Game.volley (./src/game.js:301:13)'
    );

    // Un altro sito non si tocca, e senza origine nota il testo resta com'è.
    expect(shortenPaths('    at f (https://cdn.example.com/x.js:1:1)', 'http://127.0.0.1:5189/')).toBe(
      '    at f (https://cdn.example.com/x.js:1:1)'
    );
    expect(shortenPaths('Error: x', '')).toBe('Error: x');
  });

  test('il testo scritto ha i percorsi corti e le righe compatte', () => {
    globalThis.location = { origin: 'https://uchiha10.github.io', pathname: '/bridge-rush/' };
    try {
      writeLastError(
        'Bridge Rush v44\n\nError: rotto\n    at f (https://uchiha10.github.io/bridge-rush/src/game.js:7:2)'
      );
      expect(readLastError()).toContain('\nf ./src/game.js:7:2');
    } finally {
      delete globalThis.location;
    }
  });

  test('le righe di stack stanno in 34 caratteri, senza andare a capo', () => {
    const righe = compactStack(
      [
        '    at Game.volley (./src/game.js:301:13)',
        '    at ric (<anonymous>:1:183)',
        '    at unaFunzioneConNomeLunghissimo (src/game.js:12:3)',
        '    at altraFunzione (src/un-file-con-un-nome-lunghissimo.js:123:45)',
        'Error: il resto non si tocca',
      ].join('\n')
    ).split('\n');

    expect(righe[0]).toBe('Game.volley ./src/game.js:301:13');
    expect(righe[1]).toBe('ric <anonymous>:1:183');
    // Funzione lunga: resta la posizione, che dice dove si è rotto.
    expect(righe[2]).toBe('src/game.js:12:3');
    // Troppo lunga anche la posizione: si taglia.
    expect(righe[3]).toBe('altraFunzione src/un-file-con-un-…');
    expect(righe[4]).toBe('Error: il resto non si tocca');

    for (const riga of righe) expect(riga.length).toBeLessThanOrEqual(34);
  });

  test('il messaggio lungo resta intero e si accorcia lo stack', () => {
    const messaggio = `Error: ${'x'.repeat(100)}`;
    writeLastError(
      [
        'Bridge Rush v44',
        '',
        messaggio,
        ...Array.from({ length: 20 }, (_, i) => `    at frame${i} (game.js:${i}:1)`),
      ].join('\n')
    );

    const lines = readLastError().split('\n');
    expect(lines[2]).toBe(messaggio);
    // Una riga di versione, una vuota, quattro del messaggio, sei di stack e
    // quella del conteggio: 13 righe di pannello.
    expect(lines).toHaveLength(10);
    expect(lines[9]).toBe('  … altre 14 righe');
  });

  test('il testo restituito è quello salvato, cioè quello da mostrare', () => {
    const mostrato = writeLastError(
      `Bridge Rush v44\n\nError: ${'x'.repeat(40)}\n    at f (src/game.js:7:2)`
    );
    expect(mostrato).toBe(readLastError());
    expect(mostrato).toContain(`Error: ${'x'.repeat(40)}`);
    expect(mostrato).toContain('\nf src/game.js:7:2');
  });

  test('le righe di Safari su iPhone diventano corte come su Android', () => {
    const righe = compactStack(
      [
        'global code@./src/game.js:1:1',
        'Game.passo0@./src/game.js:300:13',
        '@./src/game.js:1:1',
        'unaFunzioneConNomeLunghissimo@./src/game.js:12:3',
        'Error: scrivi a me@example.com',
      ].join('\n')
    ).split('\n');

    expect(righe[0]).toBe('global code ./src/game.js:1:1');
    expect(righe[1]).toBe('Game.passo0 ./src/game.js:300:13');
    expect(righe[2]).toBe('./src/game.js:1:1');
    // Funzione lunga: resta la posizione.
    expect(righe[3]).toBe('./src/game.js:12:3');
    // Un indirizzo nel messaggio non è una riga di stack.
    expect(righe[4]).toBe('Error: scrivi a me@example.com');

    for (const riga of righe.slice(0, 4)) expect(riga.length).toBeLessThanOrEqual(34);
  });

  test('su iPhone il testo salvato ha lo stack corto anche con l’indirizzo intero', () => {
    globalThis.location = { origin: 'https://uchiha10.github.io', pathname: '/bridge-rush/' };
    try {
      writeLastError(
        [
          'Bridge Rush v44',
          '',
          'TypeError: rotto',
          'global code@https://uchiha10.github.io/bridge-rush/src/game.js:1:1',
        ].join('\n')
      );
      expect(readLastError()).toContain('\nglobal code ./src/game.js:1:1');
    } finally {
      delete globalThis.location;
    }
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
