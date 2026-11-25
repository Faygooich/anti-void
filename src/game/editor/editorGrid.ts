import { Store } from '../../utils/emitter';

/**
 * The editor's coordinate grid, a personal choice remembered on this device only: whether it is
 * shown (the button in the editor's tools, the key H), its step and whether things snap to it.
 */
export interface EditorGrid {
  shown: boolean;
  /** Metres between two lines. */
  step: number;
  /** Moving with the tool and picking a spot land on the grid's lines. */
  snap: boolean;
  /** The same lines on the walls. */
  walls: boolean;
}

/** The steps offered: half a metre, one, two, and a whole room cell (6 m). */
export const GRID_STEPS = [0.5, 1, 2, 6] as const;

export const DEFAULT_EDITOR_GRID: EditorGrid = { shown: false, step: 1, snap: false, walls: true };

const KEY = 'anti-void.editorGrid';

function load(): EditorGrid {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return {
      shown: typeof saved.shown === 'boolean' ? saved.shown : DEFAULT_EDITOR_GRID.shown,
      step: (GRID_STEPS as readonly number[]).includes(saved.step as number) ? (saved.step as number) : DEFAULT_EDITOR_GRID.step,
      snap: typeof saved.snap === 'boolean' ? saved.snap : DEFAULT_EDITOR_GRID.snap,
      walls: typeof saved.walls === 'boolean' ? saved.walls : DEFAULT_EDITOR_GRID.walls,
    };
  } catch {
    return { ...DEFAULT_EDITOR_GRID };
  }
}

export const editorGrid = new Store<EditorGrid>(load());

export function setEditorGrid(patch: Partial<EditorGrid>): void {
  const next = { ...editorGrid.get(), ...patch };
  editorGrid.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

export function toggleEditorGrid(): void {
  setEditorGrid({ shown: !editorGrid.get().shown });
}

/** The step things snap to right now (only while the grid is seen), or null when they move freely. */
export function gridSnapStep(): number | null {
  const g = editorGrid.get();
  return g.shown && g.snap ? g.step : null;
}

export const snapToStep = (v: number, step: number) => Number((Math.round(v / step) * step).toFixed(4));
