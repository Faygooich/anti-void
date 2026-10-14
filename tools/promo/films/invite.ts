import { film, ring, row, v } from '../src/film';

// A teaser-invite (2026-10-14): «build your room and call your friends», 26 s for TikTok/Reels,
// to the 8-bit cover of the DELTARUNE Ch.1-4 trailer, from 12.15 s of the track (a bar before its
// entry at 14.29) to its fade. Three rooms, four Матии; captions: the invitation and the address.
// Beats: k = beat 28 of the track's grid is the film's 0 (B(k) below).

const START = 12.15;
const PLAYERS = ['faygooich', 'xusus', 'hizi', 'varietus'];
/** 4444's west row of columns (and B0 by its corner), built in far to near on the beats. */
const COLUMNS = [
  ['o_1b106z37664o6z5p'],
  ['o_0j3a4j2y5973433v'],
  ['o_56680h582q541w4p'],
  ['o_4j2r3e1b50272o16'],
  ['o_07200c2x3n0q414y', 'o_590g375s6m1z081e'],
];

export default film((t) => {
  // Seconds of the film: beat k of the film is beat 28 + k of the track's grid.
  const B = (k: number) => t.beat(28 + k);
  const o = (s: number, min?: number) => t.onset(s, min);
  const entry = o(2.14, 3);
  const cuts = [o(3.86), o(8.15), o(12.44), o(15.21), o(16.61), o(17.36), o(18.33), o(19.07), o(23.14)];
  const [toSanct, toFour, toContext, c1, c2, c3, c4, together, end] = cuts as [number, number, number, number, number, number, number, number, number];
  const tags = { sanctuary: 'MY DELTARUNE. @rd_sanctuary', four: '4444 @four4444', context: 'Окно контекста @claude' };
  return {
    name: 'invite',
    track: { file: 'C:/Users/Faygooich/.claude/uploads/dadc2cd3-bd34-4d2e-ad89-12e4aa5d989b/8a655470-Deltarune_Chapter_1-4_Trailer_-_8_Bit_Cover__deltarune_1.m4a', start: START },
    duration: 26,
    players: PLAYERS,
    rooms: {
      sanctuary: { file: 'D:/Скачаные/TheBest(1).subspace', name: 'MY DELTARUNE.', id: 'rd_sanctuary' },
      four: { handle: 'four4444', name: '4444', id: 'four4444' },
      context: { handle: 'claude', name: 'Окно контекста', id: 'claude' },
    },
    scenes: [
      // The invitation on paper; the four hop on the track's entry.
      {
        kind: 'stage',
        from: 0,
        to: toSanct,
        cam: { pos: [v(0, 1.4, 6.9), v(0, 1.4, 6.4)], look: [v(0, 1.45, 0), v(0, 1.45, 0)], fov: [50, 50], ease: 'out' },
        actors: row(PLAYERS),
        emotes: [...PLAYERS.map((_, i) => [entry, i, 'hop'] as const), ...PLAYERS.map((_, i) => [B(7) + i * 0.12, i, 'wave'] as const)],
        overlay: [
          { type: 'write', text: 'Построй комнату', at: 0.15, y: 420, size: 100 },
          { type: 'write', text: 'Позови друзей', at: B(4), y: 1620, size: 100 },
        ],
      },
      // MY DELTARUNE.: down from a high corner to Фейга walking to the tree.
      {
        kind: 'room',
        in: 'ink',
        from: toSanct,
        to: toFour,
        room: 'sanctuary',
        tag: tags.sanctuary,
        warmup: 2,
        cam: { pos: [v(4.2, 4.0, -5.2), v(3.3, 3.0, -5.1), v(2.4, 2.0, -5.2)], look: [v(0, 1.0, 0), v(0.4, 1.0, -1.2), v(0.4, 1.0, -1.9)], fov: [46, 44] },
        actors: [{ player: 'faygooich', at: [1.6, -3.0], walk: { to: [0.3, -1.9], from: toSanct + 0.2, until: toSanct + 2.2 } }],
      },
      // 4444 being built: its columns come in on the beats.
      {
        kind: 'room',
        in: 'pixel',
        from: toFour,
        to: toContext,
        room: 'four',
        tag: tags.four,
        warmup: 2,
        cam: { pos: [v(3.8, 3.1, 3.6), v(3.1, 2.7, 3.0)], look: [v(-4.6, 1.8, -0.3), v(-4.6, 1.7, -0.4)], fov: [62, 58] },
        build: [19.5, 20.5, 21.5, 23, 25].map((k, i) => [B(k), COLUMNS[i]!] as const),
      },
      // Окно контекста: a slow arc round its light, Лим walking up to it.
      {
        kind: 'room',
        in: 'pixel',
        from: toContext,
        to: c1,
        room: 'context',
        tag: tags.context,
        warmup: 2,
        cam: { pos: [v(-1.8, 2.4, -4.6), v(-0.9, 2.3, -4.9), v(0.4, 2.2, -5.0)], look: [v(0, 1.1, 0), v(0, 1.1, 0), v(0, 1.1, 0)], fov: [46, 44] },
        actors: [{ player: 'varietus', at: [0.7, -3.4], walk: { to: [0.5, -1.5], from: toContext + 0.1, until: toContext + 1.8 } }],
      },
      // The friends, a cut on each hit, each in a room with an emote.
      { kind: 'room', punch: true, from: c1, to: c2, room: 'sanctuary', warmup: 1, cam: { pos: [v(-3.5, 1.8, -5.6), v(-3.2, 1.75, -5.4)], look: [v(1.0, 1.45, -3.4), v(1.0, 1.45, -3.4)], fov: [40, 40], ease: 'linear' }, actors: [{ player: 'xusus', at: [1.0, -3.4] }], emotes: [[c1, 0, 'hairFlip']] },
      { kind: 'room', punch: true, from: c2, to: c3, room: 'four', warmup: 1, cam: { pos: [v(1.9, 1.3, -3.2), v(1.6, 1.25, -2.8)], look: [v(0.6, 1.0, -0.9), v(0.6, 1.0, -0.9)], fov: [42, 42], ease: 'linear' }, actors: [{ player: 'hizi', at: [0.8, -1.2] }], emotes: [[c2, 0, 'wave']] },
      { kind: 'room', punch: true, from: c3, to: c4, room: 'context', warmup: 1, cam: { pos: [v(1.6, 1.3, -4.0), v(1.4, 1.25, -3.6)], look: [v(0.6, 1.0, -1.4), v(0.6, 1.0, -1.4)], fov: [42, 42], ease: 'linear' }, actors: [{ player: 'varietus', at: [0.8, -1.6] }], emotes: [[c3, 0, 'twirl']] },
      { kind: 'room', punch: true, from: c4, to: together, room: 'sanctuary', warmup: 1, cam: { pos: [v(2.6, 1.5, -5.4), v(2.4, 1.45, -5.0)], look: [v(1.2, 1.1, -2.6), v(1.2, 1.1, -2.6)], fov: [42, 42], ease: 'linear' }, actors: [{ player: 'faygooich', at: [1.2, -2.6] }], emotes: [[c4, 0, 'hop']] },
      // All four together by the tree, the camera rising until the room floats in the frame.
      {
        kind: 'room',
        in: 'pixel',
        from: together,
        to: end,
        room: 'sanctuary',
        warmup: 2,
        cam: { pos: [v(0.1, 2.0, -5.9), v(-1.6, 3.0, -7.0), v(-4.6, 6.6, -9.4), v(-7.5, 10.0, -11.0)], look: [v(-0.3, 1.3, -1.6), v(-0.3, 1.1, -1.2), v(0, 0.6, -0.5), v(0, 0.4, 0)], fov: [46, 40] },
        // Flowery (the tallest) at the edge so he does not fill the first frames.
        actors: ring(['xusus', 'faygooich', 'hizi', 'varietus'], 2.3, -40, 40, [-0.3, 0]),
        emotes: [[together + 0.1, 0, 'wave'], [B(45.5), 1, 'hop'], [B(46), 2, 'spin'], [B(46.5), 3, 'nod']],
      },
      // The end card as the music fades.
      {
        kind: 'stage',
        in: 'ink',
        from: end,
        to: 26,
        cam: { pos: [v(0, 1.5, 8.0), v(0, 1.45, 7.4)], look: [v(0, 1.7, 0), v(0, 1.7, 0)], fov: [50, 50], ease: 'out' },
        actors: row(PLAYERS),
        emotes: PLAYERS.map((_, i) => [end + 0.15 + i * 0.12, i, 'wave'] as const),
        overlay: [
          { type: 'write', text: 'Анти-пустота', at: end + 0.2, y: 560, size: 132 },
          { type: 'pill', text: 'anti-void.ru', at: end + 0.73, y: 1700, size: 50, ink: true },
        ],
      },
    ],
  };
});
