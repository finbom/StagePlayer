// Playlist columns: which are shown, in what order and how wide. Drag a heading's edge to resize
// (double-click the edge to reset), drag a heading to move it, right-click the header to show or
// hide columns. The layout is saved in the app settings. Clicking a heading never sorts: the
// playlist is the running order.
import type { ColumnLayout } from '../shared/types.js';

export type ColumnId = 'num' | 'cue' | 'file' | 'cueText' | 'comment' | 'length' | 'volume' | 'folder';

interface ColumnDef {
  title: string;
  width: number;
  className: string;
}

// Default widths: the default columns fit beside the details panel in a 1280 px wide window.
export const COLUMNS: Record<ColumnId, ColumnDef> = {
  num: { title: '#', width: 40, className: 'c-num' },
  cue: { title: 'Cue', width: 64, className: 'c-cue' },
  file: { title: 'File', width: 220, className: 'c-file' },
  cueText: { title: 'Cue text', width: 280, className: 'c-cuetext' },
  comment: { title: 'Comment', width: 200, className: 'c-comment' },
  length: { title: 'Length', width: 64, className: 'c-len' },
  volume: { title: 'Volume', width: 76, className: 'c-vol' },
  folder: { title: 'Folder', width: 280, className: 'c-folder' },
};

const ALL = Object.keys(COLUMNS) as ColumnId[];
const DEFAULT_HIDDEN: ColumnId[] = ['volume', 'folder'];
const STATUS_WIDTH = 32; // the ▶ / ⚠ column, always first
const MIN_WIDTH = 36;
const MAX_WIDTH = 1200;
const isColumn = (id: unknown): id is ColumnId => typeof id === 'string' && id in COLUMNS;

/** Repairs a saved layout: unknown columns dropped, new columns added, at least one visible. */
export function normalizeLayout(raw: Partial<ColumnLayout> | null | undefined): ColumnLayout {
  const order = [...new Set((raw?.order ?? []).filter(isColumn))];
  for (const id of ALL) if (!order.includes(id)) order.push(id);
  let hidden = raw?.hidden ? [...new Set(raw.hidden.filter(isColumn))] : [...DEFAULT_HIDDEN];
  if (hidden.length >= order.length) hidden = [...DEFAULT_HIDDEN];
  const widths: Record<string, number> = {};
  for (const [id, w] of Object.entries(raw?.widths ?? {})) {
    if (isColumn(id) && typeof w === 'number' && Number.isFinite(w)) widths[id] = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w)));
  }
  return { order, hidden, widths };
}

export interface ColumnsController {
  visible(): ColumnId[];
  menuList(): { id: string; title: string; visible: boolean }[];
  toggle(id: string): void;
  reset(): void;
  load(raw: ColumnLayout | null): void;
}

/**
 * @param table   the scrolling element that holds header and rows (gets the --cols grid template)
 * @param header  the header row element
 * @param onLayoutChange  called after columns were shown, hidden or moved (rows must be re-rendered)
 * @param save    persists the layout
 * @param onContextMenu  right-click on the header
 */
export function createColumns(
  table: HTMLElement,
  header: HTMLElement,
  onLayoutChange: () => void,
  save: (layout: ColumnLayout) => void,
  onContextMenu: () => void,
): ColumnsController {
  let layout = normalizeLayout(null);
  const indicator = document.createElement('div');
  indicator.className = 'col-drop-indicator';
  indicator.hidden = true;

  const visible = () => layout.order.filter((id) => !layout.hidden.includes(id)) as ColumnId[];
  const widthOf = (id: ColumnId) => layout.widths[id] ?? COLUMNS[id].width;
  const applyWidths = () => {
    table.style.setProperty('--cols', [STATUS_WIDTH, ...visible().map(widthOf)].map((w) => `${w}px`).join(' '));
  };

  function renderHeader(): void {
    const status = document.createElement('div');
    const cells = visible().map((id) => {
      const cell = document.createElement('div');
      cell.className = `hcell ${COLUMNS[id].className}`;
      cell.dataset.col = id;
      cell.title = 'Drag to move. Drag the edge to change the width. Right-click to show or hide columns.';
      const label = document.createElement('span');
      label.textContent = COLUMNS[id].title;
      const handle = document.createElement('div');
      handle.className = 'resize-handle';
      handle.title = 'Drag to change the width. Double-click to reset.';
      cell.append(label, handle);
      return cell;
    });
    header.replaceChildren(status, ...cells, indicator);
    applyWidths();
  }

  let saveTimer = 0;
  const saveSoon = () => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => save(layout), 300);
  };
  const changed = () => {
    renderHeader();
    onLayoutChange();
    saveSoon();
  };

  // ---- Resize: drag the right edge of a heading -------------------------------------------
  let resizing: { id: ColumnId; startX: number; startWidth: number } | null = null;
  // ---- Move: drag a heading sideways ------------------------------------------------------
  let moving: { id: ColumnId; startX: number; active: boolean; target: number } | null = null;

  /** Index in visible() before which a dragged column would be inserted. */
  function dropTarget(clientX: number): { index: number; x: number } {
    const cells = Array.from(header.querySelectorAll<HTMLElement>('.hcell'));
    const base = header.getBoundingClientRect().left;
    for (let i = 0; i < cells.length; i++) {
      const r = cells[i]!.getBoundingClientRect();
      if (clientX < r.left + r.width / 2) return { index: i, x: r.left - base };
    }
    const last = cells.at(-1)?.getBoundingClientRect();
    return { index: cells.length, x: last ? last.right - base : 0 };
  }

  header.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    const cell = target.closest<HTMLElement>('.hcell');
    const id = cell?.dataset.col;
    if (!cell || !isColumn(id)) return;
    e.preventDefault();
    header.setPointerCapture(e.pointerId);
    if (target.classList.contains('resize-handle')) {
      resizing = { id, startX: e.clientX, startWidth: widthOf(id) };
      document.body.classList.add('col-resizing');
    } else {
      moving = { id, startX: e.clientX, active: false, target: -1 };
    }
  });

  header.addEventListener('pointermove', (e) => {
    if (resizing) {
      const w = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, resizing.startWidth + e.clientX - resizing.startX)));
      layout.widths[resizing.id] = w;
      applyWidths();
    } else if (moving) {
      if (!moving.active && Math.abs(e.clientX - moving.startX) < 5) return;
      if (!moving.active) {
        moving.active = true;
        header.querySelector(`.hcell[data-col="${moving.id}"]`)?.classList.add('dragging');
        document.body.classList.add('col-moving');
      }
      const { index, x } = dropTarget(e.clientX);
      moving.target = index;
      indicator.style.left = `${x - 1}px`;
      indicator.hidden = false;
    }
  });

  const finish = () => {
    if (resizing) {
      resizing = null;
      document.body.classList.remove('col-resizing');
      saveSoon();
    }
    if (moving) {
      const { id, active, target } = moving;
      moving = null;
      indicator.hidden = true;
      document.body.classList.remove('col-moving');
      header.querySelector('.hcell.dragging')?.classList.remove('dragging');
      if (active && target >= 0) {
        const vis = visible();
        const from = vis.indexOf(id);
        if (target !== from && target !== from + 1) {
          // Insert before the visible column at `target` (or after the last visible column).
          const order = layout.order.filter((c) => c !== id);
          const before = vis[target];
          const at = before ? order.indexOf(before) : order.indexOf(vis.at(-1)!) + 1;
          order.splice(at, 0, id);
          layout = { ...layout, order };
          changed();
        }
      }
    }
  };
  header.addEventListener('pointerup', finish);
  header.addEventListener('pointercancel', finish);

  header.addEventListener('dblclick', (e) => {
    const target = e.target as HTMLElement;
    const id = target.closest<HTMLElement>('.hcell')?.dataset.col;
    if (target.classList.contains('resize-handle') && isColumn(id)) {
      delete layout.widths[id];
      applyWidths();
      saveSoon();
    }
  });

  header.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    onContextMenu();
  });

  renderHeader();

  return {
    visible,
    menuList: () => layout.order.map((id) => ({ id, title: COLUMNS[id as ColumnId].title, visible: !layout.hidden.includes(id) })),
    toggle(id) {
      if (!isColumn(id)) return;
      if (layout.hidden.includes(id)) layout = { ...layout, hidden: layout.hidden.filter((c) => c !== id) };
      else if (visible().length > 1) layout = { ...layout, hidden: [...layout.hidden, id] };
      changed();
    },
    reset() {
      layout = normalizeLayout(null);
      changed();
    },
    load(raw) {
      layout = normalizeLayout(raw);
      renderHeader();
      onLayoutChange();
    },
  };
}
