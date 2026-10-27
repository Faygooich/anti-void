import { Store } from '../../utils/emitter';

/**
 * The colliders' view: the picked object's frames are always drawn while the editor is open; `all`
 * draws every collider of the room. It lasts while the tab is open.
 */
export const colliderView = new Store<{ all: boolean }>({ all: false });

export function setColliderViewAll(all: boolean): void {
  colliderView.set({ all });
}

/**
 * Editing a hand-made collider in the room: `on`, the picked object's shapes wear handles on their
 * faces to drag; `index` is the shape that has them (the card in the panel and a click on the frame choose it).
 */
export const colliderEdit = new Store<{ on: boolean; index: number; zone: string | null }>({ on: false, index: 0, zone: null });

/** The picked object's hand-made collider takes the handles (or loses them). */
export function setColliderEdit(on: boolean): void {
  colliderEdit.set({ on, index: 0, zone: null });
}

/** The zone of the rule `ruleId` takes the handles; null takes them off. */
export function setZoneEdit(ruleId: string | null): void {
  colliderEdit.set({ on: ruleId !== null, index: 0, zone: ruleId });
}

export function pickCollider(index: number): void {
  colliderEdit.update((e) => ({ ...e, index }));
}
