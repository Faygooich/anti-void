import { roomFps, showFps } from '../../../game/graphics';
import { useStore } from '../../hooks';

/**
 * «Показывать FPS»: the frames the room really drew each second, in ink in the top left corner,
 * over everything (windows too) and never in the way of a click. Like Fraps.
 */
export function FpsCounter() {
  const on = useStore(showFps);
  const fps = useStore(roomFps);
  if (!on || fps === null) return null;
  return (
    <div className="fps-counter" aria-hidden>
      {fps}
    </div>
  );
}
