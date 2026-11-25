import { seasonStore } from '../../app/season';
import { siteIcon } from './seasonArt';

/**
 * The browser tab's icon and the phone's home-screen icon follow the season (Церетэл's cap with
 * snow, a колпак on 31.12-1.01); back to favicon.png when the season has nothing to show.
 */
export function installSeasonFavicon(): void {
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]')];
  const usual = links.map((l) => l.getAttribute('href') ?? './favicon.png');
  const apply = () => {
    const art = siteIcon(seasonStore.get());
    links.forEach((l, i) => {
      const href = art ?? usual[i]!;
      if (l.getAttribute('href') !== href) l.setAttribute('href', href);
    });
  };
  apply();
  seasonStore.subscribe(apply);
}
