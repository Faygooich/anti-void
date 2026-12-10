import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameSession } from '../../game/GameSession';
import { accentVars, editorColors } from '../../game/editor/editorColors';
import { useI18n } from '../../i18n';
import { CONDITIONS } from '../../interaction/conditions';
import type { LogicLine } from '../../network/RoomClient';
import type { SubspaceObject } from '../../types/subspace';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { Button } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { Store } from '../../utils/emitter';
import { useRoomObjects } from './LogicPickers';

/** The log is open (it stays open out of the editor, to watch the rules while playing). */
export const logicLogOpen = new Store(false);

/** The authority's time, re-read a few times a second while something counts down. */
function useTicking(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** What came of a rule, in words: "сработало", "не прошло условие 2 (значение переменной)"... */
function useOutcome() {
  const { t } = useI18n();
  return (line: LogicLine, obj: SubspaceObject | undefined): string => {
    switch (line.outcome) {
      case 'failed': {
        if (line.condition === undefined || line.condition < 0) return t('log_failedAny');
        const c = obj?.rules.find((r) => r.id === line.ruleId)?.conditions[line.condition];
        return `${t('log_failed', { n: line.condition + 1 })}${c ? ` (${c.not ? `${t('condNot')} ` : ''}${t(CONDITIONS[c.type].label)})` : ''}`;
      }
      default:
        return t(`log_${line.outcome}`);
    }
  };
}

/**
 * The editor's logic log, at the bottom of the screen: every rule that heard its trigger, and
 * what came of it (fired, "иначе", which condition failed, cooldown, a signal too deep...). A click
 * on a line opens its object in the editor.
 */
export function LogicLogPanel(props: { game: GameSession; embedded?: boolean }) {
  const { t } = useI18n();
  const { game } = props;
  const client = game.session.client;
  const lines = useStore(client.logicLog);
  const waits = useStore(client.logicWaits);
  const now = useTicking(waits.length > 0);
  const editor = useStore(game.stores.editor);
  const accent = useStore(editorColors).accent;
  const objects = useRoomObjects(game);
  const list = useRef<HTMLDivElement>(null);
  const outcome = useOutcome();

  // The newest line is at the bottom and stays in view, unless the log was scrolled up to read.
  const stuck = useRef(true);
  useEffect(() => {
    const el = list.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const byId = new Map(objects.map((o) => [o.id, o]));
  const nameOf = (id: string | undefined) => (id ? (byId.get(id)?.name ?? t('log_unknownObject')) : '');
  const ruleOf = (obj: SubspaceObject | undefined, ruleId: string | null) => {
    if (!obj || !ruleId) return '';
    const i = obj.rules.findIndex((r) => r.id === ruleId);
    if (i < 0) return '';
    return obj.rules[i]!.name || `#${i + 1}`;
  };

  return (
    <section className={props.embedded ? 'logic-log logic-log-embedded' : 'logic-log card float-in'} style={accentVars(accent) as CSSProperties} aria-label={t('logTitle')}>
      <div className="row">
        <strong className="small grow field-label">
          {t('logTitle')}
          <InfoTip id="logicLog" />
        </strong>
        {lines.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => client.logicLog.set([])}>
            {t('logClear')}
          </Button>
        )}
        {!props.embedded && (
          <Button size="sm" variant="ghost" className="btn-icon" aria-label={t('close')} title={t('close')} onClick={() => logicLogOpen.set(false)}>
            <Icon name="close" />
          </Button>
        )}
      </div>
      {waits.length > 0 && (
        <div className="logic-log-waits tiny">
          <span className="muted">{t('logWaiting')}:</span>
          {waits.slice(0, 6).map((w, i) => {
            const obj = byId.get(w.objectId);
            const rule = ruleOf(obj, w.ruleId);
            return (
              <span key={i} className="logic-log-wait">
                {nameOf(w.objectId)}
                {rule && ` › ${rule}`} <strong>{Math.max(0, Math.ceil((w.at - now) / 1000))} с</strong>
              </span>
            );
          })}
          {waits.length > 6 && <span className="muted">+{waits.length - 6}</span>}
        </div>
      )}
      <div
        className="logic-log-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {lines.length === 0 && <span className="tiny muted">{t('logEmpty')}</span>}
        {lines.map((line) => {
          const obj = byId.get(line.objectId);
          const rule = ruleOf(obj, line.ruleId);
          const bad = line.outcome === 'depth' || line.outcome === 'budget' || line.outcome === 'far';
          return (
            <button
              key={line.seq}
              type="button"
              className="logic-log-line"
              data-outcome={line.outcome}
              data-bad={bad || undefined}
              style={{ paddingLeft: 8 + Math.min(line.depth, 8) * 10 }}
              disabled={!editor.active || !obj}
              onClick={() => obj && game.select(obj.id)}
            >
              <span className="tiny muted logic-log-time">{clock(line.at)}</span>
              <span className="logic-log-text">
                <strong>{nameOf(line.objectId)}</strong>
                {rule && <span className="muted"> › {rule}</span>}
                {line.signal !== undefined && line.outcome !== 'depth' && <span className="muted"> ← {t('log_fromSignal', { name: line.signal || '?', from: nameOf(line.from) })}</span>}
                {line.signal !== undefined && line.outcome === 'depth' && <span className="muted"> ← «{line.signal}»</span>}
                <span>: {outcome(line, obj)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
