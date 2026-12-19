import { ENTRANCE, SHOO } from '../../tutorial/guide/guidePoses';
import type { LineId } from '../../tutorial/lines';
import { spotClick } from '../../tutorial/sound';
import type { AppController } from '../../app/AppController';
import type { MessageKey } from '../../i18n';
import type { Guide } from './Guide';
import { tabListPinned } from '../screens/game/PlayerTabList';
import { GUIDE_USERNAME } from '../../tutorial/kiss';
import { isSweetie } from '../../tutorial/sweetie';
import { setEditorMode } from '../../editor/object/editorMode';
import { touchUI } from '../../game/input/touch';
import type { SubspaceObject } from '../../types/subspace';
import type { RoomVisit } from '../../tutorial/guide/roomVisit';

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
  /** A line he breaks off the moment `done` holds (the player did it already): on to the next one at once. */
  sayUntil(id: LineId, done: () => boolean): Promise<void>;
  app: AppController;
  /** The pink pencil loop round an element (found again every frame); erased at the next `point` or at the end. */
  point(target: (() => Element | null) | null): void;
  /** Only what matches `allowed` (minus `except`) can be pressed until the next `fenceTo` or the end. */
  fenceTo(allowed: string | null, except?: string): void;
  until(test: () => boolean): Promise<void>;
  clickOn(selector: string): Promise<void>;
  /** An invisible floor on the page (client px: the line his feet go on), for places with no plate. */
  floorAt(x: number, y: number, width: number): Element;
  /** His own row in the Tab list (his real profile behind it), on or off. */
  tabRow(on: boolean): void;
  /** His kiss sticker on the player's own profile, for real (once while one hangs there): whether it stuck. */
  kiss(): Promise<boolean>;
  /** Him in the room the player is in, drawn by the game itself (the finale); null outside a room. */
  visitRoom(): RoomVisit | null;
  /** A quiet note in the room's chat, only for this player («@cereteel вышел»). */
  chatNote(kind: 'joined' | 'left', who: string): void;
}

/** The first element matching `selector` whose text includes `text`. */
export const byText = (selector: string, text: string) => () => [...document.querySelectorAll(selector)].find((e) => e.textContent?.includes(text)) ?? null;
/** «Играть» of the subspace menu: on the chosen card, or on the bar under the grid on a phone. */
const playButton = () =>
  [...document.querySelectorAll<HTMLElement>('.subs-grid [aria-pressed="true"] .sub-play, .subs-phone-bar > .btn-primary')].find((b) => b.offsetParent) ?? document.querySelector('.subs-grid');

/**
 * 1. The entrance. The light goes out, a spotlight comes on over an empty floor, Церетэл comes out
 * of a point in it (the cap a second behind him), introduces himself, squints at the player's
 * name, shows off his realm; the light comes back and he jumps onto the title of the home screen.
 */
export async function introScene(k: SceneKit): Promise<void> {
  const g = k.guide;
  // Nothing on the page answers from the first moment: not while it is dark, not when the light comes
  // back and he is still on his way to the title (each scene then lets through only what he points at).
  k.fenceTo('.tut-nothing');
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
  await k.sayUntil('matiaNew', () => app.screen.get().name === 'editor');
  await k.until(() => app.screen.get().name === 'editor');
  // The editor: everything in it works except leaving it.
  k.point(null);
  k.fenceTo('.med', '.med-top .btn-ghost');
  // He settles by the preview, on the edge of the «Стоит / Идёт / Бежит / Прыжок» switch under it: out
  // of the way of both panels.
  const perch = () => document.querySelector('.med-drive .segmented');
  await k.until(() => !!perch());
  await g.ctrl.goTo(perch(), 1, 'poof');
  await k.say('matia4');
  await k.say('matia5');
  // «Чем любоваться» is her looks: the parts one by one - a picture for each, or on to the next one
  // (the white shape stays). The temperament («Настройки Матии» → «Темперамент») works at any time and ends this.
  // The temperament lives under «Анимации» (opened on «Темперамент»).
  const settings = () => document.querySelector('.med-anim');
  const temperTab = byText('.med-right .part-pill', t('med_character'));
  const onCharacter = () => !!document.querySelector('.profile-card');
  const limbs: [string, LineId][] = [
    ['part_head', 'limbHead'],
    ['part_torso', 'limbTorso'],
    ['part_leftArm', 'limbArm'],
    ['part_leftLeg', 'limbLeg'],
  ];
  const hasPicture = () => !!byText('.med-right .btn', t('replaceImage'))();
  for (const [key, line] of limbs) {
    if (onCharacter()) break;
    const label = t(key as MessageKey);
    const pill = byText('.med-layer', label);
    const selected = () => pill()?.getAttribute('aria-pressed') === 'true';
    if (!selected()) k.point(pill);
    // On when this part has its picture, or when they go to another part (or to the character):
    // then at once, even in the middle of his line.
    let started = false;
    const moved = () => onCharacter() || (started && (!selected() || hasPicture()));
    const said = k.sayUntil(line, moved);
    await k.until(() => selected() || onCharacter());
    if (onCharacter()) {
      await said;
      break;
    }
    started = true;
    k.point(byText('.med-right .btn', t('uploadImage')));
    await k.until(moved);
    await said;
    if (hasPicture() && !onCharacter()) await k.wait(600);
  }
  if (!onCharacter()) {
    k.point(settings);
    await k.until(() => settings()?.getAttribute('aria-pressed') === 'true' || onCharacter());
  }
  if (!onCharacter()) {
    k.point(temperTab);
    await k.until(onCharacter);
  }
  k.point(null);
  // The player may pick while he is still talking: listen from now on.
  let chose = false;
  const picked = k.clickOn('.profile-card').then(() => (chose = true));
  await k.sayUntil('matia6', () => chose);
  await k.sayUntil('matia7', () => chose);
  await picked;
  const name = () => document.querySelector('.med-name');
  k.point(name);
  await k.sayUntil('matia8', () => app.screen.get().name !== 'editor');
  k.point(byText('.med-top .btn-primary', t('saveMatia')));
  await k.until(() => app.screen.get().name !== 'editor');
  k.point(null);
  k.fenceTo('.tut-nothing');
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

/**
 * 3. Talking. The player picks any open subspace and goes in; he shows the chat (they say something
 * real people hear), @links, the Tab list with himself in it and his profile behind his name.
 * Then home, onto the guestbook.
 */
export async function socialScene(k: SceneKit, t: (key: MessageKey) => string): Promise<void> {
  const g = k.guide;
  const app = k.app;
  // «Сёрфинг Сабспейсов».
  const surf = byText('.home .btn-primary', t('mySubspaces'));
  await k.until(() => !!surf());
  await g.ctrl.goTo(surf(), 0.86);
  k.point(surf);
  k.fenceTo('.home .stack .btn-primary');
  await k.until(() => app.screen.get().name === 'worlds');
  // «Публичные», any room, «Играть». Not «Создать новый» (that is later) or the owners' @links.
  const pub = byText('.subs-tabs .subs-tab', t('tab_public'));
  await k.until(() => !!pub());
  k.point(pub);
  // Cards or «Список» rows alike; «Создать новый» is a card, a row or the buttons of an empty «Мои».
  k.fenceTo('.subs-tabs, .subs-grid, .subs-phone-bar', '.sub-new, .subs-empty .btn, .sub-more, .at-link');
  await g.ctrl.goTo(document.querySelector('.subs .h2'), 0.9, 'poof');
  const inRoom = () => app.screen.get().name === 'game';
  const said = k.sayUntil('social1', inRoom);
  await k.until(() => pub()?.getAttribute('aria-pressed') === 'true' || inRoom());
  k.point(playButton);
  await said;
  await k.until(() => inRoom() && !!document.querySelector('.chat'));
  k.point(null);
  // In the room: the chat and the Tab list work, and the room itself (walking, Space); the rest of
  // the interface waits.
  // On a phone the Tab list opens from its chip in the top right.
  const tabChip = () => document.querySelector('.hud-tr .chip[title]');
  k.fenceTo(touchUI.get() ? '.chat, .tab-list, .hud-tr .chip[title]' : '.chat, .tab-list');
  await k.wait(900);
  const chat = () => document.querySelector('.chat');
  // On its top when there is room above it; else (a phone's chat high on the screen) under it.
  const c = chat()?.getBoundingClientRect();
  const above = !c || c.top > 150;
  await g.ctrl.goTo(above ? chat() : k.floorAt(c.left + c.width * 0.8, c.bottom + 130, 80), 0.8, 'poof');
  await k.say('social2');
  k.point(() => document.querySelector('.chat-input') ?? document.querySelector('.chat-open') ?? chat());
  const myLines = () => {
    const me = app.backend.get()?.account.id;
    return app.game?.stores.chat.get().filter((l) => l.kind === 'chat' && l.authorId === me) ?? [];
  };
  const mine = () => myLines().length;
  const before = mine();
  await k.sayUntil(touchUI.get() ? 'social3Touch' : 'social3', () => mine() > before);
  await k.until(() => mine() > before);
  k.point(null);
  await k.wait(500);
  // They really called him a sweetie: an air kiss and a wink before he goes on.
  if (myLines().slice(before).some((l) => isSweetie(l.text))) {
    g.ctrl.emote('airKiss');
    await k.say('sweetie');
  }
  await k.say('social4');
  await k.say('social5');
  // Tab: the list, with him at the bottom of it; once open it stays open (pinned) while he talks.
  k.tabRow(true);
  const list = () => document.querySelector('.tab-list');
  // Tab from the chat's field would only move the focus: out of it first.
  if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.chat')) document.activeElement.blur();
  // Watched from the first letter: a press during the line counts, pins it open and he goes on at once.
  const opened = () => {
    if (!list()) return false;
    tabListPinned.set(true);
    return true;
  };
  if (touchUI.get()) k.point(tabChip);
  await k.sayUntil(touchUI.get() ? 'social6Touch' : 'social6', opened);
  await k.until(opened);
  k.point(null);
  await k.wait(300);
  const row = () => document.querySelector('.tab-row[data-guide]');
  await k.say('social7');
  await g.ctrl.goTo(row(), 0.9, 'auto');
  k.point(row);
  // His profile: they open it from his row (maybe before he has finished), may leave him a sticker,
  // and close it again.
  k.fenceTo('.tab-list, [role="dialog"]');
  const his = () => app.profile.get()?.username === GUIDE_USERNAME;
  await k.sayUntil('social8', his);
  await k.until(his);
  k.point(null);
  // The sticker's drawing and placing reach outside the page's window: nothing fenced while it is open.
  k.fenceTo(null);
  await k.wait(700);
  await k.sayUntil('social9', () => !app.profile.get());
  await k.until(() => !app.profile.get());
  k.tabRow(false);
  tabListPinned.set(false);
  // Home, onto the guestbook.
  k.fenceTo('.tut-nothing');
  await g.ctrl.vanish();
  app.leaveGame();
  app.home();
  // The guestbook's card shows once it has entries (on the site it always has): a moment to load.
  const book = () => document.querySelector('.home .gb-preview');
  const since = performance.now();
  await k.until(() => !!book() || performance.now() - since > 3000);
  await k.wait(600);
  if (!book()) {
    await g.ctrl.appearOn(document.querySelector('.home .title'), 0.18);
    return;
  }
  await g.ctrl.appearOn(book(), 0.8);
  await k.say('guest1');
  await k.say('guest2');
}

/**
 * 4. The profile. They open their own from the @nick menu, he tells them what it is, they make
 * something of it and save; he sticks his kiss on it (a real sticker, from his account) and winks.
 */
export async function profileScene(k: SceneKit, t: (key: MessageKey) => string): Promise<void> {
  const g = k.guide;
  const app = k.app;
  const nick = () => document.querySelector('.home .my-nick-menu > .link-btn');
  const mineOpen = () => !!app.profile.get() && app.profile.get()?.username === app.backend.get()?.account.username;
  k.point(nick);
  k.fenceTo('.home .my-nick-menu');
  await g.ctrl.goTo(nick(), 0.5);
  const menu = () => !!document.querySelector('.my-nick-menu .nick-menu-pop') || mineOpen();
  await k.sayUntil('profile1', menu);
  await k.until(menu);
  k.point(byText('.my-nick-menu .nick-menu-pop .btn', t('myProfile')));
  // Out of the menu's way (it opens upward over the right of «Войти по @id»): onto its left end.
  if (!mineOpen()) void g.ctrl.goTo(document.querySelector('.home .stack > .btn:not(.btn-primary)'), 0.1);
  k.fenceTo('.my-nick-menu .nick-menu-pop .btn:first-child');
  await k.until(() => mineOpen() && !!document.querySelector('.profile-head'));
  k.point(null);
  // On the page: everything in it works except closing it and «Отмена».
  k.fenceTo('[role="dialog"], .pf-pop-bar', '.profile-close, .pf-savebar .btn-ghost');
  await k.wait(500);
  // On the page's own buttons, right of «Ссылка на профиль» (the top of the page may be off screen).
  await g.ctrl.goTo(document.querySelector('.profile-actions .btn'), 0.9, 'poof');
  await k.say('profile2');
  await k.say('profile3');
  const edit = byText('.profile-actions .btn', t('profileEdit'));
  k.point(edit);
  const editing = () => !!document.querySelector('.pf-savebar');
  await k.sayUntil('profile4', editing);
  await k.until(editing);
  k.point(byText('.pf-savebar .btn-primary', t('save')));
  // Saved: the bar goes (Отмена is fenced off, so only saving closes it).
  await k.until(() => !editing());
  k.point(null);
  await k.wait(500);
  await k.say('profile5');
  if (await k.kiss()) {
    await k.wait(350);
    g.ctrl.showFace('wink', 500);
  }
  await k.wait(900);
}

/**
 * 5. Their own world. Out of the profile, «Сёрфинг», a new subspace (or one of theirs), in; the
 * editor in its simple mode: something pulled out of the void, moved or turned; the full mode
 * mentioned (it may be looked at); «Готово».
 */
export async function worldScene(k: SceneKit, t: (key: MessageKey) => string): Promise<void> {
  const g = k.guide;
  const app = k.app;
  // Still on their profile, with his kiss on it: out through the cross.
  const close = () => document.querySelector('.profile-close');
  const closed = () => !app.profile.get();
  if (!closed()) {
    k.point(close);
    k.fenceTo('.profile-close');
    await k.sayUntil('world1', closed);
    await k.until(closed);
  } else await k.say('world1');
  k.point(null);
  // «Сёрфинг Сабспейсов».
  const surf = byText('.home .btn-primary', t('mySubspaces'));
  await k.until(() => !!surf());
  k.fenceTo('.home .stack .btn-primary');
  k.point(surf);
  await g.ctrl.goTo(surf(), 0.86, 'poof');
  await k.until(() => app.screen.get().name === 'worlds');
  // «Мои»: a new one, or one of theirs.
  await k.until(() => !document.querySelector('.subs-loading'));
  await k.wait(300);
  const own = (app.subspaces.get()?.mine.length ?? 0) > 0;
  const create = () => document.querySelector('.sub-new');
  const inRoom = () => app.screen.get().name === 'game' && !!app.game;
  await g.ctrl.goTo(document.querySelector('.subs .h2'), 0.9, 'poof');
  if (own) {
    // The menu opens on «Все», where the first room is most likely someone else's: «Мои» first, then
    // «Играть» of the chosen one of theirs (or «Создать новый», there too).
    const mine = byText('.subs-tabs .subs-tab', t('tab_mine'));
    const onMine = () => !mine() || mine()?.getAttribute('aria-pressed') === 'true';
    k.point(() => (onMine() ? playButton() : mine()));
    k.fenceTo('.subs-tabs, .subs-grid, .subs-phone-bar, [role="dialog"]', '.sub-more, .at-link');
    await k.sayUntil('world2b', inRoom);
  } else {
    k.point(create);
    k.fenceTo('.sub-new, [role="dialog"]', '.sub-new .btn');
    await k.sayUntil('world2', inRoom);
  }
  await k.until(inRoom);
  k.point(null);
  // Their room. The editor opens in its simple mode.
  setEditorMode('simple');
  const editorBtn = byText('.hud .btn-primary', t('editor'));
  await k.until(() => !!editorBtn());
  k.fenceTo('.tut-nothing');
  await k.wait(900);
  await g.ctrl.goTo(editorBtn(), 0.3, 'poof');
  const game = () => app.game;
  const objects = (): SubspaceObject[] => game()?.session.client.state.subspace.objects ?? [];
  const editing = () => !!game()?.stores.editor.get().active;
  await k.say(objects().length ? 'world3b' : 'world3');
  k.point(editorBtn);
  k.fenceTo('.hud .btn-primary');
  await k.until(editing);
  // In the editor everything works but leaving it (and playing as a guest, which leaves it too).
  k.point(null);
  k.fenceTo('body', '.editor-head > .btn-primary, .editor-tools > .btn:last-child');
  // He stands on the floor of the page left of the panel, out of its way.
  const panel = () => document.querySelector('.object-panel')?.getBoundingClientRect();
  await k.until(() => !!panel());
  const p = panel()!;
  await g.ctrl.goTo(k.floorAt(Math.max(140, p.left - 160), window.innerHeight - 40, 220), 0.5, 'poof');
  const before = new Set(objects().map((o) => o.id));
  const added = () => objects().find((o) => !before.has(o.id));
  // The list of kinds is taller than the screen: the loop goes round its title (or «+ Добавить объект»).
  k.point(() => document.querySelector('.editor-view[data-editor-view="add"] .editor-view-title') ?? byText('.object-panel .btn-primary', t('addObject'))());
  await k.sayUntil('world4', () => !!added());
  await k.until(() => !!added());
  k.point(null);
  // Moved or turned: anything of where it is or how it stands, compared with how it came out.
  const pose = (o: SubspaceObject | undefined) => {
    if (!o) return '';
    const r = o as SubspaceObject & Record<string, unknown>;
    return JSON.stringify([r.position, r.local, r.wallId, r.part, r.depthOffset, r.rotation, r.tilt, r.scale]);
  };
  const id = added()!.id;
  await k.wait(400);
  const first = pose(objects().find((o) => o.id === id));
  const moved = () => {
    const o = objects().find((x) => x.id === id);
    return !o || pose(o) !== first;
  };
  // On a phone there is no Ctrl+Z: the arrow back in the panel, ringed while he says so.
  if (touchUI.get()) k.point(() => document.querySelector('.editor-tools > .btn:first-child'));
  await k.sayUntil(touchUI.get() ? 'world5Touch' : 'world5', moved);
  k.point(null);
  await k.until(moved);
  await k.wait(500);
  // The full mode: shown, and they may look in.
  k.point(() => document.querySelector('.editor-mode .segmented'));
  await k.say('world6');
  // «Готово».
  k.point(() => document.querySelector('.editor-head > .btn-primary'));
  k.fenceTo('body', '.editor-tools > .btn:last-child');
  await k.until(() => !editing());
  k.point(null);
}

/**
 * 6. The end. He comes out of a point in their room and sits there among their things like a Матия
 * of theirs, says goodbye, and goes «Пуф!» - the cap hangs in the air half a second longer.
 */
export async function finalScene(k: SceneKit): Promise<void> {
  const g = k.guide;
  // Their room is theirs again: the camera turns, the Матия walks (the rest of the interface waits).
  k.fenceTo('canvas.world');
  k.point(null);
  if (g.ctrl.visible) await g.ctrl.vanish();
  await k.wait(500);
  const visit = k.visitRoom();
  if (!visit) {
    // Not in a room after all: the goodbye where he is.
    await g.ctrl.appearOn(document.querySelector('.h2, .title'), 0.5);
    for (const id of ['final1', 'final2', 'final3', 'final4'] as const) await k.say(id);
    await g.ctrl.vanishLeavingCap(500);
    return;
  }
  try {
    g.ctrl.onPop?.(true);
    await visit.appear();
    g.ctrl.follow = () => visit.frame();
    await k.wait(700);
    for (const id of ['final1', 'final2', 'final3', 'final4'] as const) await k.say(id);
    await k.wait(300);
    // The last «Пуф!» there in the room, like a Матия's, the cap left hanging; and in the chat he
    // has left, like any player.
    g.ctrl.onPop?.(false);
    await visit.vanish(500);
    k.chatNote('left', `@${GUIDE_USERNAME}`);
  } finally {
    g.ctrl.follow = null;
    visit.dispose();
  }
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
