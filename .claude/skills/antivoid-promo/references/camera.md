# Cameras in rooms

## Room coordinates

The floor's centre is (0, 0, 0); x from −width/2 to +width/2, z from the north wall (−depth/2) to
the south (+depth/2), y up; most rooms are 12 × 12 × 4.5 m. `promo.mjs contact <film> <room>`
writes every object's id, name and place to `objects.json`: spatial objects have `position`
(x, y, z; `scale` multiplies their sprite), wall objects a `wall` (north/east/south/west/floor/
ceiling) and `local` (x from the wall's centre, y from the floor; on floor/ceiling y points north).

## Framing in 9:16

Vertical fov `f` at distance `d` shows `2·d·tan(f/2)` metres up and 0.5625 of that across. At
fov 44 and 6 m: ~4.8 m tall, ~2.7 m wide — about three Матии across. Six in a ring of radius 2.3
need the camera ~5.5 m away and higher (y 3.5-4.5) looking down.

A Матия is ~1.8 m with a big head, but players' Матии differ a lot: Flowery (@xusus) is about
1.5× the others. Frame every shot by the **tallest** Матия in it (a quick cut copied from a shot of
a short one cuts a tall one's head off), and in groups put the tallest at an edge so it does not
cover the others in the first frames. Its feet are at its `at`. To move something **left** on screen,
move the look-at point to the **right** (along the camera's right vector) — or the other way
round. Measure paper scenes with `promo.mjs measure`; fix by shifting `look` (and `pos` with it)
by `offset × visible width`.

## Recipes

- **Dolly in** (first shot of a room): from high in a corner below the ceiling (y ≈ height − 0.3)
  down to eye level near a Матия walking to the room's centrepiece. 4 beats, `inOut`.
- **Crane reveal:** start at eye level among the Матии, rise and pull back far outside the room
  (y 12, 15 m away) looking at its centre — walls fade between the camera and the look-at point,
  the room floats in its sky. 8-9 beats, fov 46 → 38.
- **Build:** objects (`build`) appear on beats — they must be inside the frame *when* they appear.
  Two ways that worked: (a) launch's 4444: rise from the statue up and out through the ceiling to a
  high corner (y 6.6 > height 4.5; fine because the camera ends far above and looks down, so the
  ceiling between it and the look-at point fades) — the first second is all statue, so start a bit
  back; (b) invite's 4444: stay inside, a wide lens (fov 60) from the opposite corner at y ~3
  looking at the row being built, far to near. Pick by what the room has in its middle.
- **Quick cut:** 0.3 s, `linear`, a small push (0.3-0.6 m), one Матия doing an emote, `punch`.
- **Last chord orbit:** around the group at mid height (y 2.3-2.9), radius ~6, a quarter turn, `out`.

## Traps

- **Above the ceiling / outside the walls:** the room is seen as a box from outside (black sky,
  the ceiling's back, wall tops). Keep y below the room's height for inside shots; only the crane
  reveal goes outside on purpose, and then far away.
- **Big sprites in the lens:** rooms have large standing sprites near walls (posters of
  characters, trees, light columns). A camera passing 1 m from one fills the frame with it.
  Check objects.json for anything with scale > 1.5 between the camera's path and its target.
- **Translucent light columns:** a camera inside one washes the frame white.
- **Walls fade only between the camera and the look-at point** (as around the player in the game);
  the first frames of a shot need `warmup` for that, or a wall shows.
- **Columns and objects do not fade:** a camera path through a colonnade blinks with
  half-transparent columns. Go around or above.
