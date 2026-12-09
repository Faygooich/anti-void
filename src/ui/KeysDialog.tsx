import { useEffect, useState } from 'react';
import { useApp } from '../app/App';
import { bindsAreDefault, keybinds, keyLabel, resetKeyBinds, setKeyBind, type KeyAction } from '../game/input/keybinds';
import { useI18n } from '../i18n';
import { useStore } from './hooks';
import { Button } from './primitives/controls';
import { InfoTip } from './primitives/InfoTip';
import { PageHead } from './primitives/PageHead';

type Group = { id: 'move' | 'act' | 'camera' | 'ui' | 'windows' | 'admin'; actions: KeyAction[] };

const GROUPS: Group[] = [
  { id: 'move', actions: ['up', 'down', 'left', 'right', 'run', 'jump'] },
  { id: 'act', actions: ['interact', 'dropItem', 'emote1', 'emote2', 'emote3', 'emote4', 'emote5'] },
  { id: 'camera', actions: ['rotateLeft', 'rotateRight', 'zoomIn', 'zoomOut', 'toMatia'] },
  { id: 'ui', actions: ['chat', 'hideUi', 'switchMatia'] },
  { id: 'windows', actions: ['screenshot', 'music', 'settings', 'graphics', 'editor', 'editorGrid', 'fullscreen'] },
];
/** Only the admin flies, so only the admin sees its key. */
const ADMIN_GROUP: Group = { id: 'admin', actions: ['flyDown'] };

type Slot = { action: KeyAction; slot: 0 | 1 };

/** ⌘ on a Mac, Ctrl elsewhere — the editor takes either. */
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

/** The room editor's keys: fixed, shown for reference. */
const EDITOR_KEYS = [
  { id: 'undo', keys: `${MOD}+Z` },
  { id: 'redo', keys: `${MOD}+Y · ${MOD}+Shift+Z` },
  { id: 'copy', keys: `${MOD}+C` },
  { id: 'paste', keys: `${MOD}+V` },
  { id: 'duplicate', keys: `${MOD}+D` },
  { id: 'delete', keys: 'Del · Backspace' },
  { id: 'deselect', keys: 'Esc' },
  { id: 'pickMore', keys: `${MOD}+{click}` },
  { id: 'group', keys: `${MOD}+G` },
  { id: 'ungroup', keys: `${MOD}+Shift+G` },
] as const;

/** The drawing editor's keys (guestbook, stickers): fixed, shown for reference. Letters are the keys' places, whatever the layout. */
const DRAW_KEYS = [
  { id: 'tools', keys: 'B N E L U G I' },
  { id: 'preset', keys: 'B B' },
  { id: 'shape', keys: 'U U' },
  { id: 'pick', keys: 'Alt' },
  { id: 'size', keys: '[ ]' },
  { id: 'opacity', keys: '1…9, 0' },
  { id: 'straight', keys: 'Shift' },
  { id: 'undo', keys: `${MOD}+Z` },
  { id: 'redo', keys: `${MOD}+Y · ${MOD}+Shift+Z` },
  { id: 'clear', keys: 'Del · Backspace' },
  { id: 'layer', keys: 'Shift+N' },
  { id: 'frames', keys: ', .' },
  { id: 'onion', keys: 'O' },
  { id: 'transform', keys: 'T' },
  { id: 'tfApply', keys: 'Enter · Esc' },
  { id: 'select', keys: 'W' },
  { id: 'selMode', keys: 'Shift · Alt' },
  { id: 'selAll', keys: `${MOD}+A` },
  { id: 'deselect', keys: `${MOD}+D` },
  { id: 'selInvert', keys: `${MOD}+Shift+I` },
  { id: 'clip', keys: `${MOD}+C · ${MOD}+X · ${MOD}+V` },
  { id: 'full', keys: 'F' },
  { id: 'zoom', keys: `{wheel} · ${MOD}+0` },
  { id: 'pan', keys: '{space}' },
] as const;

/**
 * «Настройки» → «Клавиши...» (in a subspace and on the home screen, PC only), a page in place of
 * the settings' own: every game action with a main and a spare key. Click a slot, press the new
 * key; a key taken from another action says so. `onCapturing` tells the window a slot listens
 * (then Esc and a click outside belong to the slot, not to the window).
 */
export function KeysPage(props: { onBack(): void; onCapturing(on: boolean): void }) {
  const { t, lang } = useI18n();
  const binds = useStore(keybinds);
  const admin = useStore(useApp().backend)?.account.role === 'admin';
  const groups = admin ? [...GROUPS, ADMIN_GROUP] : GROUPS;
  const [capturing, setCapturing] = useState<Slot | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const { onCapturing } = props;
  useEffect(() => onCapturing(!!capturing), [capturing, onCapturing]);

  // While a slot listens, the key is the dialog's alone: it runs before the game, the chat and
  // the dialog's own Esc (all on window), so pressing F1 or "/" here only binds it.
  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') return setCapturing(null);
      const code = e.code === 'Backspace' || e.code === 'Delete' ? null : e.code;
      if (code === '' || code === 'Unidentified') return;
      const from = setKeyBind(capturing.action, capturing.slot, code);
      setNote(code && from ? t('keysTaken', { key: keyLabel(code, lang), action: t(`key_${from}`) }) : null);
      setCapturing(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing, t, lang]);

  const slotButton = (action: KeyAction, slot: 0 | 1) => {
    const code = binds[action][slot];
    const listening = capturing?.action === action && capturing.slot === slot;
    return (
      <button
        type="button"
        className="key-slot"
        data-listening={listening}
        data-empty={!code}
        aria-label={`${t(`key_${action}`)} - ${t(slot === 0 ? 'keysMain' : 'keysSpare')}`}
        onClick={() => {
          setNote(null);
          setCapturing(listening ? null : { action, slot });
        }}
        onBlur={() => listening && setCapturing(null)}
      >
        {listening ? t('keysPress') : code ? keyLabel(code, lang) : t('keysEmpty')}
      </button>
    );
  };

  return (
    <div className="stack">
      <PageHead title={t('keysTitle')} onBack={props.onBack}>
        <InfoTip id={['keysIntro']} title={t('keysTitle')} />
      </PageHead>
      <div className="keys-list scroll">
        {groups.map((g) => (
          <section key={g.id} className="keys-group">
            <div className="keys-row keys-head tiny muted">
              <span>{t(`keysGroup_${g.id}`)}</span>
              <span>{t('keysMain')}</span>
              <span>{t('keysSpare')}</span>
            </div>
            {g.actions.map((a) => (
              <div key={a} className="keys-row">
                <span className="small">{t(`key_${a}`)}</span>
                {slotButton(a, 0)}
                {slotButton(a, 1)}
              </div>
            ))}
          </section>
        ))}
        <section className="keys-group">
          <div className="keys-row keys-head tiny muted">
            <span>{t('keysGroup_editor')}</span>
            <span className="keys-fixed-note">{t('keysEditorNote')}</span>
          </div>
          {EDITOR_KEYS.map((k) => (
            <div key={k.id} className="keys-row">
              <span className="small">{t(`editorKey_${k.id}`)}</span>
              <span className="key-fixed">{k.keys.replace('{click}', t('keyClick'))}</span>
            </div>
          ))}
        </section>
        <section className="keys-group">
          <div className="keys-row keys-head tiny muted">
            <span>{t('keysGroup_draw')}</span>
            <span className="keys-fixed-note">{t('keysEditorNote')}</span>
          </div>
          {DRAW_KEYS.map((k) => (
            <div key={k.id} className="keys-row">
              <span className="small">{t(`drawKey_${k.id}`)}</span>
              <span className="key-fixed">{k.keys.replace('{wheel}', t('keyWheel')).replace('{space}', t('keySpace'))}</span>
            </div>
          ))}
        </section>
      </div>
      <div className="keys-note tiny" aria-live="polite">
        {note}
      </div>
      <div className="row-wrap">
        <Button variant="primary" onClick={props.onBack}>
          {t('done')}
        </Button>
        <Button variant="ghost" disabled={bindsAreDefault(binds)} onClick={() => (resetKeyBinds(), setNote(null))}>
          {t('keysReset')}
        </Button>
      </div>
    </div>
  );
}
