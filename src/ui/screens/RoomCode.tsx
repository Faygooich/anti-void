import { useState } from 'react';
import { IS_PAGES } from '../../config/target';
import { useI18n } from '../../i18n';
import { copyText } from '../hooks';
import { Button } from '../primitives/controls';

/** Link that opens the game straight into a subspace (and on this server, if any). */
export function joinLink(handle: string, serverUrl: string | null): string {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', `@${handle}`);
  if (serverUrl && serverUrl !== location.origin) url.searchParams.set('server', serverUrl);
  return url.toString();
}

function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  return [
    copied,
    (text) => {
      void copyText(text).then((ok) => {
        if (!ok) return;
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      });
    },
  ];
}

/** The subspace @id shown large, with copy, share and link buttons. */
export function RoomHandleCard(props: { handle: string; serverUrl: string | null }) {
  const { t } = useI18n();
  const [copied, copy] = useCopied();
  const [linkCopied, copyLink] = useCopied();
  const at = `@${props.handle}`;
  const link = joinLink(props.handle, props.serverUrl);
  const share = async () => {
    const text = t('shareText', { handle: at });
    if (navigator.share) {
      try {
        await navigator.share({ title: t('appName'), text, url: link });
        return;
      } catch {
        /* cancelled — fall back to copying */
      }
    }
    copyLink(`${text}\n${link}`);
  };
  return (
    <div className="stack center">
      <span className="h3">{t('roomHandle')}</span>
      <div className="room-code">{at}</div>
      <div className="row-wrap" style={{ justifyContent: 'center' }}>
        <Button size="sm" onClick={() => copy(at)}>
          {copied ? t('copied') : t('copy')}
        </Button>
        <Button size="sm" onClick={() => void share()}>
          {t('share')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => copyLink(link)}>
          {linkCopied ? t('copied') : t('copyLink')}
        </Button>
      </div>
      <span className="tiny muted">{IS_PAGES ? t('roomHandleHintPages') : t('roomHandleHint')}</span>
    </div>
  );
}

/** Compact @id pill for places where it just needs to stay in sight. */
export function RoomHandleChip(props: { handle: string; status?: 'online' | 'connecting' | 'offline' | 'none'; onClick?: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="chip" style={{ cursor: 'pointer' }} onClick={props.onClick} title={t('roomHandle')}>
      {props.status && props.status !== 'none' && <span className="dot" data-status={props.status} />}
      <span className="mono">@{props.handle}</span>
    </button>
  );
}
