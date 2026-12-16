/**
 * run-summary.test.js — Il riepilogo che si legge a fine run.
 *
 * Il game over deve dire perché la run si è chiusa: con che potenza si è
 * arrivati e quanti soldati sono morti per barili, orde e slam. Qui si gioca
 * headless: nessun 3D, una UI finta che registra quello che il Game le passa.
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import '../tools/dom-stub.js';
import { Game } from '../docs/src/game.js';
import { RELICS } from '../docs/src/relics.js';
import { volleyInterval } from '../docs/src/balance.js';

const memory = new Map();
globalThis.window.localStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
};

/** UI finta: ogni chiamata finisce in `calls`, con il suo argomento. */
const calls = {};
const ui = new Proxy(
  {},
  {
    get: (_, name) => (payload) => {
      calls[name] = payload;
    },
  }
);

const canvas = document.createElement('canvas');
const DT = 1 / 60;

const newGame = () => new Game({ canvas, ui, headless: true });

/** Partita appena cominciata, con `count` soldati. */
const started = (count) => {
  const game = newGame();
  game.start();
  game.crowd.setCount(count);
  return game;
};

beforeEach(() => {
  memory.clear();
  for (const name of Object.keys(calls)) delete calls[name];
});

describe('riepilogo della run finita', () => {
  test('le perdite si dividono per barili, orde e slam', () => {
    const game = started(300);

    game.damageCrowd(12, null, null, 'barile');
    game.damageCrowd(6, null, null, 'orda');
    game.damageCrowd(40, null, null, 'boss');
    // Una causa senza voce nel riepilogo non crea una riga in più.
    game.damageCrowd(3, null, null, 'sconosciuta');

    expect(game.losses).toEqual({ barile: 12, orda: 6, boss: 40, pannello: 0, patto: 0, crollo: 0 });
    expect(game.crowd.count).toBe(300 - 61);
  });

  test('il danno assorbito dallo scudo non conta come perso', () => {
    const game = started(100);
    game.acquireRelic(RELICS.find((relic) => relic.id === 'aegis'));

    game.damageCrowd(9, null, null, 'barile');

    expect(game.crowd.count).toBe(100);
    expect(game.losses.barile).toBe(0);
  });

  test('il game over consegna potenza, cadenza, reliquie e perdite', () => {
    const game = started(20);
    game.update(DT);
    const damage = game.shotDamage;
    expect(damage).toBeGreaterThan(0);

    // Il colpo che azzera la folla: si contano i soldati veri, non il danno.
    game.damageCrowd(25, null, null, 'barile');

    expect(game.state).toBe('defeat');
    expect(calls.setRunSummary).toEqual({
      damage,
      rate: 1 / volleyInterval(1),
      relics: 0,
      losses: { barile: 20, orda: 0, boss: 0, pannello: 0, patto: 0, crollo: 0 },
    });
  });

  test('pannelli e patti hanno una voce, e un pannello può chiudere la run', () => {
    const game = started(100);

    // Il patto costa un quarto della folla: non la azzera, ma va contato.
    game.acquireRelic(RELICS[0], null, 0.25);
    expect(game.losses.patto).toBe(25);
    expect(game.crowd.count).toBe(75);

    game.applyOperation({ kind: 'sub', value: 500 });

    expect(game.state).toBe('defeat');
    expect(game.losses.pannello).toBe(75);
    expect(calls.setRunSummary.losses).toMatchObject({ pannello: 75, patto: 25 });
  });

  test('il danno del riepilogo non include il fuoco rapido', () => {
    const game = started(60);
    // Cadenza oltre il tetto: lì il rateo in più diventa danno, quindi il
    // fuoco rapido cambierebbe il danno per colpo.
    game.run.fireRateMul = 20;
    game.update(DT);
    const damage = game.shotDamage;

    game.boostTimer = 10;
    game.update(DT);

    // Il gioco ne tiene conto, il riepilogo no: vale la build, non il bonus.
    expect(game.bullets.damage).toBeGreaterThan(damage);
    expect(game.shotDamage).toBe(damage);

    game.crowd.setCount(10);
    game.damageCrowd(10, null, null, 'barile');

    expect(calls.setRunSummary.damage).toBe(damage);
  });

  test('la cadenza del riepilogo non include il fuoco rapido', () => {
    const game = started(60);
    // Sotto il tetto il fuoco rapido raddoppia le salve: il riepilogo no.
    game.run.fireRateMul = 3;
    game.boostTimer = 10;
    game.update(DT);

    game.crowd.setCount(10);
    game.damageCrowd(10, null, null, 'barile');

    expect(calls.setRunSummary.rate).toBe(1 / volleyInterval(3));
    expect(calls.setRunSummary.rate).not.toBe(1 / volleyInterval(3, 2));
  });

  test('le perdite di prima della ricarica restano nel riepilogo', () => {
    const game = started(300);
    game.damageCrowd(12, null, null, 'barile');
    game.damageCrowd(5, null, null, 'orda');
    game.saveRun();

    // Scheda chiusa e riaperta: un Game nuovo riprende dal checkpoint.
    const resumed = newGame();
    expect(resumed.resume()).toBe(true);

    // Anche le perdite del livello tornano: la vittoria le mostra.
    expect(resumed.levelLosses.barile).toBe(12);

    resumed.crowd.setCount(5);
    resumed.damageCrowd(5, null, null, 'barile');

    expect(resumed.state).toBe('defeat');
    expect(calls.setRunSummary.losses).toMatchObject({ barile: 17, orda: 5 });
  });

  test('la vittoria riceve le perdite del solo livello', () => {
    const game = started(300);
    game.damageCrowd(40, null, null, 'barile');
    game.damageCrowd(30, null, null, 'orda');
    game.damageCrowd(20, null, null, 'boss');

    game.showVictory();
    expect(calls.setVictory).toMatchObject({ losses: { barile: 40, boss: 20 } });

    // Livello dopo: la riga riparte da zero, le perdite della run restano.
    game.startLevel(2, 100);
    game.showVictory();
    expect(calls.setVictory.losses).toMatchObject({ barile: 0, boss: 0 });
    expect(game.losses.barile).toBe(40);
  });

  test('una nuova run parte con il riepilogo azzerato', () => {
    const game = started(30);
    game.damageCrowd(10, null, null, 'orda');
    game.start();

    expect(game.losses).toEqual({ barile: 0, orda: 0, boss: 0, pannello: 0, patto: 0, crollo: 0 });
    expect(game.shotDamage).toBe(0);
  });
});
