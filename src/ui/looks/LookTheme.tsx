import type { CSSProperties, ReactNode } from 'react';
import { useAssetUrl } from '../../editor/useAssetUrl';
import type { WindowLook } from '../../model/look';
import type { AssetStore } from '../../storage/AssetStore';
import { fontStack, useFonts } from '../profile/fonts';
import { backgroundStyle, panelShape, panelVars, themeVars } from '../profile/looks';

/** What dresses a window in a look: the attributes and style for its root, and its background layers. */
export interface LookTheme {
  root: { className: string; style: CSSProperties; 'data-panel-style': string; 'data-panel-shape': string; 'data-panel-image'?: ''; 'data-panel-blur'?: 'off' };
  layers: ReactNode;
}

/**
 * A window dressed like a profile: the background under it, its panels (`.lt-panel` inside) in the
 * look's style, its colours and a font per text (`--pf-font-title`, `-text`, `-buttons`). Null
 * without a look: the window keeps the interface's own card.
 */
export function useLookTheme(look: WindowLook | null | undefined, assets: AssetStore): LookTheme | null {
  const panelUrl = useAssetUrl(assets, look?.panels.image.asset ?? null);
  const bgUrl = useAssetUrl(assets, look?.background.kind === 'image' ? look.background.asset : null);
  useFonts(look ? Object.values(look.fonts) : [], assets);
  if (!look) return null;
  const fonts: Record<string, string> = {};
  for (const [field, ref] of Object.entries(look.fonts)) {
    const stack = fontStack(ref);
    if (stack) fonts[`--pf-font-${field}`] = stack;
  }
  const bg = backgroundStyle(look.background, bgUrl);
  return {
    root: {
      className: 'look-theme',
      style: { ...themeVars(look), ...fonts, ...panelVars(look.panels, panelUrl) },
      'data-panel-style': look.panels.style,
      'data-panel-shape': panelShape(look.panels),
      ...(look.panels.image.asset && panelUrl ? { 'data-panel-image': '' as const } : {}),
      ...(look.panels.blur ? {} : { 'data-panel-blur': 'off' as const }),
    },
    layers: (
      <>
        {bg && <div className="pf-bg" style={bg} aria-hidden />}
        {look.background.kind === 'image' && look.background.dim > 0 && <div className="pf-dim" style={{ opacity: look.background.dim }} aria-hidden />}
      </>
    ),
  };
}
