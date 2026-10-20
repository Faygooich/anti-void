import type { AppController } from '../app/AppController';
import type { PlayerListItem } from '../game/GameStores';
import type { Sticker } from '../model/stickers';
import { Store } from '../utils/emitter';
import { wakeSound } from './sound';
import { setTutorialState } from './tutorialState';

/** The tutorial under way (TutorialStage plays it), or null. */
export interface TutorialRun {
  accountId: string;
  /** The player's @name, for «@ник» in his lines. */
  nick: string;
}

export const tutorialRun = new Store<TutorialRun | null>(null);

/** Церетэл's own row in the Tab list while the tutorial shows it (his real @cereteel profile behind it). */
export const tabListGuide = new Store<PlayerListItem | null>(null);

/** His kiss, just stuck on the player's profile: an open profile shows it at once. */
export const guideSticker = new Store<Sticker | null>(null);

/**
 * Begins the tutorial from the home screen (the invitation's «Да», the cap circle, the Account
 * screen's «again»). Called from a click, so the sound can be woken here.
 */
export function startTutorial(app: AppController, accountId: string): void {
  if (tutorialRun.get()) return;
  setTutorialState(accountId, 'started');
  if (app.screen.get().name !== 'home') app.home();
  wakeSound();
  tutorialRun.set({ accountId, nick: app.backend.get()?.account.username ?? '' });
}

/** The tutorial is over (left in the middle, or gone through: `done`). */
export function endTutorial(done: boolean): void {
  const run = tutorialRun.get();
  if (!run) return;
  if (done) setTutorialState(run.accountId, 'done');
  tabListGuide.set(null);
  tutorialRun.set(null);
}
