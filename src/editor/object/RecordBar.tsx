import { useEffect, useRef } from 'react';
import { useApp } from '../../app/App';
import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { recordedSteps } from '../../interaction/recording';
import { LIMITS } from '../../model/schemas';
import type { InteractionRule } from '../../types/interaction';
import type { RoomAmbience, SubspaceObject, ThingObject } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import { Button } from '../../ui/primitives/controls';
import { Store } from '../../utils/emitter';
import type { RecordBranch } from './RuleBuilder';

interface Recording {
  objectId: string;
  ruleId: string;
  branch: RecordBranch;
  /** The room as it was when the recording began: what the objects go back to at the end. */
  objects: SubspaceObject[];
  ambience: RoomAmbience;
}

/** A recording under way: the owner is doing in the room what the rule will do. */
export const recording = new Store<Recording | null>(null);

export function startRecording(game: GameSession, objectId: string, ruleId: string, branch: RecordBranch): void {
  const s = game.session.client.state.subspace;
  recording.set({ objectId, ruleId, branch, objects: structuredClone(s.objects), ambience: structuredClone(s.ambience) });
}

type ObjectUpdate = (id: string, fn: (o: ThingObject) => ThingObject) => void;

/**
 * The bar shown while recording, at the top of the screen. Stop: every change made since becomes a
 * step of the rule, and the room goes back to how it was. Cancel: nothing is kept as steps, and
 * the room still goes back.
 */
export function RecordBar(props: { game: GameSession; update: ObjectUpdate }) {
  const { t } = useI18n();
  const app = useApp();
  const rec = useStore(recording);
  const client = props.game.session.client;
  const latest = useRef(props.update);
  latest.current = props.update;

  // Leaving the editor in the middle of a recording drops it (what was done stays as it is).
  useEffect(() => () => recording.set(null), []);

  if (!rec) return null;

  /** Puts every object (and the ambience) back as it was when the recording began, but `skip`. */
  const restore = (skip?: string) => {
    // A slider still waiting to send goes first, so it can't land after the room is put back.
    client.history.events.emit('flush', undefined);
    const state = client.state;
    client.history.together(() => {
      for (const was of rec.objects) {
        if (was.id === skip) continue;
        const is = state.getObject(was.id);
        if (!is) client.createObject(was);
        else if (JSON.stringify(is) !== JSON.stringify(was)) client.updateObject(was);
      }
      if (JSON.stringify(state.subspace.ambience) !== JSON.stringify(rec.ambience)) client.setAmbience(rec.ambience);
    });
  };

  const stop = () => {
    const s = client.state.subspace;
    const steps = recordedSteps(rec.objectId, rec.objects, s.objects, rec.ambience, s.ambience);
    const was = rec.objects.find((o) => o.id === rec.objectId);
    recording.set(null);
    if (!steps.length || !was) {
      restore();
      return app.notify('recordNothing');
    }
    // The rule's own object goes back as it was, with the new steps in its rule: one edit, not two.
    restore(was.id);
    let cut = false;
    const done: SubspaceObject = {
      ...was,
      rules: was.rules.map((r): InteractionRule => {
        if (r.id !== rec.ruleId) return r;
        const list = [...(r[rec.branch] ?? []), ...steps];
        cut = list.length > LIMITS.maxActions;
        return { ...r, [rec.branch]: list.slice(0, LIMITS.maxActions) };
      }),
    };
    if (!client.state.getObject(was.id)) client.createObject(done);
    // A group has no form that holds a draft: its rule goes straight to the room.
    else if (done.kind === 'group') client.updateObject(done);
    else latest.current(was.id, () => done);
    app.notify(cut ? 'recordCut' : 'recordDone', { n: steps.length });
  };

  const cancel = () => {
    restore();
    recording.set(null);
  };

  return (
    <div className="record-bar card float-in" role="status">
      <span className="rec-dot rec-dot-live" aria-hidden />
      <div className="grow record-bar-text">
        <strong className="small">{t('recordOn')}</strong>
        <span className="tiny muted">{t('recordOnHint')}</span>
      </div>
      <Button variant="ghost" onClick={cancel}>
        {t('cancel')}
      </Button>
      <Button variant="primary" onClick={stop}>
        <span className="rec-stop" aria-hidden /> {t('recordStop')}
      </Button>
    </div>
  );
}
