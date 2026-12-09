import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n, type MessageKey } from '../../i18n';
import { LIMITS } from '../../model/schemas';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import type { GuestbookDraft, GuestbookEntry } from '../../types/room';
import { DropZone } from '../dnd';
import { Button, Note, Select } from '../primitives/controls';
import { Icon } from '../icons';
import { DrawingEditor, type DrawingEditorHandle } from '../drawing/DrawingEditor';
import { useLeaveGuard } from '../drawing/leaveGuard';
import { UserLink } from '../profile/UserLink';
import { MentionText } from '../links/AtLink';
import { renderPortrait } from './portrait';
import { useAuthorLooks, type AuthorLook } from './looks';
import { AvatarPicture, frameExtra } from '../profile/AvatarPicture';
import { EmptyDoodle } from '../sketch/EmptyDoodle';
import { ReportFlag } from '../report/ReportDialog';

/** A guestbook drawing's canvas as shown, px (the PNG is twice that; entries show it this size). */
const DRAWING_W = 240;
const DRAWING_H = 144;

function when(iso: string, lang: 'ru' | 'en'): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function Entry(props: { entry: GuestbookEntry; look: AuthorLook | null | undefined; assets: AssetStore; canDelete: boolean; onDelete(): void; onVisit(handle: string): void; reportBook: string | null }) {
  const { t, lang } = useI18n();
  const e = props.entry;
  const look = props.look;
  // Only without a look (no server, a deleted account) the portrait it was written with.
  const portrait = useAssetUrl(props.assets, look === null ? e.portrait : null);
  const drawing = useAssetUrl(props.assets, e.drawing);
  // An erased account's entry stays, without a name.
  const who = e.matiaName || e.username || t('deletedPlayer');
  const letter = <span>{who.slice(0, 1).toUpperCase()}</span>;
  return (
    <article className="gb-entry">
      {look === null ? (
        <div className="gb-portrait" aria-hidden>
          {portrait ? <img src={portrait} alt="" /> : letter}
        </div>
      ) : (
        // The author's avatar and frame from their profile, as they are now (empty while asked for).
        <div className="pf-avatar gb-avatar" data-shape={look?.avatar.shape} style={{ ['--frame-extra' as string]: look ? frameExtra(look.frame) : 0 }} aria-hidden>
          {look && (
            <AvatarPicture
              avatar={look.avatar}
              frame={look.frame}
              assets={props.assets}
              fallback={<span className={`world-icon pf-avatar-matia${look.pixelArt ? ' pixelated' : ''}`}>{look.face ? <img src={look.face} alt="" /> : letter}</span>}
            />
          )}
        </div>
      )}
      <div className="stack-sm grow" style={{ minWidth: 0, gap: 4 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <strong className={e.matiaName ? 'matia-name' : undefined}>{who}</strong>
          <UserLink username={e.username} />
          <span className="tiny muted grow">{when(e.createdAt, lang)}</span>
          {props.reportBook && <ReportFlag ask={{ ref: { kind: 'guestbook', book: props.reportBook, entry: e.id }, name: e.username }} />}
          {props.canDelete && (
            <button type="button" className="link-btn tiny btn-quiet-danger" onClick={props.onDelete}>
              {t('remove')}
            </button>
          )}
        </div>
        {/* User text: always a text node, never HTML. */}
        {e.text && (<p className="gb-text"><MentionText text={e.text} /></p>)}
        {drawing && <img className="gb-drawing" src={drawing} alt={t('gbDrawing')} />}
        {e.link && (
          <div>
            <Button size="sm" variant="ghost" onClick={() => props.onVisit(e.link!)}>
              {t('gbVisitBack', { handle: `@${e.link}` })}
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

/**
 * A guestbook, old-web style: entries with the guest's Матия portrait, a doodle and a "come
 * visit me back" link, newest first; a form to sign it. Shared by subspace guestbooks and the
 * one on Anti-void's main page.
 */
export interface GuestbookViewHandle {
  /** Leaves the book: at once, or after asking when a drawing or a text is unsent. */
  leave(then: () => void): void;
}

type GuestbookViewProps = {
  entries: GuestbookEntry[];
  assets: AssetStore;
  /** The server the book lives on: its authors' avatars come from there (none: their old portraits). */
  serverUrl: string | null;
  selfId: string | null;
  canModerate: boolean;
  /** Null: reading only (not signed in / book closed), with this note. */
  canWrite: boolean;
  readOnlyNote?: MessageKey;
  character: CharacterData | null;
  /** The book a complaint about an entry names (its subspace's id, or 'home'); none: no flags (no account, no server). */
  reportBook?: string | null;
  /** Your own subspaces' @handles, for the "visit me back" link. */
  myHandles: string[];
  onPost(draft: GuestbookDraft): Promise<MessageKey | null>;
  onDelete(id: string): void;
  onVisit(handle: string): void;
  /** Shown with the drawing when it is open over the whole screen (the room's chat). */
  drawingExtra?: ReactNode;
  /** Whether an entry is being written right now (a text, the drawing open, the text field in use). */
  onComposing?(on: boolean): void;
};

export const GuestbookView = forwardRef<GuestbookViewHandle, GuestbookViewProps>(function GuestbookView(props, ref) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const looks = useAuthorLooks(props.serverUrl, props.entries.map((e) => e.authorId), props.assets);
  const [drawingOn, setDrawingOn] = useState(false);
  /** A picture dropped on the form: it goes into the drawing. */
  const [dropped, setDropped] = useState<File | null>(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'calm' | 'error'; key: MessageKey } | null>(null);
  const pad = useRef<DrawingEditorHandle>(null);
  // An unsent drawing (kept even while «Нарисовать» is off) or text is asked about before it is lost.
  const guard = useLeaveGuard(() => (pad.current && !pad.current.isEmpty() ? 'drawing' : text.trim() ? 'entry' : null));
  useImperativeHandle(ref, () => ({ leave: guard.leave }));
  const [typing, setTyping] = useState(false);
  const composing = props.canWrite && (drawingOn || typing || text.trim() !== '');
  const onComposing = props.onComposing;
  useEffect(() => onComposing?.(composing), [composing, onComposing]);

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const portraitBlob = props.character ? await renderPortrait(props.character, props.assets) : null;
      const drawingBlob = drawingOn ? await pad.current?.toBlob() : null;
      if (!text.trim() && !drawingBlob) return setMessage({ tone: 'error', key: 'gbEmpty' });
      const portrait = portraitBlob ? (await props.assets.importFile(portraitBlob, 'portrait.png', 'image')).id : null;
      const drawing = drawingBlob ? (await props.assets.importFile(drawingBlob, 'drawing.png', 'image')).id : null;
      const error = await props.onPost({ text: text.trim(), portrait, drawing, link: link || null });
      if (error) return setMessage({ tone: 'error', key: error });
      setText('');
      pad.current?.reset();
      setDrawingOn(false);
      setDropped(null);
      setMessage({ tone: 'calm', key: 'gbThanks' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      {/* An empty book says so over its form, with a drawing; the first entry takes its place. */}
      {props.entries.length === 0 && (
        <EmptyDoodle kind="book" inline>
          {t('gbEmptyBook')}
        </EmptyDoodle>
      )}
      {props.canWrite ? (
        <DropZone
          className="gb-form stack-sm"
          kinds={['image']}
          hint={t('dropImage')}
          onFiles={([f]) => {
            setDrawingOn(true);
            setDropped(f!);
          }}
          onReject={() => setMessage({ tone: 'error', key: 'imageUnreadable' })}
        >
          <textarea
            className="input"
            rows={3}
            value={text}
            maxLength={LIMITS.maxGuestbookText}
            placeholder={t('gbPlaceholder')}
            aria-label={t('gbPlaceholder')}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
          />
          {/* Under the text it counts, not by the button (a drawing may stand between them). */}
          <span className="tiny muted gb-count" style={{ textAlign: 'right', marginTop: -6 }}>
            {text.length}/{LIMITS.maxGuestbookText}
          </span>
          {/* Put away with ✕, the drawing is only hidden: opened again, it is all there. */}
          <DrawingEditor ref={pad} width={DRAWING_W} height={DRAWING_H} lockAspect={false} canvasMax={DRAWING_W * 2} image={dropped} fullscreenExtra={props.drawingExtra} hidden={!drawingOn} />
          {props.myHandles.length > 0 && (
            <Select<string>
              label={t('gbLink')}
              value={link}
              options={[{ value: '', label: t('gbNoLink') }, ...props.myHandles.map((h) => ({ value: h, label: `@${h}` }))]}
              onChange={setLink}
            />
          )}
          <div className="row">
            <Button variant="primary" disabled={busy} onClick={() => void submit()}>
              {busy ? t('imageProcessing') : t('gbSign')}
            </Button>
            {/* The author's layout: «Нарисовать рисунок» by the send button opens the drawing; ✕ in its place puts it away. */}
            {drawingOn ? (
              <Button
                variant="ghost"
                className="btn-icon gb-draw-close"
                onClick={() => {
                  setDrawingOn(false);
                  setDropped(null);
                }}
                title={t('gbDrawClose')}
                aria-label={t('gbDrawClose')}
              >
                <Icon name="close" />
              </Button>
            ) : (
              <Button className="gb-draw-open" onClick={() => setDrawingOn(true)}>
                <Icon name="crayon" /> {t('gbDrawOpen')}
              </Button>
            )}
          </div>
          {message && <Note tone={message.tone}>{t(message.key)}</Note>}
        </DropZone>
      ) : (
        props.readOnlyNote && <Note tone="calm">{t(props.readOnlyNote)}</Note>
      )}
      <div className="stack-sm">
        {props.entries.map((e) => (
          <Entry
            key={e.id}
            entry={e}
            look={looks.get(e.authorId)}
            assets={props.assets}
            canDelete={props.canModerate || e.authorId === props.selfId}
            reportBook={props.selfId && e.authorId !== props.selfId ? (props.reportBook ?? null) : null}
            onDelete={() => props.onDelete(e.id)}
            onVisit={(handle) => guard.leave(() => props.onVisit(handle))}
          />
        ))}
      </div>
      {guard.dialog}
    </div>
  );
});
