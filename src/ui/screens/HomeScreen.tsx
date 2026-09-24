import { useEffect, useMemo, useState } from 'react';
import type { GuestbookEntry } from '../../types/room';
import { useApp } from '../../app/App';
import { CHANGELOG, changelogSeen, markChangelogSeen } from '../../config/changelog';
import { IS_PAGES } from '../../config/target';
import { CharacterStage } from '../../editor/character/CharacterStage';
import { useI18n } from '../../i18n';
import { createDefaultCharacter } from '../../model/character';
import { useStore } from '../hooks';
import { usePresence } from '../motion/usePresence';
import { Button } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';

/** The last few entries of Anti-void's guestbook, as a quiet invitation to sign it. */
function GuestbookPreview() {
  const app = useApp();
  const { t } = useI18n();
  const [entries, setEntries] = useState<GuestbookEntry[]>([]);
  useEffect(() => {
    void app.homeGuestbook(3).then(setEntries);
  }, [app]);
  if (!entries.length) return null;
  return (
    <button type="button" className="card-plain gb-preview stack-sm" onClick={() => app.openGuestbook()}>
      <span className="tiny muted">{t('homeGuestbook')}</span>
      {entries.map((e) => (
        <span key={e.id} className="small ellipsis" style={{ display: 'block' }}>
          <strong style={{ fontWeight: 600 }}>{e.matiaName || e.username}:</strong> {e.text || '🖍'}
        </span>
      ))}
    </button>
  );
}

/** The newest changelog entry, pinned to the top-right corner until it is closed. */
function WhatsNew(props: { open: boolean; onClose(): void }) {
  const { t, lang } = useI18n();
  const { mounted, className } = usePresence(props.open);
  const entry = CHANGELOG[0];
  if (!mounted || !entry) return null;
  const text = entry[lang];
  const [y, m, d] = entry.date.split('-');
  return (
    <aside className={`card whats-new stack-sm ${className}`} aria-label={t('whatsNew')}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="stack-sm grow" style={{ gap: 0 }}>
          <span className="tiny muted">{t('updateOf', { date: `${d}.${m}.${y!.slice(2)}` })}</span>
          <strong style={{ fontWeight: 600 }}>{text.title}</strong>
        </div>
        <Button variant="ghost" className="btn-icon whats-new-x" onClick={props.onClose} aria-label={t('close')} title={t('close')}>
          ✕
        </Button>
      </div>
      <div className="whats-new-list scroll small">
        {text.paragraphs.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
    </aside>
  );
}

/** The hub: your Матия, your subspaces, entering someone else's by @id. */
export function HomeScreen() {
  const app = useApp();
  const { t, lang, setLang, matias } = useI18n();
  const character = useStore(app.character);
  const dialog = useStore(app.dialog);
  const backend = useStore(app.backend);
  const ghost = useMemo(() => createDefaultCharacter(t('defaultMatiaName')), [t]);
  const latest = CHANGELOG[0]?.id;
  const [newsOpen, setNewsOpen] = useState(() => latest !== undefined && changelogSeen() !== latest);
  const closeNews = () => {
    if (latest) markChangelogSeen(latest);
    setNewsOpen(false);
  };

  return (
    <div className="screen">
      <div className="home stack-lg center stagger">
        {app.persistence && <CharacterStage className="home-stage" character={character ?? ghost} assets={app.persistence.assets} demo="idle" emote={null} />}
        <div className="stack-sm center">
          <h1 className="title">{t('appName')}</h1>
          <span className="muted">{t('tagline')}</span>
        </div>

        <button type="button" className="matia-chip" style={{ cursor: 'pointer' }} onClick={() => app.openMatias()}>
          <span className="avatar" aria-hidden />
          <span className="muted">{t('yourMatia')}:</span>
          <strong style={{ fontWeight: 500 }}>{character ? character.name : t('noMatia')}</strong>
          <span className="muted">›</span>
        </button>

        <div className="stack" style={{ width: 'min(320px, 100%)' }}>
          <Button variant="primary" size="big" onClick={() => app.openWorlds()}>
            {t('mySubspaces')}
          </Button>
          <Button size="big" onClick={() => app.startJoin()}>
            {t('joinByHandle')}
          </Button>
        </div>

        <div className="row-wrap" style={{ justifyContent: 'center' }}>
          <button type="button" className="link-btn" onClick={() => app.openMatias()}>
            {t('myMatias')}
          </button>
          <span className="muted">·</span>
          <button type="button" className="link-btn" onClick={() => app.dialog.set({ kind: 'about' })}>
            {t('aboutMatia')}
          </button>
          {latest && (
            <>
              <span className="muted">·</span>
              <button type="button" className="link-btn" aria-expanded={newsOpen} onClick={() => (newsOpen ? closeNews() : setNewsOpen(true))}>
                {t('whatsNew')}
              </button>
            </>
          )}
          <span className="muted">·</span>
          <button type="button" className="link-btn" onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}>
            {t('langSwitch')}
          </button>
          {!IS_PAGES && backend && (
            <>
              <span className="muted">·</span>
              <button type="button" className="link-btn" onClick={() => app.openGuestbook()}>
                {t('homeGuestbook')}
              </button>
              <span className="muted">·</span>
              <button type="button" className="link-btn" onClick={() => app.openAccount()} title={t('account')}>
                @{backend.account.username}
              </button>
              {backend.account.role !== 'user' && (
                <>
                  <span className="muted">·</span>
                  <button type="button" className="link-btn" onClick={() => app.openAdmin()}>
                    {t('admin')}
                  </button>
                </>
              )}
            </>
          )}
        </div>
        {!IS_PAGES && <GuestbookPreview />}
        {IS_PAGES && <span className="tiny muted" style={{ maxWidth: 380, textAlign: 'center' }}>{t('pagesNote')}</span>}
      </div>

      <WhatsNew open={newsOpen} onClose={closeNews} />

      <Dialog open={dialog?.kind === 'draft'} onClose={() => app.closeDialog()} label={t('draftFound')}>
        <div className="stack">
          <h2 className="h2">{t('draftFound')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {t('draftFoundText')}
          </p>
          <div className="row-wrap">
            <Button variant="primary" onClick={() => app.continueDraft()}>
              {t('continue')}
            </Button>
            <Button variant="ghost" onClick={() => void app.deleteDraft()}>
              {t('deleteDraft')}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'about'} onClose={() => app.closeDialog()} label={t('aboutMatia')}>
        <div className="stack">
          <h2 className="h2">{t('aboutMatia')}</h2>
          <p style={{ margin: 0 }}>{t('aboutMatiaText')}</p>
          <p className="small muted" style={{ margin: 0 }}>
            {t('declensionLine')} — {matias(1)}, {matias(3)}, {matias(5)}
          </p>
          <div>
            <Button onClick={() => app.closeDialog()}>{t('close')}</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
