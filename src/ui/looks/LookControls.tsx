import { useEffect, useMemo, useState } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import type { LookParts } from '../../model/look';
import type { AssetStore } from '../../storage/AssetStore';
import { DrawButton } from '../drawing/DrawDialog';
import { PANEL_START, panelFrameTemplate, panelSlice } from '../drawing/templates';
import { fontRefAsset, lineOnly, PICKED_PANEL_STYLES, type FontRef } from '../../model/profile';
import { Button, Note, Segmented, Slider, Toggle } from '../primitives/controls';
import { fontStack, FONT_GROUPS, loadPreset } from '../profile/fonts';
import { PanelFrameGuide } from '../profile/guides';
import { hardToRead, paletteOn, PALETTES } from '../profile/looks';
import { PaletteSwatch, PanelStyleSample } from './PresetSamples';

/**
 * The controls of a look, shared by a profile and the things in a room that wear one (a sign…):
 * the same background, colours, panels and fonts, set the same way.
 */

/** A picked picture: its asset id and whether it looks like pixel art. */
export type Picked = { id: string; pixelated: boolean };

/** Where a look's pictures and fonts come from. */
export interface LookEditing {
  pickImage(): Promise<Picked | null>;
  /** Takes a picture made here (a drawing) the way a picked file is taken. */
  takeImage(file: File): Promise<Picked | null>;
  /** Where the pictures are kept: the drawing editor starts on the one there is. */
  assets: AssetStore | null;
  /** Picks a font file of your own: its asset id. */
  pickFont(): Promise<string | null>;
  uploading: boolean;
}

/**
 * `words` puts other texts in place of the profile's (a sign has one plate, not «плашки»);
 * `bare` drops the heading when a tab already names the part.
 */
type LookProps<T extends LookParts> = { look: T; onChange(look: T): void; editing: LookEditing; words?: Partial<Record<MessageKey, string>>; bare?: boolean };

/** The text for a key, or the one `words` puts in its place. */
function useWords(words?: Partial<Record<MessageKey, string>>): (key: MessageKey) => string {
  const { t } = useI18n();
  return (key) => words?.[key] ?? t(key);
}

export function BackgroundControls<T extends LookParts>(props: LookProps<T>) {
  const { t } = useI18n();
  const w = useWords(props.words);
  const { look, editing } = props;
  const patch = (value: Partial<LookParts['background']>) => props.onChange({ ...look, background: { ...look.background, ...value } });
  const bg = look.background;
  return (
    <div className="stack-sm">
      {!props.bare && <span className="h3">{t('profileSecBackground')}</span>}
      <Segmented
        value={bg.kind}
        options={[
          { value: 'none', label: t('profileBgNone') },
          { value: 'color', label: t('profileBgColor') },
          { value: 'gradient', label: t('profileBgGradient') },
          { value: 'image', label: t('profileBgImage') },
        ]}
        onChange={(v) => patch({ kind: v })}
      />
      {(bg.kind === 'color' || bg.kind === 'gradient') && (
        <div className="row-wrap">
          <ColorField label={bg.kind === 'gradient' ? t('profileColorFrom') : t('profileBgColor')} value={bg.color} onChange={(v) => v && patch({ color: v })} />
          {bg.kind === 'gradient' && <ColorField label={t('profileColorTo')} value={bg.color2} onChange={(v) => v && patch({ color2: v })} />}
        </div>
      )}
      {bg.kind === 'gradient' && <Slider label={t('profileAngle')} value={bg.angle} min={0} max={360} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => patch({ angle: v })} />}
      {bg.kind === 'image' && (
        <>
          <div className="row-wrap">
            <Button
              size="sm"
              disabled={editing.uploading}
              onClick={async () => {
                const picked = await editing.pickImage();
                if (picked) patch({ asset: picked.id, pixelated: picked.pixelated });
              }}
            >
              {bg.asset ? t('profileReplacePicture') : t('profilePickPicture')}
            </Button>
            <DrawButton
              smallAs="file"
              disabled={editing.uploading}
              base={editing.assets ? { assets: editing.assets, assetId: bg.asset } : undefined}
              onFile={async (file) => {
                const picked = await editing.takeImage(file);
                if (picked) patch({ asset: picked.id, pixelated: picked.pixelated });
              }}
            />
          </div>
          <span className="tiny muted">{w('profileBgHint')}</span>
          {bg.asset && <Toggle label={t('profilePixelated')} checked={bg.pixelated} onChange={(v) => patch({ pixelated: v })} />}
          <Segmented
            value={bg.fit}
            options={[
              { value: 'cover', label: t('profileFitCover') },
              { value: 'tile', label: t('profileFitTile') },
            ]}
            onChange={(v) => patch({ fit: v })}
          />
          <Slider label={t('profileDim')} value={bg.dim} min={0} max={0.8} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch({ dim: v })} />
          <Slider label={t('profileBlur')} value={bg.blur} min={0} max={20} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patch({ blur: v })} />
        </>
      )}
    </div>
  );
}

export function ColorsControls<T extends LookParts>(props: LookProps<T>) {
  const { t, lang } = useI18n();
  const w = useWords(props.words);
  const { look } = props;
  const patch = (value: Partial<LookParts['colors']>) => props.onChange({ ...look, colors: { ...look.colors, ...value } });
  const colors = look.colors;
  return (
    <div className="stack-sm">
      {!props.bare && <span className="h3">{t('profileSecColors')}</span>}
      <div className="pf-palettes">
        {PALETTES.map((p) => {
          const picked = paletteOn(look, p);
          return (
            <button
              key={p.id}
              type="button"
              className="pf-palette"
              aria-pressed={picked}
              onClick={() => props.onChange({ ...look, background: { ...look.background, ...p.background }, colors: { ...p.colors } })}
            >
              <PaletteSwatch id={p.id} paper={p.background.color ?? '#f4f3f0'} accent={p.colors.accent ?? '#2c2a27'} />
              {p.name[lang]}
            </button>
          );
        })}
      </div>
      <div className="row-wrap">
        <ColorField label={w('profileColorText')} value={colors.text} fallback="#2c2a27" onChange={(v) => patch({ text: v })} />
        <ColorField label={t('profileColorAccent')} value={colors.accent} fallback="#2c2a27" onChange={(v) => patch({ accent: v })} />
        <ColorField label={w('profileColorPanel')} value={colors.panel} fallback="#ffffff" onChange={(v) => patch({ panel: v })} />
      </div>
      {hardToRead(look) && <Note tone="error">{w('profileHardToRead')}</Note>}
    </div>
  );
}

/** How the panels look: a style, its fine tuning, and a 9-slice picture of your own. */
export function PanelControls<T extends LookParts>(props: LookProps<T>) {
  const { t } = useI18n();
  const [guide, setGuide] = useState(false);
  const w = useWords(props.words);
  const { look, editing } = props;
  const panels = look.panels;
  const patch = (value: Partial<LookParts['panels']>) => props.onChange({ ...look, panels: { ...panels, ...value } });
  const patchImage = (value: Partial<LookParts['panels']['image']>) => patch({ image: { ...panels.image, ...value } });
  const img = panels.image;
  // The panels' frame has a drawing editor of its own: the 9 parts marked, the result on panels live.
  const frameTemplate = useMemo(
    () => panelFrameTemplate({ image: img, labels: { middle: t('drawTplMiddle'), preview: t('drawTplPreview'), text: t('drawTplText') } }),
    [img, t],
  );
  const tunable = panels.style === 'sketch' || panels.style === 'modern' || panels.style === 'notebook' || lineOnly(panels.style);
  // An older style (the first «Пиксельные», «Тетрадь»...) stays in the list while it is chosen, to be seen and left.
  const styles = PICKED_PANEL_STYLES.includes(panels.style) ? PICKED_PANEL_STYLES : [...PICKED_PANEL_STYLES, panels.style];
  return (
    <div className="stack-sm">
      {!props.bare && <span className="h3">{t('profileSecPanels')}</span>}
      <div className="pf-panel-styles">
        {styles.map((style) => (
          <button key={style} type="button" className="pf-panel-style" aria-pressed={panels.style === style} onClick={() => patch({ style })}>
            <PanelStyleSample style={style} />
            {t(`profilePanelStyle_${style}`)}
          </button>
        ))}
      </div>
      {panels.style !== 'none' && !lineOnly(panels.style) && (
        <Slider
          label={w('profilePanelOpacity')}
          value={look.colors.panelOpacity}
          min={0}
          max={1}
          step={0.01}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => props.onChange({ ...look, colors: { ...look.colors, panelOpacity: v } })}
        />
      )}
      {hardToRead(look) && <Note tone="error">{w('profileHardToRead')}</Note>}
      {tunable && !img.asset && <Slider label={t('profilePanelRadius')} value={panels.radius} min={0} max={32} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patch({ radius: v })} />}
      {panels.style !== 'none' && !img.asset && (
        <>
          <Slider label={t('profilePanelBorder')} value={panels.borderWidth} min={0} max={8} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patch({ borderWidth: v })} />
          <div className="row-wrap">
            <ColorField label={t('profilePanelBorderColor')} value={panels.borderColor} fallback="#2c2a27" onChange={(v) => patch({ borderColor: v })} />
          </div>
        </>
      )}
      {panels.style !== 'none' && (
        <>
          <span className="tiny muted">{t('profilePanelShadow')}</span>
          <Segmented
            value={panels.shadow}
            options={[
              { value: 'none', label: t('profileShadowNone') },
              { value: 'soft', label: t('profileShadowSoft') },
              { value: 'hard', label: t('profileShadowHard') },
            ]}
            onChange={(v) => patch({ shadow: v })}
          />
          <Toggle label={w('profilePanelBlur')} checked={panels.blur} onChange={(v) => patch({ blur: v })} />
        </>
      )}
      <hr className="divider" />
      <span className="h3">{t('profilePanelImage')}</span>
      <div className="row-wrap">
        <Button
          size="sm"
          disabled={editing.uploading}
          onClick={async () => {
            const picked = await editing.pickImage();
            if (picked) patchImage({ asset: picked.id, pixelated: picked.pixelated });
          }}
        >
          {img.asset ? t('profileReplacePicture') : t('profilePickPicture')}
        </Button>
        <DrawButton
          smallAs="file"
          disabled={editing.uploading}
          base={editing.assets ? { assets: editing.assets, assetId: img.asset } : undefined}
          template={frameTemplate}
          startSize={{ w: PANEL_START, h: PANEL_START }}
          canvasMax={256}
          onFile={async (file, result) => {
            const picked = await editing.takeImage(file);
            // The corners as the template drew them: a third of the side.
            if (picked) patchImage({ asset: picked.id, pixelated: picked.pixelated, slice: panelSlice(Math.min(result.width, result.height)) });
          }}
        />
        {img.asset && (
          <Button size="sm" variant="ghost" onClick={() => patchImage({ asset: null })}>
            {t('remove')}
          </Button>
        )}
      </div>
      <span className="tiny muted">{w('profilePanelImageHint')}</span>
      <button type="button" className="link-btn tiny guide-link" onClick={() => setGuide(true)}>
        {t('guideHowTo')}
      </button>
      <PanelFrameGuide open={guide} onClose={() => setGuide(false)} />
      {img.asset && (
        <>
          <Slider label={t('profilePanelSlice')} value={img.slice} min={1} max={128} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patchImage({ slice: v })} />
          <Slider label={t('profilePanelSliceWidth')} value={img.width} min={1} max={96} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patchImage({ width: v })} />
          <Segmented
            value={img.repeat}
            options={[
              { value: 'stretch', label: t('profileRepeatStretch') },
              { value: 'repeat', label: t('profileRepeatRepeat') },
              { value: 'round', label: t('profileRepeatRound') },
            ]}
            onChange={(v) => patchImage({ repeat: v })}
          />
          <Toggle label={t('profilePanelFill')} checked={img.fill} onChange={(v) => patchImage({ fill: v })} />
          <Toggle label={t('profilePixelated')} checked={img.pixelated} onChange={(v) => patchImage({ pixelated: v })} />
        </>
      )}
    </div>
  );
}

/** A colour swatch; with `fallback`, null means "the game's own colour" (shown as that, with a reset). */
export function ColorField(props: { label: string; value: string | null; fallback?: string; onChange(v: string | null): void }) {
  const { t } = useI18n();
  return (
    <span className="pf-color">
      <label className="pf-color-pick">
        <input type="color" value={props.value ?? props.fallback ?? '#000000'} onChange={(e) => props.onChange(e.target.value)} />
        <span className="tiny">{props.label}</span>
      </label>
      {props.fallback && props.value && (
        <button type="button" className="link-btn tiny" onClick={() => props.onChange(null)}>
          {t('profileColorReset')}
        </button>
      )}
    </span>
  );
}

/** Every font shown in itself; a click picks it. `defaultLabel` names the thing's own face. */
export function FontList(props: { title?: string; value: FontRef; defaultLabel?: string; defaultStack?: string; uploadHint?: string; editing: LookEditing; onChange(ref: FontRef): void }) {
  const { t } = useI18n();
  const { value: current, editing } = props;
  useEffect(() => {
    for (const g of FONT_GROUPS) for (const f of g.fonts) void loadPreset(f.id);
  }, []);
  const own = fontRefAsset(current);
  const item = (ref: FontRef, label: string, stack: string | null) => (
    <button key={ref} type="button" className="pf-font-item" aria-pressed={current === ref} style={{ fontFamily: stack ?? 'var(--font)' }} onClick={() => props.onChange(ref)}>
      <span className="pf-font-name">{label}</span>
      <span className="pf-font-sample">Абв 12</span>
    </button>
  );
  return (
    <div className="stack-sm">
      {props.title && <span className="h3">{props.title}</span>}
      <div className="pf-font-list">
        {item('default', props.defaultLabel ?? t('profileFontDefault'), props.defaultStack ?? null)}
        {own && item(current, t('profileFontOwn'), fontStack(current))}
        {FONT_GROUPS.map((g) => (
          <div key={g.id} className="pf-font-group">
            <span className="tiny muted">{t(`profileFontGroup_${g.id}`)}</span>
            {g.fonts.map((f) => item(`p:${f.id}`, f.family, fontStack(`p:${f.id}`)))}
          </div>
        ))}
      </div>
      <Button
        size="sm"
        disabled={editing.uploading}
        onClick={async () => {
          const id = await editing.pickFont();
          if (id) props.onChange(`f:${id}`);
        }}
      >
        {t('profileFontUpload')}
      </Button>
      <span className="tiny muted">{props.uploadHint ?? t('profileFontUploadHint')}</span>
    </div>
  );
}
