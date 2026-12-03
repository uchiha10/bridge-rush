/**
 * ui.js — Interfaccia DOM: HUD di gioco, boss bar, menu, vittoria, game over.
 * Il 3D non tocca mai il DOM: il Game chiama questi metodi.
 */
export class UI {
  constructor({ onStart, onRetry, onNext }) {
    this.overlay = document.getElementById('overlay');
    this.hud = document.getElementById('hud');

    this.screens = new Map();
    document.querySelectorAll('[data-screen]').forEach((element) => {
      this.screens.set(element.dataset.screen, element);
    });

    this.levelValue = document.getElementById('level-value');
    this.countValue = document.getElementById('count-value');
    this.progressFill = document.getElementById('progress-fill');

    this.bossPanel = document.getElementById('boss-panel');
    this.bossFill = document.getElementById('boss-fill');
    this.bossHp = document.getElementById('boss-hp');

    this.boostChip = document.getElementById('boost-chip');
    this.hint = document.getElementById('hint');

    this.victoryEyebrow = document.getElementById('victory-eyebrow');
    this.victorySoldiers = document.getElementById('victory-soldiers');
    this.victoryLevel = document.getElementById('victory-level');

    this.defeatEyebrow = document.getElementById('defeat-eyebrow');
    this.defeatNote = document.getElementById('defeat-note');

    document.getElementById('btn-start').addEventListener('click', () => onStart?.());
    document.getElementById('btn-retry').addEventListener('click', () => onRetry?.());
    document.getElementById('btn-next').addEventListener('click', () => onNext?.());

    this.lastLevel = null;
    this.lastCount = null;
    this.lastProgress = -1;
    this.hintTimer = null;
  }

  /* ----------------------------- schermate ---------------------------- */

  showScreen(name) {
    for (const [key, element] of this.screens) {
      element.classList.toggle('active', key === name);
    }
    this.overlay.classList.toggle('active', Boolean(name));
    this.hud.classList.toggle('visible', !name);
    if (name) this.hideHint();
  }

  /* -------------------------------- HUD ------------------------------- */

  setLevel(level) {
    if (this.lastLevel === level) return;
    this.lastLevel = level;
    this.levelValue.textContent = String(level);
  }

  setCount(count) {
    if (this.lastCount === count) return;
    this.lastCount = count;
    this.countValue.textContent = String(count);
  }

  setProgress(value) {
    const progress = Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
    if (progress === this.lastProgress) return;
    this.lastProgress = progress;
    this.progressFill.style.width = `${progress * 100}%`;
  }

  showBoss() {
    this.bossPanel.classList.add('visible');
  }

  hideBoss() {
    this.bossPanel.classList.remove('visible');
  }

  setBossHp(hp, maxHp) {
    const ratio = maxHp > 0 ? Math.min(1, Math.max(0, hp / maxHp)) : 0;
    this.bossFill.style.width = `${ratio * 100}%`;
    this.bossHp.textContent = `${Math.ceil(hp)} / ${maxHp}`;
  }

  setBoost(active) {
    this.boostChip.classList.toggle('visible', active);
  }

  showHint() {
    this.hint.classList.add('visible');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.hideHint(), 6000);
  }

  hideHint() {
    this.hint.classList.remove('visible');
    clearTimeout(this.hintTimer);
  }

  /* ---------------------------- fine livello --------------------------- */

  setVictory({ level, soldiers }) {
    this.victoryEyebrow.textContent = `Livello ${level} completato`;
    this.victorySoldiers.textContent = String(soldiers);
    this.victoryLevel.textContent = String(level);
  }

  setDefeat({ level, progress }) {
    this.defeatEyebrow.textContent = `Livello ${level}`;
    this.defeatNote.textContent = `La folla è stata annientata al ${Math.round(
      progress * 100
    )}% del ponte.`;
  }
}
