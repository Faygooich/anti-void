import { useI18n, type MessageKey } from '../../i18n';

export function ConnectingScreen(props: { label: MessageKey }) {
  const { t } = useI18n();
  return (
    <div className="screen">
      <div className="stack center float-in">
        <div className="spinner" />
        <span className="muted small">{t(props.label)}</span>
      </div>
    </div>
  );
}
