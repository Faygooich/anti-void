# Cutting a film on its track

`track.txt` from `promo.mjs analyze` looks like this (the first film's track):

```
31.695 s, music until 25.96 s, 139.91 BPM (beat 0.4288 s, first at 0.015 s, bar of 4 = 1.715 s)
strong hits: … 22.512 23.162
 22.0  b  51.3  ##########################
 22.5  b  52.4  #########################   HIT 22.512
 23.5  b  54.7  ###################################################
 23.7  …  ######                            ← a breath
 23.8  …  #########################################   ← the last chord, rings to ~25.9
```

Read it as music: where it is quiet (an intro), where it builds (bars rise, few hits), where it
lands (the first big HIT after a build — the drop or the entry), where it breathes (a short dip),
the last hits, and `musicEnd`.

## How scenes sit on it

- **Paper / calm scenes** (assembling a Матия, temperaments) on the intro and the steady part:
  2 bars (8 beats) each read well at 140 BPM; changes inside on beats (a part per beat, a
  temperament every 2 beats).
- **Room fly-throughs** on the body of the track, 4-9 beats each. A fly-through shorter than
  ~1.7 s reads as a cut, not a flight. Give the most impressive room the longest shot and a big
  reveal (start among the Матии, rise until the whole room floats in the frame).
- **The build** (rising loudness before the drop): things accumulating quicker and quicker —
  stickers slapping on, entries appearing, cuts shortening.
- **The drop / entry:** a cut on each strong hit (`t.onset(sec, 3)` for the big one), quick
  shots with `punch`, different rooms and Матии, each Матия doing an emote on its cut.
- **A sustained chord or a breath before the end:** one long slow shot — the emotional beat.
- **The end card** when the music fades (`musicEnd`): the name written, the address in an ink
  pill, the Матии waving; 2-3 s of near-silence with the pen and the confirm sound is fine.
- A section the track does not have, the film does not need. Don't stretch a 15-second idea to
  fill 40 seconds of track; use `track.start` to take the best part.

## Lengths that worked

30 s with 15 scenes (the first film). For a teaser of 12-20 s: 5-8 scenes. Under 0.3 s per cut
only on hits in a drop.

## Transitions

Ink between paper and rooms (both ways), pixel between rooms and between live and 3D shots of a
room, plain cuts (with `punch`) on the hits. Ink and pixel take ~0.2-0.3 s each side: don't put
them on scenes shorter than ~0.6 s.
