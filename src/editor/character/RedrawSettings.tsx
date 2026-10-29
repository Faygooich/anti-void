import { REDRAW } from '../../config/character';
import { useI18n } from '../../i18n';
import { redrawStyle } from '../../model/redraw';
import type { CharacterData } from '../../types/character';
import { ColorRow } from '../../ui/primitives/ColorRow';
import { Button, Slider } from '../../ui/primitives/controls';
import type { CharacterUpdate } from './PartPanel';

/** Ink first (the usual pen), then the colours of the interface's own swatches. */
const SWATCHES = ['#2c2a27', '#7c7c7c', '#7482ee', '#d06a8a', '#5f9a6e', '#d08a3c'] as const;

/**
 * «Контур при смене Матии»: the pen that draws this Матия in when she is put on in a game
 * («Перерисовка»): its colour and thickness, and a button that plays it on the preview.
 */
export function RedrawSettings(props: { character: CharacterData; update: CharacterUpdate; onPlay(): void }) {
  const { t, lang } = useI18n();
  const pen = redrawStyle(props.character);
  const set = (patch: { color?: string; width?: number }) => props.update((c) => ({ ...c, redraw: { ...redrawStyle(c), ...patch } }));
  return (
    <div className="stack-sm">
      <span className="h3">{t('redrawTitle')}</span>
      <span className="small muted">{t('redrawHint')}</span>
      <ColorRow label={t('redrawColor')} value={pen.color} swatches={SWATCHES} onChange={(color) => set({ color })} />
      <Slider
        label={t('redrawWidth')}
        value={pen.width}
        min={REDRAW.width.min}
        max={REDRAW.width.max}
        step={REDRAW.width.step}
        format={(v) => v.toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
        onChange={(width) => set({ width })}
      />
      <div className="row">
        <Button size="sm" onClick={props.onPlay}>
          {t('redrawPlay')}
        </Button>
      </div>
    </div>
  );
}
