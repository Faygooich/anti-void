import { decorStore } from '../../app/season';
import { PhotoCorner } from '../photo/PhotoCorner';
import { GiftStickers, HomeGifts } from '../season/HomeGifts';
import { atLeast } from '../../model/season';
import { seasonArt } from '../season/seasonArt';
import { letterTops, titleSnowSvg } from '../season/titleSnow';
import { useEffect, useMemo, useRef, useState } from 'react';
import { phoneLand, touchUI } from '../../game/input/touch';
import { streamerMode } from '../../app/streamerMode';
import type { GuestbookEntry } from '../../types/room';
import { useApp } from '../../app/App';
import { CHANGELOG, changelogSeen, markChangelogSeen, type ChangelogEntry } from '../../config/changelog';
import { IS_PAGES } from '../../config/target';
import { useI18n } from '../../i18n';
import { HomeCereteel } from '../home/HomeCereteel';
import { HomeMatia } from '../home/HomeMatia';
import { HomeTurn } from '../home/HomeTurn';
import { MatiaAvatar } from '../MatiaAvatar';
import { useStore } from '../hooks';
import { usePresence } from '../motion/usePresence';
import { Button, TouchHit } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { PrefsDialog } from '../PrefsDialog';
import { openReport } from '../report/reportStore';
import { Icon } from '../icons';
import { TutorialCorner } from '../tutorial/TutorialCorner';
import { NoticeCorner } from '../notices/NoticeCorner';
import { tutorialRun } from '../../tutorial/startTutorial';
import { homeMatiaLive } from '../../game/graphics';
import { AgeAsk } from './AgeAsk';

/**
 * A screen on its side (a phone, a tablet, a short window) that is lower than the column: the whole
 * column shrinks to fit the height instead of scrolling, the way it looks on a PC, only smaller.
 * Standing up it scrolls as before. The Матия follows: she is framed by her stage's box on screen.
 */
function useFitHeight(ref: React.RefObject<HTMLDivElement | null>, off: boolean): void {
  useEffect(() => {
    // A phone on its side has its own column that fits as it is (ui/phone.css).
    if (off) return;
    const home = ref.current;
    const screen = home?.parentElement;
    if (!home || !screen) return;
    let zoom = 1;
    const fit = () => {
      const pad = parseFloat(getComputedStyle(screen).paddingTop) + parseFloat(getComputedStyle(screen).paddingBottom);
      const room = screen.clientHeight - pad;
      // Its own height at 1:1: the box on screen is already zoomed.
      const natural = home.getBoundingClientRect().height / zoom;
      const next = innerWidth > innerHeight && natural > room ? Math.max(0.4, Math.floor((room / natural) * 100) / 100) : 1;
      if (Math.abs(next - zoom) < 0.01) return;
      zoom = next;
      home.style.zoom = zoom === 1 ? '' : String(zoom);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(home);
    ro.observe(screen);
    return () => {
      ro.disconnect();
      home.style.zoom = '';
    };
  }, [ref, off]);
}

/** The last five entries (one on a phone on its side) of Anti-void's guestbook, as a quiet invitation to sign it. */
function GuestbookPreview() {
  const app = useApp();
  const { t } = useI18n();
  const [entries, setEntries] = useState<GuestbookEntry[]>([]);
  const count = useStore(phoneLand) ? 1 : 5;
  useEffect(() => {
    void app.homeGuestbook(count).then(setEntries);
  }, [app, count]);
  if (!entries.length) return null;
  return (
    <button type="button" className="card-plain gb-preview stack-sm" onClick={() => app.openGuestbook()}>
      <span className="gb-preview-title">{t('homeGuestbook')}</span>
      {entries.map((e) => (
        <span key={e.id} className="small ellipsis" style={{ display: 'block' }}>
          <strong className={e.matiaName ? 'matia-name' : undefined} style={{ fontWeight: 600 }}>{e.matiaName || e.username || t('deletedPlayer')}:</strong> {e.text || <Icon name="crayon" />}
        </span>
      ))}
    </button>
  );
}

/** "24.09.26" — how the card writes an update's date. */
function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y!.slice(2)}`;
}

/** "26w39a" for a versioned update (the version already says when), the date for the older ones. */
function updateLabel(e: ChangelogEntry): string {
  return e.version ?? shortDate(e.date);
}

/** "24 сентября 2026" / "September 24, 2026" — a day heading in the history. */
function longDate(iso: string, lang: string): string {
  const text = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${iso}T12:00:00`));
  return text.replace(/\s?г\.$/, '');
}

/** Every update, newest first, grouped by day like a commit list; a row opens to its full text. */
function ChangelogHistory() {
  const { t, lang } = useI18n();
  const [openId, setOpenId] = useState<string | null>(null);
  const days: { date: string; entries: ChangelogEntry[] }[] = [];
  for (const e of CHANGELOG) {
    const last = days[days.length - 1];
    if (last?.date === e.date) last.entries.push(e);
    else days.push({ date: e.date, entries: [e] });
  }
  return (
    <div className="whats-new-list changelog-history scroll small">
      {days.map((day) => (
        <section key={day.date} className="changelog-day">
          <span className="tiny muted changelog-day-title">{t('changelogOn', { date: longDate(day.date, lang) })}</span>
          <div className="changelog-rows">
            {day.entries.map((e) => {
              const text = e[lang];
              const open = openId === e.id;
              return (
                <div key={e.id} className="changelog-row" data-open={open}>
                  <button type="button" className="changelog-row-head" aria-expanded={open} onClick={() => setOpenId(open ? null : e.id)}>
                    <span className="grow">{text.title}</span>
                    {e.version && <span className="tiny muted">{e.version}</span>}
                    <span className="changelog-chev" aria-hidden>
                      <Icon name="chevron" />
                    </span>
                  </button>
                  {open && (
                    <div className="changelog-row-body stack-sm">
                      {text.paragraphs.map((p) => (
                        <p key={p}>{p}</p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** The newest changelog entry, pinned to the top-right corner until it is closed; all the others one click below. */
function WhatsNew(props: { open: boolean; onClose(): void }) {
  const { t, lang } = useI18n();
  const { mounted, className } = usePresence(props.open);
  const [history, setHistory] = useState(false);
  const entry = CHANGELOG[0];
  useEffect(() => {
    if (!props.open) setHistory(false);
  }, [props.open]);
  if (!mounted || !entry) return null;
  const text = entry[lang];
  return (
    <aside className={`card whats-new stack-sm ${className}`} aria-label={t('whatsNew')}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="stack-sm grow" style={{ gap: 0 }}>
          {history ? (
            <strong className="whats-new-title">{t('changelogHistory')}</strong>
          ) : (
            <>
              <span className="tiny muted">{t('updateOf', { date: updateLabel(entry) })}</span>
              <strong className="whats-new-title">{text.title}</strong>
            </>
          )}
        </div>
        <Button variant="ghost" className="btn-icon whats-new-x" onClick={props.onClose} aria-label={t('close')} title={t('close')}>
          <Icon name="close" />
        </Button>
      </div>
      {history ? (
        <ChangelogHistory />
      ) : (
        <div className="whats-new-list scroll small">
          {text.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      <button type="button" className="link-btn whats-new-more" onClick={() => setHistory(!history)}>
        {history ? `← ${t('back')}` : `${t('changelogHistory')} · ${CHANGELOG.length}`}
      </button>
    </aside>
  );
}

/** The hub: your Матия, your subspaces, entering someone else's by @id. */
export function HomeScreen() {
  const app = useApp();
  const { t } = useI18n();
  const character = useStore(app.character);
  const myMatias = useStore(app.matias);
  const others = useMemo(() => myMatias.filter((m) => m.id !== character?.id), [myMatias, character]);
  const dialog = useStore(app.dialog);
  const backend = useStore(app.backend);
  const streamer = useStore(streamerMode);
  const latest = CHANGELOG[0]?.id;
  const tutorial = useStore(tutorialRun);
  // «Живая Матия на главной» off: no Церетэл visits either.
  const homeLive = useStore(homeMatiaLive);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // «Сёрфинг Сабспейсов»: the New Year gifts jump into it
  const surfRef = useRef<HTMLSpanElement>(null);
  const homeRef = useRef<HTMLDivElement>(null);
  useFitHeight(homeRef, useStore(phoneLand));
  const phone = useStore(touchUI);
  // On a phone the card would cover the home screen, so a fresh update waits behind the «Что нового» button.
  const [newsOpen, setNewsOpen] = useState(() => !phone && latest !== undefined && changelogSeen() !== latest);
  const [newsSeen, setNewsSeen] = useState(() => latest === undefined || changelogSeen() === latest);
  // The tutorial points at things on the home screen: the card must not sit on top of them.
  useEffect(() => {
    if (tutorial) setNewsOpen(false);
  }, [tutorial]);
  const closeNews = () => {
    if (latest) markChangelogSeen(latest);
    setNewsOpen(false);
    setNewsSeen(true);
  };

  return (
    <div className="screen">
      <AgeAsk />
      <HomeTurn />
      <div ref={homeRef} className="home stack-lg center stagger">
        {app.persistence && character && <HomeMatia className="home-stage" character={character} assets={app.persistence.assets} newsUnseen={!newsSeen} others={others} onChoose={(id) => void app.chooseMatia(id)} held={!!tutorial} />}
        <HomeTitle text={t('appName')} />

        <button type="button" className="matia-chip" style={{ cursor: 'pointer' }} onClick={() => app.openMatias()}>
          {app.persistence && <MatiaAvatar character={character} assets={app.persistence.assets} className="matia-chip-avatar" />}
          <span className="muted">{t('yourMatia')}:</span>
          <strong className="matia-name" style={{ fontWeight: 500 }}>{character ? character.name : t('noMatia')}</strong>
          <span className="muted"><Icon name="chevron" /></span>
          <TouchHit />
        </button>

        <div className="stack" style={{ width: 'min(320px, 100%)' }}>
          <span ref={surfRef} className="gift-target">
            <Button variant="primary" size="big" onClick={() => app.openWorlds()}>
              {t('mySubspaces')}
            </Button>
            <GiftStickers />
          </span>
          <Button size="big" onClick={() => app.startJoin()}>
            {t('joinByHandle')}
          </Button>
        </div>

        {/* The links and, right under them, the game's Telegram and the donation page: one group. */}
        <div className="home-links">
          <div className="row-wrap" style={{ justifyContent: 'center' }}>
            <button type="button" className="link-btn" onClick={() => setSettingsOpen(true)}>
              {t('settings')}
            </button>
            <span className="muted">-</span>
            <ContactsMenu signedIn={!IS_PAGES && !!backend} />
            {!IS_PAGES && backend && (
              <>
                <span className="muted">-</span>
                <NickMenu username={backend.account.username} />
                {backend.account.role !== 'user' && !streamer && (
                  <>
                    <span className="muted">-</span>
                    <button type="button" className="link-btn" onClick={() => app.openAdmin()}>
                      {t('admin')}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          <SupportLine onDonate={() => app.openSupport()} />
        </div>
        {!IS_PAGES && <GuestbookPreview />}
        {IS_PAGES && <span className="tiny muted" style={{ maxWidth: 380, textAlign: 'center' }}>{t('pagesNote')}</span>}
      </div>

      {latest && !newsOpen && (
        <Button className="whats-new-btn float-in" onClick={() => setNewsOpen(true)}>
          {t('whatsNew')}
        </Button>
      )}
      <WhatsNew open={newsOpen} onClose={closeNews} />
      {!IS_PAGES && backend && (
        <div className="home-corners">
          <TutorialCorner key={backend.account.id} accountId={backend.account.id} />
          <NoticeCorner key={`n-${backend.account.id}`} accountId={backend.account.id} />
          <PhotoCorner key={`p-${backend.account.id}`} />
        </div>
      )}

      {!IS_PAGES && backend && <HomeGifts target={surfRef} held={!!tutorial || !!dialog || settingsOpen || (phone && newsOpen)} />}

      {!IS_PAGES && app.persistence && backend && <HomeCereteel assets={app.persistence.assets} username={backend.account.username} blocked={!!tutorial || !homeLive} />}

      <PrefsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />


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

    </div>
  );
}

/**
 * A small link on the main page that drops a menu of buttons; `children` gets `pick`, which closes the menu and runs the action.
 * `className` tells one such menu from the others (the tutorial points at the @nick one).
 */
function PopMenu(props: {
  label: string;
  className?: string;
  /** What the link shows when it is more than its label (an icon beside it), and its own class. */
  trigger?: React.ReactNode;
  buttonClass?: string;
  children(pick: (go: () => void) => void): React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('pointerdown', away);
    addEventListener('keydown', esc);
    return () => {
      removeEventListener('pointerdown', away);
      removeEventListener('keydown', esc);
    };
  }, [open]);
  const pick = (go: () => void) => {
    setOpen(false);
    go();
  };
  return (
    <span ref={root} className={`nick-menu ${props.className ?? ''}`}>
      <button type="button" className={props.buttonClass ?? 'link-btn'} aria-label={props.trigger ? props.label : undefined} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {props.trigger ?? props.label}
      </button>
      {presence.mounted && (
        <div className={`card menu-pop nick-menu-pop ${presence.className}`} role="menu">
          {props.children(pick)}
        </div>
      )}
    </span>
  );
}

/** Your @nick on the main page: a small menu - your profile or the account settings. */
function NickMenu(props: { username: string }) {
  const app = useApp();
  const { t } = useI18n();
  return (
    <PopMenu label={`@${props.username}`} className="my-nick-menu">
      {(pick) => (
        <>
          <Button variant="ghost" size="sm" role="menuitem" onClick={() => pick(() => app.openProfile(props.username))}>
            {t('myProfile')}
          </Button>
          <Button variant="ghost" size="sm" role="menuitem" onClick={() => pick(() => app.openAccount())}>
            {t('account')}
          </Button>
        </>
      )}
    </PopMenu>
  );
}

const TELEGRAM_URL = 'https://t.me/cereteel';
const DONATE_URL = 'https://boosty.to/fagooich/donate';

/** Where the author can be found: Telegram, TikTok and the donation page, each in a new tab. */
const CONTACTS = [
  { label: 'contactsTelegram', url: TELEGRAM_URL },
  { label: 'contactsTikTok', url: 'https://www.tiktok.com/@anti_void.ru/' },
  { label: 'contactsDonate', url: DONATE_URL },
] as const;

/** The game's Telegram and the donation page: a second line under the links row, in the same small text, with their icons. */
function SupportLine(props: { onDonate(): void }) {
  const { t } = useI18n();
  return (
    <nav className="support-line" aria-label={t('contacts')}>
      <a className="support-link" href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer" aria-label={t('homeTelegram')} title={t('homeTelegram')}>
        <Icon name="plane" className="support-icon support-plane" />
        <span className="support-label">{t('homeTelegram')}</span>
      </a>
      {/* «Поддержать игру»: Boosty, or right here on the site (the receipt). */}
      <PopMenu
        label={t('homeDonate')}
        className="support-pop"
        buttonClass="support-link"
        trigger={
          <>
            <Icon name="heart" className="support-icon support-heart" />
            <span className="support-label">{t('homeDonate')}</span>
          </>
        }
      >
        {(pick) => (
          <>
            <Button variant="ghost" size="sm" role="menuitem" onClick={() => pick(() => void window.open(DONATE_URL, '_blank', 'noopener,noreferrer'))}>
              {t('homeDonateBoosty')}
            </Button>
            <Button variant="ghost" size="sm" role="menuitem" className="support-site" onClick={() => pick(props.onDonate)}>
              {t('homeDonateSite')}
            </Button>
          </>
        )}
      </PopMenu>
    </nav>
  );
}

/** «Поддержка» (a note to the staff) is for signed-in players only. */
function ContactsMenu(props: { signedIn: boolean }) {
  const { t } = useI18n();
  return (
    <PopMenu label={t('contacts')}>
      {(pick) => (
        <>
          {CONTACTS.map((c) => (
            <Button key={c.url} variant="ghost" size="sm" role="menuitem" onClick={() => pick(() => void window.open(c.url, '_blank', 'noopener,noreferrer'))}>
              {t(c.label)}
            </Button>
          ))}
          {props.signedIn && (
            <Button variant="ghost" size="sm" role="menuitem" onClick={() => pick(() => openReport({ ref: { kind: 'support' } }))}>
              {t('support')}
            </Button>
          )}
        </>
      )}
    </PopMenu>
  );
}

/**
 * «Анти-пустота» over the home screen; from 4.12 the author's winter lettering of it (drawn on the
 * kit's canvas: the letters at 180 px with 1 em of room above for snow and 0.44 em below), the text
 * kept for screen readers.
 */
function HomeTitle(props: { text: string }) {
  const season = useStore(decorStore);
  const art = atLeast(season, 'title') ? seasonArt('site/title-winter') : null;
  if (art)
    return (
      <h1 className="title title-art" aria-label={props.text}>
        <img src={art} alt="" />
      </h1>
    );
  return (
    <h1 className="title">
      {props.text}
      {atLeast(season, 'winter') && <TitleSnow text={props.text} dark={season.event} amount={atLeast(season, 'tree') ? 1 : 0.7} />}
    </h1>
  );
}

/**
 * From 1.12, with the first falling snow (the pencil's stand-in for the author's winter lettering,
 * a thin layer; the full heaps from 15.12): snow lying on the tops of the title's letters (season/titleSnow.ts), laid over the
 * text exactly: the letters are drawn again on a canvas in the title's own font to find their tops.
 */
function TitleSnow(props: { text: string; dark: boolean; amount: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [snow, setSnow] = useState<{ url: string; left: number; top: number; w: number; h: number } | null>(null);
  useEffect(() => {
    const h1 = ref.current?.parentElement;
    const text = h1?.firstChild;
    if (!h1 || !text || text.nodeType !== Node.TEXT_NODE) return;
    let alive = true;
    const lay = () => {
      if (!alive) return;
      const range = document.createRange();
      range.selectNodeContents(text);
      const box = range.getBoundingClientRect();
      const own = h1.getBoundingClientRect();
      if (!box.width) return;
      const cs = getComputedStyle(h1);
      const pad = 24;
      const found = letterTops(props.text, `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, box.width + 2, box.height);
      if (!found) return;
      // room above the letters for the snow: the tops shift down by `pad`
      const tops = found.tops.map((y) => y + pad);
      const url = titleSnowSvg(tops, box.height + pad, parseFloat(cs.fontSize), 29, props.dark, props.amount);
      setSnow(url ? { url, left: box.left - own.left, top: box.top - own.top - pad, w: box.width + 2, h: box.height + pad } : null);
    };
    void document.fonts.ready.then(lay);
    const ro = new ResizeObserver(lay);
    ro.observe(h1);
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, [props.text, props.dark, props.amount]);
  return (
    <>
      <span ref={ref} hidden />
      {snow && <img className="title-snow" src={snow.url} alt="" aria-hidden style={{ left: snow.left, top: snow.top, width: snow.w, height: snow.h }} />}
    </>
  );
}
