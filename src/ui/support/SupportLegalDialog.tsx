import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import type { SupportDoc } from '../../model/support';
import { Button, Segmented } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { LEGAL_TEXTS, SELLER } from './legalTexts';

export type SupportPage = SupportDoc | 'contacts';

const TELEGRAM_URL = 'https://t.me/cereteel';

/** The author's mail as a link wherever a text names it. */
function withMail(text: string): ReactNode {
  const parts = text.split(SELLER.email);
  return parts.map((part, i) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 && <a href={`mailto:${SELLER.email}`}>{SELLER.email}</a>}
    </Fragment>
  ));
}

/** Paragraphs, with runs of «- …» lines as a list. */
function Paragraphs(props: { lines: string[] }) {
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    out.push(
      <ul key={`l${out.length}`} className="sup-doc-list">
        {list.map((l, i) => (
          <li key={i}>{withMail(l.slice(2))}</li>
        ))}
      </ul>,
    );
    list = [];
  };
  for (const line of props.lines) {
    if (line.startsWith('- ')) list.push(line);
    else {
      flush();
      out.push(<p key={`p${out.length}`}>{withMail(line)}</p>);
    }
  }
  flush();
  return <>{out}</>;
}

/**
 * «Оферта», «Возврат», «Конфиденциальность» and «Контакты» from the receipt: one window over it, the texts
 * switched at its top; the first three have their own addresses (/oferta, /refund, /privacy).
 */
export function SupportLegalDialog(props: { page: SupportPage | null; onPick(p: SupportPage): void; onClose(): void }) {
  const { t } = useI18n();
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => body.current?.scrollTo({ top: 0 }), [props.page]);
  const page = props.page;
  const doc = page && page !== 'contacts' ? LEGAL_TEXTS[page] : null;
  return (
    <Dialog open={!!page} onClose={props.onClose} label={doc?.title ?? t('contacts')} width={620}>
      <div className="stack sup-doc">
        <Segmented<SupportPage>
          value={page ?? 'oferta'}
          options={[
            { value: 'oferta', label: t('supportOffer') },
            { value: 'refund', label: t('supportRefund') },
            { value: 'privacy', label: t('supportPrivacy') },
            { value: 'contacts', label: t('contacts') },
          ]}
          onChange={props.onPick}
        />
        <div className="sk-scroll sup-doc-body" ref={body}>
          {doc ? (
            <>
              <span className="h3">{doc.title}</span>
              <span className="tiny muted">{doc.edition}</span>
              {doc.sections.map((s) => (
                <section key={s.h}>
                  <h4>{s.h}</h4>
                  <Paragraphs lines={s.p} />
                </section>
              ))}
            </>
          ) : (
            <>
              <span className="h3">{t('contacts')}</span>
              <section>
                <p>{t('supportContactsText')}</p>
                <ul className="sup-doc-list">
                  <li>
                    {t('supportContactsMail')}: <a href={`mailto:${SELLER.email}`}>{SELLER.email}</a>
                  </li>
                  <li>
                    {t('contactsTelegram')}:{' '}
                    <a href={TELEGRAM_URL} target="_blank" rel="noopener noreferrer">
                      t.me/cereteel
                    </a>
                  </li>
                </ul>
                <p className="small muted">
                  {t('supportSellerName')} · {t('supportSellerKind')} · {t('supportSellerInnWord')} {SELLER.inn}
                </p>
              </section>
            </>
          )}
        </div>
        <div className="row">
          <Button variant="primary" onClick={props.onClose}>
            {t('close')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
