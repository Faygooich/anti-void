import { BLEND_OP, buildGroups, type DrawingModel } from './model';

type Cel = HTMLCanvasElement;

/** Two scratch canvases the size of the drawing, for clipping groups. */
export class Scratch {
  private a: HTMLCanvasElement | null = null;
  private b: HTMLCanvasElement | null = null;

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  private get(which: 'a' | 'b'): CanvasRenderingContext2D {
    let c = this[which];
    if (!c) {
      c = document.createElement('canvas');
      c.width = this.width;
      c.height = this.height;
      this[which] = c;
    }
    const g = c.getContext('2d')!;
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, this.width, this.height);
    return g;
  }

  group(): CanvasRenderingContext2D {
    return this.get('a');
  }

  layer(): CanvasRenderingContext2D {
    return this.get('b');
  }

  dispose(): void {
    for (const c of [this.a, this.b]) if (c) c.width = c.height = 0;
    this.a = this.b = null;
  }
}

function drawCel(g: CanvasRenderingContext2D, cel: Cel, opacity: number, op: GlobalCompositeOperation): void {
  g.save();
  g.globalAlpha = opacity;
  g.globalCompositeOperation = op;
  g.drawImage(cel, 0, 0);
  g.restore();
}

/**
 * One frame's visible layers onto `g`, bottom to top, each with its mode and opacity. A clipped
 * layer shows only where its group's base has paint; the group is put together at full strength
 * and laid down with the base's mode and opacity. `override` shows another picture in place of
 * one layer's cel (the cel with a stroke under way).
 */
export function composeFrame(
  g: CanvasRenderingContext2D,
  model: DrawingModel<Cel>,
  frame: string,
  scratch: Scratch,
  override?: { layer: string; canvas: Cel },
): void {
  const celOf = (id: string): Cel | null => (override && override.layer === id ? override.canvas : model.cel(id, frame));
  for (const { base, clipped } of buildGroups(model.layers)) {
    if (!base.visible) continue;
    const baseCel = celOf(base.id);
    if (!baseCel) continue;
    const shown = clipped.filter((c) => c.visible && c.opacity > 0 && celOf(c.id));
    if (!shown.length) {
      drawCel(g, baseCel, base.opacity, BLEND_OP[base.blend]);
      continue;
    }
    const grp = scratch.group();
    grp.drawImage(baseCel, 0, 0);
    for (const c of shown) {
      const lg = scratch.layer();
      lg.drawImage(celOf(c.id)!, 0, 0);
      lg.globalCompositeOperation = 'destination-in';
      lg.drawImage(baseCel, 0, 0);
      drawCel(grp, lg.canvas, c.opacity, BLEND_OP[c.blend]);
    }
    drawCel(g, grp.canvas, base.opacity, BLEND_OP[base.blend]);
  }
}
