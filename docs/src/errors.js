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

// Errori tenuti nel pannello: uno basta, ma se ne arrivano altri in catena
// (una promise rifiutata dopo un errore) è utile vederli tutti.
const MAX_ERRORS = 6;

let shield = null;
let textElement = null;
// Testo di tutti gli errori, nell'ordine in cui sono arrivati.
const lines = [];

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

/** Riga di un evento `error` del browser, che a volte non porta l'oggetto. */
function describeEvent(event) {
  if (event?.error) return describe(event.error);
  if (event?.message) {
    const where = event.filename
      ? `\n${event.filename}:${event.lineno ?? 0}:${event.colno ?? 0}`
      : '';
    return `${event.message}${where}`;
  }

  // Errore di caricamento di una risorsa (un modulo o un'icona che non
  // arrivano): l'evento non porta il messaggio, ma dice quale file è.
  const target = event?.target;
  const source = target?.src ?? target?.href;
  return source ? `Risorsa non caricata: ${source}` : 'Errore sconosciuto';
}

/** Testo completo da copiare: versione, errori, pagina e data. */
function fullText() {
  return [
    `Bridge Rush ${VERSION}`,
    `Pagina: ${location.href}`,
    `Data: ${new Date().toISOString()}`,
    '',
    ...lines,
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

/** Pulsante del pannello: classe, testo e cosa fa al tocco. */
function button(className, label, onClick) {
  const element = document.createElement('button');
  element.className = className;
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', onClick);
  return element;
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
    const copied = await copyText(fullText());
    copyButton.textContent = copied ? 'Copiato ✓' : 'Copia non riuscita: seleziona il testo';
    setTimeout(() => {
      copyButton.textContent = 'Copia l’errore';
    }, 2200);
  });

  // Continua: un errore isolato non deve far perdere la run. Il pannello si
  // nasconde (`hidden`, non un display) e un errore nuovo lo riapre.
  const continueButton = button('btn ghost', 'Continua', () => {
    shieldElement.hidden = true;
  });

  const reloadButton = button('btn ghost', 'Ricarica il gioco', () => location.reload());

  card.append(eyebrow, title, note, text, copyButton, continueButton, reloadButton);
  shieldElement.append(card);
  // Dentro `#app` se c'è: su schermi larghi il gioco è un telefono in
  // verticale e il pannello resta dentro quella cornice.
  (document.getElementById('app') ?? document.body).append(shieldElement);
  return { shield: shieldElement, text };
}

/**
 * Mostra l'errore a schermo. Non lancia mai eccezioni: se il pannello stesso
 * fallisce resta il solo `console.error`, così lo scudo non diventa la causa
 * del guasto (né si richiama all'infinito).
 */
export function showError(error) {
  try {
    console.error(error);

    lines.push(describe(error));
    if (lines.length > MAX_ERRORS) lines.shift();

    if (!shield) {
      const parts = build();
      shield = parts.shield;
      textElement = parts.text;
    }
    // Un errore nuovo riapre il pannello anche dopo "Continua".
    shield.hidden = false;
    textElement.textContent = `Bridge Rush ${VERSION}\n\n${lines.join('\n\n')}`;
  } catch (problem) {
    console.error(problem);
  }
}

/*
 * Aggancio agli errori veri del browser: eccezioni non gestite e promise
 * rifiutate senza `catch`. `capture` serve per gli errori delle risorse
 * (per esempio un modulo che non si scarica), che non arrivano a window.
 */
window.addEventListener('error', (event) => showError(describeEvent(event)), true);
window.addEventListener('unhandledrejection', (event) => showError(event.reason));

// Hook di sviluppo: in console si può provare lo scudo senza rompere niente.
window.__bridgeRushError = showError;
