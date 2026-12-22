/**
 * main.js — Bootstrap: crea l'interfaccia e il gioco.
 */
import { Game } from './game.js';
import { UI } from './ui.js';

const canvas = document.getElementById('game');

let game;

const ui = new UI({
  onStart: () => game?.start(),
  onResume: () => game?.resume(),
  onRetry: () => game?.restart(),
  onNext: () => game?.nextLevel(),
  onNewRun: () => game?.start(),
  onToggleMute: () => game?.toggleMute(),
  onQuality: (quality) => game?.setQuality(quality),
  onExit: () => game?.exit(),
  onBackToMenu: () => game?.backToMenu(),
  onOptions: () => game?.openOptions(),
  onCloseOptions: () => game?.closeOptions(),
  onLevels: () => game?.openLevels(),
  onLevelsBack: () => game?.closeLevels(),
  onSelectLevel: (level) => game?.startSelectedLevel(level),
});

try {
  game = new Game({ canvas, ui });
  // Hook di sviluppo: in console si può ispezionare/tarare la partita.
  window.__bridgeRush = game;
} catch (error) {
  console.error(error);
  document.getElementById('overlay').innerHTML = `
    <div class="screen active">
      <div class="card">
        <h2>WebGL non disponibile</h2>
        <p class="tagline">Il browser non riesce a creare il contesto 3D.<br>Prova ad aggiornare il browser o ad abilitare l'accelerazione hardware.</p>
      </div>
    </div>`;
}

/*
 * Gioco installato sul telefono: service worker (vedi docs/sw.js). Va prima in
 * rete, quindi le modifiche si vedono subito anche in locale.
 *
 * La prima apertura dopo un deploy è ancora gestita dal vecchio service worker:
 * quando quello nuovo prende il controllo si ricarica una volta sola, e solo nel
 * menu. A metà livello la build nuova arriva alla prossima apertura.
 */
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let updateSeen = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || updateSeen) return;
    updateSeen = true;
    if (game?.state === 'menu') location.reload();
  });

  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
}
