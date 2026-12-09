import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { CONSENT_DOCS } from '../../model/consent';
import type { SupportDoc } from '../../model/support';
import { useStore } from '../hooks';
import { Button, Note } from '../primitives/controls';
import { outlinePath, penStroke } from '../sketch/handDrawn';
import { SupportLegalDialog } from '../support/SupportLegalDialog';
import '../support/support.css';
import './consent.css';

/** Both ticks of the consent, as the registration form and the consent window hold them. */
export interface ConsentState {
  rules: boolean;
  data: boolean;
}

/**
 * «Я принимаю Правила, Конфиденциальность и Оферту» and, apart (152-ФЗ wants the consent as its own document),
 * «Я даю согласие на обработку персональных данных». The underlined words open their texts in a window.
 */
export function ConsentTicks(props: { value: ConsentState; onChange(v: ConsentState): void }) {
  const { t } = useI18n();
  const [doc, setDoc] = useState<SupportDoc | null>(null);
  /** A template with {name} slots, the slots as links to the texts. */
  const withLinks = (key: MessageKey, links: Record<string, { label: MessageKey; doc: SupportDoc }>): ReactNode =>
    t(key)
      .split(/(\{\w+\})/)
      .map((part, i) => {
        const link = /^\{(\w+)\}$/.exec(part)?.[1];
        const l = link ? links[link] : undefined;
        if (!l) return <Fragment key={i}>{part}</Fragment>;
        return (
          <button
            key={i}
            type="button"
            className="link-btn consent-link"
            onClick={(e) => {
              // Inside the label: open the text, leave the tick as it is.
              e.preventDefault();
              e.stopPropagation();
              setDoc(l.doc);
            }}
          >
            {t(l.label)}
          </button>
        );
      });
  return (
    <div className="stack-sm consent-ticks">
      <Tick checked={props.value.rules} onChange={(rules) => props.onChange({ ...props.value, rules })} seed="consent-rules">
        {withLinks('consentTickRules', {
          rules: { label: 'consentLinkRules', doc: 'rules' },
          privacy: { label: 'consentLinkPrivacy', doc: 'privacy' },
          oferta: { label: 'consentLinkOferta', doc: 'oferta' },
        })}
      </Tick>
      <Tick checked={props.value.data} onChange={(data) => props.onChange({ ...props.value, data })} seed="consent-data">
        {withLinks('consentTickData', { consent: { label: 'consentLinkData', doc: 'consent' } })}
      </Tick>
      <SupportLegalDialog page={doc} pages={CONSENT_DOCS} onPick={(p) => p !== 'contacts' && setDoc(p)} onClose={() => setDoc(null)} />
    </div>
  );
}

/** A box drawn by hand, as on the receipt; ticking it puts the tick in with one stroke. */
function Tick(props: { checked: boolean; onChange(v: boolean): void; seed: string; children: ReactNode }) {
  const box = useMemo(() => outlinePath({ w: 20, h: 20, radius: 5, seed: props.seed }), [props.seed]);
  const tick = useMemo(
    () =>
      penStroke(
        [
          [5, 10.5],
          [8.5, 14.5],
          [16, 5],
        ],
        `${props.seed}-tick`,
      ),
    [props.seed],
  );
  return (
    <label className="sup-check consent-tick">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <svg className="sup-check-box" width="20" height="20" viewBox="0 0 20 20" aria-hidden>
        <path className="sup-check-frame" d={box} />
        <path className="sup-check-tick" d={tick} pathLength={1} />
      </svg>
      <span>{props.children}</span>
    </label>
  );
}

/**
 * An account that has not accepted this edition of the texts (model/consent.ts) gets this instead of the menu:
 * the server lets it into nothing else until «Принимаю», or it signs out.
 */
export function ConsentScreen() {
  const app = useApp();
  const { t } = useI18n();
  const busy = useStore(app.busy);
  const [ticks, setTicks] = useState<ConsentState>({ rules: false, data: false });
  const [error, setError] = useState<MessageKey | null>(null);
  return (
    <div className="screen">
      <div className="card stack-lg stagger" style={{ width: 'min(440px, 100%)' }}>
        <div className="stack-sm center">
          <h1 className="title">{t('consentTitle')}</h1>
          <span className="muted small">{t('consentText')}</span>
        </div>
        <ConsentTicks value={ticks} onChange={setTicks} />
        {error && <Note tone="error">{t(error)}</Note>}
        <div className="stack-sm">
          <Button
            variant="primary"
            size="big"
            disabled={busy || !ticks.rules || !ticks.data}
            onClick={async () => {
              setError(await app.acceptConsent());
            }}
          >
            {t('consentAccept')}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => void app.logout()}>
            {t('logout')}
          </Button>
        </div>
      </div>
    </div>
  );
}
