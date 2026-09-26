import { useEffect, useState } from 'react';
import type { AssetStore } from '../storage/AssetStore';
import type { CharacterData } from '../types/character';
import { renderPortrait } from './guestbook/portrait';

/**
 * A Матия's avatar as the rest of Anti-void shows it (a guestbook entry, the "Мои Матии" list): the
 * first idle frame of its head on the soft accent tile, or the name's first letter without a head
 * image. `className` sizes it.
 */
export function MatiaAvatar(props: { character: CharacterData | null; assets: AssetStore; className?: string }) {
  const { character, assets } = props;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    if (!character) {
      setUrl(null);
      return;
    }
    void renderPortrait(character, assets).then((blob) => {
      if (!alive) return;
      made = blob ? URL.createObjectURL(blob) : null;
      setUrl(made);
    });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [character, assets]);
  return (
    <span className={`world-icon ${props.className ?? ''}`} aria-hidden>
      {url ? <img src={url} alt="" /> : (character?.name.slice(0, 1).toUpperCase() ?? '')}
    </span>
  );
}
