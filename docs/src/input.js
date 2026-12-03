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
