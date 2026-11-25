const OPEN_KEY = 'anti-void.seasonPanel';

/**
 * Local build only: whether this tab asked for the season's test clock (`?season` or `?seasonAt=`
 * once; it then stays for the tab, through the site's own moves and reloads).
 */
export function seasonPanelWanted(): boolean {
  let on = /[?&]season/.test(location.search);
  try {
    if (on) sessionStorage.setItem(OPEN_KEY, '1');
    else on = sessionStorage.getItem(OPEN_KEY) === '1';
  } catch {
    /* only this page */
  }
  return on;
}
