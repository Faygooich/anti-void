import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AssetStore } from '../../storage/AssetStore';
import { faceFor, loadFaces } from '../../tutorial/guide/cereteel';
import { GuideController, type GuideFrame } from '../../tutorial/guide/GuideController';
import { lingerMs, speak, type SpokenLine } from '../../tutorial/guide/speech';
import { voiceBlip } from '../../tutorial/sound';
import type { CharacterData } from '../../types/character';
import { Store } from '../../utils/emitter';
import { useStore } from '../hooks';
import { prefersReducedMotion } from '../motion/spring';
import { cloudPath, ringPath } from './cloud';
import './guide.css';

export interface BubbleState {
  id: number;
  line: SpokenLine;
  /** Places on the page the bubble must not cover (what the player is about to press). */
  avoid: Element[];
  /** A stage direction reached in the line. */
  onCue?: (text: string) => void;
  done(): void;
}

/**
 * The tutorial's guide as the steps use it: Церетэл (GuideController) and what he says, one
 * bubble at a time. `say` resolves when the bubble has gone (by itself, or clicked away).
 */
export class Guide {
  readonly bubble = new Store<BubbleState | null>(null);
  private nextId = 1;
  /** His voice on every letter (sound.ts), when the sound is woken and not muted. */
  voice = false;

  constructor(
    readonly ctrl: GuideController,
    private readonly nick: () => string,
  ) {}

  say(text: string, opts: { avoid?: Element[]; onCue?: (text: string) => void } = {}): Promise<void> {
    this.bubble.get()?.done();
    return new Promise((resolve) => {
      const id = this.nextId++;
      const done = () => {
        if (this.bubble.get()?.id === id) this.bubble.set(null);
        resolve();
      };
      // A face in the line («(подмигивает)») he makes himself; the step hears every direction too.
      const onCue = (cue: string) => {
        const f = faceFor(cue);
        if (f) this.ctrl.showFace(f.face, f.ms);
        opts.onCue?.(cue);
      };
      this.bubble.set({ id, line: speak(text, this.nick()), avoid: opts.avoid ?? [], onCue, done });
    });
  }

  /** Bumped by a click anywhere in the scene: finish typing the bubble, or send it on. */
  readonly skips = new Store(0);

  skip(): void {
    this.skips.set(this.skips.get() + 1);
  }

  hush(): void {
    this.bubble.get()?.done();
  }

  dispose(): void {
    this.hush();
    this.ctrl.dispose();
  }
}

/**
 * The layer Церетэл lives on: over the whole page and its windows, under the toasts, letting every
 * click through except on his bubble.
 */
export function GuideLayer(props: { assets: AssetStore; character: CharacterData; nick: string; onReady(guide: Guide | null): void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const nick = useRef(props.nick);
  nick.current = props.nick;
  const ready = useRef(props.onReady);
  ready.current = props.onReady;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctrl = new GuideController(canvas, props.assets, props.character, { reducedMotion: prefersReducedMotion() });
    void loadFaces(props.assets, props.character).then((faces) => ctrl.setFaces(faces), () => undefined);
    const g = new Guide(ctrl, () => nick.current);
    setGuide(g);
    ready.current(g);
    return () => {
      ready.current(null);
      setGuide(null);
      g.dispose();
    };
  }, [props.assets, props.character]);

  return createPortal(
    <div className="guide-layer" aria-live="polite">
      <canvas ref={canvasRef} />
      {guide && <Bubble guide={guide} />}
    </div>,
    document.body,
  );
}

/** Where a bubble goes relative to his head, tried in this order. */
const PLACES = ['above', 'aboveRight', 'aboveLeft', 'right', 'left'] as const;
type Place = (typeof PLACES)[number];
/** Room between the bubble and his head for the tail's rings, px. */
const GAP = 40;
/** Kept from the screen's edges (the bumps stand out past the box). */
const MARGIN = 24;
/** The tail's rings, biggest by the cloud: not a neat progression. */
const RINGS = [7, 4.4, 2.8];

function boxAt(place: Place, head: { x: number; y: number }, w: number, h: number): DOMRect {
  switch (place) {
    case 'above':
      return new DOMRect(head.x - w * 0.42, head.y - GAP - h, w, h);
    case 'aboveRight':
      return new DOMRect(head.x - 26, head.y - GAP - h, w, h);
    case 'aboveLeft':
      return new DOMRect(head.x - w + 26, head.y - GAP - h, w, h);
    case 'right':
      return new DOMRect(head.x + GAP + 10, head.y - h * 0.3, w, h);
    case 'left':
      return new DOMRect(head.x - GAP - 10 - w, head.y - h * 0.3, w, h);
  }
}

const inView = (r: DOMRect) => r.left >= MARGIN && r.top >= MARGIN && r.right <= window.innerWidth - MARGIN && r.bottom <= window.innerHeight - MARGIN;
const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The first place that is on the page and covers nothing it must not (else: on the page; else: above). */
function choosePlace(head: { x: number; y: number }, w: number, h: number, avoid: DOMRect[], him: DOMRect | null): Place {
  const clear = (r: DOMRect) => !avoid.some((a) => overlaps(r, a)) && !(him && overlaps(r, him));
  return PLACES.find((p) => inView(boxAt(p, head, w, h)) && clear(boxAt(p, head, w, h))) ?? PLACES.find((p) => inView(boxAt(p, head, w, h))) ?? 'above';
}

function Bubble({ guide }: { guide: Guide }) {
  const state = useStore(guide.bubble);
  const [shown, setShown] = useState<BubbleState | null>(null);
  const [leaving, setLeaving] = useState(false);
  // A new line replaces the old one at once; the last one leaves with a short fade.
  useEffect(() => {
    if (state) {
      setShown(state);
      setLeaving(false);
      return;
    }
    setLeaving(true);
    const t = setTimeout(() => setShown(null), 180);
    return () => clearTimeout(t);
  }, [state]);
  if (!shown) return null;
  return <Cloud key={shown.id} guide={guide} state={shown} leaving={leaving} />;
}

function Cloud({ guide, state, leaving }: { guide: Guide; state: BubbleState; leaving: boolean }) {
  const reduced = useMemo(prefersReducedMotion, []);
  const { line } = state;
  const [typed, setTyped] = useState(reduced ? line.pieces.length : 0);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLParagraphElement>(null);
  const tail = useRef<SVGSVGElement>(null);
  const place = useRef<Place | null>(null);
  const born = useRef(performance.now());
  const all = typed >= line.pieces.length;

  // Measured once: every letter is laid out from the start (the untyped ones only invisible), so the
  // cloud has its final size before the first letter shows and never grows.
  useLayoutEffect(() => {
    const el = text.current;
    if (el) setSize({ w: el.offsetWidth, h: el.offsetHeight });
  }, []);

  // Typing, with the pauses the line asks for; a stage direction is told when it is reached.
  useEffect(() => {
    if (all) return;
    const piece = line.pieces[typed]!;
    const t = setTimeout(() => {
      for (const c of line.cues) if (c.at === typed) state.onCue?.(c.text);
      if (guide.voice) voiceBlip(piece.text);
      setTyped(typed + 1);
    }, piece.wait);
    return () => clearTimeout(t);
  }, [typed, all, line, state, guide]);

  // Typed out: it stays a while for reading, then goes by itself.
  useEffect(() => {
    if (!all) return;
    // A direction at the very end («...друг d;) (подмигивает)») comes as the last letter lands.
    for (const c of line.cues) if (c.at >= line.pieces.length) state.onCue?.(c.text);
    const t = setTimeout(() => state.done(), lingerMs(line));
    return () => clearTimeout(t);
  }, [all, line, state]);

  // It floats over him wherever he goes; the tail's rings drift down to his head.
  useEffect(() => {
    const ctrl = guide.ctrl;
    const follow = (f: GuideFrame) => {
      const el = box.current;
      if (!el || !size) return;
      const w = size.w;
      const h = size.h;
      if (!f.head) {
        el.style.visibility = 'hidden';
        if (tail.current) tail.current.style.visibility = 'hidden';
        return;
      }
      el.style.visibility = '';
      // What he was told to keep clear of, and always: the tutorial's own corner, what the pink loop
      // rings (that is what to press), a window's cross.
      const avoid = [...state.avoid, ...document.querySelectorAll('.tut-corners .tut-corner, .tut-loop, .profile-close')].map((a) => a.getBoundingClientRect());
      if (!place.current || !inView(boxAt(place.current, f.head, w, h))) place.current = choosePlace(f.head, w, h, avoid, f.box);
      const r = boxAt(place.current, f.head, w, h);
      const bob = reduced ? 0 : Math.sin((performance.now() - born.current) / 640) * 2;
      const x = Math.min(window.innerWidth - MARGIN - w, Math.max(MARGIN, r.left));
      const y = Math.min(window.innerHeight - MARGIN - h, Math.max(MARGIN, r.top)) + bob;
      el.style.transform = `translate(${x}px, ${y}px)`;
      // The tail: from the cloud's edge nearest his head toward it, three rings getting smaller.
      const svg = tail.current;
      if (svg) {
        svg.style.visibility = '';
        const ex = Math.min(x + w - 18, Math.max(x + 18, f.head.x));
        const ey = Math.min(y + h, Math.max(y, f.head.y));
        const sx = ex;
        const dx = f.head.x - sx;
        const dy = f.head.y - 6 - ey;
        const rings = svg.querySelectorAll('g');
        const at = [0.28, 0.6, 0.86];
        const rr = RINGS;
        rings.forEach((p, i) => {
          const cx = sx + dx * at[i]!;
          const cy = ey + dy * at[i]!;
          p.setAttribute('transform', `translate(${cx - rr[i]!} ${cy - rr[i]!})`);
        });
      }
    };
    ctrl.onFrame = follow;
    return () => {
      if (ctrl.onFrame === follow) ctrl.onFrame = null;
    };
  }, [guide, size, state, reduced]);

  const outline = useMemo(() => (size ? cloudPath(size.w, size.h, `cloud${state.id}`) : null), [size, state.id]);
  const rings = useMemo(() => RINGS.map((r, i) => ringPath(r, r, r, `ring${state.id}${i}`)), [state.id]);

  const click = () => {
    if (!all) setTyped(line.pieces.length);
    else state.done();
  };
  // A click elsewhere in the scene does the same (Guide.skip).
  const skips = useStore(guide.skips);
  const firstSkip = useRef(skips);
  const clickRef = useRef(click);
  clickRef.current = click;
  useEffect(() => {
    if (skips !== firstSkip.current) clickRef.current();
  }, [skips]);

  return (
    <>
      <svg ref={tail} className={`guide-tail ${leaving ? 'leaving' : ''}`} aria-hidden>
        {rings.map((d, i) => (
          <g key={i}>
            <path className="fill" d={d.fill} />
            <path className="line" d={d.line} />
          </g>
        ))}
      </svg>
      <div ref={box} className={`guide-bubble ${leaving ? 'leaving' : ''}`} style={size ? undefined : { visibility: 'hidden' }} onClick={click}>
        <div className="guide-pop">
          {size && (
            <svg className="guide-cloud" width={size.w} height={size.h} aria-hidden>
              <path className="fill" d={outline?.fill} />
              <path className="line" d={outline?.line} />
            </svg>
          )}
          <p ref={text} className="guide-text">
            {line.pieces.map((p, i) => (
              <span key={i} className={`gp gp-${p.style}`} data-on={i < typed || undefined}>
                {p.text}
              </span>
            ))}
          </p>
        </div>
      </div>
    </>
  );
}
