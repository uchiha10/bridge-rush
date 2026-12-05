/**
 * input.js — Trascinamento orizzontale con mouse o touch.
 *
 * Usa i Pointer Events, quindi lo stesso codice funziona su smartphone
 * (touch swipe) e su desktop (mouse drag). Espone solo il delta in pixel:
 * la conversione in unità di mondo avviene nel Game.
 */
export class DragInput {
  constructor(target, { onDrag, onDragStart } = {}) {
    this.target = target;
    this.onDrag = onDrag;
    this.onDragStart = onDragStart;
    this.pointerId = null;
    this.lastX = 0;

    target.addEventListener('pointerdown', this.handleDown, { passive: false });
    window.addEventListener('pointermove', this.handleMove, { passive: false });
    window.addEventListener('pointerup', this.handleUp);
    window.addEventListener('pointercancel', this.handleUp);
    target.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  handleDown = (event) => {
    if (this.pointerId !== null) return;
    this.pointerId = event.pointerId;
    this.lastX = event.clientX;
    this.onDragStart?.();
    try {
      this.target.setPointerCapture(event.pointerId);
    } catch {
      /* alcuni browser non supportano il capture: il drag funziona comunque */
    }
    event.preventDefault();
  };

  handleMove = (event) => {
    if (this.pointerId === null || event.pointerId !== this.pointerId) return;
    const deltaX = event.clientX - this.lastX;
    this.lastX = event.clientX;
    if (deltaX !== 0) this.onDrag?.(deltaX);
    event.preventDefault();
  };

  handleUp = (event) => {
    if (event.pointerId !== this.pointerId) return;
    this.pointerId = null;
  };
}

/** Tasti che spostano la folla, con il segno della convenzione del drag. */
const AXIS_KEYS = new Map([
  ['ArrowLeft', -1],
  ['a', -1],
  ['A', -1],
  ['ArrowRight', 1],
  ['d', 1],
  ['D', 1],
]);

/**
 * KeyInput — frecce e A/D da tastiera (desktop).
 *
 * Espone solo un asse da -1 a 1: il Game lo applica per `dt`, quindi il
 * movimento dipende dal tempo e non dai pixel percorsi come il trascinamento.
 * Il segno segue la convenzione di `Game.drag`: +1 è "verso destra sullo
 * schermo", che nel mondo (camera dietro la folla, verso +Z) è -X.
 */
export class KeyInput {
  constructor({ onAxis, onAnyKey } = {}) {
    this.axis = 0;
    this.pressed = new Set();
    this.onAxis = onAxis;
    this.onAnyKey = onAnyKey;

    window.addEventListener('keydown', this.handleDown);
    window.addEventListener('keyup', this.handleUp);
    window.addEventListener('blur', this.reset);
  }

  handleDown = (event) => {
    this.onAnyKey?.(event);
    const direction = AXIS_KEYS.get(event.key);
    if (direction === undefined) return;

    // Le frecce scorrerebbero la pagina (o muoverebbero la selezione).
    event.preventDefault();
    this.pressed.add(event.key);
    this.update();
  };

  handleUp = (event) => {
    if (!this.pressed.delete(event.key)) return;
    this.update();
  };

  /** Al cambio di finestra i tasti restano "premuti": si azzera tutto. */
  reset = () => {
    if (this.pressed.size === 0) return;
    this.pressed.clear();
    this.update();
  };

  update() {
    let axis = 0;
    for (const key of this.pressed) axis += AXIS_KEYS.get(key) ?? 0;
    this.axis = Math.max(-1, Math.min(1, axis));
    this.onAxis?.(this.axis);
  }
}
