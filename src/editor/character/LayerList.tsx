import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { SKELETON } from '../../model/skeleton';
import type { AssetStore } from '../../storage/AssetStore';
import type { BodyPartData, BodyPartId, CharacterData } from '../../types/character';
import { Icon } from '../../ui/icons';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { useAssetUrl } from '../useAssetUrl';
import { spriteSourcePart } from '../../model/character';
import type { CharacterUpdate } from './PartPanel';

/** What the editor's card shows: the whole Матия or one part. */
export type EditorPick = 'whole' | BodyPartId;

/** The usual parts, in the order of the old pills (a tie in drawing order keeps this order). */
export const LIST_PARTS: BodyPartId[] = ['hat', 'head', 'rightArm', 'torso', 'leftArm', 'leftLeg', 'rightLeg', 'tail'];

/** The most parts a Матия may have, the usual ones included (own parts come later in the update). */
export const MAX_PARTS = 12;

/** Front first: the higher the layer, the higher in the list; a tie keeps LIST_PARTS' order. */
export function layerOrder(c: CharacterData, ids: readonly BodyPartId[]): BodyPartId[] {
  return [...ids].sort((a, b) => c.parts[b].layer - c.parts[a].layer || LIST_PARTS.indexOf(a) - LIST_PARTS.indexOf(b));
}

/**
 * New layers for parts in this order (front first): one step apart from the back up, except a pair
 * (two arms, two legs) that stood on one layer and still stand side by side: they keep sharing it,
 * so the arm nearer the viewer is not suddenly always the left one.
 */
export function relayer(c: CharacterData, order: readonly BodyPartId[]): Record<BodyPartId, number> {
  const out = {} as Record<BodyPartId, number>;
  let layer = 0;
  const back = [...order].reverse();
  back.forEach((id, i) => {
    const prev = back[i - 1];
    const tied = prev && SKELETON[id].pair === prev && c.parts[id].layer === c.parts[prev].layer;
    if (!tied) layer += 1;
    out[id] = layer;
  });
  return out;
}

/** The white shape a part has before it gets a picture, drawn small for its row. */
const GLYPH: Record<BodyPartId, React.ReactNode> = {
  head: <circle cx="12" cy="12" r="7.5" />,
  hat: <path d="M3.5 16 Q4.5 5.5 12 5.5 Q19.5 5.5 20.5 16 Q12 12.5 3.5 16 Z" />,
  torso: <rect x="7" y="3" width="10" height="18" rx="4.5" />,
  leftArm: <rect x="10" y="2.5" width="4" height="19" rx="2" transform="rotate(10 12 12)" />,
  rightArm: <rect x="10" y="2.5" width="4" height="19" rx="2" transform="rotate(-10 12 12)" />,
  leftLeg: <rect x="9.5" y="2.5" width="5" height="19" rx="2.5" />,
  rightLeg: <rect x="9.5" y="2.5" width="5" height="19" rx="2.5" />,
  tail: <path d="M5 20.5 Q15.5 21 16 9 Q16.3 5.5 19.5 6.5 L19 9 Q18.5 8.5 18.3 10 Q17.8 23 5 23 Z" />,
  kolpak: <path d="M6 20 L12.5 3.5 L18 20 Q12 17.5 6 20 Z" />,
};

function Thumb(props: { character: CharacterData; id: BodyPartId; assets: AssetStore }) {
  const src = spriteSourcePart(props.character, props.id);
  const url = useAssetUrl(props.assets, src.sprite.assetId);
  const flip = props.character.parts[props.id].mirrorOf !== null;
  return (
    <span className="med-thumb" aria-hidden>
      {url ? (
        <img src={url} alt="" style={flip ? { transform: 'scaleX(-1)' } : undefined} />
      ) : (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="#fff" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
          {GLYPH[props.id]}
        </svg>
      )}
    </span>
  );
}

/**
 * The left column: «Матия Целиком» on top, then the parts in drawing order (front first). A press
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
  whole: React.ReactNode;
}) {
  const { t } = useI18n();
  const { character, update } = props;
  const order = layerOrder(character, LIST_PARTS);
  const rows = props.kolpak ? order.flatMap((id) => (id === 'head' ? (['kolpak', id] as BodyPartId[]) : [id])) : order;
  const [drag, setDrag] = useState<{ id: BodyPartId; from: number; dy: number; rowH: number; moved: boolean } | null>(null);
  const start = useRef<{ y: number; id: BodyPartId; pointer: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const target = (d: NonNullable<typeof drag>) => Math.max(0, Math.min(order.length - 1, d.from + Math.round(d.dy / d.rowH)));

  const down = (e: ReactPointerEvent, id: BodyPartId) => {
    if (e.button !== 0) return;
    start.current = { y: e.clientY, id, pointer: e.pointerId };
  };
  const move = (e: ReactPointerEvent) => {
    const s = start.current;
    if (!s || e.pointerId !== s.pointer || s.id === 'kolpak') return;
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
      const parts = { ...c.parts };
      for (const id of next) parts[id] = { ...parts[id], layer: layers[id] };
      return { ...c, parts };
    });
  };

  // While dragging, the others make room: rows between the old and the new place shift by one.
  const shift = (id: BodyPartId): number => {
    if (!drag) return 0;
    if (id === drag.id) return drag.dy;
    const i = order.indexOf(id);
    const to = target(drag);
    if (drag.from < to && i > drag.from && i <= to) return -drag.rowH;
    if (drag.from > to && i < drag.from && i >= to) return drag.rowH;
    return 0;
  };

  const setShown = (id: BodyPartId, on: boolean) => update((c) => ({ ...c, parts: { ...c.parts, [id]: { ...c.parts[id], enabled: on } as BodyPartData } }));
  const shownCount = LIST_PARTS.length;

  return (
    <div className="med-list">
      <button type="button" className="med-layer med-whole" aria-pressed={props.pick === 'whole'} onClick={() => props.onPick('whole')}>
        <span className="med-thumb med-thumb-whole" aria-hidden>
          {props.whole}
        </span>
        <strong className="grow">{t('med_whole')}</strong>
      </button>
      <div className="row med-list-head">
        <span className="h3">{t('med_parts')}</span>
        <InfoTip id="medParts" title={t('med_parts')} />
      </div>
      <div className="med-rows" ref={listRef}>
        {rows.map((id) => {
          const part = character.parts[id];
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
              <Thumb character={character} id={id} assets={props.assets} />
              <span className="grow med-layer-name">{t(`part_${id}` as MessageKey)}</span>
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
        <span className="tiny muted">{t('med_partsCount', { n: shownCount, max: MAX_PARTS })}</span>
      </div>
    </div>
  );
}
