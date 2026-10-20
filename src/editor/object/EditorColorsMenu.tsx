import { useEffect, useRef } from 'react';
import { DEFAULT_EDITOR_COLORS, EDITOR_SWATCHES, editorColors, setEditorColors, type EditorColors } from '../../game/editor/editorColors';
import { useI18n, type MessageKey } from '../../i18n';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { ColorRow } from '../../ui/primitives/ColorRow';
import { Button } from '../../ui/primitives/controls';

const MARKERS = ['object', 'spawn', 'matia', 'arrival'] as const;

/**
 * The editor's colours in a small card over the top of its panel: the markers in the room and the
 * panel's accent. The room stays clickable meanwhile, so the new colours can be seen at work.
 */
export function EditorColorsMenu(props: { onClose(): void }) {
  const { t } = useI18n();
  const colors = useStore(editorColors);
  const ref = useRef<HTMLDivElement>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;

  useEffect(() => {
    // Esc closes the card before it reaches the editor (where it would let go of the object).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose.current();
    };
    // A click elsewhere in the panel closes it; a click in the room doesn't.
    const onDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target || ref.current?.contains(target) || target.closest('[data-editor-colors-toggle]')) return;
      if (target.closest('.object-panel')) onClose.current();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
    };
  }, []);

  const set = (key: keyof EditorColors, value: string) => setEditorColors({ ...colors, [key]: value.toLowerCase() });
  const untouched = (Object.keys(DEFAULT_EDITOR_COLORS) as (keyof EditorColors)[]).every((k) => colors[k] === DEFAULT_EDITOR_COLORS[k]);

  return (
    <div ref={ref} className="editor-colors card float-in" role="dialog" aria-label={t('editorColors')}>
      <div className="sk-scroll editor-colors-body">
        <div className="row">
          <strong className="small grow">{t('editorColors')}</strong>
          <Button variant="ghost" size="sm" className="btn-icon" aria-label={t('close')} title={t('close')} onClick={props.onClose}>
            <Icon name="close" />
          </Button>
        </div>
        <div className="stack-sm">
          <span className="h3">{t('editorColors_markers')}</span>
          {MARKERS.map((k) => (
            <ColorRow key={k} label={t(`editorColors_${k}` as MessageKey)} value={colors[k]} swatches={EDITOR_SWATCHES} onChange={(v) => set(k, v)} />
          ))}
        </div>
        <hr className="divider" />
        <div className="stack-sm">
          <span className="h3">{t('editorColors_panel')}</span>
          <ColorRow label={t('editorColors_accent')} value={colors.accent} swatches={EDITOR_SWATCHES} onChange={(v) => set('accent', v)} />
          <span className="tiny muted">{t('editorColors_panelHint')}</span>
        </div>
        <div className="row">
          <Button size="sm" variant="ghost" disabled={untouched} onClick={() => setEditorColors({ ...DEFAULT_EDITOR_COLORS })}>
            {t('editorColors_reset')}
          </Button>
        </div>
      </div>
    </div>
  );
}
