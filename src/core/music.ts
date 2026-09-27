import type { MusicControl } from '../types/room';
import type { MusicMode, MusicPlayback, MusicTrack, SubspaceMusic } from '../types/subspace';

/**
 * Background music as pure state transitions. The authority applies these with its own clock and
 * broadcasts the result; every listener derives the same track and position from `playback`, so
 * the whole room hears the same moment of the same song.
 */

/** Ignore "track ended" reports that arrive right after a track started (duplicates, stale clients). */
const MIN_PLAY_MS = 1500;

export function currentTrack(music: SubspaceMusic): MusicTrack | null {
  return music.tracks.find((t) => t.id === music.playback.trackId) ?? null;
}

/** Position in the current track, ms, on the authority's clock. */
export function musicPosition(music: SubspaceMusic, now: number): number {
  const pb = music.playback;
  if (pb.pausedAt !== null) return pb.pausedAt;
  return Math.max(0, now - pb.startedAt);
}

function start(music: SubspaceMusic, trackId: string | null, now: number): SubspaceMusic {
  return { ...music, playing: trackId !== null, playback: { trackId, startedAt: now, pausedAt: null } };
}

function step(music: SubspaceMusic, dir: 1 | -1, random: () => number): string | null {
  const list = music.tracks;
  if (!list.length) return null;
  const i = list.findIndex((t) => t.id === music.playback.trackId);
  if (music.mode === 'shuffle' && list.length > 1) {
    // Any track but the current one.
    let j = Math.floor(random() * (list.length - 1));
    if (j >= i && i >= 0) j += 1;
    return list[j]!.id;
  }
  return list[(((i < 0 ? 0 : i + dir) % list.length) + list.length) % list.length]!.id;
}

/** The owner (or an editor) changed the playlist, the mode or the volume. */
export function configureMusic(music: SubspaceMusic, patch: { mode: MusicMode; volume: number; tracks: MusicTrack[] }, now: number): SubspaceMusic {
  const next: SubspaceMusic = { ...music, mode: patch.mode, volume: patch.volume, tracks: patch.tracks };
  if (currentTrack(next)) return next;
  // The playing track was removed: continue with the first one (or fall silent).
  const first = patch.tracks[0]?.id ?? null;
  return next.playing ? start(next, first, now) : { ...next, playback: { trackId: first, startedAt: now, pausedAt: first ? 0 : null } };
}

/** Applies a control. Returns null when nothing changes (so no version is spent). */
export function controlMusic(music: SubspaceMusic, control: MusicControl, now: number, random: () => number = Math.random): SubspaceMusic | null {
  const pb = music.playback;
  switch (control.kind) {
    case 'play': {
      if (control.trackId) {
        if (!music.tracks.some((t) => t.id === control.trackId)) return null;
        return start(music, control.trackId, now);
      }
      if (music.playing) return null;
      if (currentTrack(music) && pb.pausedAt !== null) {
        return { ...music, playing: true, playback: { trackId: pb.trackId, startedAt: now - pb.pausedAt, pausedAt: null } };
      }
      return start(music, currentTrack(music)?.id ?? music.tracks[0]?.id ?? null, now);
    }
    case 'pause':
      if (!music.playing) return null;
      return { ...music, playing: false, playback: { ...pb, pausedAt: musicPosition(music, now) } };
    case 'next':
    case 'prev': {
      const id = step(music, control.kind === 'next' ? 1 : -1, random);
      if (!id) return null;
      return music.playing ? start(music, id, now) : { ...music, playback: { trackId: id, startedAt: now, pausedAt: 0 } };
    }
    case 'ended': {
      if (!music.playing || pb.trackId !== control.trackId || now - pb.startedAt < MIN_PLAY_MS) return null;
      // "One" repeats the same track; clients loop it locally, the restart just keeps them aligned.
      const id = music.mode === 'one' ? pb.trackId : step(music, 1, random);
      return start(music, id, now);
    }
  }
}

/**
 * Guests' "track ended" reports for one playback (a track started at a moment). An editor's
 * report moves the music on at once; guests' only when most of the room heard the end, so one
 * guest can't skip every song.
 */
export interface EndedVotes {
  trackId: string | null;
  startedAt: number;
  voters: Set<string>;
}

/** Records a guest's report; reports about an earlier playback are forgotten. */
export function voteEnded(votes: EndedVotes | null, playback: MusicPlayback, voterId: string): EndedVotes {
  const same = votes && votes.trackId === playback.trackId && votes.startedAt === playback.startedAt;
  const next: EndedVotes = same ? votes : { trackId: playback.trackId, startedAt: playback.startedAt, voters: new Set() };
  next.voters.add(voterId);
  return next;
}

/** True when strictly more than half of the players present reported the end of this playback. */
export function endedAgreed(votes: EndedVotes | null, playback: MusicPlayback, present: readonly string[]): boolean {
  if (!votes || votes.trackId !== playback.trackId || votes.startedAt !== playback.startedAt || !present.length) return false;
  const count = present.filter((id) => votes.voters.has(id)).length;
  return count * 2 > present.length;
}
