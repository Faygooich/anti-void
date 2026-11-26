/*
 * The tutorial's little secret: at «скажите что-нибудь. Например, «Церетэл милашка»» a player who
 * really writes that gets an air kiss and a line of his. Loosely: case, ё/е, э/е, a soft sign,
 * punctuation and words around it don't matter («церетэл, ты милашка!!», «Церетель милашка»), and the
 * English phrase of the English line counts too.
 */
export function isSweetie(text: string): boolean {
  const s = text.toLowerCase().replace(/ё/g, 'е').replace(/э/g, 'е');
  if (/церет+е?л/.test(s) && /милаш/.test(s)) return true;
  return /cerete+l/.test(s) && /sweetie|cutie/.test(s);
}
