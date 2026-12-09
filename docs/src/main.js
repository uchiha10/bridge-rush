/**
 * main.js — Bootstrap: crea l'interfaccia e il gioco.
 */
import { Game } from './game.js';
import { UI } from './ui.js';

const canvas = document.getElementById('game');

let game;

const ui = new UI({
  onStart: () => game?.start(),
  onRetry: () => game?.restart(),
  onNext: () => game?.nextLevel(),
  onToggleMute: () => game?.toggleMute(),
  onQuality: (quality) => game?.setQuality(quality),
  onExit: () => game?.exit(),
  onBackToMenu: () => game?.backToMenu(),
  onOptions: () => game?.openOptions(),
  onCloseOptions: () => game?.closeOptions(),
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
