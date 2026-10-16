import type { AppController } from '../app/AppController';
import { setTutorialState } from './tutorialState';

/**
 * Begins the tutorial from the home screen (the invitation's «Да», the cap circle, the Account
 * screen's «again»). Until stage 3 the tour itself does not exist: a toast says where it will start.
 */
export function startTutorial(app: AppController, accountId: string): void {
  setTutorialState(accountId, 'started');
  if (app.screen.get().name !== 'home') app.home();
  app.notify('tutorialSoon');
}
