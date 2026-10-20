import { ENTRANCE, SHOO } from '../../tutorial/guide/guidePoses';
import type { LineId } from '../../tutorial/lines';
import { spotClick } from '../../tutorial/sound';
import type { AppController } from '../../app/AppController';
import type { MessageKey } from '../../i18n';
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
  say(id: LineId, onCue?: (cue: string) => void): Promise<void>;
  app: AppController;
  /** The pink pencil loop round an element (found again every frame); erased at the next `point` or at the end. */
  point(target: (() => Element | null) | null): void;
  /** Only what matches `allowed` (minus `except`) can be pressed until the next `fenceTo` or the end. */
  fenceTo(allowed: string | null, except?: string): void;
  until(test: () => boolean): Promise<void>;
  clickOn(selector: string): Promise<void>;
  /** An invisible floor on the page (client px: the line his feet go on), for places with no plate. */
  floorAt(x: number, y: number, width: number): Element;
}

/** The first element matching `selector` whose text includes `text`. */
export const byText = (selector: string, text: string) => () => [...document.querySelectorAll(selector)].find((e) => e.textContent?.includes(text)) ?? null;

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
  // He comes out bareheaded and says hello; then his cap drifts down the beam onto his head.
  g.ctrl.capOff = true;
  await g.ctrl.appearOn(k.spot(), 0.5, ENTRANCE);
  await k.wait(900);
  await k.say('intro2');
  await g.ctrl.dropCap();
  await k.wait(400);
  await k.say('intro3');
  // «(Церетэл щурится на ник...)» is in the line itself.
  await k.say('intro4');
  g.ctrl.emote('behold');
  await k.say('intro6');
  await k.say('intro7');
  await k.say('intro8');
  // The light comes back; he jumps out of the spotlight onto the title.
  void k.dark(0, 800);
  k.beam(false);
  await k.wait(450);
  // The page under the dark may still be settling (a screen this tall re-centres its column): jump
  // only once the title has stayed put for a moment.
  const title = () => document.querySelector('.home .title')?.getBoundingClientRect().top ?? 0;
  let last = title();
  await k.until(() => {
    const now = title();
    const still = Math.abs(now - last) < 1;
    last = now;
    return still;
  });
  g.ctrl.sizeTo(1, 0.7);
  // Left of the player's own Матия, who stands over the middle of the title.
  await g.ctrl.goTo(document.querySelector('.home .title'), 0.18, 'jump');
}

/**
 * 2. The first Матия. With none yet (2а): he knocks on «Ваша Матия», the player opens «Мои Матии» and
 * «Новая Матия», and he goes through the editor with them - the body, «Дальше», the character, the
 * name, «Сохранить» - waiting for them at each step; back home he walks round the new Матия. With one
 * already (2б): he looks her over and shows off his flies.
 */
export async function matiaScene(k: SceneKit, t: (key: MessageKey) => string): Promise<void> {
  const g = k.guide;
  const app = k.app;
  const chip = () => document.querySelector('.home .matia-chip');
  // While he talks nothing on the page answers; then only what he points at.
  k.fenceTo('.tut-nothing');
  if (app.matias.get().length) {
    // 2б: he comes over to the player's own Матия on the stage.
    const stage = document.querySelector('.home .home-matia')?.getBoundingClientRect();
    if (stage) await g.ctrl.goTo(k.floorAt(stage.left + stage.width / 2 + 70, stage.top + stage.height * 0.8, 60), 0.5);
    await k.say('hasMatia1');
    k.point(chip);
    await k.say('hasMatia2');
    k.point(null);
    await flies(k);
    return;
  }
  // 2а
  await k.say('matia1');
  await k.say('matia2');
  // He knocks on the chip.
  await g.ctrl.goTo(chip(), 0.88);
  g.ctrl.emote('beckon');
  k.point(chip);
  k.fenceTo('.home .matia-chip');
  await k.until(() => app.screen.get().name === 'matias');
  // «Мои Матии»: empty; he points at «Новая Матия».
  const add = byText('.btn', t('newMatia'));
  await k.until(() => !!add());
  k.point(add);
  k.fenceTo('.worlds .btn-primary');
  await g.ctrl.goTo(add(), 0.85, 'poof');
  await k.say('matiaNew');
  await k.until(() => app.screen.get().name === 'editor');
  // The editor: everything in it works except leaving it.
  k.point(null);
  k.fenceTo('.editor-layout', '.editor-bottom .btn-ghost, .editor-bottom .link-btn');
  // He settles by the preview, on the edge of the «стоит / идёт / бежит» switch under it: out of the
  // way of both panels (their tops are at the very top of the screen).
  const perch = () => document.querySelector('.editor-bottom .segmented');
  await k.until(() => !!perch());
  await g.ctrl.goTo(perch(), 1, 'poof');
  await k.say('matia4');
  await k.say('matia5');
  // «Чем любоваться» is her looks: the parts one by one - a picture for each, or on to the next one
  // (the white shape stays). «Дальше» (to the character) works at any time and ends this.
  const next = byText('.editor-bottom .btn-primary', t('nextCharacter'));
  const onCharacter = () => !!document.querySelector('.profile-card');
  const limbs: [string, LineId][] = [
    ['part_head', 'limbHead'],
    ['part_torso', 'limbTorso'],
    ['part_leftArm', 'limbArm'],
    ['part_leftLeg', 'limbLeg'],
  ];
  for (const [key, line] of limbs) {
    if (onCharacter()) break;
    const label = t(key as MessageKey);
    const pill = byText('.part-pill', label);
    const selected = () => pill()?.getAttribute('aria-pressed') === 'true';
    if (!selected()) k.point(pill);
    const said = k.say(line);
    await k.until(() => selected() || onCharacter());
    if (onCharacter()) break;
    k.point(byText('.editor-left .btn', t('uploadImage')));
    await said;
    // On when this part has its picture, or when they go to another part (or to the character).
    await k.until(() => onCharacter() || !selected() || !!byText('.editor-left .btn', t('replaceImage'))());
    if (byText('.editor-left .btn', t('replaceImage'))() && !onCharacter()) await k.wait(600);
  }
  k.point(next);
  await k.until(() => !!document.querySelector('.profile-card'));
  k.point(null);
  // The player may pick while he is still talking: listen from now on.
  const picked = k.clickOn('.profile-card');
  await k.say('matia6');
  await k.say('matia7');
  await picked;
  const name = () => document.querySelector('.editor-right input');
  k.point(name);
  await k.say('matia8');
  k.point(byText('.editor-bottom .btn-primary', t('saveMatia')));
  await k.until(() => app.screen.get().name !== 'editor');
  k.point(null);
  k.fenceTo(null);
  // Home: the new Матия comes out on the stage; he walks round her.
  app.home();
  await k.until(() => !!document.querySelector('.home .home-matia'));
  await k.wait(500);
  const stage = document.querySelector('.home .home-matia')!.getBoundingClientRect();
  const floorY = stage.top + stage.height * 0.8;
  const cx = stage.left + stage.width / 2;
  const walk = k.floorAt(cx, floorY, 260);
  await g.ctrl.goTo(walk, 0.12, 'poof');
  await g.ctrl.goTo(walk, 0.88);
  await g.ctrl.goTo(walk, 0.7);
  await k.say('matia9');
  // Then the same as for a player who had a Матия already.
  k.point(chip);
  await k.say('hasMatia2');
  k.point(null);
  await flies(k);
}

/** «А можно завести ещё. Я вот один-» - two tiny flies of him buzz up, he shoos them - «...но меня и одного хватает.» */
async function flies(k: SceneKit): Promise<void> {
  const g = k.guide;
  await k.say('hasMatia3', (cue) => {
    if (!cue.startsWith('появля') && !cue.startsWith('two')) return;
    g.ctrl.summonFlies(1.9);
    setTimeout(() => void g.ctrl.playClip(SHOO), 900);
  });
  await k.say('hasMatia4');
}
