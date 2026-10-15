import { film, row, v } from '../src/film';

// The second promo, «what's new» (2026-10-14): what the first film did not show - the room's
// ambience, the editor, the players. The whole 8-bit cover of the DELTARUNE Ch.1-4 trailer, 40 s.
// For now an animatic on paper: every scene is a card with its name and what will be seen, on its
// beats and hits, with the transitions; the scenes are replaced by real ones step by step.

const PLAYERS = ['faygooich', 'xusus', 'evilmaiden', 'FourththeFourth', 'varietus', 'hizi'];
/** Матии used in single scenes only (fetched with the others). */
const EXTRA = ['fusfull'];


/** MY DELTARUNE.'s own petals (its «Партиклы»: snow moving its own picture) at a size and speed. */
const petals = (size: number, speed: number, wind = 0.6) =>
  ({ kind: 'snow', density: 0.14, color: null, speed, wind, texture: '4f7c217832dcab1957da0ca93aa4a52430daca3dc7f53dc0bd089d43f43b7dd3', size }) as const;
/** MY DELTARUNE.'s own light. */
const FOREST_LIGHT = { brightness: 0.8, tint: '#ffffff', vignette: 0, sky: true } as const;
/** THE ONE AND ONLY's lamp rule: the light off brings this fog in. */
const DARK_FOG = { mode: 'dense', color: null, near: 1, density: 1 } as const;
const WINDOW = 'o_65521221415i3i65';
const WINDOW_OPEN = '57d7738fc63a6865e72422977425df74b123310d86517b96c095ed91901d9a7b';
const WINDOW_SHUT = '5417ed5ab5175340969b6287279bb42310a7e698aba10c10478d789dc0af787e';
/** A setting slid from 0 to 1 over `seconds` in small steps (a slider being dragged). */
const ramp = <T>(at: number, seconds: number, make: (k: number) => T): (readonly [number, T])[] =>
  Array.from({ length: 9 }, (_, i) => [at + (seconds * i) / 8, make(i / 8)] as const);

export default film((t) => {
  const b = t.beat;
  const o = (s: number, min?: number) => t.onset(s, min);
  const [entry, h16, h20, h22, h24, h26, h27, h28, h29, h30, h31, h32, h33, last1, last2, last3] = [
    o(14.29, 3), o(16.01), o(20.29), o(22.87), o(24.58), o(26.3), o(27.37), o(28.76), o(29.51), o(30.48), o(31.22), o(32.94), o(33.37), o(35.29), o(36.36), o(36.79),
  ] as number[] as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  return {
    name: 'news',
    track: { file: 'D:/Скачаные/Telegram Desktop/Deltarune Chapter 1-4 Trailer - 8 Bit Cover  #deltarune.m4a' },
    duration: 40,
    players: [...PLAYERS, ...EXTRA],
    // The pen's scratches grated on the author («как доску вытирают»): the pen is silent here.
    penSound: null,
    rooms: {
      four: { file: 'D:/Скачаные/4444(2).subspace', name: '4444', id: 'four4444' },
      forest: { file: 'D:/Скачаные/TheBest(1).subspace', name: 'MY DELTARUNE.', id: 'rd_sanctuary' },
      cereteel: { file: 'D:/Скачаные/matia(2).subspace', name: 'Церетэл', id: 'cereteel' },
      fool: { file: 'D:/Скачаные/THE ONE AND ONLY!(1).subspace', name: 'When did you start being yourself?', id: 'the_fool' },
    },
    scenes: [
      // The home screen's live Матия: she watches the cursor come in, it pulls her head out (it stretches and
      // springs back), Церетэл drops by, and the hand takes her up into the air till the end. The frame follows.
      {
        kind: 'live',
        from: 0,
        to: b(12),
        script: 'home',
        room: 'fool',
        as: 'faygooich',
        params: { guestFrom: 'cereteel', look: [0.3, 1.1], pull: [1.4, 2.3, 60, -150, 'head'], guest: 1.2, lift: [3.4, 4.4, 0, -140] },
        // Following her, not too close: on the pull it leans in a touch, then drifts right to take Дирк in.
        view: [[0, 540, 760, 1.3], [1.4, 545, 700, 1.4], [2.6, 560, 720, 1.36], [3.4, 560, 720, 1.36], [4.6, 550, 690, 1.4], [b(12), 548, 686, 1.42]],
      },
      // A profile: Ксусус's (@xusus, the author picked it), as on the site - avatar and frame, background, blocks (it fits the window whole).
      { kind: 'live', in: 'pixel', from: b(12), to: b(20), script: 'profile', room: 'four', as: 'xusus', params: { user: 'xusus', scroll: [b(12), b(20), 99999] }, view: [[b(12), 540, 960, 1], [b(20), 540, 930, 1.04]] },
      // The new drawing tool over the whole screen: the author's picture lies small at the side; the hand
      // carries it to the middle and grows it by the corner to the canvas' full height, then «Готово».
      // The frame drifts in a little and leans in on the resize.
      {
        kind: 'live',
        in: 'pixel',
        from: b(20),
        to: b(28),
        script: 'placePicture',
        room: 'fool',
        as: 'faygooich',
        params: { picture: 'pictures/tree.jpg', start: [0.6, 0.52, 0.4], move: [b(21.2), b(22.8)], size: [b(23.9), b(25.9)], done: b(27.1) },
        // Held on the canvas (it is small in the editor's layout): a slow drift, leaning in on the resize.
        view: [[b(20), 430, 1000, 1.5], [b(23.6), 420, 980, 1.55], [b(25.9), 410, 960, 1.72], [b(28), 430, 990, 1.6]],
      },
      // Headwear: Фейга's Церетэл (from the author's own .subspace file) in the Матия editor, its crown switched on.
      {
        kind: 'live',
        in: 'pixel',
        from: b(28),
        to: entry,
        script: 'matia',
        room: 'fool',
        as: 'faygooich',
        params: { fromRoom: 'cereteel', part: 'Головной убор', toggle: 'Есть головной убор', at: b(30) },
        // A slow push-in on the head over the whole shot, ×1.3: the cap comes on near the middle.
        view: [[b(28), 540, 960, 1], [entry, 505, 540, 1.3]],
      },
      // «Партиклы»: MY DELTARUNE. from afar with its air off; its own petals come in, then grow, then speed up.
      {
        kind: 'room',
        in: 'ink',
        from: entry,
        to: h20,
        room: 'forest',
        tag: 'MY DELTARUNE. @rd_sanctuary',
        warmup: 2,
        air: [
          [entry, { kind: 'clear' }],
          [h16, { kind: 'ambience', fade: 0.6, light: FOREST_LIGHT, particles: petals(0.8, 0.5) }],
          ...ramp(b(40), 0.7, (k) => ({ kind: 'ambience' as const, fade: 0, particles: petals(0.8 + 2 * k, 0.5) })),
          ...ramp(b(44), 0.7, (k) => ({ kind: 'ambience' as const, fade: 0, particles: petals(2.8, 0.5 + 1.6 * k, 0.6 + 0.6 * k) })),
        ],
        cam: { pos: [v(-7.2, 5.2, -10.4), v(-6.4, 4.7, -9.6), v(-5.6, 4.2, -8.8)], look: [v(0, 1.3, -0.4), v(0, 1.3, -0.5), v(0, 1.25, -0.6)], fov: [46, 44] },
        actors: [{ player: 'evilmaiden', at: [-1.2, -2.4] }],
        overlay: [{ type: 'write', text: 'Партиклы', at: h16, y: 230, size: 120, color: '#ffffff' }],
      },
      // 4444 from the other side, its own air: a lightning storm and a shake on the hit, as a rule plays them.
      {
        kind: 'room',
        from: h20,
        to: h22,
        room: 'four',
        warmup: 2,
        air: [
          [h20, { kind: 'lightning', strikes: 3 }],
          [h20, { kind: 'shake', strength: 0.6, seconds: 0.7 }],
          [h20 + 1.2, { kind: 'lightning', strikes: 2 }],
        ],
        cam: { pos: [v(-4.9, 1.7, -4.9), v(-4.6, 1.65, -4.6)], look: [v(0, 2.3, 0), v(0, 2.3, 0)], fov: [52, 52], ease: 'linear' },
        actors: [{ player: 'xusus', at: [-1.5, 0.3] }],
        emotes: [[h20 + 0.15, 0, 'hop']],
      },
      // «Атмосфера»: THE ONE AND ONLY's lamp and its own rule - a click turns the light off and lets in a dense fog.
      {
        kind: 'room',
        in: 'pixel',
        from: h22,
        to: h24,
        room: 'fool',
        tag: 'When did you start being yourself? @the_fool',
        warmup: 2,
        air: [[b(54), { kind: 'lamps', mode: 'off' }], [b(54), { kind: 'ambience', fade: 0, fog: DARK_FOG }]],
        cam: { pos: [v(-3.8, 2.1, -4.6), v(-3.5, 2.0, -4.3)], look: [v(0, 2.5, 0.2), v(0, 2.5, 0.2)], fov: [58, 58], ease: 'linear' },
        actors: [{ player: 'faygooich', at: [0.3, -0.5] }],
        overlay: [{ type: 'write', text: 'Атмосфера', at: h22 + 0.1, y: 230, size: 120, color: '#ffffff' }],
        sfx: [[b(54), 'click', 0.6]],
      },
      // The same dark room through the Матия's eyes: up to the window, a click closes it (its own rule's «Сменить спрайт»).
      {
        kind: 'room',
        from: h24,
        to: h26,
        room: 'fool',
        warmup: 2,
        air: [
          [h24, { kind: 'lamps', mode: 'off' }],
          [h24, { kind: 'ambience', fade: 0, fog: DARK_FOG }],
          [h24, { kind: 'sprite', objectId: WINDOW, assetId: WINDOW_OPEN }],
          [b(60), { kind: 'sprite', objectId: WINDOW, assetId: WINDOW_SHUT }],
        ],
        cam: { pos: [v(0.2, 1.35, -1.6), v(1.9, 1.4, -0.7), v(3.3, 1.42, -0.15)], look: [v(6, 1.7, -0.3), v(6, 1.85, -0.05), v(6, 1.9, 0)], fov: [62, 60], ease: 'out' },
        overlay: [{ type: 'crosshair', at: h24, clicks: [b(60)] }],
        sfx: [[b(60), 'click', 0.6]],
      },
      // A Blinkie: 4444's «Доска Блинков» (east wall), the cyan one leads to MY DELTARUNE.; Фейга walks up and presses E,
      // the game's pixel transition carries on into the next scene.
      {
        kind: 'room',
        in: 'pixel',
        from: h26,
        to: h27,
        room: 'four',
        tag: '4444 @four4444',
        warmup: 2,
        cam: { pos: [v(0.6, 2.7, 0.2), v(1.3, 2.6, 0.8)], look: [v(6, 1.9, 3.0), v(6, 1.9, 3.0)], fov: [50, 48], ease: 'out' },
        actors: [{ player: 'faygooich', at: [3.7, 0.9], walk: { to: [5.1, 2.0], from: h26, until: h26 + 0.7 } }],
        sfx: [[h27 - 0.15, 'click', 0.6]],
      },
      // Through the Blinkie into MY DELTARUNE., straight into the editor: «Трансформация» by the real keys and
      // mouse - G moves the SAVE star, R turns it, T sizes it, «Полный», two more picked with Ctrl and grouped
      // (Ctrl+G), the group moved with G, and Ctrl+Z sends it back - each on a hit.
      {
        kind: 'live',
        in: 'pixel',
        from: h27,
        to: h33,
        script: 'transform',
        room: 'forest',
        as: 'faygooich',
        tag: 'MY DELTARUNE. @rd_sanctuary',
        tagUntil: h28,
        params: {
          // BLUE (the dancer), in the open before the tree; then ORANGE and the SAVE star join her group.
          object: 'o_1v4o44550j732a0r',
          zoom: -3,
          toolAt: h27 + 0.05,
          move: [h27 + 0.35, h28 - 0.2, -90, 30],
          rotate: [h28 + 0.03, h29 - 0.1, 80, -60],
          size: [h29 + 0.03, h30 - 0.15, 90, 50],
          full: h30 + 0.05,
          pick: ['o_2x5h40426k6v6a5c', 'o_4q512a4a6y620m1d'],
          pickAt: h31 + 0.03,
          group: h31 + 0.4,
          groupMove: [h31 + 0.6, h32 - 0.1, -90, 40],
          undo: h32 + 0.03,
        },
        overlay: [{ type: 'write', text: 'Трансформация', at: h27 + 0.1, x: 330, y: 260, size: 66, color: '#ffffff' }],
        sfx: [[h28 - 0.25, 'click', 0.5], [h29 - 0.1, 'click', 0.5], [h30 - 0.15, 'click', 0.5], [h30 + 0.05, 'select2', 0.5], [h31 + 0.03, 'select3', 0.4], [h31 + 0.18, 'select3', 0.4], [h31 + 0.4, 'confirm', 0.6], [h32 - 0.1, 'click', 0.5], [h32 + 0.03, 'select5', 0.6]],
      },
      // Busy Матии at THE ONE AND ONLY's desk: each temperament's own loop for writing, reading, typing, building.
      {
        kind: 'room',
        in: 'ink',
        from: h33,
        to: last1,
        room: 'fool',
        tag: 'When did you start being yourself? @the_fool',
        warmup: 2,
        cam: { pos: [v(3.3, 3.7, -1.9), v(2.9, 3.55, -1.5)], look: [v(-3.2, 1.0, 3.0), v(-3.2, 1.0, 3.0)], fov: [54, 52], ease: 'linear' },
        actors: [
          { player: 'fusfull', at: [-2.38, 4.07], activity: 'read' },
          { player: 'varietus', at: [-2.93, 3.36], activity: 'write' },
          { player: 'xusus', at: [-3.47, 2.64], activity: 'type' },
          { player: 'faygooich', at: [-4.02, 1.93], activity: 'build' },
        ],
      },
      // 4444 as its owner: Tab held for the player list (the subspace's name and @id, the owner's crown),
      // then the same take goes on and an @link is said in the chat.
      { kind: 'live', in: 'pixel', from: last1, to: last3, script: 'keys', room: 'four', as: 'FourththeFourth', params: { hold: [['Tab', last1 - 1, last2 - 0.1]], chat: [[last2, 'заходите ко мне в @four4444']] } },
      {
        kind: 'stage',
        in: 'ink',
        from: last3,
        to: 40,
        cam: { pos: [v(-0.2, 1.6, 10.6), v(-0.2, 1.55, 9.8)], look: [v(-0.2, 2.0, 0), v(-0.2, 2.0, 0)], fov: [50, 50], ease: 'out' },
        actors: row(PLAYERS),
        emotes: PLAYERS.map((_, i) => [last3 + 0.15 + i * 0.12, i, 'wave'] as const),
        overlay: [
          { type: 'write', text: 'Анти-пустота', at: last3 + 0.2, y: 560, size: 132 },
          { type: 'pill', text: 'anti-void.ru', at: last3 + 0.73, y: 1700, size: 50, ink: true },
        ],
      },
    ],
  };
});
