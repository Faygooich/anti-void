import { ENTRANCE } from '../../tutorial/guide/guidePoses';
import type { LineId } from '../../tutorial/lines';
import { spotClick } from '../../tutorial/sound';
import type { Guide } from './Guide';

/** Thrown out of a scene when the player leaves the tutorial in the middle. */
export class SceneCancelled extends Error {}

/** What a scene plays with. Every wait checks that the tutorial is still on. */
export interface SceneKit {
  guide: Guide;
  line(id: LineId): string;
  /** The darkness over the page: 0 none … 1 the theatre before the show; fades over `ms`. */
  dark(level: number, ms: number): Promise<void>;
  /** The spotlight from above (its floor is `spot()`). */
  beam(on: boolean): void;
  /** The floor in the middle of the spotlight. */
  spot(): Element | null;
  wait(ms: number): Promise<void>;
  /** He says a line, the step goes on when it has gone. */
  say(id: LineId): Promise<void>;
}

/**
 * 1. The entrance. The light goes out, a spotlight comes on over an empty floor, Церетэл comes out
 * of a point in it (the cap a second behind him), introduces himself, squints at the player's
 * name, shows off his realm; the light comes back and he jumps onto the title of the home screen.
 */
export async function introScene(k: SceneKit): Promise<void> {
  const g = k.guide;
  await k.dark(1, 650);
  await k.wait(700);
  // The spotlight: a switch, a flicker, on.
  spotClick();
  k.beam(true);
  await k.wait(750);
  // On the stage he is four times his size; he comes down to it on the way to the title.
  g.ctrl.sizeTo(4);
  await g.ctrl.appearOn(k.spot(), 0.5, ENTRANCE);
  // His cap drifts down the beam onto his head; he speaks once it is on.
  await k.wait(4200);
  await k.say('intro1');
  await k.say('intro2');
  await k.say('intro3');
  await k.say('intro4');
  // «(Церетэл щурится на ник, как будто читает его по слогам.)»
  g.ctrl.showFace('squint', 1800);
  await k.wait(1100);
  await k.say('intro5');
  g.ctrl.emote('behold');
  await k.say('intro6');
  await k.say('intro7');
  await k.say('intro8');
  // The light comes back; he jumps out of the spotlight onto the title.
  void k.dark(0, 800);
  k.beam(false);
  await k.wait(450);
  g.ctrl.sizeTo(1, 0.7);
  // Left of the player's own Матия, who stands over the middle of the title.
  await g.ctrl.goTo(document.querySelector('.home .title'), 0.18, 'jump');
}
