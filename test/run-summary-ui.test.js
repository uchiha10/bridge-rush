/**
 * run-summary-ui.test.js — La quarta voce del riepilogo di fine run.
 *
 * Pannelli e patti hanno una voce in più solo quando hanno tolto soldati: se la
 * run muore così le tre voci normali restano a zero, e senza questa non si
 * capirebbe dove sono finiti i soldati.
 *
 * La pagina è quella vera (`page-dom.js` legge `docs/index.html`), la UI è
 * quella vera: qui si prova solo il pezzo che decide numero, etichetta e
 * visibilità della quarta voce.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { newUI, pageIds, restoreDocument } from './page-dom.js';

afterAll(restoreDocument);

/** Riepilogo con le voci che interessano, il resto a zero. */
const summary = (losses) => ({
  damage: 12,
  rate: 2,
  relics: 1,
  losses: { barile: 0, orda: 0, boss: 0, pannello: 0, patto: 0, ...losses },
});

describe('quarta voce del riepilogo', () => {
  test('nella pagina nasce nascosta', () => {
    expect(pageIds.has('summary-other-stat')).toBe(true);
    expect(pageIds.get('summary-other-stat').hidden).toBe(true);
  });

  test('senza perdite da pannelli o patti resta nascosta', () => {
    const ui = newUI();
    ui.setRunSummary(summary({ barile: 40, orda: 12, boss: 90 }));

    expect(ui.summaryOtherStat.hidden).toBe(true);
    expect(ui.summaryBarrels.textContent).toBe('40');
    expect(ui.summaryEnemies.textContent).toBe('12');
    expect(ui.summarySlams.textContent).toBe('90');
  });

  test('con un pannello mostra i soldati e l’etichetta “Pannelli”', () => {
    const ui = newUI();
    ui.setRunSummary(summary({ pannello: 75 }));

    expect(ui.summaryOtherStat.hidden).toBe(false);
    expect(ui.summaryOther.textContent).toBe('75');
    expect(ui.summaryOtherLabel.textContent).toBe('Pannelli');
  });

  test('con un patto mostra i soldati e l’etichetta “Patto”', () => {
    const ui = newUI();
    ui.setRunSummary(summary({ patto: 25 }));

    expect(ui.summaryOtherStat.hidden).toBe(false);
    expect(ui.summaryOther.textContent).toBe('25');
    expect(ui.summaryOtherLabel.textContent).toBe('Patto');
  });

  test('con tutti e due somma i soldati e dice “Pannelli/Patto”', () => {
    const ui = newUI();
    ui.setRunSummary(summary({ pannello: 60, patto: 20 }));

    expect(ui.summaryOtherStat.hidden).toBe(false);
    expect(ui.summaryOther.textContent).toBe('80');
    expect(ui.summaryOtherLabel.textContent).toBe('Pannelli/Patto');
  });

  test('una run dopo senza perdite la nasconde di nuovo', () => {
    const ui = newUI();
    ui.setRunSummary(summary({ pannello: 30 }));
    expect(ui.summaryOtherStat.hidden).toBe(false);

    ui.setRunSummary(summary({ barile: 5 }));
    expect(ui.summaryOtherStat.hidden).toBe(true);
  });
});
