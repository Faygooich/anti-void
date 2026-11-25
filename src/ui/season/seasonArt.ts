import { atLeast, type Season, type SeasonStageId } from '../../model/season';

/**
 * The author's own drawings for the season (src/content/season/, the same folders as the drawing
 * kit in artifacts/new-year-2027/kit): `icons/close.png`, `site/favicon-winter.png`… Only their
 * URLs are bundled; a picture loads when a stage first shows it. A drawing not there yet means
 * the usual look stays: nothing breaks, nothing waits.
 */
const ART = import.meta.glob('../../content/season/**/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

const BY_NAME = new Map<string, string>();
for (const [path, url] of Object.entries(ART)) BY_NAME.set(path.slice(path.indexOf('/season/') + 8, -4), url);

/** The URL of a drawing (`icons/close`), or null when the author hasn't drawn it yet. */
export function seasonArt(name: string): string | null {
  return BY_NAME.get(name) ?? null;
}

/** The icons that turn wintry first (23.11): the ones seen most. The rest follow on 1.12. */
export const FIRST_ICONS: ReadonlySet<string> = new Set(['close', 'plus', 'chevron', 'left', 'right', 'up', 'down', 'settings', 'edit', 'eye', 'play', 'check', 'search', 'more', 'chat', 'star', 'heart', 'house']);

/** The winter drawing of an icon if the season shows it now. */
export function winterIcon(season: Season, name: string): string | null {
  const stage: SeasonStageId = FIRST_ICONS.has(name) ? 'icons1' : 'winter';
  return atLeast(season, stage) ? seasonArt(`icons/${name}`) : null;
}

/** The site's icon (Церетэл's cap) for the season: a колпак in the event, snow on the cap from 19.11. */
export function siteIcon(season: Season): string | null {
  if (season.event) return seasonArt('site/favicon-kolpak') ?? seasonArt('site/favicon-winter');
  return atLeast(season, 'capSnow') ? seasonArt('site/favicon-winter') : null;
}
