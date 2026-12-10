import { onPhotoFloor, PHOTO_ROOM_HANDLE, type PhotoBackdrop, type PhotoCamera, type PhotoPut, type PhotoState } from '../src/model/groupPhoto';
import { NY2027_PHOTO, photoOpenAt } from '../src/model/season';
import type { SubspaceData } from '../src/types/subspace';
import type { AppDatabase } from './db';
import { seasonNow } from './season';

/** Why a change to the photo was refused (the HTTP layer turns it into a status). */
export type PhotoRefusal = 'closed' | 'frozen' | 'notMember' | 'noMatia' | 'offFloor' | 'full' | 'conflict' | 'noScene' | 'notFound';

export class PhotoError extends Error {
  constructor(
    readonly code: PhotoRefusal,
    readonly version?: number,
  ) {
    super(code);
  }
}

/**
 * The rules of the New Year group photo, all checked here on the server (the client only hides
 * buttons): who may stand on it, until when, where. The data lives in AppDatabase (photo_* tables).
 */
export class GroupPhoto {
  private warned = false;

  constructor(
    private readonly db: AppDatabase,
    /** The running copy of a subspace (newer than the database until its save), or null. */
    private readonly live: (handle: string) => Readonly<SubspaceData> | null,
    private readonly now: () => number = seasonNow,
  ) {}

  /**
   * What happens by itself: at 31.12 00:00 the room is copied if the admin has not done it; at 5.01
   * 00:00 the photo freezes. Run every minute and before every request (the server may have been
   * down at midnight).
   */
  tick(): void {
    const t = this.now();
    if (t >= NY2027_PHOTO.from && !this.db.photoScene() && !this.db.photoFinal()) {
      try {
        this.takeScene();
        console.log('[photo] the room for the group photo was copied by itself');
      } catch (err) {
        // said once, then tried quietly every minute
        if (!this.warned) console.warn('[photo] could not copy the room:', err instanceof Error ? err.message : err);
        this.warned = true;
      }
    }
    if (t >= NY2027_PHOTO.to && this.db.freezePhoto(t)) console.log('[photo] the group photo is frozen');
  }

  /** The photo as the player sees it; `since` = the rev they have (answers null when nothing changed). */
  state(userId: string, since: number | null, admin = false): PhotoState | null {
    this.tick();
    const rev = this.db.photoRev();
    if (since !== null && since === rev) return null;
    const final = this.db.photoFinal();
    const t = this.now();
    const open = photoOpenAt(t);
    return {
      rev,
      frozen: !!final,
      // The admin may place a test Матия before the opening and without the badge; it is seen by the admin only until then.
      open: !final && (open || admin),
      member: admin || this.db.hasEventBadge(userId, 'ny2027'),
      scene: final ? final.scene : this.db.photoScene(),
      entries: final ? final.entries : open || admin ? this.db.photoEntries() : [],
      finalImage: final?.image ?? null,
      now: t,
    };
  }

  private writable(userId: string, admin: boolean): void {
    this.tick();
    if (this.db.photoFinal()) throw new PhotoError('frozen');
    if (admin) return; // the admin's test placing: not bound to the opening or the badge
    if (!photoOpenAt(this.now())) throw new PhotoError('closed');
    if (!this.db.hasEventBadge(userId, 'ny2027')) throw new PhotoError('notMember');
  }

  /** Puts or moves the player's own Матия. Returns her new version. */
  put(userId: string, body: PhotoPut, admin = false): number {
    this.writable(userId, admin);
    const scene = this.db.photoScene();
    if (!scene) throw new PhotoError('noScene');
    const matia = this.db.listMatias(userId).find((m) => m.character.id === body.characterId);
    if (!matia) throw new PhotoError('noMatia');
    if (!onPhotoFloor(scene.subspace, body.x, body.z)) throw new PhotoError('offFloor');
    const r = this.db.putPhotoEntry(userId, matia.character, body, this.now());
    if (r.kind === 'full') throw new PhotoError('full');
    if (r.kind === 'conflict') throw new PhotoError('conflict', r.version);
    return r.version;
  }

  remove(userId: string, admin = false): void {
    this.writable(userId, admin);
    this.db.deletePhotoEntry(userId);
  }

  /** The admin's «Снять комнату для фото»: a copy of the room as it is now (its running state if open). */
  takeScene(): void {
    if (this.db.photoFinal()) throw new PhotoError('frozen');
    const live = this.live(PHOTO_ROOM_HANDLE);
    const subspace = live ?? this.db.loadSubspace(PHOTO_ROOM_HANDLE)?.subspace;
    if (!subspace) throw new PhotoError('notFound');
    this.db.setPhotoScene(structuredClone(subspace) as SubspaceData, this.now());
  }

  setCamera(camera: PhotoCamera): void {
    if (this.db.photoFinal()) throw new PhotoError('frozen');
    if (!this.db.setPhotoCamera(camera)) throw new PhotoError('noScene');
  }

  /** The editor's backdrop, drawn by the admin's browser for the copy and camera kept now. */
  setBackdrop(backdrop: PhotoBackdrop): void {
    if (this.db.photoFinal()) throw new PhotoError('frozen');
    if (!this.db.setPhotoBackdrop(backdrop)) throw new PhotoError('conflict');
  }

  /** The final picture, drawn by the admin's browser after the freeze. */
  setFinalImage(assetId: string): void {
    this.tick();
    if (!this.db.setPhotoFinalImage(assetId)) throw new PhotoError('closed');
  }
}
