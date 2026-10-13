import { useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';

/** Dev builds only: points the page to an Anti-void server (LAN IP or domain) and checks it answers. */
export function ServerField() {
  const app = useApp();
  const { t } = useI18n();
  const serverUrl = useStore(app.serverUrl);
  const [text, setText] = useState(serverUrl ?? '');
  const [state, setState] = useState<'idle' | 'checking' | 'bad'>('idle');
  const check = async () => {
    setState('checking');
    const ok = await app.setServerUrl(text);
    setState(ok ? 'idle' : 'bad');
  };
  return (
    <div className="stack-sm" style={{ width: 'min(340px, 100%)' }}>
      <div className="row">
        <input
          className="input"
          value={text}
          placeholder="http://26.12.34.56:8080"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void check();
          }}
        />
        <Button size="sm" variant="primary" disabled={state === 'checking' || !text.trim()} onClick={() => void check()}>
          {t('serverCheck')}
        </Button>
      </div>
      <span className="tiny muted">{state === 'bad' ? t('serverBadDev') : t('serverHint')}</span>
    </div>
  );
}
