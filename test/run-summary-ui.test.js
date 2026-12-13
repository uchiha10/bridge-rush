/**
 * run-summary-ui.test.js — La quarta voce del riepilogo di fine run.
 *
 * Pannelli e patti hanno una voce in più solo quando hanno tolto soldati: se la
 * run muore così le tre voci normali restano a zero, e senza questa non si
 * capirebbe dove sono finiti i soldati.
 *
 * C'è anche la riga corta della vittoria, con le perdite del livello appena
 * vinto: barili e slam in una riga sola.
 *
 * La pagina è quella vera (`page-dom.js` legge `docs/index.html`), la UI è
 * quella vera: qui si prova solo il pezzo che decide numeri, etichetta e
 * visibilità.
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

/** Vittoria con le perdite del livello che interessano, il resto a zero. */
const victory = (losses) => ({
  level: 2,
  soldiers: 30,
  relics: 1,
  score: 1200,
  losses: { barile: 0, boss: 0, ...losses },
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

describe('riga delle perdite nella vittoria', () => {
  test('nella pagina nasce nascosta', () => {
    expect(pageIds.has('victory-losses')).toBe(true);
    expect(pageIds.get('victory-losses').hidden).toBe(true);
  });

  test('mostra barili e slam del livello in una riga', () => {
    const ui = newUI();
    ui.setVictory(victory({ barile: 1200, boss: 40 }));

    expect(ui.victoryScore.textContent).toBe('1,2 k punti');
    expect(ui.victoryLosses.hidden).toBe(false);
    expect(ui.victoryLosses.textContent).toBe('barili −1,2 k · slam −40');
  });

  test('una voce a zero non compare', () => {
    const ui = newUI();

    ui.setVictory(victory({ boss: 62 }));
    expect(ui.victoryLosses.textContent).toBe('slam −62');

    ui.setVictory(victory({ barile: 143 }));
    expect(ui.victoryLosses.textContent).toBe('barili −143');
  });

  test('senza perdite resta nascosta', () => {
    const ui = newUI();
    ui.setVictory(victory({}));

    expect(ui.victoryLosses.hidden).toBe(true);
  });

  test('una vittoria dopo senza perdite la nasconde di nuovo', () => {
    const ui = newUI();
    ui.setVictory(victory({ barile: 12, boss: 40 }));
    expect(ui.victoryLosses.hidden).toBe(false);

    ui.setVictory(victory({}));
    expect(ui.victoryLosses.hidden).toBe(true);
  });
});
