import { phoneUI } from '../../../game/input/touch';
import { useEffect, useState } from 'react';
import { IS_PAGES } from '../../../config/target';
import { useI18n, type MessageKey } from '../../../i18n';
import { normalizeHandle } from '../../../model/handle';
import type { RoomClient } from '../../../network/RoomClient';
import type { AccessMode, RoomMember } from '../../../types/room';
import { useStore } from '../../hooks';
import { Button, Note, Segmented, Toggle } from '../../primitives/controls';
import { InfoTip } from '../../primitives/InfoTip';
import { hasGuestbookObject } from '../../../model/subspace';
import { Dialog } from '../../primitives/Dialog';
import { Icon } from '../../icons';

const ACCESS: AccessMode[] = ['public', 'link', 'whitelist', 'private'];

function MemberList(props: { members: RoomMember[]; empty: MessageKey; action: string; onAction(m: RoomMember): void }) {
  const { t } = useI18n();
  if (!props.members.length) return <span className="tiny muted">{t(props.empty)}</span>;
  return (
    <div className="row-wrap">
      {props.members.map((m) => (
        <span key={m.id} className="chip">
          {IS_PAGES ? m.username || m.id.slice(0, 8) : `@${m.username}`}
          <button type="button" className="chip-x" onClick={() => props.onAction(m)} title={props.action}>
            <Icon name="close" />
          </button>
        </span>
      ))}
    </div>
  );
}

/** Adds people by @username (server) or by Матия name of someone who has visited (Pages build). */
function AddMember(props: { onAdd(name: string): void }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const add = () => {
    if (!text.trim()) return;
    props.onAdd(text.trim());
    setText('');
  };
  return (
    <div className="row">
      <input className="input" value={text} placeholder={IS_PAGES ? t('addVisitorPlaceholder') : t('addUserPlaceholder')} aria-label={IS_PAGES ? t('addVisitorPlaceholder') : t('addUserPlaceholder')} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
      <Button size="sm" onClick={add} disabled={!text.trim()}>
        {t('add')}
      </Button>
    </div>
  );
}

/** Owner's settings: name, @id, who may enter, password, co-editors, bans. Changes apply at once. */
export function SettingsDialog(props: { open: boolean; client: RoomClient; onClose(): void; onPlaceGuestbook(): void }) {
  const { t } = useI18n();
  const phone = useStore(phoneUI);
  const { client } = props;
  const settings = useStore(client.settings);
  // In a room the site's staff has the role «admin»: the 18+ mark they put is theirs to take off.
  const staffHere = useStore(client.role) === 'admin';
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [result, setResult] = useState<{ tone: 'calm' | 'error'; key: MessageKey } | null>(null);

  useEffect(() => {
    if (!props.open || !settings) return;
    setName(settings.name);
    setHandle(settings.handle);
    setResult(null);
    // Only when the dialog opens: live updates must not overwrite what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  useEffect(
    () =>
      client.events.on('settingsResult', (r) => {
        setResult(r.ok ? { tone: 'calm', key: 'settingsSaved' } : { tone: 'error', key: r.error === 'handleTaken' ? 'backend_handleTaken' : 'handleInvalid' });
      }),
    [client],
  );

  if (!settings) return null;
  const names = (list: RoomMember[]) => list.map((m) => m.id);
  const handleOk = normalizeHandle(handle) !== null;

  return (
    <Dialog open={props.open} onClose={props.onClose} label={t('roomSettings')} width={520} phone="tall">
      {/* A phone: the title and «Закрыть» stay, only the middle scrolls. */}
      {phone && <h2 className="h2 dialog-title">{t('roomSettings')}</h2>}
      <div className="stack scroll" style={phone ? undefined : { maxHeight: '78vh' }}>
        {!phone && <h2 className="h2">{t('roomSettings')}</h2>}

        <div className="grid-2">
          <label className="field">
            <span>{t('subspaceName')}</span>
            <input className="input" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">
              {t('roomHandle')}
              <InfoTip id={['handleChangeHint']} title={t('roomHandle')} />
            </span>
            <input className="input mono" value={handle} maxLength={32} onChange={(e) => setHandle(e.target.value.replace(/^@+/, ''))} />
          </label>
        </div>
        <div className="row-wrap">
          <Button size="sm" variant="primary" disabled={!handleOk || !name.trim() || (name === settings.name && handle === settings.handle)} onClick={() => client.updateSettings({ name, handle })}>
            {t('save')}
          </Button>
          {result && <Note tone={result.tone}>{t(result.key)}</Note>}
        </div>

        <hr className="divider" />
        <span className="h3 field-label">
          {t('accessTitle')}
          <InfoTip id={[`accessHint_${settings.access}` as MessageKey]} title={t('accessTitle')} />
        </span>
        <Segmented<AccessMode> className="segmented-fit" value={settings.access} onChange={(access) => client.updateSettings({ access })} options={ACCESS.map((a) => ({ value: a, label: t(`access_${a}` as MessageKey) }))} />

        {!IS_PAGES && (
          <>
            <Toggle label={t('openWhenAway')} help={[settings.openWhenAway ? 'openWhenAwayOn' : 'openWhenAwayOff']} checked={settings.openWhenAway} onChange={(openWhenAway) => client.updateSettings({ openWhenAway })} />
          </>
        )}

        <span className="h3 field-label">
          {t('roomPassword')}
          <InfoTip id={['passwordHint']} title={t('roomPassword')} />
        </span>
        <div className="row">
          <input className="input" type="password" value={password} placeholder={settings.hasPassword ? t('passwordIsSet') : t('passwordNotSet')} aria-label={t('setPassword')} onChange={(e) => setPassword(e.target.value)} />
          <Button
            size="sm"
            disabled={!password}
            onClick={() => {
              client.updateSettings({ password });
              setPassword('');
            }}
          >
            {t('setPassword')}
          </Button>
          {settings.hasPassword && (
            <Button size="sm" variant="ghost" onClick={() => client.updateSettings({ password: null })}>
              {t('removePassword')}
            </Button>
          )}
        </div>

        {settings.access === 'whitelist' && (
          <>
            <span className="h3">{t('whitelist')}</span>
            <MemberList members={settings.whitelist} empty="whitelistEmpty" action={t('remove')} onAction={(m) => client.updateSettings({ whitelist: names(settings.whitelist).filter((id) => id !== m.id) })} />
            <AddMember onAdd={(n) => client.updateSettings({ whitelist: [...names(settings.whitelist), n] })} />
          </>
        )}

        <span className="h3 field-label">
          {t('editors')}
          <InfoTip id={['editorsHint']} title={t('editors')} />
        </span>
        <MemberList members={settings.editors} empty="editorsEmpty" action={t('remove')} onAction={(m) => client.moderate('removeEditor', m)} />
        <AddMember onAdd={(n) => client.updateSettings({ editors: [...names(settings.editors), n] })} />

        <span className="h3 field-label">
          {t('crew')}
          <InfoTip id={['crewHint']} title={t('crew')} />
        </span>
        <MemberList members={settings.crew ?? []} empty="crewEmpty" action={t('remove')} onAction={(m) => client.updateSettings({ crew: names(settings.crew ?? []).filter((id) => id !== m.id) })} />
        <AddMember onAdd={(n) => client.updateSettings({ crew: [...names(settings.crew ?? []), n] })} />

        {!IS_PAGES && (
          <>
            <Toggle label={t('adultRoom')} checked={settings.adult} disabled={settings.adultByStaff && !staffHere} onChange={(adult) => client.updateSettings({ adult })} />
            <span className="tiny muted">{t(settings.adultByStaff && !staffHere ? 'adultByStaffNote' : 'adultRoomNote')}</span>
          </>
        )}
        <hr className="divider" />
        <span className="h3">{t('chat')}</span>
        <Toggle label={t('chatEnabled')} checked={settings.chatEnabled} onChange={(chatEnabled) => client.updateSettings({ chatEnabled })} />
        <span className="tiny muted">{t('chatMutedList')}</span>
        <MemberList members={settings.mutes} empty="mutesEmpty" action={t('chatUnmuteRoom')} onAction={(m) => client.moderate('unmute', m)} />

        <span className="h3">{t('guestbook')}</span>
        <Toggle label={t('guestbookEnabled')} help={['guestbookHint']} checked={settings.guestbookEnabled} onChange={(guestbookEnabled) => client.updateSettings({ guestbookEnabled })} />
        {settings.guestbookEnabled && !hasGuestbookObject(client.state.subspace) && (
          <div>
            <Button size="sm" onClick={props.onPlaceGuestbook}>
              {t('guestbookPlace')}
            </Button>
          </div>
        )}

        <hr className="divider" />
        <span className="h3">{t('bans')}</span>
        <MemberList members={settings.bans} empty="bansEmpty" action={t('unban')} onAction={(m) => client.moderate('unban', m)} />

        {!phone && (
          <div>
            <Button onClick={props.onClose}>{t('close')}</Button>
          </div>
        )}
      </div>
      {phone && (
        <div className="dialog-foot">
          <Button onClick={props.onClose}>{t('close')}</Button>
        </div>
      )}
    </Dialog>
  );
}
