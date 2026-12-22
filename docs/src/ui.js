/**
 * ui.js — Interfaccia DOM: HUD di gioco, boss bar, menu, vittoria, game over.
 * Il 3D non tocca mai il DOM: il Game chiama questi metodi.
 */
import { CONFIG, VERSION } from './config.js';
import { formatCompact } from './utils.js';

/*
 * Soglie del contatore di fluidità. I numeri vengono dalle misure del pool
 * (`tools/pool-bench.js`): 600 proiettili in volo è il punto in cui il disegno
 * delle mesh comincia a farsi sentire, 900 la fascia in cui i telefoni recenti
 * perdono i 60 fps. Un frame sopra i 55 fps è fluido, sotto i 40 si vede.
 * Sono solo il colore del chip: non cambiano nulla nel gioco.
 */
const PERF_WARN_BULLETS = 600;
const PERF_HOT_BULLETS = 900;
const PERF_WARN_FPS = 55;
const PERF_HOT_FPS = 40;

/** Secondi in cui l'effetto della reliquia toccata resta aperto. */
const RELIC_TIP_MS = 6000;

/** Stella piena e vuota: `★★☆` per due stelle su tre. */
function starText(stars) {
  const max = CONFIG.scoring.maxStars;
  const filled = Math.min(max, Math.max(0, Math.floor(Number(stars) || 0)));
  return '★'.repeat(filled) + '☆'.repeat(max - filled);
}

/** Moltiplicatore leggibile: 1,25 · 2,4 · 1.240. */
function formatMultiplier(value) {
  const rounded = Math.round((Number.isFinite(value) ? value : 1) * 100) / 100;
  return rounded >= 1000 ? formatCompact(rounded) : String(rounded).replace('.', ',');
}

export class UI {
  constructor({
    onStart,
    onResume,
    onRetry,
    onNext,
    onNewRun,
    onToggleMute,
    onQuality,
    onExit,
    onBackToMenu,
    onOptions,
    onCloseOptions,
    onLevels,
    onLevelsBack,
    onSelectLevel,
  }) {
    this.overlay = document.getElementById('overlay');
    this.hud = document.getElementById('hud');

    this.screens = new Map();
    document.querySelectorAll('[data-screen]').forEach((element) => {
      this.screens.set(element.dataset.screen, element);
    });

    this.levelValue = document.getElementById('level-value');
    // Punti della run durante la partita (cambiano solo a boss battuto).
    this.scoreValue = document.getElementById('score-value');
    this.countValue = document.getElementById('count-value');
    this.progressFill = document.getElementById('progress-fill');
    this.relicsElement = document.getElementById('relics');
    this.buildLine = document.getElementById('build-line');
    // Effetto della reliquia toccata: sul telefono sostituisce il tooltip.
    this.relicTip = document.getElementById('relic-tip');
    this.tipTimer = null;
    this.tipRelicId = null;

    this.bossPanel = document.getElementById('boss-panel');
    this.bossFill = document.getElementById('boss-fill');
    this.bossHp = document.getElementById('boss-hp');

    this.boostChip = document.getElementById('boost-chip');
    this.hint = document.getElementById('hint');

    // Contatore di fluidità: fps e proiettili in volo (vedi setPerf), più il
    // caso peggiore della run (minimo di fps, massimo di proiettili).
    this.perfChip = document.getElementById('perf');
    this.perfFps = document.getElementById('perf-fps');
    this.perfBullets = document.getElementById('perf-bullets');
    this.perfExtremes = document.getElementById('perf-extremes');
    this.perfMinFpsElement = document.getElementById('perf-min-fps');
    this.perfMaxBulletsElement = document.getElementById('perf-max-bullets');

    // Record e audio: il record vive nel menu e nel game over, il mute è un
    // pulsante dell'HUD (preferenza salvata da audio.js).
    this.recordLine = document.getElementById('record-line');
    this.defeatRecord = document.getElementById('defeat-record');
    // Riprendi: compare nel menu solo se c'è una run salvata (storage.js).
    this.resumeButton = document.getElementById('btn-resume');
    this.startButton = document.getElementById('btn-start');
    this.muteButton = document.getElementById('btn-mute');
    // Menu Livelli: griglia dei livelli vinti da rigiocare.
    this.levelsButton = document.getElementById('btn-levels');
    this.levelsGrid = document.getElementById('levels-grid');
    this.levelsTotal = document.getElementById('levels-total');
    this.levelsBackButton = document.getElementById('btn-levels-back');
    this.onSelectLevel = onSelectLevel;

    // Versione della build: una riga fissa nel menu, così sul telefono si vede
    // subito quale pubblicazione si sta guardando.
    this.versionLine = document.getElementById('version-line');
    if (this.versionLine) this.versionLine.textContent = VERSION;

    // Menu Opzioni: audio, qualità grafica e uscita dal gioco. I pulsanti
    // parlano solo con il Game (preferenze salvate), la UI mostra lo stato.
    this.audioOptionButton = document.getElementById('btn-audio-option');
    this.qualityButtons = Array.from(document.querySelectorAll('[data-quality]'));
    this.optionsBackButton = document.getElementById('btn-options-back');

    this.victoryEyebrow = document.getElementById('victory-eyebrow');
    // Stelle del livello e punti della run; sotto, le perdite del livello.
    this.victoryStars = document.getElementById('victory-stars');
    this.victoryScore = document.getElementById('victory-score');
    this.victoryLosses = document.getElementById('victory-losses');

    // Traguardo: la run è finita, con i punti di tutta la partita.
    this.finalNote = document.getElementById('final-note');
    this.finalStars = document.getElementById('final-stars');
    this.finalScore = document.getElementById('final-score');
    this.finalBest = document.getElementById('final-best');
    this.newRunButton = document.getElementById('btn-new-run');
    this.newRunButton?.addEventListener('click', () => onNewRun?.());
    this.victorySoldiers = document.getElementById('victory-soldiers');
    this.victoryLevel = document.getElementById('victory-level');
    this.victoryRelics = document.getElementById('victory-relics');

    this.defeatEyebrow = document.getElementById('defeat-eyebrow');
    this.defeatNote = document.getElementById('defeat-note');
    // Riepilogo della run finita: potenza, reliquie e perdite per causa.
    this.summaryDamage = document.getElementById('summary-damage');
    this.summaryRate = document.getElementById('summary-rate');
    this.summaryRelics = document.getElementById('summary-relics');
    this.summaryBarrels = document.getElementById('summary-barrels');
    this.summaryEnemies = document.getElementById('summary-enemies');
    this.summarySlams = document.getElementById('summary-slams');
    // Voce in più per pannelli e patti: si vede solo se hanno tolto soldati.
    this.summaryOtherStat = document.getElementById('summary-other-stat');
    this.summaryOther = document.getElementById('summary-other');
    this.summaryOtherLabel = document.getElementById('summary-other-label');

    this.startButton?.addEventListener('click', () => onStart?.());
    this.resumeButton?.addEventListener('click', () => onResume?.());
    document.getElementById('btn-retry').addEventListener('click', () => onRetry?.());
    document.getElementById('btn-next').addEventListener('click', () => onNext?.());
    this.muteButton?.addEventListener('click', () => onToggleMute?.());

    document.getElementById('btn-options')?.addEventListener('click', () => onOptions?.());
    document.getElementById('btn-hud-options')?.addEventListener('click', () => onOptions?.());
    this.levelsButton?.addEventListener('click', () => onLevels?.());
    this.levelsBackButton?.addEventListener('click', () => onLevelsBack?.());
    this.optionsBackButton?.addEventListener('click', () => onCloseOptions?.());
    document.getElementById('btn-exit')?.addEventListener('click', () => onExit?.());
    document.getElementById('btn-reenter')?.addEventListener('click', () => onBackToMenu?.());
    this.audioOptionButton?.addEventListener('click', () => onToggleMute?.());
    for (const button of this.qualityButtons) {
      button.addEventListener('click', () => onQuality?.(button.dataset.quality));
    }

    this.lastLevel = null;
    this.lastScore = null;
    this.lastCount = null;
    this.lastProgress = -1;
    this.lastBossHp = null;
    this.lastBossMaxHp = null;
    this.lastRelicsKey = '';
    this.buildText = '';
    this.lastPerfFps = null;
    this.lastPerfBullets = null;
    // Estremi della run: null = nessun campione ancora (minimo sconosciuto).
    this.perfMinFps = null;
    this.perfMaxBullets = 0;
    this.hintTimer = null;
  }

  /* ----------------------------- schermate ---------------------------- */

  showScreen(name) {
    for (const [key, element] of this.screens) {
      element.classList.toggle('active', key === name);
    }
    this.overlay.classList.toggle('active', Boolean(name));
    this.hud.classList.toggle('visible', !name);
    if (name) {
      this.hideHint();
      this.hideRelicTip();
    }
  }

  /* -------------------------------- HUD ------------------------------- */

  setLevel(level) {
    if (this.lastLevel === level) return;
    this.lastLevel = level;
    this.levelValue.textContent = String(level);
  }

  /** Punti della run: si scrivono solo quando cambiano. */
  setScore(score) {
    if (this.lastScore === score) return;
    this.lastScore = score;
    this.scoreValue.textContent = formatCompact(score);
  }

  setCount(count) {
    if (this.lastCount === count) return;
    this.lastCount = count;
    this.countValue.textContent = String(count);
  }

  /** Reliquie della run: una pill per tipo, con il conteggio se impilate. */
  setRelics(relics) {
    const key = relics.map((relic) => relic.id).join('|');
    if (key === this.lastRelicsKey) return;
    this.lastRelicsKey = key;

    const counts = new Map();
    for (const relic of relics) {
      counts.set(relic, (counts.get(relic) ?? 0) + 1);
    }

    this.hideRelicTip();
    this.relicsElement.replaceChildren();
    for (const [relic, count] of counts) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `relic-chip ${relic.rarity}`;
      chip.textContent = count > 1 ? `${relic.chip} ×${count}` : relic.chip;
      chip.title = `${relic.name} — ${relic.effect}`;
      // Il tocco è il tooltip del telefono: apre l'effetto sotto le pill.
      chip.setAttribute('aria-label', `${relic.name}: ${relic.effect}`);
      chip.setAttribute('aria-expanded', 'false');
      chip.setAttribute('aria-controls', 'relic-tip');
      chip.addEventListener('click', () => this.toggleRelicTip(relic, count, chip));
      this.relicsElement.append(chip);
    }

    this.buildLine.hidden = relics.length === 0;
  }

  /** Riga della build: danno e cadenza moltiplicati dalle reliquie. */
  setBuild(stats) {
    const text = `Danno ×${formatMultiplier(stats.damageMul)} · Cadenza ×${formatMultiplier(
      stats.fireRateMul
    )}`;
    if (text === this.buildText) return;
    this.buildText = text;
    this.buildLine.textContent = text;
  }

  /**
   * Mostra l'effetto della reliquia toccata. Un secondo tocco sulla stessa pill
   * lo chiude, e dopo qualche secondo si chiude da solo: l'HUD non deve
   * coprire il ponte a lungo.
   */
  toggleRelicTip(relic, count, chip) {
    if (this.tipRelicId === relic.id) {
      this.hideRelicTip();
      return;
    }

    this.clearTipTimer();
    for (const other of this.relicsElement.children) {
      other.setAttribute('aria-expanded', 'false');
    }
    chip.setAttribute('aria-expanded', 'true');

    const copies = count > 1 ? ` · ${count} copie` : '';
    this.tipRelicId = relic.id;
    this.relicTip.textContent = `${relic.name} — ${relic.effect}${copies}`;
    this.relicTip.hidden = false;
    this.tipTimer = setTimeout(() => this.hideRelicTip(), RELIC_TIP_MS);
  }

  hideRelicTip() {
    this.clearTipTimer();
    this.tipRelicId = null;
    if (this.relicTip) this.relicTip.hidden = true;
    for (const chip of this.relicsElement?.children ?? []) {
      chip.setAttribute?.('aria-expanded', 'false');
    }
  }

  clearTipTimer() {
    if (!this.tipTimer) return;
    clearTimeout(this.tipTimer);
    this.tipTimer = null;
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
    // Chiamata una volta per frame dal flush del boss: qui si evita anche la
    // scrittura quando il valore non è cambiato.
    if (hp === this.lastBossHp && maxHp === this.lastBossMaxHp) return;
    this.lastBossHp = hp;
    this.lastBossMaxHp = maxHp;

    const ratio = maxHp > 0 ? Math.min(1, Math.max(0, hp / maxHp)) : 0;
    this.bossFill.style.width = `${ratio * 100}%`;
    this.bossHp.textContent = `${formatCompact(hp)} / ${formatCompact(maxHp)}`;
  }

  setBoost(active) {
    this.boostChip.classList.toggle('visible', active);
  }

  /**
   * Contatore di fluidità: fps misurati e proiettili in volo, campionati ogni
   * mezzo secondo dal Game. Il chip diventa ambra quando si superano le soglie
   * comode e rosso quando il frame rate è davvero a rischio, così si capisce
   * "sono oltre" anche senza leggere i numeri.
   */
  setPerf(fps, bullets) {
    if (!this.perfChip) return;

    // Caso peggiore della run: si aggiorna qui, dove arriva ogni campione, e
    // resta anche quando i campioni successivi tornano buoni. Minimo e massimo
    // possono venire da due momenti diversi: sono i due picchi estremi, non la
    // stessa istantanea.
    const lower = this.perfMinFps === null || fps < this.perfMinFps;
    const higher = bullets > this.perfMaxBullets;
    if (lower) this.perfMinFps = fps;
    if (higher) this.perfMaxBullets = bullets;
    if (lower || higher) this.renderPerfExtremes();

    if (fps === this.lastPerfFps && bullets === this.lastPerfBullets) return;
    this.lastPerfFps = fps;
    this.lastPerfBullets = bullets;

    this.perfFps.textContent = String(fps);
    this.perfBullets.textContent = String(bullets);
    const warn = bullets >= PERF_WARN_BULLETS || fps < PERF_WARN_FPS;
    const hot = bullets >= PERF_HOT_BULLETS || fps < PERF_HOT_FPS;
    this.perfChip.classList.toggle('warn', warn);
    this.perfChip.classList.toggle('hot', hot);
  }

  /** Riga del caso peggiore: minimo di fps e massimo di proiettili della run. */
  renderPerfExtremes() {
    if (!this.perfExtremes) return;

    if (this.perfMinFpsElement) {
      this.perfMinFpsElement.textContent =
        this.perfMinFps === null ? '–' : String(this.perfMinFps);
    }
    if (this.perfMaxBulletsElement) {
      this.perfMaxBulletsElement.textContent = String(this.perfMaxBullets);
    }

    const warn =
      this.perfMaxBullets >= PERF_WARN_BULLETS ||
      (this.perfMinFps !== null && this.perfMinFps < PERF_WARN_FPS);
    const hot =
      this.perfMaxBullets >= PERF_HOT_BULLETS ||
      (this.perfMinFps !== null && this.perfMinFps < PERF_HOT_FPS);
    this.perfExtremes.classList.toggle('warn', warn);
    this.perfExtremes.classList.toggle('hot', hot);
  }

  /**
   * Azzera il contatore e i suoi estremi: lo chiama il Game a inizio run, così
   * il caso peggiore è quello della partita appena cominciata e non quella
   * prima.
   */
  resetPerf() {
    this.perfMinFps = null;
    this.perfMaxBullets = 0;
    this.lastPerfFps = null;
    this.lastPerfBullets = null;
    if (!this.perfChip) return;
    this.perfChip.classList.remove('warn');
    this.perfChip.classList.remove('hot');
    this.renderPerfExtremes();
  }

  /** Mute: icona del pulsante e stato accessibile. */
  setMuted(muted) {
    if (!this.muteButton) return;
    const off = Boolean(muted);
    this.muteButton.textContent = off ? '🔇' : '🔊';
    this.muteButton.classList.toggle('muted', off);
    this.muteButton.setAttribute('aria-pressed', String(off));
    this.muteButton.title = off ? 'Audio spento: tocca per attivarlo' : 'Audio acceso: tocca per spegnerlo';

    // Stessa preferenza, scritta per esteso nel menu Opzioni.
    if (this.audioOptionButton) {
      this.audioOptionButton.textContent = off ? 'Spento 🔇' : 'Acceso 🔊';
      this.audioOptionButton.classList.toggle('off', off);
      this.audioOptionButton.setAttribute('aria-pressed', String(!off));
    }
  }

  /** Qualità grafica: resta acceso il pulsante scelto nel menu Opzioni. */
  setQuality(quality) {
    for (const button of this.qualityButtons) {
      const active = button.dataset.quality === quality;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  /**
   * Apre le Opzioni. Durante la partita il gioco è in pausa (`fromGame`): il
   * pulsante in fondo dice "Riprendi" invece di "Torna al menu", così non si
   * esce dalla run per sbaglio.
   */
  openOptions({ fromGame = false } = {}) {
    if (this.optionsBackButton) {
      this.optionsBackButton.textContent = fromGame ? 'Riprendi la partita' : 'Torna al menu';
    }
    this.showScreen('options');
  }

  /**
   * Pulsante "Riprendi": il livello e la folla con cui si riparte, oppure
   * nascosto quando non c'è niente da riprendere (game over o run mai iniziata).
   */
  setResume(run) {
    if (!this.resumeButton) return;
    this.resumeButton.hidden = !run;

    // Con una run salvata il pulsante grande smette di sembrare "inizia da
    // zero": dice cosa fa davvero, e la ripresa sta accanto.
    if (this.startButton) {
      this.startButton.textContent = run ? 'Nuova partita' : 'Tocca per iniziare';
    }

    if (run) {
      const soldiers = run.crowd === 1 ? 'soldato' : 'soldati';
      const verb = run.won ? 'Vittoria' : 'Riprendi';
      this.resumeButton.textContent = `${verb} · Lv ${run.level} · ${run.crowd} ${soldiers}`;
    }
  }

  /**
   * Menu Livelli: una casella per livello, con le stelle vinte. I livelli
   * bloccati non rispondono al tocco; quelli sbloccati chiamano il Game.
   */
  setLevels(levels = []) {
    if (!this.levelsGrid) return;
    const maxStars = CONFIG.scoring.maxStars;
    this.levelsGrid.replaceChildren();
    let earned = 0;

    for (const entry of levels) {
      const number = Math.max(1, Math.floor(Number(entry?.number) || 0));
      const stars = Math.min(maxStars, Math.max(0, Math.floor(Number(entry?.stars) || 0)));
      const unlocked = Boolean(entry?.unlocked);
      earned += stars;

      const button = document.createElement('button');
      button.type = 'button';
      button.className = `level-tile${unlocked ? '' : ' locked'}`;
      button.disabled = !unlocked;
      button.setAttribute(
        'aria-label',
        unlocked ? `Livello ${number}, ${stars} stelle su ${maxStars}` : `Livello ${number}, bloccato`
      );

      const label = document.createElement('span');
      label.className = 'level-tile-number';
      label.textContent = String(number);
      const row = document.createElement('span');
      row.className = 'level-tile-stars';
      row.textContent = unlocked ? starText(stars) : '🔒';
      button.append(label, row);
      if (unlocked) button.addEventListener('click', () => this.onSelectLevel?.(number));
      this.levelsGrid.append(button);
    }

    if (this.levelsTotal) {
      this.levelsTotal.textContent = `${earned} / ${levels.length * maxStars} stelle`;
    }
  }

  /** Record del livello più alto raggiunto (0 = nessuna run ancora). */
  setRecord(best = {}) {
    const level = Math.max(0, Math.floor(best.level ?? 0));
    const points = Math.max(0, Math.floor(best.score ?? 0));
    const record =
      level > 0
        ? `Record: livello ${level}${points > 0 ? ` · ${formatCompact(points)} punti` : ''}`
        : 'Nessun record ancora: la prima run è la tua';

    if (this.recordLine) this.recordLine.textContent = record;
    if (this.defeatRecord) this.defeatRecord.textContent = level > 0 ? record : '';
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

  setVictory({ level, soldiers, relics, score, losses, stars = 0, bestStars = stars }) {
    this.victoryEyebrow.textContent = `Livello ${level} completato`;
    this.victorySoldiers.textContent = String(soldiers);
    this.victoryLevel.textContent = String(level);
    this.victoryRelics.textContent = String(relics);
    this.victoryScore.textContent = `${formatCompact(score)} punti`;
    this.setStarRow(this.victoryStars, stars, bestStars);

    // Perdite del livello appena vinto: solo le voci che hanno tolto soldati,
    // in una riga corta che su 320 px resta su una riga sola.
    const parts = [];
    if (losses.barile > 0) parts.push(`barili −${formatCompact(losses.barile)}`);
    if (losses.crollo > 0) parts.push(`crolli −${formatCompact(losses.crollo)}`);
    if (losses.boss > 0) parts.push(`slam −${formatCompact(losses.boss)}`);
    this.victoryLosses.textContent = parts.join(' · ');
    this.victoryLosses.hidden = parts.length === 0;
  }

  setDefeat({ level, progress, cause = null, score = 0 }) {
    // Il game over dice DA COSA è morta la folla: senza, l'unica informazione
    // era la percentuale del ponte e non si sapeva cosa correggere.
    const dangers = {
      barile: 'travolta da un barile',
      orda: "sopraffatta da un'orda",
      boss: 'colpita dallo slam del boss',
      pannello: 'azzerata da un pannello',
      crollo: 'inghiottita da una corsia crollata',
    };

    this.defeatEyebrow.textContent = `Livello ${level} · ${formatCompact(score)} punti`;
    this.defeatNote.textContent = `La folla è stata ${dangers[cause] ?? 'annientata'} al ${Math.round(
      progress * 100
    )}% del ponte. La run finisce qui: anche le reliquie raccolte sono perse.`;
  }

  /**
   * Traguardo: punti di tutta la run, livello raggiunto e record. Da qui si
   * riparte con "Nuova run".
   */
  setFinal({ score, level, best, stars = 0, bestStars = stars }) {
    this.finalNote.textContent = `Hai superato il boss del livello ${level}. La run finisce qui: i punti sono quelli di tutta la partita.`;
    this.finalScore.textContent = formatCompact(score);
    this.finalBest.textContent = formatCompact(best);
    this.setStarRow(this.finalStars, stars, bestStars);
  }

  /** Riga di stelle (vittoria, traguardo), con il massimo se il tentativo era meglio. */
  setStarRow(element, stars = 0, bestStars = stars) {
    if (!element) return;
    const max = CONFIG.scoring.maxStars;
    const shown = Math.min(max, Math.max(0, Math.floor(Number(stars) || 0)));
    element.textContent = starText(shown);
    element.setAttribute('aria-label', `${shown} stelle su ${max}`);
    element.title = bestStars > shown ? `Migliore: ${starText(bestStars)}` : '';
  }

  /**
   * Riepilogo della run finita: che potenza si aveva (danno per colpo e salve al
   * secondo), quante reliquie e quanti soldati sono morti per barili, orde o
   * slam. Serve a capire perché la run si è chiusa.
   */
  setRunSummary({ damage, rate, relics, losses }) {
    this.summaryDamage.textContent = formatCompact(damage);
    this.summaryRate.textContent = formatMultiplier(rate);
    this.summaryRelics.textContent = String(relics);
    this.summaryBarrels.textContent = formatCompact(losses.barile);
    this.summaryEnemies.textContent = formatCompact(losses.orda);
    this.summarySlams.textContent = formatCompact(losses.boss);

    // Pannelli e patti: una quarta voce, e solo se ha tolto soldati. Se la run
    // muore così, le tre voci normali restano a zero e senza questa non si
    // capirebbe dove sono finiti i soldati.
    const panels = losses.pannello;
    const pact = losses.patto;
    const collapses = losses.crollo ?? 0;
    const other = panels + pact + collapses;
    this.summaryOtherStat.hidden = other === 0;
    this.summaryOther.textContent = formatCompact(other);
    const labels = [];
    if (panels > 0) labels.push('Pannelli');
    if (pact > 0) labels.push('Patto');
    if (collapses > 0) labels.push('Crolli');
    this.summaryOtherLabel.textContent = labels.join('/');
  }
}
