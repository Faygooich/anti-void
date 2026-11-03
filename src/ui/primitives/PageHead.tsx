import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { Icon } from '../icons';
import { Button } from './controls';

/**
 * The head of a page opened inside a window in place of its main page (like a tab): an arrow back
 * and the page's title. «Настройки» → «Клавиши...», «Графика...».
 */
export function PageHead(props: { title: string; onBack(): void; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="row page-head">
      <Button variant="ghost" className="btn-icon" onClick={props.onBack} title={t('back')} aria-label={t('back')}>
        <Icon name="left" />
      </Button>
      <h2 className="h2 field-label grow">
        {props.title}
        {props.children}
      </h2>
    </div>
  );
}
