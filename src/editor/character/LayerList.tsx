import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { SKELETON } from '../../model/skeleton';
import type { AssetStore } from '../../storage/AssetStore';
import type { BodyPartId, CharacterData } from '../../types/character';
import { Icon } from '../../ui/icons';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { useAssetUrl } from '../useAssetUrl';
import { paintPlaceholder } from '../../game/rendering/placeholders';
import { frameRect } from '../../game/rendering/sprite';
import { computeLayout } from '../../game/character/layout';
import { spriteSourcePart } from '../../model/character';
import type { CharacterUpdate } from './PartPanel';
import { defaultExtra } from '../../model/character';
import { MAX_EXTRA_PARTS } from '../../types/character';
import type { PlaceholderShape } from '../../game/rendering/placeholders';
import type { SpriteSheet } from '../../types/assets';
import { extraOf, isExtraKey, partOf, writePart, type ExtraKey, type PartKey } from './extraParts';
import { Button } from '../../ui/primitives/controls';

/** What the editor's card shows: the whole Матия or one part (of the body or her own). */
export type EditorPick = 'whole' | 'anim' | PartKey;

/** The usual parts, in the order of the old pills (a tie in drawing order keeps this order). */
export const LIST_PARTS: BodyPartId[] = ['hat', 'head', 'rightArm', 'torso', 'leftArm', 'leftLeg', 'rightLeg', 'tail'];

/** The most parts a Матия may have, the usual ones and her own together. */
export const MAX_PARTS = LIST_PARTS.length + MAX_EXTRA_PARTS;

/** The usual parts and her own ones (in the order she got them). */
export function allPartKeys(c: CharacterData): PartKey[] {
  return [...LIST_PARTS, ...(c.extras ?? []).map((x) => x.id as ExtraKey)];
}

const layerOf = (c: CharacterData, k: PartKey) => partOf(c, k)?.layer ?? 0;

/** Front first: the higher the layer, the higher in the list; a tie keeps the order of allPartKeys. */
export function layerOrder(c: CharacterData, ids: readonly PartKey[]): PartKey[] {
  const keys = allPartKeys(c);
  return [...ids].sort((a, b) => layerOf(c, b) - layerOf(c, a) || keys.indexOf(a) - keys.indexOf(b));
}

/**
 * New layers for parts in this order (front first): one step apart from the back up, except a pair
 * (two arms, two legs) that stood on one layer and still stand side by side: they keep sharing it,
 * so the arm nearer the viewer is not suddenly always the left one.
 */
export function relayer(c: CharacterData, order: readonly PartKey[]): Record<PartKey, number> {
  const out = {} as Record<PartKey, number>;
  let layer = 0;
  const back = [...order].reverse();
  back.forEach((id, i) => {
    const prev = back[i - 1];
    const tied = prev && !isExtraKey(id) && SKELETON[id].pair === prev && layerOf(c, id) === layerOf(c, prev);
    if (!tied) layer += 1;
    out[id] = layer;
  });
  return out;
}

const THUMB = 32;

/**
 * The part itself, small: the first frame of its picture, or the white shape it has before it gets
 * one (the same one the game draws), fitted in the row's square.
 */
function Thumb(props: { sprite: SpriteSheet; shape: PlaceholderShape; flip: boolean; assets: AssetStore; size: { w: number; h: number } }) {
  const { sprite, shape, flip } = props;
  const url = useAssetUrl(props.assets, sprite.assetId);
  const ref = useRef<HTMLCanvasElement>(null);
  const count = Math.max(1, sprite.frameCount);
  // The part's size on the Матия, as a ratio (the longer side 1).
  const big = Math.max(props.size.w, props.size.h, 1e-6);
  const pw = Math.round((props.size.w / big) * 100) / 100;
  const ph = Math.round((props.size.h / big) * 100) / 100;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = canvas.height = Math.round(THUMB * dpr);
    // Drawn as long and wide as the part is on the Матия, not as its picture's sheet is.
    const draw = (img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const k = (canvas.width * 0.88) / Math.max(pw, ph);
      const w = pw * k;
      const h = ph * k;
      ctx.save();
      ctx.imageSmoothingEnabled = !sprite.pixelArt;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
      ctx.restore();
    };
    if (!url) {
      const pic = paintPlaceholder(shape, Math.round(pw * 256), Math.round(ph * 256));
      draw(pic, 0, 0, pic.width, pic.height);
      return;
    }
    let gone = false;
    const img = new Image();
    img.onload = () => {
      if (gone) return;
      const f = frameRect(sprite.vertical, 0, count, img.naturalWidth, img.naturalHeight);
      draw(img, f.x, f.y, f.w, f.h);
    };
    img.src = url;
    return () => {
      gone = true;
    };
  }, [url, flip, count, shape, pw, ph, sprite.vertical, sprite.pixelArt]);
  return (
    <span className="med-thumb" aria-hidden>
      <canvas ref={ref} style={{ width: THUMB, height: THUMB }} />
    </span>
  );
}

/** How big each part is drawn (for the thumbnails' proportions). */
function usePartSizes(character: CharacterData): Record<PartKey, { w: number; h: number }> {
  const layout = useMemo(() => computeLayout(character), [character]);
  return useMemo(() => {
    const out = {} as Record<PartKey, { w: number; h: number }>;
    for (const [id, p] of Object.entries(layout.parts) as [BodyPartId, (typeof layout.parts)[BodyPartId]][]) out[id] = { w: p.width, h: p.height };
    for (const x of layout.extras) out[x.id as ExtraKey] = { w: x.width, h: x.height };
    return out;
  }, [layout]);
}

/**
 * The phone's strip under the stage (board F1): «Настройки Матии», «Анимации», then each part as a
 * chip with its picture, scrolled sideways; the button at the end opens every part as a sheet (layers,
 * the eye, «Своя часть»). The picked chip is kept in view.
 */
export function PartChips(props: { character: CharacterData; assets: AssetStore; pick: EditorPick; onPick(p: EditorPick): void; kolpak: boolean; onAll(): void }) {
  const { t } = useI18n();
  const { character } = props;
  const order = layerOrder(character, allPartKeys(character));
  const rows: PartKey[] = props.kolpak ? order.flatMap((id) => (id === 'head' ? (['kolpak', id] as PartKey[]) : [id])) : order;
  const sizes = usePartSizes(character);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [props.pick]);
  return (
    <div className="row med-chips-bar">
      <div className="med-chips" ref={strip}>
        <button type="button" className="med-chip med-chip-whole" aria-pressed={props.pick === 'whole'} onClick={() => props.onPick('whole')}>
          <Icon name="settings" size={16} />
          {t('med_whole')}
        </button>
        <button type="button" className="med-chip med-chip-whole" aria-pressed={props.pick === 'anim'} onClick={() => props.onPick('anim')}>
          <Icon name="play" size={16} />
          {t('med_anim')}
        </button>
        {rows.map((id) => {
          const part = partOf(character, id);
          if (!part) return null;
          const extra = isExtraKey(id) ? extraOf(character, id) : undefined;
          const src = extra ? part : spriteSourcePart(character, id as BodyPartId);
          return (
            <button key={id} type="button" className={`med-chip${part.enabled ? '' : ' off'}`} aria-pressed={props.pick === id} onClick={() => props.onPick(id)}>
              <Thumb sprite={src.sprite} shape={extra || src.id === 'kolpak' ? 'thing' : src.id} flip={part.mirrorOf !== null} assets={props.assets} size={sizes[id] ?? { w: 1, h: 1 }} />
              {extra ? extra.name || t('med_ownPart') : t(`part_${id}` as MessageKey)}
            </button>
          );
        })}
      </div>
      <Button size="sm" className="btn-icon med-chips-all" title={t('med_allParts')} aria-label={t('med_allParts')} onClick={props.onAll}>
        <Icon name="list" size={18} />
      </Button>
    </div>
  );
}

/**
 * The left column: «Настройки Матии» on top, then the parts in drawing order (front first). A press
 * picks one for the card; the eye hides it; dragging a row up or down lays the part over or under
 * the others.
 */
export function LayerList(props: {
  character: CharacterData;
  update: CharacterUpdate;
  assets: AssetStore;
  pick: EditorPick;
  onPick(p: EditorPick): void;
  /** The New Year колпак: its own row over the head, not moved by hand. */
  kolpak: boolean;
  /** Only the parts (the phone's «Все части» sheet: «Настройки Матии» and «Анимации» are chips there). */
  partsOnly?: boolean;
}) {
  const { t } = useI18n();
  const { character, update } = props;
  const order = layerOrder(character, allPartKeys(character));
  const rows: PartKey[] = props.kolpak ? order.flatMap((id) => (id === 'head' ? (['kolpak', id] as PartKey[]) : [id])) : order;
  const [drag, setDrag] = useState<{ id: PartKey; from: number; dy: number; rowH: number; moved: boolean } | null>(null);
  const start = useRef<{ y: number; id: PartKey; pointer: number; still: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sizes = usePartSizes(character);

  const target = (d: NonNullable<typeof drag>) => Math.max(0, Math.min(order.length - 1, d.from + Math.round(d.dy / d.rowH)));

  const down = (e: ReactPointerEvent, id: PartKey) => {
    if (e.button !== 0) return;
    // A finger on the row scrolls the list (a tap still picks); only the grip drags it.
    const still = e.pointerType === 'touch' && !(e.target as HTMLElement).closest('.med-grip');
    start.current = { y: e.clientY, id, pointer: e.pointerId, still };
  };
  const move = (e: ReactPointerEvent) => {
    const s = start.current;
    if (!s || e.pointerId !== s.pointer || s.id === 'kolpak' || s.still) return;
    const dy = e.clientY - s.y;
    if (!drag && Math.abs(dy) < 5) return;
    if (!drag) {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const row = listRef.current?.querySelector<HTMLElement>('.med-layer');
      const gap = 6;
      setDrag({ id: s.id, from: order.indexOf(s.id), dy, rowH: (row?.offsetHeight ?? 44) + gap, moved: true });
    } else setDrag({ ...drag, dy });
  };
  const up = (e: ReactPointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s || e.pointerId !== s.pointer) return;
    if (!drag) return props.onPick(s.id);
    const to = target(drag);
    setDrag(null);
    if (to === drag.from) return;
    const next = order.filter((id) => id !== drag.id);
    next.splice(to, 0, drag.id);
    update((c) => {
      const layers = relayer(c, next);
      return next.reduce((acc, id) => writePart(acc, id, { layer: layers[id] }), c);
    });
  };

  // While dragging, the others make room: rows between the old and the new place shift by one.
  const shift = (id: PartKey): number => {
    if (!drag) return 0;
    if (id === drag.id) return drag.dy;
    const i = order.indexOf(id);
    const to = target(drag);
    if (drag.from < to && i > drag.from && i <= to) return -drag.rowH;
    if (drag.from > to && i < drag.from && i >= to) return drag.rowH;
    return 0;
  };

  const setShown = (id: PartKey, on: boolean) => update((c) => writePart(c, id, { enabled: on }));
  const shownCount = allPartKeys(character).length;
  const addPart = () => {
    const x = defaultExtra(character, t('med_ownPart'));
    update((c) => ({ ...c, extras: [...(c.extras ?? []), x] }));
    props.onPick(x.id as ExtraKey);
  };

  return (
    <div className="med-list">
      {!props.partsOnly && (
        <>
          <button type="button" className="med-layer med-whole" aria-pressed={props.pick === 'whole'} onClick={() => props.onPick('whole')}>
            <Icon name="settings" size={18} className="med-whole-icon" />
            <strong className="grow">{t('med_whole')}</strong>
          </button>
          {/* «Анимации»: the temperament, its emotes and the particles, a step of its own (not to be missed). */}
          <button type="button" className="med-layer med-whole med-anim" aria-pressed={props.pick === 'anim'} onClick={() => props.onPick('anim')}>
            <Icon name="play" size={18} className="med-whole-icon" />
            <span className="grow med-anim-text">
              <strong>{t('med_anim')}</strong>
              <span className="tiny muted">{t('med_animSub')}</span>
            </span>
          </button>
        </>
      )}
      <div className="row med-list-head">
        <span className="h3">{t('med_parts')}</span>
        <InfoTip id="medParts" title={t('med_parts')} />
      </div>
      <div className="med-rows" ref={listRef}>
        {rows.map((id) => {
          const part = partOf(character, id);
          if (!part) return null;
          const extra = isExtraKey(id) ? extraOf(character, id) : undefined;
          const src = extra ? part : spriteSourcePart(character, id as BodyPartId);
          const dragging = drag?.id === id;
          return (
            <div
              key={id}
              role="button"
              tabIndex={0}
              className={`med-layer${part.enabled ? '' : ' off'}${dragging ? ' dragging' : ''}`}
              aria-pressed={props.pick === id}
              style={{ transform: `translateY(${shift(id)}px)`, transition: dragging || !drag ? undefined : 'transform 0.15s ease' }}
              onPointerDown={(e) => down(e, id)}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={() => {
                start.current = null;
                setDrag(null);
              }}
              onClick={(e) => {
                // A keyboard press picks too; a mouse press is handled on pointer-up.
                if (e.detail === 0) props.onPick(id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  props.onPick(id);
                }
              }}
            >
              {id !== 'kolpak' ? (
                <span className="med-grip" aria-hidden>
                  <Icon name="grip" size={14} />
                </span>
              ) : (
                <span className="med-grip" aria-hidden />
              )}
              <Thumb
                sprite={src.sprite}
                shape={extra || src.id === 'kolpak' ? 'thing' : src.id}
                flip={part.mirrorOf !== null}
                assets={props.assets}
                size={sizes[id] ?? { w: 1, h: 1 }}
              />
              <span className="grow med-layer-name">{extra ? extra.name || t('med_ownPart') : t(`part_${id}` as MessageKey)}</span>
              {id !== 'kolpak' && (
                <button
                  type="button"
                  className="med-eye"
                  aria-label={part.enabled ? t('med_hidePart') : t('med_showPart')}
                  title={part.enabled ? t('med_hidePart') : t('med_showPart')}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShown(id, !part.enabled);
                  }}
                >
                  <Icon name={part.enabled ? 'eye' : 'eyeClosed'} size={16} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="grow" />
      <div className="row med-list-foot">
        <Button size="sm" disabled={shownCount >= MAX_PARTS} title={shownCount >= MAX_PARTS ? t('med_partsFull', { max: MAX_PARTS }) : undefined} onClick={addPart}>
          <Icon name="plus" size={14} />
          {t('med_addPart')}
        </Button>
        <span className="grow" />
        <span className="tiny muted">{t('med_partsCount', { n: shownCount, max: MAX_PARTS })}</span>
      </div>
    </div>
  );
}
