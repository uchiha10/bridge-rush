/**
 * playtest-bot.test.js — Il bot gioca il ciclo di gioco vero.
 *
 * `tools/playtest-bot.js` non ricopia `updatePlaying`: istanzia `Game` in
 * modalità headless. Questo test lo esegue come processo separato e controlla
 * che il giro produca numeri sani. Se il percorso headless si rompe (nessun
 * livello finito, danno non contato, NaN), il test cade.
 */
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { CONFIG } from '../docs/src/config.js';
import { PATTERNS } from '../docs/src/patterns.js';

const root = join(import.meta.dir, '..');
const tool = join(root, 'tools', 'playtest-bot.js');
const levels = 3;

function run(extra = [], count = levels) {
  const result = spawnSync(process.execPath, [tool, `--levels=${count}`, ...extra], {
    cwd: root,
    encoding: 'utf8',
  });

  return { code: result.status, out: result.stdout ?? '', err: result.stderr ?? '' };
}

// Livello e esito: il resto delle colonne è allineato con spazi variabili.
const ROW = /^\s*(\d+)\s+.*\s+(vinto|perso|tempo)\s*$/gm;
const rows = (text) => [...text.matchAll(ROW)];

// Contatti stampati come "216→24" (folla prima del colpo → soldati persi).
const CONTACT = /(\d+)→(\d+)/g;

const { code, out, err } = run();

describe('playtest-bot: giro headless', () => {
  test('esce senza errori e senza numeri rotti', () => {
    expect(err).toBe('');
    expect(code).toBe(0);
    expect(out).not.toMatch(/NaN|Infinity|undefined/);
  });

  test('gioca tutti i livelli richiesti e li vince', () => {
    const played = rows(out);
    expect(played.map((match) => Number(match[1]))).toEqual([1, 2, 3]);
    expect(played.every((match) => match[2] === 'vinto')).toBe(true);
  });

  test('stampa la curva del config e le perdite da barile', () => {
    expect(out).toContain(`trampleFalloff ${CONFIG.barrels.trampleFalloff}`);
    expect(out).toContain(`pavimento ${CONFIG.barrels.trampleFractionMin}`);
    expect(out).toMatch(/Barili travolti: \d+ soldati persi/);
  });

  test('è deterministico: due esecuzioni identiche', () => {
    expect(run().out).toBe(out);
  });

  test('stampa gli schemi curati usati dal livello 2 in poi', () => {
    const summary = out.match(/^Schemi usati: (.+)$/m);
    expect(summary).not.toBeNull();
    const ids = new Set(PATTERNS.map((pattern) => pattern.id));
    const used = summary[1].split(' · ').map((entry) => entry.split(' ')[0]);
    expect(used.length).toBeGreaterThan(0);
    for (const id of used) expect(ids.has(id)).toBe(true);
  });

  test('conta gli Esplosivi e gli scoppi senza numeri rotti', () => {
    const summary = out.match(/esplosivi: (\d+)\/(\d+)/);
    expect(summary).not.toBeNull();
    const exploded = Number(summary[1]);
    const total = Number(summary[2]);
    expect(total).toBeGreaterThan(0);
    expect(exploded).toBeGreaterThanOrEqual(0);
    expect(exploded).toBeLessThanOrEqual(total);
  });
});

describe('playtest-bot: barili travolti', () => {
  // I tracciati sono casuali: un solo seed non basta. I seed sono fissi
  // (ripetibili) e coprono run intere da 14 livelli e una run che finisce
  // presto; le perdite restano contate in tutti i casi.
  const seeds = [3, 5, 9, 11, 17];
  const runs = seeds.map((seed) => ({ seed, ...run(['--crash', `--seed=${seed}`], 14) }));
  const BARRELS = /^\s*(\d+)\s+.*?\s+(\d+)\/(\d+)\s+.*\s+(vinto|perso|tempo)\s*$/;

  test('ogni seed esce senza errori e senza numeri rotti', () => {
    for (const { seed, code, out, err } of runs) {
      expect(err, `seed ${seed}`).toBe('');
      expect(code, `seed ${seed}`).toBe(0);
      expect(out).not.toMatch(/NaN|Infinity|undefined/);
      expect(out).toContain(`seed ${seed}`);
    }
  });

  test('ogni seed gioca almeno un livello e conta tutti i barili', () => {
    for (const { seed, out } of runs) {
      expect(rows(out).length, `seed ${seed}`).toBeGreaterThan(0);

      const summary = out.match(/barili: (\d+)\/(\d+)/);
      expect(summary, `seed ${seed}`).not.toBeNull();
      const hit = Number(summary[1]);
      const total = Number(summary[2]);
      expect(total, `seed ${seed}`).toBeGreaterThan(0);
      expect(hit, `seed ${seed}`).toBeLessThanOrEqual(total);

      // Le righe della tabella devono quadrare col riepilogo: nessun barile
      // mancato viene tolto dal conteggio.
      let rowHit = 0;
      let rowTotal = 0;
      for (const line of out.split('\n')) {
        const match = line.match(BARRELS);
        if (!match) continue;
        rowHit += Number(match[2]);
        rowTotal += Number(match[3]);
      }
      expect(rowHit, `seed ${seed}`).toBe(hit);
      expect(rowTotal, `seed ${seed}`).toBe(total);
    }
  });

  test('ogni contatto perde fra 0 (scudo) e la folla che lo ha preso', () => {
    for (const { seed, out } of runs) {
      const contacts = [...out.matchAll(CONTACT)];
      expect(contacts.length, `seed ${seed}`).toBeGreaterThan(0);
      for (const [, crowd, lost] of contacts) {
        expect(Number(lost)).toBeGreaterThanOrEqual(0);
        expect(Number(lost)).toBeLessThanOrEqual(Number(crowd));
      }
      // Il totale del riepilogo deve coincidere con i contatti stampati.
      const total = contacts.reduce((sum, [, , lost]) => sum + Number(lost), 0);
      expect(out).toContain(`Barili travolti: ${total} soldati persi`);
    }
  });

  test('su più seed travolge quasi tutti i barili', () => {
    let hit = 0;
    let total = 0;
    for (const { out } of runs) {
      const [, h, t] = out.match(/barili: (\d+)\/(\d+)/);
      hit += Number(h);
      total += Number(t);
    }
    // Soglia aggregata: con i tracciati casuali qualche barile può morire
    // sotto il fuoco della folla, ma deve restare un'eccezione. Il totale
    // include anche i barili mancati.
    expect(total).toBeGreaterThan(100);
    expect(hit / total).toBeGreaterThanOrEqual(0.85);
  });
});
