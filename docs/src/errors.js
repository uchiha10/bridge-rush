/**
 * errors.js — Scudo d'errore a schermo.
 *
 * Se il gioco si rompe sul telefono si vedeva solo uno schermo nero. Qui
 * l'errore finisce in un pannello leggibile, con il messaggio e la versione
 * della build, e un pulsante che lo copia. Va caricato PRIMA di `main.js`
 * (vedi index.html): così prende anche gli errori dei moduli che non arrivano
 * a girare.
 */
import { VERSION } from './config.js';
import { clearLastError, readLastError, writeLastError } from './storage.js';

// Errori diversi tenuti nel pannello: uno basta, ma se ne arrivano altri in
// catena (una promise rifiutata dopo un errore) è utile vederli tutti.
const MAX_ERRORS = 6;

// Intervallo minimo fra due riscritture del testo. Un ciclo rotto lancia lo
// stesso errore decine di volte al secondo: riscrivere il pannello ogni volta
// è lavoro inutile proprio mentre qualcosa è già rotto.
const REFRESH_MS = 250;

let shield = null;
let textElement = null;
let drawText = null;
// Pulsante del menu che riapre l'errore salvato (vedi in fondo).
const lastErrorButton = globalThis.document?.getElementById('btn-last-error');
// Errori raccolti, come `{ text, count }` nell'ordine in cui sono arrivati: un
// ciclo rotto ripete lo stesso errore decine di volte al secondo, quindi si
// conta invece di riscriverlo.
const entries = [];

/** Aggiunge un errore alla lista, contando le ripetizioni. */
export function addError(list, text) {
  const found = list.find((entry) => entry.text === text);
  if (found) found.count += 1;
  else {
    list.push({ text, count: 1 });
    if (list.length > MAX_ERRORS) list.shift();
  }
}

/** Riga da mostrare: il testo, con quante volte è tornato se più di una. */
export function entryText(entry) {
  return entry.count > 1 ? `${entry.text}\n  ×${entry.count} volte` : entry.text;
}

/**
 * Riscritture limitate a una ogni `interval`: `schedule(testo)` disegna subito
 * se è passato abbastanza tempo, altrimenti rimanda l'ultimo testo allo
 * scadere, così il conteggio finale non si perde. Orologio e timer si possono
 * passare da fuori, così si prova senza aspettare davvero.
 */
export function createThrottle(
  draw,
  { interval = REFRESH_MS, now = () => performance.now(), startTimer = setTimeout } = {}
) {
  // `-Infinity` = mai disegnato: il primo errore si vede subito.
  let last = -Infinity;
  let timer = null;
  let pending = '';

  const flush = () => {
    timer = null;
    last = now();
    draw(pending);
  };

  return (text) => {
    pending = text;
    if (timer !== null) return;

    const wait = interval - (now() - last);
    if (wait <= 0) flush();
    else timer = startTimer(flush, wait);
  };
}

/** Messaggio leggibile da un errore o da un motivo di promise rifiutata. */
function describe(error) {
  if (!error) return 'Errore sconosciuto';
  if (typeof error === 'string') return error;

  const head = `${error.name || 'Error'}${error.message ? `: ${error.message}` : ''}`;
  // Lo stack dice dove si è rotto. Di solito comincia già con la riga head
  // ("Error: messaggio"): in quel caso si scrive una volta sola.
  const stack = typeof error.stack === 'string' ? error.stack.trim() : '';
  if (!stack) return head;
  return stack.startsWith(head) ? stack : `${head}\n${stack}`;
}

/**
 * Testo di un evento `error`, o null se non deve aprire il pannello.
 *
 * L'ascolto in cattura prende anche i fallimenti delle risorse. Un'icona o
 * un'immagine che non arrivano non devono coprire la partita; uno script sì,
 * perché senza di lui il gioco non parte. Un evento senza messaggio e senza
 * script non è un errore vero: si lascia stare.
 */
export function errorText(event) {
  if (event?.error) return describe(event.error);

  // Un messaggio vero è sempre testo: se non lo è, l'evento non racconta un
  // errore di codice e lo si tratta come un caricamento fallito, qui sotto.
  const message = event?.message;
  if (typeof message === 'string' && message) {
    const where = event.filename
      ? `\n${event.filename}:${event.lineno ?? 0}:${event.colno ?? 0}`
      : '';
    return `${message}${where}`;
  }

  // Caricamento di una risorsa fallito: conta solo se è uno script.
  const target = event?.target;
  if (String(target?.tagName).toUpperCase() !== 'SCRIPT') return null;
  return target.src ? `Risorsa non caricata: ${target.src}` : 'Risorsa non caricata';
}

/**
 * Testo da copiare: quello che si vede nel pannello, più pagina e data. Si
 * legge dal pannello e non dalla lista, così vale anche per l'errore salvato
 * che si riapre dal menu, dove la lista è vuota.
 */
function fullText() {
  return [
    `Pagina: ${location.href}`,
    `Data: ${new Date().toISOString()}`,
    '',
    textElement.textContent,
  ].join('\n');
}

/** Copia negli appunti; `false` se il browser non lo permette. */
async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Senza HTTPS o senza permesso si prova il modo vecchio, qui sotto.
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'error-copy-helper';
    document.body.append(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

/** Mostra o nasconde il pulsante del menu che riapre l'errore salvato. */
function setLastErrorVisible(visible) {
  if (lastErrorButton) lastErrorButton.hidden = !visible;
}

/** Butta il testo salvato: il menu smette di proporre "Ultimo errore". */
function forgetSaved() {
  clearLastError();
  setLastErrorVisible(false);
}

/**
 * Copia il testo del pannello e, se la copia riesce, butta il salvataggio: una
 * volta negli appunti non serve più riproporlo nel menu. Se la copia fallisce
 * il salvataggio resta, altrimenti si perderebbe l'unica copia.
 * `copy` e `forget` si possono sostituire: servono al test.
 */
export async function copyError(text, copy = copyText, forget = forgetSaved) {
  const copied = await copy(text);
  if (copied) forget();
  return copied;
}

/** Pulsante del pannello: classe, testo e cosa fa al tocco. */
function button(className, label, onClick) {
  const element = document.createElement('button');
  element.className = className;
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', onClick);
  return element;
}

/** Cambia l'etichetta per un attimo, poi torna com'era. */
function flashLabel(element, text) {
  const original = element.textContent;
  element.textContent = text;
  setTimeout(() => {
    element.textContent = original;
  }, 2200);
}

/** Crea il pannello: solo il primo errore paga questo costo. */
function build() {
  const shieldElement = document.createElement('div');
  shieldElement.className = 'error-shield';
  shieldElement.setAttribute('role', 'alert');

  const card = document.createElement('div');
  card.className = 'card error-card';

  const eyebrow = document.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = `Errore · ${VERSION}`;

  const title = document.createElement('h2');
  title.textContent = 'Qualcosa si è rotto';

  const note = document.createElement('p');
  note.className = 'tagline';
  note.textContent =
    'Copia il testo qui sotto e mandalo a chi sviluppa: c’è anche la versione della build.';

  const text = document.createElement('pre');
  text.className = 'error-text';

  const copyButton = button('btn primary', 'Copia l’errore', async () => {
    const copied = await copyError(fullText());
    flashLabel(copyButton, copied ? 'Copiato ✓' : 'Copia non riuscita: seleziona il testo');
  });

  // Continua: un errore isolato non deve far perdere la run. Il pannello si
  // nasconde (`hidden`, non un display) e un errore nuovo lo riapre.
  const continueButton = button('btn ghost', 'Continua', () => {
    shieldElement.hidden = true;
  });

  const reloadButton = button('btn ghost', 'Ricarica il gioco', () => location.reload());

  // Per chi preferisce cancellare a mano: la copia lo fa già da sola.
  const forgetButton = button('btn ghost', 'Cancella l’errore salvato', () => {
    forgetSaved();
    flashLabel(forgetButton, 'Cancellato ✓');
  });

  card.append(eyebrow, title, note, text, copyButton, continueButton, reloadButton, forgetButton);
  shieldElement.append(card);
  // Il pannello entra nella pagina in `openPanel`, che sceglie dove.
  return { shield: shieldElement, text };
}

/**
 * Dove sta il pannello: dentro `#app` di solito, perché su schermi larghi il gioco
 * è un telefono in verticale. Se la cornice è più stretta di 320 px (telefono in
 * orizzontale, 202 px) il pannello va sul body: prende tutto lo schermo e il testo
 * non va a capo. Si richiama alla rotazione, che cambia la larghezza della cornice.
 */
function placePanel() {
  if (!shield) return;
  const app = document.getElementById('app');
  const host = app && app.clientWidth >= 320 ? app : document.body;
  if (shield.parentElement !== host) host.append(shield);
}

/** Crea il pannello la prima volta che serve e lo riapre. */
function openPanel() {
  if (!shield) {
    const parts = build();
    shield = parts.shield;
    textElement = parts.text;
    // Il testo che si vede è anche quello salvato, già accorciato: dopo una
    // ricarica il menu lo riapre uguale, quando la console del telefono non c'è.
    drawText = createThrottle((text) => {
      textElement.textContent = writeLastError(text);
      setLastErrorVisible(true);
    });
  }
  placePanel();

  // Un errore nuovo riapre il pannello anche dopo "Continua".
  shield.hidden = false;
}

/**
 * Mostra l'errore a schermo. Non lancia mai eccezioni: se il pannello stesso
 * fallisce resta il solo `console.error`, così lo scudo non diventa la causa
 * del guasto (né si richiama all'infinito).
 */
export function showError(error) {
  try {
    console.error(error);

    addError(entries, describe(error));
    openPanel();
    drawText(`Bridge Rush ${VERSION}\n\n${entries.map(entryText).join('\n\n')}`);
  } catch (problem) {
    console.error(problem);
  }
}

/*
 * Aggancio agli errori veri del browser: eccezioni non gestite e promise
 * rifiutate senza `catch`. `capture` serve per gli errori delle risorse
 * (per esempio un modulo che non si scarica), che non arrivano a window.
 */
window.addEventListener(
  'error',
  (event) => {
    const text = errorText(event);
    if (text) showError(text);
  },
  true
);
window.addEventListener('unhandledrejection', (event) => showError(event.reason));

// La rotazione cambia la larghezza della cornice: il pannello si risposta.
window.addEventListener('resize', placePanel);

/*
 * Menu: se c'è un errore salvato (di questa sessione o di quella prima) il
 * pulsante compare, e riapre il pannello con quel testo. Sul telefono è il modo
 * di rileggere e copiare l'errore dopo una ricarica.
 */
if (lastErrorButton) {
  setLastErrorVisible(Boolean(readLastError()));
  lastErrorButton.addEventListener('click', () => {
    const text = readLastError();
    if (!text) return;
    // Il testo salvato si mostra così com'è: non è un errore nuovo, non si conta.
    openPanel();
    textElement.textContent = text;
  });
}

// Hook di sviluppo: in console si può provare lo scudo senza rompere niente.
window.__bridgeRushError = showError;
