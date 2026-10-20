import { useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { GUIDE, type GuideBlock, type GuideTab } from '../../i18n/varsGuide';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { Dialog } from '../../ui/primitives/Dialog';
import { Button, Segmented } from '../../ui/primitives/controls';
import { Store } from '../../utils/emitter';

/** The guide «Как это работает», opened from the variables window. */
export const varsGuideOpen = new Store(false);

const TABS: GuideTab[] = ['vars', 'tokens', 'huds'];

/** Words with each {…} in it set as code. */
function Words(props: { text: string }): ReactNode {
  return props.text.split(/(\{[^{}]+\})/g).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
}

function Block(props: { block: GuideBlock }) {
  const b = props.block;
  switch (b.kind) {
    case 'p':
      return (
        <p className="small guide-p">
          <Words text={b.text} />
        </p>
      );
    case 'h':
      return <h3 className="h3">{b.text}</h3>;
    case 'list':
      return (
        <ul className="small guide-list">
          {b.items.map((item, i) => (
            <li key={i}>
              <Words text={item} />
            </li>
          ))}
        </ul>
      );
    case 'rows':
      return (
        <div className="guide-rows">
          {b.rows.map(([token, meaning]) => (
            <div key={token} className="guide-row">
              <code>{token}</code>
              <span className="small muted">{meaning}</span>
            </div>
          ))}
        </div>
      );
    case 'example':
      return (
        <div className="guide-example card-plain">
          <strong className="small">{b.title}</strong>
          {b.lines.map((line, i) => (
            <span key={i} className="small">
              <Words text={line} />
            </span>
          ))}
        </div>
      );
  }
}

/** Variables, the {…} and indicators explained, in three tabs, with examples as the game does them. */
export function VarsGuideDialog() {
  const { t, lang } = useI18n();
  const open = useStore(varsGuideOpen);
  const [tab, setTab] = useState<GuideTab>('vars');
  const guide = GUIDE[lang];
  return (
    <Dialog open={open} onClose={() => varsGuideOpen.set(false)} label={guide.title} width={560}>
      <div className="stack">
        <div className="row">
          <h2 className="h2 grow">{guide.title}</h2>
          <Button variant="ghost" className="btn-icon" aria-label={t('close')} onClick={() => varsGuideOpen.set(false)}>
            <Icon name="close" />
          </Button>
        </div>
        <Segmented<GuideTab> value={tab} onChange={setTab} options={TABS.map((id) => ({ value: id, label: guide.tabs[id] }))} />
        <div className="stack-sm guide-body scroll">
          {guide.body[tab].map((block, i) => (
            <Block key={`${tab}${i}`} block={block} />
          ))}
        </div>
      </div>
    </Dialog>
  );
}
