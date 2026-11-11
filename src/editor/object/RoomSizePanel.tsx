import { useEffect, useMemo, useRef, useState } from 'react';
import { ROOM_LIMITS } from '../../config/render';
import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { CELL, cellBounds, cellsFromLegacy, DEFAULT_CELLS, GRID, hasCell, isConnected, roomCells, roomFromCells, withCell } from '../../model/roomShape';
import type { RoomDimensions } from '../../types/subspace';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { Button, Slider } from '../../ui/primitives/controls';
import { penStroke } from '../../ui/sketch/handDrawn';

/** One cell of the drawn grid, in the SVG's units. */
const PX = 20;
const SIDE = GRID * PX;

/** The room as it is now, following every change of it (an undo, another editor). */
function useRoom(game: GameSession): RoomDimensions {
  const state = game.session.client.state;
  const [room, setRoom] = useState(state.subspace.room);
  useEffect(() => {
    const a = state.events.on('op', ({ op }) => op.op === 'roomUpdate' && setRoom(op.room));
    const b = state.events.on('reset', () => setRoom(state.subspace.room));
    return () => {
      a();
      b();
    };
  }, [state]);
  return room;
}

interface Drag {
  from: { c: number; r: number };
  to: { c: number; r: number };
  /** Started on an empty cell: the rectangle is added; on a room cell: it is taken away. */
  add: boolean;
}

const inRect = (d: Drag, c: number, r: number) => c >= Math.min(d.from.c, d.to.c) && c <= Math.max(d.from.c, d.to.c) && r >= Math.min(d.from.r, d.to.r) && r <= Math.max(d.from.r, d.to.r);

/**
 * «Комната» → «Размер»: the room's floor plan on the 12 × 12 grid of 6 m cells, and its height. A drag
 * from cell to cell marks a rectangle the way Word picks a table's size — started on an empty cell
 * it adds, on a room cell it takes away; a click is one cell. Nothing changes in the room until
 * «Применить». A room made before the grid shows only «Перевести на клетки».
 */
export function RoomSizePanel(props: { game: GameSession }) {
  const { t } = useI18n();
  const client = props.game.session.client;
  const room = useRoom(props.game);
  const current = roomCells(room);
  const [cells, setCells] = useState<readonly number[]>(current ?? DEFAULT_CELLS);
  const [height, setHeight] = useState(room.height);
  const [drag, setDrag] = useState<Drag | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  // Whenever the room itself changes, the draft starts again from it.
  const roomKey = JSON.stringify(room);
  useEffect(() => {
    setCells(roomCells(room) ?? DEFAULT_CELLS);
    setHeight(room.height);
    setDrag(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomKey]);

  const grid = useMemo(() => {
    const lines: string[] = [];
    for (let i = 1; i < GRID; i++) {
      lines.push(penStroke([[i * PX, 1], [i * PX, SIDE - 1]], `size-v${i}`));
      lines.push(penStroke([[1, i * PX], [SIDE - 1, i * PX]], `size-h${i}`));
    }
    const frame = penStroke([[1, 1], [SIDE - 1, 1], [SIDE - 1, SIDE - 1], [1, SIDE - 1], [1, 1.5]], 'size-frame');
    return { lines, frame };
  }, []);

  if (!current) {
    return (
      <div className="stack-sm room-size">
        <Button variant="primary" onClick={() => client.reshapeRoom(roomFromCells(cellsFromLegacy(room), room.height))}>
          {t('roomToCells')}
        </Button>
      </div>
    );
  }

  const cellAt = (e: React.PointerEvent): { c: number; r: number } | null => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return null;
    const c = Math.floor(((e.clientX - box.left) / box.width) * GRID);
    const r = Math.floor(((e.clientY - box.top) / box.height) * GRID);
    return { c: Math.min(GRID - 1, Math.max(0, c)), r: Math.min(GRID - 1, Math.max(0, r)) };
  };
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    const at = cellAt(e);
    if (!at) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ from: at, to: at, add: !hasCell(cells, at.c, at.r) });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const at = cellAt(e);
    if (at && (at.c !== drag.to.c || at.r !== drag.to.r)) setDrag({ ...drag, to: at });
  };
  const up = () => {
    if (!drag) return;
    let next = [...cells];
    for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) if (inRect(drag, c, r)) next = withCell(next, c, r, drag.add);
    setCells(next);
    setDrag(null);
  };

  const b = cellBounds(cells);
  const cols = b ? b.c1 - b.c0 + 1 : 0;
  const rows = b ? b.r1 - b.r0 + 1 : 0;
  const whole = isConnected(cells);
  const changed = cells.some((v, i) => v !== (current[i] ?? 0)) || height !== room.height;

  const cellPath = (c: number, r: number, inset: number) => {
    const x0 = c * PX + inset;
    const y0 = r * PX + inset;
    const x1 = (c + 1) * PX - inset;
    const y1 = (r + 1) * PX - inset;
    return penStroke([[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]], `size-c${c},${r}`);
  };
  const shapes: JSX.Element[] = [];
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      const on = hasCell(cells, c, r);
      const marked = drag !== null && inRect(drag, c, r);
      if (on && marked && !drag.add) {
        // Being taken away: the ink goes pale and a cross is drawn over it.
        shapes.push(<path key={`e${c},${r}`} className="room-size-cell erasing" d={cellPath(c, r, 2)} />);
        shapes.push(<path key={`x${c},${r}`} className="room-size-cross" d={penStroke([[c * PX + 5, r * PX + 5], [(c + 1) * PX - 5, (r + 1) * PX - 5]], `size-x${c},${r}`) + penStroke([[(c + 1) * PX - 5, r * PX + 5], [c * PX + 5, (r + 1) * PX - 5]], `size-y${c},${r}`)} />);
      } else if (on) shapes.push(<path key={`c${c},${r}`} className="room-size-cell" d={cellPath(c, r, 2)} />);
      else if (marked && drag.add) shapes.push(<path key={`a${c},${r}`} className="room-size-cell adding" d={cellPath(c, r, 2)} />);
    }
  }

  return (
    <div className="stack-sm room-size">
      <div className="room-size-head">
        <span className="small">{t('roomSizeCaption', { cols, rows, w: cols * CELL, d: rows * CELL })}</span>
        <InfoTip id="roomSize" />
      </div>
      <svg
        ref={svg}
        className="room-size-grid"
        viewBox={`0 0 ${SIDE} ${SIDE}`}
        role="img"
        aria-label={t('roomSizeCaption', { cols, rows, w: cols * CELL, d: rows * CELL })}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrag(null)}
      >
        {grid.lines.map((d, i) => (
          <path key={i} className="room-size-line" d={d} />
        ))}
        {shapes}
        <path className="room-size-frame" d={grid.frame} />
      </svg>
      {!whole && <p className="small room-size-warn">{t('roomSizeOnePiece')}</p>}
      <Slider
        label={t('roomHeight')}
        value={height}
        min={ROOM_LIMITS.minHeight}
        max={ROOM_LIMITS.maxHeight}
        step={ROOM_LIMITS.heightStep}
        format={(v) => t('roomHeightValue', { n: v })}
        onChange={setHeight}
      />
      <div className="row">
        <Button variant="primary" className="grow" disabled={!changed || !whole} onClick={() => client.reshapeRoom(roomFromCells(cells, height))}>
          {t('roomApply')}
        </Button>
        <Button
          disabled={!changed}
          onClick={() => {
            setCells(current);
            setHeight(room.height);
          }}
        >
          {t('roomReset')}
        </Button>
      </div>
    </div>
  );
}
