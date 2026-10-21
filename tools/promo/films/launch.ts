import { film, ring, row, v } from '../src/film';

// The first promo (2026-10-14): DELTARUNE Ch.5 trailer music, 28.5 s, for fandom audiences.
// The author's picks: «Нарисуй себя» at the start, almost no captions, all three rooms with
// «Название @id», the real editor and guestbook, ink blots and the game's pixel transition,
// the quick cuts on the measured hits of the drop (22.5 / 22.85 / 23.15 / 23.47, last chord 23.8).

const PLAYERS = ['faygooich', 'xusus', 'evilmaiden', 'FourththeFourth', 'varietus', 'hizi'];
const STICKERS = [
  '6d8e94e6f65f83899509b2b1617c08caa7aeab149d48fc33b66f29721a7cc134',
  '8592532247e0c90615c0228d92d2f2b4c4ebf447b9786e4bbe18193c0bac3658',
  '92637c4d8db36ccbd4d8d1ff97d5625c17acde55c3f3889189d7cef15f0fa942',
  'b7e27c4b9a7ad235dca47c5f209b03f65bf26cb23f342dfdc378107187a83242',
  'fdb2d52bd537de106d12df65de88d5ece0cbe11a6b6ef1fceb2ec6af5f405ce9',
  '7253e5a8fa0dcf7d0877bd098754853cc3b5f7f86be8cd7ac64a321b363700ab',
  'cef626ec8ff1c666dfbb9e4ca34eed45f4c37702a9c6a45b26be18eb74742972',
  'e3fe4364ec4fb2ab4f363c26cf7a2a7cf423eb2de8780be585853f751890d4a0',
  '4f9ff94686a60d1742e7b7f0b570fff80e0a465f087dc64d26531f1937219322',
  'ef8ae42571640ca45a7f07bbd337756d2a2165bb462eef6a9c82a8d0aefd1b73',
  '7c0bf75fda7a2a63f31a250716f6c02d1547eb53e8db136df62bbde91785ec70',
];
/** The gallery's columns, built in on the beats. */
const COLUMNS = [
  ['o_1b106z37664o6z'],
  ['o_0j3a4j2y597343', 'o_6w2g64104m6q1n'],
  ['o_56680h582q541w', 'o_1i1z1m63470l3n'],
  ['o_4j2r3e1b50272o', 'o_73116f012r294d'],
  ['o_07200c2x3n0q41', 'o_460r36133i3r4n'],
  ['o_590g375s6m1z08'],
];

export default film((t) => {
  const b = t.beat;
  const drop = [t.onset(22.5, 3), t.onset(22.85), t.onset(23.15), t.onset(23.47), t.onset(23.8)];
  const end = t.info.musicEnd - 0.05;
  const card = { type: 'card' as const, x: 150, y: 520, w: 780, h: 1060 };
  const tags = { one: 'When did you start being yourself? @the_fool', gallery: '4444 @four4444', forest: 'MY DELTARUNE. @rd_sanctuary' };
  return {
    name: 'launch',
    track: { file: 'D:/Скачаные/Telegram Desktop/DELTARUNE Chapter 5 Trailer Music (Performance Video).m4a' },
    duration: 28.5,
    players: PLAYERS,
    rooms: {
      one: { file: 'D:/Скачаные/THE ONE AND ONLY!(1).subspace', name: 'When did you start being yourself?', id: 'the_fool' },
      gallery: { file: 'D:/Скачаные/4444(2).subspace', name: '4444', id: 'four4444' },
      forest: { file: 'D:/Скачаные/TheBest(1).subspace', name: 'MY DELTARUNE.', id: 'rd_sanctuary' },
    },
    scenes: [
      {
        kind: 'assemble',
        from: 0,
        to: b(8),
        player: 'faygooich',
        parts: [b(1), b(2), b(3), b(4)],
        emotes: [[b(5), 0, 'wave']],
        overlay: [
          { ...card, at: b(0) },
          { type: 'write', text: 'Анти-пустота', at: b(0.5), y: 360, size: 118 },
          { type: 'write', text: 'Нарисуй себя', at: b(5), y: 1760, size: 104 },
        ],
      },
      {
        kind: 'temper',
        from: b(8),
        to: b(16),
        player: 'faygooich',
        tempers: [
          ['diva', 'Дива', b(8)],
          ['grandpa', 'Дед', b(10)],
          ['sleepwalker', 'Лунатик', b(12)],
          ['energetic', 'Энергичный', b(14)],
        ],
        overlay: [
          { ...card, at: -1 },
          { type: 'write', text: 'Анти-пустота', at: -1, y: 360, size: 118 },
        ],
      },
      {
        kind: 'room',
        in: 'ink',
        from: b(16),
        to: b(20),
        room: 'one',
        tag: tags.one,
        warmup: 2,
        overlay: [
          { type: 'write', text: 'Создавай', at: b(16.5), y: 200, size: 110, color: '#ffffff' },
          { type: 'write', text: 'свои миры', at: b(17.5), y: 320, size: 110, color: '#ffffff' },
        ],
        cam: { pos: [v(3.2, 4.1, -3.0), v(2.5, 3.0, -1.0), v(1.5, 2.0, 0.2)], look: [v(0, 0.3, 0.6), v(-1.0, 0.85, 2.0), v(-2.2, 0.95, 3.2)], fov: [44, 42] },
        actors: [{ player: 'faygooich', at: [0.4, 0.9], walk: { to: [-1.6, 2.7], from: b(16) + 0.1, until: b(16) + 1.7 } }],
      },
      {
        kind: 'live',
        in: 'pixel',
        from: b(20),
        to: b(26),
        script: 'editor',
        room: 'one',
        tag: tags.one,
        tagUntil: b(21),
        params: { wave: b(20), open: b(21), object: 'o_5v1s100n4e2804', scale: [4, 5.4], growFrom: b(22), growTo: b(25), duplicate: b(25) },
      },
      {
        kind: 'room',
        in: 'pixel',
        from: b(26),
        to: b(31),
        room: 'gallery',
        tag: tags.gallery,
        warmup: 2,
        cam: { pos: [v(2.3, 1.3, -3.6), v(3.4, 3.6, -4.2), v(4.6, 6.6, -4.6)], look: [v(0, 2.0, 0), v(-1.0, 1.4, 1.0), v(-2.2, 0.4, 2.2)], fov: [46, 52] },
        build: [26.5, 27, 27.5, 28, 29, 30].map((n, i) => [b(n), COLUMNS[i]!] as const),
      },
      {
        kind: 'room',
        in: 'pixel',
        from: b(31),
        to: b(40),
        room: 'forest',
        tag: tags.forest,
        warmup: 2,
        // From among the six up and away until the whole room floats in the frame.
        cam: { pos: [v(0.3, 1.3, -4.4), v(-1.6, 2.6, -6.4), v(-5.0, 7.0, -10.0), v(-9.5, 12.5, -13.5)], look: [v(0, 1.0, -1.6), v(0, 0.9, -1.2), v(0, 0.4, -0.5), v(0, 0, 0)], fov: [46, 38] },
        actors: ring(PLAYERS),
        emotes: [[b(31.5), 0, 'wave'], [b(32), 1, 'hop'], [b(32.5), 2, 'spin'], [b(33), 3, 'hairFlip'], [b(33.5), 4, 'nod'], [b(34), 5, 'wiggle']],
      },
      { kind: 'drawing', in: 'ink', from: b(40), to: b(45), image: '51e749accfe3b09cf8e39c839ccf91b06272795b7ab17408e6af2323bed55bdd', title: 'Рисуй', credit: '@hizi' },
      {
        kind: 'live',
        in: 'pixel',
        from: b(45),
        to: b(49),
        script: 'guestbook',
        room: 'forest',
        params: {
          title: 'Гостевая книга',
          entries: [['faygooich', 'Спасибо всем'], ['xusus', 'Хороший сайт'], ['fourththefourth', 'Четвёртый'], ['lehamalhov', 'нормальный']],
          show: [b(45), b(46), b(47), b(48)],
        },
      },
      { kind: 'stickers', in: 'pixel', from: b(49), to: drop[0]!, player: 'faygooich', name: 'Фейга', avatar: '22406cab4017ad4a5a0f5ba1e2742ad86bd135af03041e45eb74cdae5b007394', stickers: STICKERS, title: 'Оставляй стикеры' },
      // The drop: a cut on each hit.
      { kind: 'room', in: 'ink', punch: true, from: drop[0]!, to: drop[1]!, room: 'forest', warmup: 1, cam: { pos: [v(0, 4.0, -5.6), v(0, 3.8, -5.2)], look: [v(0, 0.4, -0.8), v(0, 0.4, -0.8)], fov: [50, 50], ease: 'linear' }, actors: ring(PLAYERS), emotes: PLAYERS.map((_, i) => [drop[0]!, i, 'hop'] as const) },
      { kind: 'room', punch: true, from: drop[1]!, to: drop[2]!, room: 'one', cam: { pos: [v(3.2, 3.6, 3.2), v(2.9, 3.4, 2.7)], look: [v(0, 0.5, 0.5), v(0, 0.5, 0.5)], fov: [44, 44], ease: 'linear' }, actors: [{ player: 'evilmaiden', at: [0, 0.6] }], emotes: [[drop[1]!, 0, 'twirl']] },
      { kind: 'room', punch: true, from: drop[2]!, to: drop[3]!, room: 'forest', warmup: 1, cam: { pos: [v(-0.6, 1.2, -4.4), v(-0.45, 1.15, -3.9)], look: [v(0, 0.95, -2.3), v(0, 0.95, -2.3)], fov: [38, 38], ease: 'linear' }, actors: [{ player: 'hizi', at: [0, -2.3] }], emotes: [[drop[2]!, 0, 'wave']] },
      { kind: 'room', punch: true, from: drop[3]!, to: drop[4]!, room: 'gallery', warmup: 1, cam: { pos: [v(1.9, 1.3, -3.2), v(1.6, 1.25, -2.8)], look: [v(0.6, 1.0, -0.9), v(0.6, 1.0, -0.9)], fov: [42, 42], ease: 'linear' }, actors: [{ player: 'FourththeFourth', at: [0.8, -1.2] }], emotes: [[drop[3]!, 0, 'hairFlip']] },
      // The last chord: the six around the tree, the camera going round them slowly.
      {
        kind: 'room',
        in: 'pixel',
        from: drop[4]!,
        to: end,
        room: 'forest',
        warmup: 1,
        cam: { pos: [v(-4.0, 2.3, -4.4), v(-2.2, 2.6, -5.4), v(0.2, 2.9, -5.9)], look: [v(0, 1.0, -0.8), v(0, 1.0, -0.9), v(0, 1.0, -0.9)], fov: [46, 44], ease: 'out' },
        actors: ring(PLAYERS),
        emotes: PLAYERS.map((_, i) => [drop[4]!, i, 'spin'] as const),
      },
      {
        kind: 'stage',
        in: 'ink',
        from: end,
        to: 28.5,
        cam: { pos: [v(-0.2, 1.6, 10.6), v(-0.2, 1.55, 9.8)], look: [v(-0.2, 2.0, 0), v(-0.2, 2.0, 0)], fov: [50, 50], ease: 'out' },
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
