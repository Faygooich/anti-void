import { useEffect, useRef } from 'react';
import { editorGrid, GRID_STEPS, setEditorGrid } from '../../game/editor/editorGrid';
import { keybinds, primaryLabel } from '../../game/input/keybinds';
import { DEFAULT_EDITOR_COLORS, EDITOR_SWATCHES, editorColors, setEditorColors, type EditorColors } from '../../game/editor/editorColors';
import { useI18n, type MessageKey } from '../../i18n';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { ColorRow } from '../../ui/primitives/ColorRow';
import { Button, Segmented, Toggle } from '../../ui/primitives/controls';
import { helpBadgesShown, setHelpBadgesShown } from '../../ui/primitives/InfoTip';
import { confirmDelete, setConfirmDelete } from './DeleteConfirm';

const MARKERS = ['object', 'spawn', 'matia', 'arrival', 'grid'] as const;

/**
 * The editor's settings in a small card over the top of its panel: the coordinate grid, the markers in the room, the
 * panel's accent, the question before deleting and the «i» badges (also in «Настройки»). The room
 * stays clickable meanwhile, so the new colours can be seen at work.
 */
export function EditorColorsMenu(props: { onClose(): void }) {
  const { t, lang } = useI18n();
  const colors = useStore(editorColors);
  const grid = useStore(editorGrid);
  const gridKey = primaryLabel('editorGrid', lang, useStore(keybinds)) ?? '-';
  const askFirst = useStore(confirmDelete);
  const helpShown = useStore(helpBadgesShown);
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
          <span className="grow" />
          <Button variant="ghost" size="sm" className="btn-icon" aria-label={t('close')} title={t('close')} onClick={props.onClose}>
            <Icon name="close" />
          </Button>
        </div>
        <div className="stack-sm">
          <span className="h3">{t('editorGrid')}</span>
          <Toggle label={t('editorGrid_show')} checked={grid.shown} onChange={(shown) => setEditorGrid({ shown })} />
          <div className="row editor-grid-step">
            <span className="small grow">{t('editorGrid_step')}</span>
            <Segmented
              value={String(grid.step)}
              onChange={(v) => setEditorGrid({ step: Number(v) })}
              options={GRID_STEPS.map((s) => ({ value: String(s), label: s === 6 ? t('editorGrid_cell') : String(s) }))}
            />
          </div>
          <Toggle label={t('editorGrid_walls')} checked={grid.walls} onChange={(walls) => setEditorGrid({ walls })} />
          <Toggle label={t('editorGrid_snap')} checked={grid.snap} onChange={(snap) => setEditorGrid({ snap })} />
          <span className="tiny muted">{t('editorGrid_hint', { key: gridKey })}</span>
        </div>
        <hr className="divider" />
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
        <hr className="divider" />
        <div className="stack-sm">
          <Toggle label={t('confirmDeleteSetting')} checked={askFirst} onChange={setConfirmDelete} />
          <Toggle label={t('helpBadgesShow')} checked={helpShown} onChange={setHelpBadgesShown} />
          <span className="tiny muted">{t('helpBadgesHint')}</span>
        </div>
      </div>
    </div>
  );
}
