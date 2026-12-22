import { BOARD_PX, CELL, GAP, PAD, STEP } from '../game/constants';
import { BOARD_SIZE, validateWall } from '../game/engine';
import type { GameAction, GameState, WallOrientation } from '../game/types';
import { wallRect } from './Board';

interface ActiveDrag {
  orientation: WallOrientation;
  pointerId: number;
  clientX: number;
  clientY: number;
  snapRow: number | null;
  snapCol: number | null;
}

export class WallDragController {
  private root: HTMLElement;
  private getState: () => { game: GameState; canDrag: boolean };
  private onDropWall: (action: GameAction) => void;
  private drag: ActiveDrag | null = null;
  private floatingEl: HTMLDivElement | null = null;

  constructor(
    root: HTMLElement,
    getState: () => { game: GameState; canDrag: boolean },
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
    this.drag = {
      orientation,
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      snapRow: null,
      snapCol: null,
    };
    this.updateVisuals();
  }

  cancel(): void {
    this.end(true);
  }

  private handleMove = (e: PointerEvent): void => {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    this.drag.clientX = e.clientX;
    this.drag.clientY = e.clientY;
    const snapped = this.snapToIntersection(e.clientX, e.clientY);
    this.drag.snapRow = snapped ? snapped.row : null;
    this.drag.snapCol = snapped ? snapped.col : null;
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

  private snapToIntersection(clientX: number, clientY: number): { row: number; col: number } | null {
    const svg = this.root.querySelector<SVGSVGElement>('.board-svg');
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    const yOffset = isTouch ? -24 : 0;

    if (
      clientX < rect.left - 12 ||
      clientX > rect.right + 12 ||
      clientY + yOffset < rect.top - 12 ||
      clientY + yOffset > rect.bottom + 12
    ) {
      return null;
    }

    const vx = ((clientX - rect.left) / rect.width) * BOARD_PX;
    const vy = ((clientY + yOffset - rect.top) / rect.height) * BOARD_PX;
    const col = Math.round((vx - PAD - CELL - GAP / 2) / STEP);
    const row = Math.round((vy - PAD - CELL - GAP / 2) / STEP);

    if (row < 0 || row >= BOARD_SIZE - 1 || col < 0 || col >= BOARD_SIZE - 1) return null;
    return { row, col };
  }

  private updateVisuals(): void {
    const drag = this.drag;
    if (!drag) return;
    const svg = this.root.querySelector<SVGSVGElement>('.board-svg');
    const { game } = this.getState();

    if (drag.snapRow !== null && drag.snapCol !== null && svg) {
      if (this.floatingEl) this.floatingEl.style.display = 'none';
      let ghost = svg.querySelector<SVGRectElement>('.wall-ghost');
      if (!ghost) {
        ghost = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        ghost.setAttribute('class', 'wall-ghost');
        ghost.setAttribute('rx', '4');
        ghost.setAttribute('stroke-width', '1.5');
        svg.appendChild(ghost);
      }

      const r = wallRect(drag.snapRow, drag.snapCol, drag.orientation);
      const check = validateWall(game, drag.snapRow, drag.snapCol, drag.orientation, game.turn);
      ghost.setAttribute('x', String(r.x));
      ghost.setAttribute('y', String(r.y));
      ghost.setAttribute('width', String(r.width));
      ghost.setAttribute('height', String(r.height));
      ghost.setAttribute('fill', check.valid ? 'var(--ok)' : 'var(--bad)');
      ghost.setAttribute('stroke', check.valid ? '#24583f' : '#7d2b24');
      ghost.setAttribute('opacity', check.valid ? '0.85' : '0.68');
    } else {
      svg?.querySelector('.wall-ghost')?.remove();
      if (!this.floatingEl) {
        this.floatingEl = document.createElement('div');
        document.body.appendChild(this.floatingEl);
      }
      this.floatingEl.className = `drag-floating-wall ${drag.orientation}`;
      this.floatingEl.style.display = 'block';
      this.floatingEl.style.left = `${drag.clientX}px`;
      this.floatingEl.style.top = `${drag.clientY}px`;
    }
  }

  private end(cancel: boolean): void {
    if (!this.drag) return;
    const finished = this.drag;
    this.drag = null;

    this.root.querySelector('.wall-ghost')?.remove();
    if (this.floatingEl) {
      this.floatingEl.remove();
      this.floatingEl = null;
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
