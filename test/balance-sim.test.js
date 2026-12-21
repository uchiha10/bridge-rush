/**
 * balance-sim.test.js — Rete sulla simulazione, non solo sulla matematica.
 *
 * Esegue `tools/balance-sim.js` come processo separato (come lo lancia il
 * giocatore) e controlla che l'output sia coerente: niente NaN/Infinity,
 * durate positive, scontri persi solo dove la folla può davvero azzerarsi,
 * margini positivi, medie degli esponenti crescenti a parità di sconfitte e
 * curva del costo di un contatto con i barili. Se la simulazione si rompe in
 * silenzio, il test cade. Un blocco ripete la simulazione su più seed: il solo
 * seed 1337 non deve nascondere sconfitte dell'attento.
 */
import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { CONFIG } from '../docs/src/config.js';
import { trampleFraction } from '../docs/src/balance.js';

const root = join(import.meta.dir, '..');
const tool = join(root, 'tools', 'balance-sim.js');
const levels = 14;

function runSim(extra = []) {
  const result = spawnSync(process.execPath, [tool, `--levels=${levels}`, ...extra], {
    cwd: root,
    encoding: 'utf8',
  });

  return {
    code: result.status,
    out: result.stdout ?? '',
    err: result.stderr ?? '',
  };
}

const { code, out, err } = runSim();

// Una riga per livello: inizio, folla teorica/attenta/distratta (con '*' se al
// tetto maxCount) e HP del boss in forma compatta ("4,12 k", "1,1 M").
const CROWD_ROW = /^\s*(\d+)\s+(\d+)\s+(\d+)\*?\s+(\d+)\*?\s+(\d+)\*?\s+([\d.,]+(?:\s?[kM])?)\s*$/gm;

// Lv, durata teorica, durata attenta, Δ attenta, distratto (durata o "perso
// N%") e relativo delta (o il trattino quando non è confrontabile).
const DURATION_ROW =
  /^\s*(\d+)\s+(\d+\.\d+)\s+(\d+\.\d+)\s+([+-]\d+\.\d+%)\s+(?:perso (\d{1,3})%|(\d+\.\d+))\s+([+-]\d+\.\d+%|—)\s*$/gm;

// hpExp e le tre medie delle vittorie, con tra parentesi gli scontri persi.
// Lv, folla al boss, frazione di folla persa, perdite a barile intatto e a
// metà HP, barili del livello e caso peggiore.
const CONTACT_ROW =
  /^\s*(\d+)\s+(\d+)\s+(0\.\d{3})\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/gm;

const EXPONENT_ROW =
  /^\s*(0\.80|0\.85|0\.90|1\.00)\s+(\d+\.\d+) \((\d+)\)\s+(\d+\.\d+) \((\d+)\)\s+(\d+\.\d+) \((\d+)\)\s*$/gm;

const rows = (text, regex) => [...text.matchAll(regex)];

/** "4,12 k" / "1,1 M" / "608" → numero. */
const compact = (value) => {
  const [number, unit] = value.replace(/,/g, ' ').trim().split(/\s+/);
  const scale = unit === 'k' ? 1000 : unit === 'M' ? 1000000 : 1;
  return Number(number) * scale;
};

const percent = (value) => Number(value.replace('%', '').replace('+', ''));

const MULTI_SEED = [1, 2, 3, 7, 42, 99, 2024, 1337];
const ATTENTIVE_DEFEAT = /^debug lv(\d+) attento: .* · perso /gm;

describe('balance-sim: esecuzione', () => {
  test('esce senza errori e senza messaggi su stderr', () => {
    expect(err).toBe('');
    expect(code).toBe(0);
  });

  test('nessun NaN, Infinity o undefined', () => {
    expect(out).not.toMatch(/NaN|Infinity|undefined/);
  });

  test('nessun numero negativo secco', () => {
    // I soli segni meno ammessi sono i delta percentuali ("-3.2%"): un
    // "-12" o un "-0.5" sarebbero un errore. Il confronto è per token, così
    // il decimale opzionale non fa backtracking su "-23.6%".
    const tokens = out.match(/-?\d+(?:\.\d+)?%?/g) ?? [];
    const negative = tokens.filter((token) => token.startsWith('-') && !token.endsWith('%'));
    expect(negative).toEqual([]);
  });

  test('è deterministica: due esecuzioni identiche', () => {
    expect(runSim().out).toBe(out);
  });
});

describe('balance-sim: tabelle', () => {
  test('una riga per livello nella tabella della folla, tutte positive', () => {
    const parsed = rows(out, CROWD_ROW);
    expect(parsed).toHaveLength(levels);

    for (const match of parsed) {
      const [, level, start, teo, att, dist, hp] = match;
      expect(Number(level)).toBeGreaterThan(0);
      expect(Number(start)).toBeGreaterThanOrEqual(1);
      expect(Number(teo)).toBeGreaterThan(0);
      expect(Number(att)).toBeGreaterThan(0);
      expect(Number(dist)).toBeGreaterThan(0);
      expect(compact(hp)).toBeGreaterThan(0);
      // Nei pannelli a rischio il teorico sceglie il lato migliore per valore
      // (folla × potenza × velocità), non per sola folla: può quindi prendere
      // una reliquia che toglie soldati, e l'attento/distratto possono finire
      // con più folla. Restano validi i limiti fisici della folla.
      for (const value of [teo, att, dist]) {
        expect(Number(value)).toBeLessThanOrEqual(CONFIG.crowd.maxCount);
      }
    }

    // I livelli sono in ordine, senza buchi.
    expect(parsed.map((match) => Number(match[1]))).toEqual(
      Array.from({ length: levels }, (_, i) => i + 1)
    );
  });

  test('pannelli a rischio: lati attesi coerenti e velocità minima nel limite', () => {
    expect(out).toContain('Pannelli a rischio');
    const parsed = rows(
      out,
      /^\s+(teorico|attento|distratto)\s+coppie\s+(\d+) · lato folla\s+(\d+\.\d) · lato reliquia\s+(\d+\.\d) · velocità minima (\d+\.\d{2})×\s*$/gm
    );
    expect(parsed.map((match) => match[1])).toEqual(['teorico', 'attento', 'distratto']);

    const minSlow = CONFIG.panels.risk.minSpeedMul;
    for (const [, , pairs, crowdSide, relicSide, minSpeed] of parsed) {
      const total = Number(pairs);
      expect(total).toBeGreaterThan(0);
      // Ogni coppia a rischio è o lato folla o lato reliquia: i valori attesi
      // dei due lati devono sommare al numero di coppie (~1 decimale).
      expect(Math.abs(Number(crowdSide) + Number(relicSide) - total)).toBeLessThanOrEqual(0.2);
      expect(Number(minSpeed)).toBeGreaterThanOrEqual(minSlow - 0.001);
      expect(Number(minSpeed)).toBeLessThanOrEqual(1);
    }
    // Nel giro standard il teorico incontra il lato lento: la penalità deve
    // comparire nel moltiplicatore, non restare a 1.
    expect(Number(parsed[0][5])).toBeLessThan(1);
  });

  test('durate positive e delta coerenti con le durate', () => {
    const parsed = rows(out, DURATION_ROW);
    expect(parsed).toHaveLength(levels);

    for (const match of parsed) {
      const [, , base, att, deltaAtt, lost, dist, deltaDist] = match;
      const baseSeconds = Number(base);
      const attSeconds = Number(att);

      expect(baseSeconds).toBeGreaterThan(0);
      // Lo scenario "attento" non deve mai perdere: se lo facesse, la riga
      // conterrebbe "perso" e questa asserzione cadrebbe.
      expect(attSeconds).toBeGreaterThan(0);
      expect(deltaAtt).toMatch(/^[+-]\d+\.\d%$/);
      // Le durate sono stampate a 2 decimali, il delta a 1: tolleranza 0,2.
      expect(Math.abs(percent(deltaAtt) - (attSeconds / baseSeconds - 1) * 100)).toBeLessThanOrEqual(
        0.2
      );

      if (dist !== undefined) {
        const distSeconds = Number(dist);
        expect(distSeconds).toBeGreaterThan(0);
        expect(
          Math.abs(percent(deltaDist) - (distSeconds / baseSeconds - 1) * 100)
        ).toBeLessThanOrEqual(0.2);
      } else {
        // Sconfitta: niente durata, ma il boss doveva avere HP residui.
        const left = Number(lost);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(left).toBeLessThan(100);
        expect(deltaDist).toBe('—');
      }
    }
  });

  test('sconfitte solo dove la folla può azzerarsi', () => {
    expect(out).toMatch(/Scontri persi: attento 0\/14 · distratto \d+\/14/);
  });

  test('barili e orde: margine senza segno e capacità di fuoco positiva', () => {
    // Da quando i barili corazzati si aprono solo da vicino il margine può
    // arrivare a zero (contatto). Quello che non deve succedere è un numero
    // negativo stampato (il test qui sopra lo vieta) o un margine che non
    // corrisponde a un ritardo dichiarato.
    const barrels = out.match(/margine minimo (\d+(?:\.\d+)?) s/);
    const delay = out.match(/ritardo massimo (\d+(?:\.\d+)?) s/);
    const hordes = out.match(/Orde: (\d+(?:\.\d+)?) soldati persi in \d+ livelli \(attento\) · capacità minima (\d+(?:\.\d+)?)× l'orda/);

    expect(barrels).not.toBeNull();
    expect(hordes).not.toBeNull();
    expect(Number(barrels[1])).toBeGreaterThanOrEqual(0);
    if (delay) expect(Number(delay[1])).toBeGreaterThan(0);
    // Il Corridore laterale può ora arrivare alla folla: la capacità può
    // scendere sotto 1, ma mai a zero o negativa.
    expect(Number(hordes[1])).toBeGreaterThanOrEqual(0);
    expect(Number(hordes[2])).toBeGreaterThan(0);
  });

  test('costo di un contatto: frazione in calo, pavimento e perdite coerenti', () => {
    const parsed = rows(out, CONTACT_ROW);
    expect(parsed).toHaveLength(levels);
    expect(parsed.map((match) => Number(match[1]))).toEqual(
      Array.from({ length: levels }, (_, i) => i + 1)
    );

    const { trampleFractionMin: floor } = CONFIG.barrels;
    const rates = parsed.map((match) => Number(match[3]));

    for (const [index, rate] of rates.entries()) {
      // La frazione stampata è quella della regola condivisa col gioco, e non
      // scende mai sotto il pavimento del config.
      expect(rate).toBeCloseTo(trampleFraction(index + 1), 3);
      expect(rate).toBeGreaterThanOrEqual(floor - 0.0005);
      if (index > 0) expect(rate).toBeLessThanOrEqual(rates[index - 1]);
    }
    // Cala davvero lungo la run, non resta ferma sopra il pavimento.
    expect(rates[0]).toBeGreaterThan(rates[rates.length - 1]);

    for (const [, , crowd, fraction, intact, half, count, max] of parsed) {
      const soldiers = Number(crowd);
      const share = Number(fraction);
      const barrels = Number(count);
      // Le perdite seguono la folla: barile intatto e a metà HP, con ±1
      // soldato per l'arrotondamento della frazione a 3 decimali.
      const lost = (left, ratio) => Math.max(1, Math.ceil(left * share * ratio));
      expect(Math.abs(Number(intact) - lost(soldiers, 1))).toBeLessThanOrEqual(1);
      expect(Math.abs(Number(half) - lost(soldiers, 0.5))).toBeLessThanOrEqual(1);
      expect(Number(half)).toBeLessThanOrEqual(Number(intact));

      // Caso peggiore: tutti i barili intatti in fila, con la folla che cala.
      expect(barrels).toBeGreaterThan(0);
      let left = soldiers;
      let worst = 0;
      for (let i = 0; i < barrels && left > 1; i += 1) {
        const take = lost(left, 1);
        worst += take;
        left -= take;
      }
      expect(Number(max)).toBeGreaterThanOrEqual(Number(intact));
      expect(Math.abs(Number(max) - worst)).toBeLessThanOrEqual(barrels);
    }
  });

  test('su più seed l’attento non perde mai', () => {
    const defeats = [];
    for (const seed of MULTI_SEED) {
      const run = runSim([`--seed=${seed}`, '--debug']);
      expect(run.code, `seed ${seed}`).toBe(0);
      expect(run.err, `seed ${seed}`).toBe('');
      expect(run.out, `seed ${seed}`).not.toMatch(/NaN|Infinity|undefined/);
      for (const match of run.out.matchAll(ATTENTIVE_DEFEAT)) {
        defeats.push({ seed, level: Number(match[1]) });
      }
    }

    // Il solo seed 1337 non basta: senza il limite sugli schemi con focus orde
    // qui comparivano il Lv 2 del seed 99 e il Lv 3 del seed 2024. Anche i
    // casi del livello 1 (seed 3 e 99) sono spariti da quando la simulazione
    // applica `bossHpForLevel` come il gioco: l'attento non perde mai.
    expect(defeats).toEqual([]);
  });

  test('le medie degli esponenti crescono con l’esponente', () => {
    const parsed = rows(out, EXPONENT_ROW);
    expect(parsed).toHaveLength(4);
    expect(parsed.map((match) => Number(match[1]))).toEqual([0.8, 0.85, 0.9, 1]);

    // Colonne: teorico (2,3), attento (4,5), distratto (6,7).
    for (const offset of [2, 4, 6]) {
      const means = parsed.map((match) => Number(match[offset]));
      const lost = parsed.map((match) => Number(match[offset + 1]));

      // La media conta solo le vittorie: una sconfitta in più le cambia la base
      // (13 scontri contro 12), quindi le due righe non sono confrontabili.
      for (let i = 1; i < means.length; i += 1) {
        expect(lost[i]).toBeGreaterThanOrEqual(lost[i - 1]);
        if (lost[i] !== lost[i - 1]) continue;
        // I valori sono stampati con 2 decimali: una crescita più piccola
        // può arrotondare uguale. Il salto complessivo resta verificato sotto.
        expect(means[i]).toBeGreaterThanOrEqual(means[i - 1]);
      }

      // Anche dove le sconfitte aumentano, dall'esponente più basso al più alto
      // la durata media delle vittorie deve salire.
      expect(means[means.length - 1]).toBeGreaterThan(means[0]);
    }
  });
});
