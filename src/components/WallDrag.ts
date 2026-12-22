import { BOARD_PX, CELL, GAP, PAD, STEP } from '../game/constants';
import { BOARD_SIZE, validateWall } from '../game/engine';
import { playSnapTick } from '../game/sound';
import type { GameAction, GameState, WallOrientation } from '../game/types';
import { wallRect } from './Board';

interface ActiveDrag {
  orientation: WallOrientation;
  pointerId: number;
  isTouch: boolean;
  clientX: number;
  clientY: number;
  snapRow: number | null;
  snapCol: number | null;
}

// Lift the wall preview high above the thumb on touch devices so it is never hidden
const TOUCH_THUMB_OFFSET_Y = -92;

export class WallDragController {
  private root: HTMLElement;
  private getState: () => { game: GameState; canDrag: boolean; flipped: boolean };
  private onDropWall: (action: GameAction) => void;
  private drag: ActiveDrag | null = null;
  private floatingEl: HTMLDivElement | null = null;
  private guideDotEl: HTMLDivElement | null = null;

  constructor(
    root: HTMLElement,
    getState: () => { game: GameState; canDrag: boolean; flipped: boolean },
    onDropWall: (action: GameAction) => void,
  ) {
    this.root = root;
    this.getState = getState;
    this.onDropWall = onDropWall;

    window.addEventListener('pointermove', this.handleMove, { passive: true });
    window.addEventListener('pointerup', this.handleUp);
    window.addEventListener('pointercancel', this.handleCancel);
  }

  start(orientation: WallOrientation, e: PointerEvent): void {
    const { game, canDrag } = this.getState();
    if (!canDrag || (game.wallsLeft[game.turn] ?? 0) <= 0) return;
    e.preventDefault();
    const isTouch = e.pointerType === 'touch' || window.matchMedia('(pointer: coarse)').matches;
    this.drag = {
      orientation,
      pointerId: e.pointerId,
      isTouch,
      clientX: e.clientX,
      clientY: e.clientY,
      snapRow: null,
      snapCol: null,
    };
    playSnapTick();
    this.updateVisuals();
  }

  cancel(): void {
    this.end(true);
  }

  private getTargetPoint(drag: ActiveDrag): { x: number; y: number } {
    return {
      x: drag.clientX,
      y: drag.clientY + (drag.isTouch ? TOUCH_THUMB_OFFSET_Y : 0),
    };
  }

  private handleMove = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    this.drag.clientX = e.clientX;
    this.drag.clientY = e.clientY;

    const pt = this.getTargetPoint(this.drag);
    const snapped = this.snapToIntersection(pt.x, pt.y);
    const nextRow = snapped ? snapped.row : null;
    const nextCol = snapped ? snapped.col : null;

    if (nextRow !== this.drag.snapRow || nextCol !== this.drag.snapCol) {
      this.drag.snapRow = nextRow;
      this.drag.snapCol = nextCol;
      if (nextRow !== null && nextCol !== null) {
        playSnapTick();
      }
    }
    this.updateVisuals();
  };

  private handleUp = (e: PointerEvent): void => {
    if (this.drag && e.pointerId === this.drag.pointerId) {
      this.end(false);
    }
  };

  private handleCancel = (e: PointerEvent): void => {
    if (this.drag && e.pointerId === this.drag.pointerId) {
      this.end(true);
    }
  };

  private snapToIntersection(x: number, y: number): { row: number; col: number } | null {
    const svg = this.root.querySelector<SVGSVGElement>('.board-svg');
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const { flipped } = this.getState();

    if (x < rect.left - 18 || x > rect.right + 18 || y < rect.top - 18 || y > rect.bottom + 18) {
      return null;
    }

    const vx = ((x - rect.left) / rect.width) * BOARD_PX;
    const vy = ((y - rect.top) / rect.height) * BOARD_PX;
    const rawCol = (vx - PAD - CELL - GAP / 2) / STEP;
    const rawRow = (vy - PAD - CELL - GAP / 2) / STEP;
    let dCol = Math.round(rawCol);
    let dRow = Math.round(rawRow);

    // Subtle hysteresis so the dragged wall doesn't jitter on cell midpoints
    if (this.drag && this.drag.snapRow !== null && this.drag.snapCol !== null) {
      const prevDRow = flipped ? BOARD_SIZE - 2 - this.drag.snapRow : this.drag.snapRow;
      const prevDCol = flipped ? BOARD_SIZE - 2 - this.drag.snapCol : this.drag.snapCol;
      if (Math.abs(rawCol - prevDCol) < 0.62) dCol = prevDCol;
      if (Math.abs(rawRow - prevDRow) < 0.62) dRow = prevDRow;
    }

    if (dRow < 0 || dRow >= BOARD_SIZE - 1 || dCol < 0 || dCol >= BOARD_SIZE - 1) return null;
    return flipped
      ? { row: BOARD_SIZE - 2 - dRow, col: BOARD_SIZE - 2 - dCol }
      : { row: dRow, col: dCol };
  }

  private ensureGuideDot(drag: ActiveDrag): void {
    if (!drag.isTouch) return;
    if (!this.guideDotEl) {
      this.guideDotEl = document.createElement('div');
      this.guideDotEl.className = 'drag-thumb-anchor';
      document.body.appendChild(this.guideDotEl);
    }
    this.guideDotEl.style.left = `${drag.clientX}px`;
    this.guideDotEl.style.top = `${drag.clientY}px`;
  }

  private updateVisuals(): void {
    const drag = this.drag;
    if (!drag) return;
    const svg = this.root.querySelector<SVGSVGElement>('.board-svg');
    const { game, flipped } = this.getState();
    const target = this.getTargetPoint(drag);

    this.ensureGuideDot(drag);

    if (drag.snapRow !== null && drag.snapCol !== null && svg) {
      if (this.floatingEl) this.floatingEl.style.display = 'none';

      let ghostGroup = svg.querySelector<SVGGElement>('.wall-ghost-group');
      if (!ghostGroup) {
        ghostGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        ghostGroup.setAttribute('class', 'wall-ghost-group');
        const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        ring.setAttribute('class', 'wall-snap-ring');
        ring.setAttribute('r', '18');
        const bar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        bar.setAttribute('class', 'wall-ghost');
        bar.setAttribute('rx', '5');
        bar.setAttribute('stroke-width', '2');
        ghostGroup.appendChild(ring);
        ghostGroup.appendChild(bar);
        svg.appendChild(ghostGroup);
      }

      const r = wallRect(drag.snapRow, drag.snapCol, drag.orientation, flipped);
      const check = validateWall(game, drag.snapRow, drag.snapCol, drag.orientation, game.turn);
      const ringColor = check.valid ? 'var(--ok)' : 'var(--bad)';
      const dRow = flipped ? BOARD_SIZE - 2 - drag.snapRow : drag.snapRow;
      const dCol = flipped ? BOARD_SIZE - 2 - drag.snapCol : drag.snapCol;
      const cx = PAD + (dCol + 1) * CELL + dCol * GAP + GAP / 2;
      const cy = PAD + (dRow + 1) * CELL + dRow * GAP + GAP / 2;

      const ring = ghostGroup.querySelector<SVGCircleElement>('.wall-snap-ring')!;
      ring.setAttribute('cx', String(cx));
      ring.setAttribute('cy', String(cy));
      ring.setAttribute('fill', ringColor);
      ring.setAttribute('opacity', '0.22');

      const bar = ghostGroup.querySelector<SVGRectElement>('.wall-ghost')!;
      bar.setAttribute('x', String(r.x));
      bar.setAttribute('y', String(r.y));
      bar.setAttribute('width', String(r.width));
      bar.setAttribute('height', String(r.height));
      bar.setAttribute('fill', ringColor);
      bar.setAttribute('stroke', check.valid ? '#1f6f46' : '#8f251c');
      bar.setAttribute('opacity', check.valid ? '0.92' : '0.75');
    } else {
      svg?.querySelector('.wall-ghost-group')?.remove();
      if (!this.floatingEl) {
        this.floatingEl = document.createElement('div');
        document.body.appendChild(this.floatingEl);
      }
      this.floatingEl.className = `drag-floating-wall ${drag.orientation}`;
      this.floatingEl.style.display = 'block';
      this.floatingEl.style.left = `${target.x}px`;
      this.floatingEl.style.top = `${target.y}px`;
    }
  }

  private end(cancel: boolean): void {
    if (!this.drag) return;
    const finished = this.drag;
    this.drag = null;

    this.root.querySelector('.wall-ghost-group')?.remove();
    if (this.floatingEl) {
      this.floatingEl.remove();
      this.floatingEl = null;
    }
    if (this.guideDotEl) {
      this.guideDotEl.remove();
      this.guideDotEl = null;
    }

    if (!cancel && finished.snapRow !== null && finished.snapCol !== null) {
      this.onDropWall({
        type: 'wall',
        row: finished.snapRow,
        col: finished.snapCol,
        orientation: finished.orientation,
      });
    }
  }
}
