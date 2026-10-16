/**
 * Where a player is with the tutorial, kept in this browser per account (the author's choice:
 * nothing on the server). No record yet means the invitation has not been answered.
 * - `declined`: said «Нет»; the cap circle in the corner starts it later.
 * - `started`: said «Да» (or began it from the circle) and has not finished it yet.
 * - `done`: went through to the end; the circle is gone, the Account screen replays it.
 */
export type TutorialState = 'declined' | 'started' | 'done';

const STATES: readonly TutorialState[] = ['declined', 'started', 'done'];

export const tutorialKey = (accountId: string) => `anti-void.tutorial.${accountId}`;

export function tutorialState(accountId: string): TutorialState | null {
  try {
    const v = localStorage.getItem(tutorialKey(accountId));
    return STATES.includes(v as TutorialState) ? (v as TutorialState) : null;
  } catch {
    return null;
  }
}

export function setTutorialState(accountId: string, state: TutorialState): void {
  try {
    localStorage.setItem(tutorialKey(accountId), state);
  } catch {
    /* private mode: the invitation comes again next visit */
  }
}

/** The cap circle stays in the corner until the tutorial has been gone through once. */
export function showsCircle(state: TutorialState | null): boolean {
  return state === 'declined' || state === 'started';
}
