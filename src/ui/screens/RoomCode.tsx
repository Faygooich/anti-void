import { useState } from 'react';
import { shareLink } from '../../app/links';
import { IS_PAGES } from '../../config/target';
import { useI18n } from '../../i18n';
import { copyText } from '../hooks';
import { Icon } from '../icons';
import { Button } from '../primitives/controls';

/** Link that opens the game straight into a subspace (and on this server, if any). */
export function joinLink(handle: string, serverUrl: string | null): string {
  return shareLink(handle, serverUrl);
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

/** The subspace @id on a plate like a card's cover, with copy, share and link buttons. */
export function RoomHandleCard(props: { handle: string; serverUrl: string | null; onClose(): void }) {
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
    <div className="idw">
      <div className="subs-top">
        <Button size="sm" variant="ghost" onClick={props.onClose}>
          {t('close')}
        </Button>
        <div className="subs-title">
          <h2 className="h2">{t('roomHandle')}</h2>
        </div>
      </div>
      <div className="idw-plate" data-long={at.length > 18 || undefined}>
        {at}
      </div>
      <div className="idw-actions">
        <Button size="sm" variant="primary" onClick={() => copy(at)}>
          <Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? t('copied') : t('copy')}
        </Button>
        <Button size="sm" onClick={() => void share()}>
          <Icon name="share" size={13} /> {t('share')}
        </Button>
        <Button size="sm" onClick={() => copyLink(link)}>
          <Icon name={linkCopied ? 'check' : 'link'} size={13} /> {linkCopied ? t('copied') : t('copyLink')}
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
