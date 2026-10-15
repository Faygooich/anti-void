# Film spec (`tools/promo/films/<name>.ts`)

Types live in `tools/promo/src/film.ts`; this is the guide. Copy `films/launch.ts` as a start.

```ts
import { film, ring, row, v } from '../src/film';

export default film((t) => ({
  name: 'teaser',                       // = the file name; output tools/promo/out/teaser.mp4
  track: { file: 'D:/…/track.m4a', start: 12.0, volume: 0.9 },
  duration: 24,                         // seconds of the film
  players: ['faygooich', 'xusus'],      // their active Матии are fetched from public profiles
  rooms: {
    forest: { file: 'D:/…/TheBest.subspace', name: 'MY DELTARUNE.', id: 'rd_sanctuary' },
    cafe:   { handle: 'some_room', name: 'Кафе', id: 'some_room' },   // straight from the site
  },
  scenes: [ … ],
}));
```

## Timing: `t`

All times are **seconds of the film**: the pipeline reads `track.start` first and shifts the
grid by it, so `t.beat(n)` is beat n of the *track's* grid expressed in film seconds (beat 0 of
the track may be negative in the film), and `t.onset(sec)` takes and returns film seconds.
`track.txt` is in seconds of the **track** (it is analysed whole): when you pick a start of, say,
12.15 s, a hit at 14.29 in track.txt is at 2.14 in the film, and the first beat inside the film is
`t.beat(k)` with k = ceil((12.15 − phase) / beat). Write a helper like
`const B = (k) => t.beat(28 + k)` so the film's own beats count from 0.

| helper | what |
|---|---|
| `t.beat(n)` | beat n of the measured grid (fractions fine: `t.beat(31.5)`) |
| `t.onset(sec, min = 1.2)` | the measured onset nearest `sec` with strength ≥ min — snap cuts to real hits |
| `t.hit(i, after = 0)` | the i-th strongest hit after `after` |
| `t.info` | the whole analysis: `musicEnd`, `hits`, `onsets`, `loudness`, `bpm` |

Scenes must meet exactly (`from` of one = `to` of the one before, first at 0, last at `duration`);
`plan` refuses anything else.

## Fields every scene has

| field | |
|---|---|
| `from`, `to` | seconds |
| `in` | `'cut'` (default), `'ink'` (an ink blot closes and opens — paper ↔ rooms), `'pixel'` (the game's subspace transition: blocks, melt into paper, back) |
| `tag`, `tagUntil` | the room's «Название @id» pill at the bottom; hide early when a panel would cover it |
| `punch` | a short punch-in at the start (quick cuts on hits) |
| `overlay` | 2D layer, see below |
| `sfx` | extra `[seconds, sound, volume]` cues (names below) |

## Scene kinds

**`assemble`** — paper stage, a player's Матия drawn in part by part (legs, torso, arms, head,
hat/tail if it has them — groups it lacks are skipped, so give one time per group it has), a pen
burst where each lands. `player`, `parts: number[]`, `emotes`, optional `cam` (default frames the
Матия in the middle of the template card `{type:'card', x:150, y:520, w:780, h:1060}`).

**`temper`** — paper stage, the Матия walking in place, switching temperaments; an ink pill
«Характер: …» pops at each. `tempers: [id, 'Русское имя', from][]` — ids and names from
`src/content/anim/profiles.json`.

**`room`** — a 3D shot in a room. `room` (key of `rooms`), `cam`, `actors`, `emotes`,
`build: [seconds, objectIds[]][]` (objects taken out first and built back in with the game's own
appear animation — a room "being built"), `warmup` (seconds the room runs before the first frame:
walls fade, lamps and particles settle; 1.5-2 for a first shot in a room).

**`stage`** — Матии on plain paper (end cards, group shots). `cam`, `actors`, `emotes`.
`row(players)` + the default group camera in `src/scenes3d.ts` STAGE_CAMS.group centres six.

**`drawing`** — a picture coming out from under the brush in a white canvas card.
`image` (asset id: a guestbook drawing or sticker), `title`, `credit` (e.g. '@hizi').

**`stickers`** — a profile card with stickers slapping on, quicker towards the end (made for the
build before a drop). `player`, `name`, `avatar` (asset id), `stickers: assetId[]`, `title`.

**`live`** — the real game, stepped frame by frame, with its interface:
- `script: 'editor'`, `params: { open, object, scale: [from, to], growFrom, growTo, duplicate, wave }`
  — the editor opens on `object` (its «Вид» card), its «Размер» slider grows it, «Дублировать».
  The editor camera follows the selected object: moving an object reads as nothing; growing it
  (and the slider moving in the panel) reads well.
- `script: 'guestbook'`, `params: { title, entries: [username, textPrefix][], show: number[] }` —
  the room guestbook window with entries of the site's home guestbook, real avatars and frames,
  one more entry at each `show`.
- `room` the room key, `as` the player whose Матия the live player is (default: the room file's own).
New scripts go into `tools/promo/lib/live.mjs` (SCRIPTS) — drive the game through
`window.__antiVoid` (app), `.game` (GameSession) and the room client, never by real-time waits.

## Actors

`{ player, at: [x, z], walk?: { to, from, until, run? }, treadmill? }` — `player: 'room'` is the
room file's own Матия. `ring(players, radius, fromDeg, toDeg, centre)` puts them in an arc facing
a camera on the −z side; `row(players)` is a group photo. Emotes: `[seconds, actorIndex, id]`,
ids in `src/types/character.ts` CODE_EMOTE_IDS (wave, hop, spin, nod, wiggle, shrug, hairFlip,
twirl, airKiss, …).

## Camera

`{ pos: V3[], look: V3[], fov: [from, to], ease }` — Catmull-Rom through the points, progress
eased over the whole scene (`inOut` default, `out`, `in`, `linear` for short cuts, `settle`).
`v(x, y, z)`. See `camera.md`.

## Overlay (1080×1920 coordinates)

- `{ type: 'write', text, at, y, size = 110, body? }` — written on by the pen (Buccaneer; `body`: Inter).
  One line, centred, no wrapping: keep it within ~900 px (Buccaneer 100 px ≈ 15-16 Cyrillic
  letters); split longer phrases into two `write`s at different `y`.
- `{ type: 'pill', text, at, y, size = 44, ink?, until? }` — pops in (ink = the template's main button)
- `{ type: 'card', at, x, y, w, h, radius = 44 }` — drawn on by the pen; `at` before the scene = already there

## Sounds (cue names)

Added automatically: scene kinds and overlays make their own (pen scratches for writing, drops
for parts landing, selects for temperaments, impacts for builds, page flips for the guestbook,
whooshes for ink, glitch for pixel transitions, confirm for an ink pill). Extra cues by name:
`whoosh`, `whooshLow`, `scratch` (cycles 1-5), `scratch1..5`, `click`, `confirm`, `glitch`,
`open`, `tick`, `maximize`, `drop1..4`, `select1..8`, `impact0..4`, `soft0..4` (soft thuds), `bookFlip1..3`,
`bookPlace1..3`. A film can swap the transition sounds: `transitionSounds: { pixel: 'soft1' }` (ink keeps
`whooshLow` by default), and the pen: `penSound: null` silences
the scratches (in a film with many written lines they grate: «как доску вытирают»). New sounds: add to SOUNDS in `tools/promo/lib/mix.mjs` (CC0 only, note in CREDITS.md).
