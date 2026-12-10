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
});

describe('playtest-bot: barili travolti', () => {
  const crash = run(['--crash']);
  const full = run(['--crash'], 14);

  test('con --crash tocca quasi tutti i barili di 5, 10 e 14', () => {
    expect(crash.code).toBe(0);

    // Se cambiano raggio dei proiettili, distanza di spostamento o velocità, i
    // barili tornano a morire sotto il fuoco e il giro non lo direbbe: qui
    // ogni livello deve toccarne tutti, meno al più uno.
    for (const level of [5, 10, 14]) {
      const line = full.out
        .split('\n')
        .find((row) => new RegExp(`^\\s*${level}\\s`).test(row) && /(vinto|perso|tempo)\s*$/.test(row));
      expect(line).toBeDefined();

      const [, hit, total] = line.match(/(\d+)\/(\d+)\s/);
      expect(Number(total)).toBeGreaterThan(0);
      expect(Number(hit)).toBeGreaterThanOrEqual(Number(total) - 1);
    }
  });

  test('ogni contatto perde fra 1 soldato e la folla che lo ha preso', () => {
    for (const [, crowd, lost] of [...crash.out.matchAll(CONTACT)]) {
      expect(Number(lost)).toBeGreaterThanOrEqual(1);
      expect(Number(lost)).toBeLessThanOrEqual(Number(crowd));
    }
    // Il totale del riepilogo deve coincidere con i contatti stampati.
    const total = [...crash.out.matchAll(CONTACT)].reduce(
      (sum, [, , lost]) => sum + Number(lost),
      0
    );
    expect(crash.out).toContain(`Barili travolti: ${total} soldati persi`);
  });
});
