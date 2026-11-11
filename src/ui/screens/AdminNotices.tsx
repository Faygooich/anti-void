import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { NOTICE_LIMITS, type NoticeAdminView, type NoticeAudience } from '../../model/notices';
import { NoticeText, toggleBold } from '../notices/NoticeText';
import { Button, Note, NumberField, Select, Toggle } from '../primitives/controls';
import { leftText } from '../timeLeft';
import '../notices/notices.css';

type Term = '1' | '24' | '72' | '168' | '744' | 'own';
const TERMS: readonly Term[] = ['1', '24', '72', '168', '744', 'own'];

/**
 * The admin's timed notifications on the home screen («#?!» in the corner): a new one (text, for
 * whom, how long, gone after reading) and the live ones, each with «Снять».
 */
export function AdminNotices() {
  const app = useApp();
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [audience, setAudience] = useState<NoticeAudience>('all');
  const [minHours, setMinHours] = useState(10);
  const [target, setTarget] = useState('');
  const [term, setTerm] = useState<Term>('24');
  const [ownHours, setOwnHours] = useState(12);
  const [once, setOnce] = useState(false);
  const [live, setLive] = useState<NoticeAdminView[]>([]);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  const bold = () => {
    const el = area.current;
    if (!el) return;
    const next = toggleBold(text, el.selectionStart, el.selectionEnd);
    if (next.text.length > NOTICE_LIMITS.text) return;
    setText(next.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.from, next.to);
    });
  };

  const load = useCallback(async () => {
    const api = app.adminApi();
    if (api) setLive(await api.adminNotices().catch(() => []));
  }, [app]);
  useEffect(() => void load(), [load]);

  const post = async () => {
    const api = app.adminApi();
    if (!api || !text.trim() || busy) return;
    setError(null);
    setBusy(true);
    try {
      await api.adminPostNotice({
        text,
        audience,
        minHours: audience === 'played' ? minHours : undefined,
        target: audience === 'user' ? target : undefined,
        hours: term === 'own' ? ownHours : Number(term),
        dismissOnRead: once,
      });
      setText('');
      await load();
    } catch (e) {
      setError((e as { code?: string }).code === 'notFound' ? 'noticesNoPlayer' : 'somethingWrong');
    } finally {
      setBusy(false);
    }
  };

  const whom = (n: NoticeAdminView) =>
    n.audience === 'all' ? t('noticesForAll') : n.audience === 'tutorial' ? t('noticesForTutorial') : n.audience === 'played' ? t('noticesForPlayedN', { hours: n.minHours ?? 0 }) : `@${n.target ?? '?'}`;

  return (
    <div className="stack">
      <div className="stack-sm">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="h3">{t('noticesNew')}</span>
          <div className="notice-format">
            <Button size="sm" variant="ghost" title={t('noticesBold')} aria-label={t('noticesBold')} onMouseDown={(e) => e.preventDefault()} onClick={bold}>
              {t('noticesBoldLetter')}
            </Button>
          </div>
        </div>
        <textarea
          ref={area}
          className="input"
          rows={4}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.code === 'KeyB') {
              e.preventDefault();
              bold();
            }
          }} maxLength={NOTICE_LIMITS.text} value={text} placeholder={t('noticesTextHint')} aria-label={t('noticesText')} onChange={(e) => setText(e.target.value)} />
        <span className="tiny muted">{t('noticesLinksHint')}</span>
      </div>
      <div className="row-wrap" style={{ alignItems: 'flex-end' }}>
        <Select<NoticeAudience>
          label={t('noticesFor')}
          value={audience}
          onChange={setAudience}
          options={[
            { value: 'all', label: t('noticesForAll') },
            { value: 'played', label: t('noticesForPlayed') },
            { value: 'user', label: t('noticesForUser') },
            { value: 'tutorial', label: t('noticesForTutorial') },
          ]}
        />
        {audience === 'played' && <NumberField label={t('noticesMinHours')} value={minHours} min={0} max={100000} step={1} onChange={setMinHours} />}
        {audience === 'user' && (
          <label className="field">
            <span>{t('noticesNick')}</span>
            <input className="input notice-nick" value={target} placeholder="@nick" onChange={(e) => setTarget(e.target.value)} />
          </label>
        )}
        <Select<Term> label={t('noticesTerm')} value={term} onChange={setTerm} options={TERMS.map((v) => ({ value: v, label: t(`noticesTerm_${v}` as MessageKey) }))} />
        {term === 'own' && <NumberField label={t('noticesOwnHours')} value={ownHours} min={0.1} max={NOTICE_LIMITS.maxHours} step={1} onChange={setOwnHours} />}
      </div>
      <Toggle label={t('noticesOnce')} checked={once} onChange={setOnce} />
      {error && <Note tone="error">{t(error)}</Note>}
      <div className="row">
        <Button variant="primary" disabled={!text.trim() || busy || (audience === 'user' && !target.trim())} onClick={() => void post()}>
          {t('noticesPost')}
        </Button>
      </div>

      <hr className="divider" />
      <span className="h3">{t('noticesLive')}</span>
      {live.length === 0 && <span className="small muted">{t('noticesNone')}</span>}
      <div className="world-list scroll">
        {live.map((n) => (
          <div key={n.id} className="world-row admin-notice">
            <div className="stack-sm grow" style={{ gap: 4, minWidth: 0 }}>
              <span className="notice-text small">
                <NoticeText text={n.text} />
              </span>
              <span className="tiny muted">
                {whom(n)} · {t('noticesLeft', { left: leftText(n.expiresAt - Date.now(), t) })}
                {n.dismissOnRead ? ` · ${t('noticesOnceShort')}` : ''} · @{n.author}
              </span>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void app.adminApi()?.adminEndNotice(n.id).then(load, load)}>
              {t('noticesTakeDown')}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
