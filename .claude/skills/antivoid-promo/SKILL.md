---
name: antivoid-promo
description: Make promo videos of Анти-пустота in the house style — a vertical (or any) rendered film with fly-throughs of real rooms, players' Матии, the real interface (editor, guestbook) and a hand-drawn paper-and-ink motion layer, cut to the beats and hits of a given track, rendered frame by frame so it never lags — with the tools/promo pipeline (`node tools/promo/promo.mjs`). Use it whenever the author wants a video, trailer, teaser, promo, «ролик», «видео», «анимация-презентация», «тизер обновления», «рекламу», a clip for TikTok/Reels/Shorts/YouTube/VK, «пролёт по комнате», a video under some music, or wants to change, re-cut or re-render an earlier promo — even if he only says «сделай видео про игру» or «под эту музыку». Not for GIFs from the in-game screenshot dialog and not for UI animations of the game itself.
---

# Promo films of Анти-пустота

A film here is data: `tools/promo/films/<name>.ts` lists the track, rooms, players and scenes from
a small scene library, each placed on the track's measured timing. `promo.mjs` turns it into
`tools/promo/out/<name>.mp4`: 3D scenes are rendered with the game's own scene code (rooms,
ambience, Матии, the game's appear animation), live scenes are the real game played on a virtual
clock and screenshotted with its interface, the 2D layer is drawn with the interface's own
hand-drawn outline functions, and the sound is the track plus CC0 effects on the same cues. Every
frame is computed, never recorded, so nothing lags however slow the machine is.

The first film, `films/launch.ts`, is the reference: read it before writing a new one. It is what
the author approved after two rounds of changes, so its choices are his taste, not mine.

## What the author cares about (from the first film)

- **No slop.** Only real things of the game: real rooms, real Матии of real players, real
  interface. No invented features, no fake UI drawn from boxes when the real one can be shown
  (`live` scenes), no stock-looking motion graphics. Paper `#f4f3f0`, ink `#2c2a27`, hand-drawn
  outlines, Buccaneer for headings — the template's style (memory: visual-style-keep).
- **Perfectly smooth.** Everything frame-stepped; never screen-record the game.
- **On the music.** Cut on what the ear hears: the measured hits, not a beat grid guessed by eye.
  In the first film the drop was 0.7 s off the grid, and the cuts only felt right after moving to
  the real onsets. Long, slow shots on sustained chords; the end card when the music fades.
- **Transitions:** ink blots are liked (paper ↔ rooms); any other transition is the game's own
  pixel transition between subspaces (`in: 'pixel'`); plain cuts for the quick cuts on hits.
- **Captions:** few. The author writes player-facing words himself — offer 2-3 options, never
  long dashes (« - » and «...» only, memory: no-long-dashes). Room tags are «Название @id» with the
  room's real name and @id on the site (not the file name).
- **Framing:** figures centred — he notices a Матия a few percent off the card's middle. Measure.
- **Players' content** (guestbook entries, drawings, stickers): skip anything provocative out of
  context (religious symbols, slurs, «nohomo»), and pictures that look like official art of other
  games. Say what you left out.

## The loop

Work in small steps and show the author each one (memory: ask-everything-feedback). Questions go
through AskUserQuestion, in Russian, with options.

1. **Brief.** What is the film for (whole-game promo, an update teaser, a room or event invite),
   where it will be posted (format: 1080×1920 for TikTok/Reels/Shorts by default; 1920×1080 means
   changing W/H in src/draw.ts and main.ts), the track (a file), which part of the track and how
   long, which rooms (a .subspace file or an @handle on the site), which players' Матии, what to
   show of the game, the first words and the end card. Decide what the project already answers;
   ask the rest in one or two rounds.
2. **Hear the track.** Make a stub film with just `track` (copy `films/launch.ts`, trim the
   scenes to one 'stage' scene over the whole duration) and run
   `node tools/promo/promo.mjs analyze <film>`. Read `.local/films/<film>/track.txt`: BPM and
   grid, the strong hits, a loudness bar per half second with the beat number. Mark the form:
   intro, build, drop or entry, breath (a dip), last hits, fade (`musicEnd`). This map decides the
   edit — see `references/edit.md` for how scenes sit on it.
3. **Storyboard on the map** and show it to the author as a table (time, beats, scene, what is
   seen, transition) before rendering anything. Show all rooms he gave you; give each its own
   moment.
4. **Know the rooms.** Put the rooms into the film first (`rooms`, keys you choose), then
   `node tools/promo/promo.mjs contact <film> <room key>` renders four views
   and writes every object's id, name and place to `objects.json`. Plan cameras from that:
   coordinates, what stands where, where big sprites would block the lens
   (`references/camera.md`).
5. **Write `films/<name>.ts`** — `references/film-spec.md` has every scene kind and field.
   `node tools/promo/promo.mjs plan <film>` prints the timeline and refuses gaps or overlaps.
6. **Draft:** `node tools/promo/promo.mjs draft <film>` (half size; `--only 03-room,05-live` to
   redo some scenes; the 2D layer and the sound are always redone). It fetches what is missing
   (read only), starts the two vite servers, renders, mixes, and writes `sheet.png` (a frame every
   half second). **Look at the sheet yourself** before showing anything: blocked lenses, cameras
   outside the room or above the ceiling, magenta frames (a missing render), empty-looking
   panels, text over text, heads cut by the frame (frame by the tallest Матия). For paper scenes
   run `promo.mjs measure <film> <scene id>` (centre 0.500 across; the template card's middle is
   0.547 down) — it measures the rendered 3D frames, so the overlay's text is not counted, and it
   means nothing for rooms (everything there is "not paper").
7. **Show** the draft mp4 (SendUserFile) and ask what to change. Iterate with `--only`.
8. **Final:** `node tools/promo/promo.mjs final <film>` (15-40 min for 25-30 s; a draft 5-15).
   Run long renders in the background and wait for them to finish; never save files under
   tools/promo while one runs. Check it with `promo.mjs probe out/<film>.mp4` (1080×1920, 30 fps,
   length, an audio stream), look at the sheet, send the `-share.mp4`
   copy when the file is over 30 MB (the send limit), say where the original is.
9. `node tools/promo/promo.mjs stop` when done — the vite servers must not keep running.

Commit only the film file (and pipeline changes) if the author asks, by explicit paths
(memory: commit-only-own-files); `.local` and `out` are ignored. Nothing goes to Amvera or origin.

## Before the final, tell the author

- the track's rights belong to its owner — platforms may mute a video with someone else's music;
- the sounds are Kenney CC0 (licence checked in each zip by `fetch`) and synthesised whooshes
  (`tools/promo/CREDITS.md` lists sources — update it when a film uses something new);
- whose content is in the film and what was left out.

## When something breaks

`references/lessons.md` lists every trap met so far with its fix: slow Firefox launches, the page
reloading under a render when a source file is saved, ports taken by other sessions, Git Bash
mangling `/api/...` arguments, live shots and the editor camera, and more. Read it when a step
fails before improvising.
