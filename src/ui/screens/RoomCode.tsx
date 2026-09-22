import { useState } from 'react';
import { useI18n } from '../../i18n';
import { copyText } from '../hooks';
import { Button } from '../primitives/controls';

/** Link that opens the join screen with the code filled in (and the server, if any). */
export function joinLink(code: string, serverUrl: string | null): string {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', code);
  if (serverUrl) url.searchParams.set('server', serverUrl);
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

/** The room code shown large, with copy, share and link buttons. */
export function RoomCodeCard(props: { code: string; serverUrl: string | null }) {
  const { t } = useI18n();
  const [copied, copy] = useCopied();
  const [linkCopied, copyLink] = useCopied();
  const link = joinLink(props.code, props.serverUrl);
  const share = async () => {
    const text = t('shareText', { code: props.code });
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
      <span className="h3">{t('roomCode')}</span>
      <div className="room-code">{props.code}</div>
      <div className="row-wrap" style={{ justifyContent: 'center' }}>
        <Button size="sm" onClick={() => copy(props.code)}>
          {copied ? t('copied') : t('copy')}
        </Button>
        <Button size="sm" onClick={() => void share()}>
          {t('share')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => copyLink(link)}>
          {linkCopied ? t('copied') : t('copyLink')}
        </Button>
      </div>
      <span className="tiny muted">{t('roomCodeHint')}</span>
    </div>
  );
}

/** Compact code pill for places where the code just needs to stay in sight. */
export function RoomCodeChip(props: { code: string; status?: 'online' | 'connecting' | 'offline' | 'none' }) {
  const { t } = useI18n();
  const [copied, copy] = useCopied();
  return (
    <button type="button" className="chip" style={{ cursor: 'pointer' }} onClick={() => copy(props.code)} title={t('copy')}>
      {props.status && props.status !== 'none' && <span className="dot" data-status={props.status} />}
      <span className="muted">{t('roomCode')}</span>
      <span className="mono">{copied ? t('copied') : props.code}</span>
    </button>
  );
}
