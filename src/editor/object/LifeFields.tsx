import { useEffect, useId, useMemo, useRef } from 'react';
import type { CoordMarker } from '../../game/editor/CoordMarkers';
import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { EMOTE_NAMES } from '../../model/emotes';
import { LIMITS } from '../../model/schemas';
import { EMOTE_IDS } from '../../types/character';
import type { FloorPoint } from '../../types/interaction';
import { useStore } from '../../ui/hooks';
import { Button, Select } from '../../ui/primitives/controls';
import { round } from './SpawnSection';
import { useCoordMarkers } from './useCoordMarkers';

/** Any emote, by its name in the player's language (a rule plays it on a Матия or an NPC). */
export function EmoteField(props: { label: string; value: string; onChange(id: string): void }) {
  const { lang } = useI18n();
  const options = useMemo(
    () => EMOTE_IDS.map((id) => ({ value: id as string, label: EMOTE_NAMES[id]?.[lang] ?? id })).sort((a, b) => a.label.localeCompare(b.label, lang)),
    [lang],
  );
  return <Select<string> label={props.label} value={props.value} options={options} onChange={props.onChange} />;
}

/**
 * A route: points on the floor in order. «Ставить точки» arms clicks on the floor that add points
 * one after another until pressed again (or Esc); the route is drawn on the floor with numbers.
 */
export function RouteField(props: { label: string; value: FloorPoint[]; onChange(v: FloorPoint[]): void; game: GameSession; loop?: boolean }) {
  const { t } = useI18n();
  const id = useId();
  const { game } = props;
  const editor = useStore(game.stores.editor);
  const armed = editor.placing && editor.pickId === id;
  const latest = useRef(props);
  latest.current = props;
  useEffect(
    () => () => {
      const e = game.stores.editor.get();
      if (e.placing && e.pickId === id) game.setPlacing(null);
    },
    [game, id],
  );
  const arm = () =>
    game.setPlacing(
      (p) => {
        if (p.kind !== 'floor') return;
        const cur = latest.current;
        if (cur.value.length >= LIMITS.maxRoutePoints) return;
        cur.onChange([...cur.value, { x: round(p.x), z: round(p.z) }]);
      },
      { accept: (p) => p.kind === 'floor', tone: 'matia', id, what: 'floor' },
    );

  const pts = props.value;
  const markers: CoordMarker[] = [];
  if (pts.length > 1) markers.push({ kind: 'path', points: props.loop ? [...pts, pts[0]!] : pts, label: '', tone: 'matia' });
  pts.forEach((p, i) => markers.push({ kind: 'floor', x: p.x, z: p.z, label: String(i + 1), tone: 'matia' }));
  useCoordMarkers(game, markers);

  return (
    <div className="field">
      <span>
        {props.label}: {pts.length}
      </span>
      <div className="row-wrap">
        <Button size="sm" variant={armed ? 'accent' : 'default'} onClick={() => (armed ? game.setPlacing(null) : arm())}>
          {armed ? t('routeDone') : t('routeAdd')}
        </Button>
        {pts.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => props.onChange(pts.slice(0, -1))}>
            {t('routeUndo')}
          </Button>
        )}
        {pts.length > 0 && (
          <Button size="sm" variant="ghost" className="btn-quiet-danger" onClick={() => props.onChange([])}>
            {t('routeClear')}
          </Button>
        )}
      </div>
      {armed && <span className="tiny muted">{t('routeHint')}</span>}
    </div>
  );
}
