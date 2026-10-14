# Traps met so far, with fixes

## The pipeline

- **Firefox launches slowly** (45-140 s) and headless Firefox is broken here: puppeteer is told to
  wait 3 minutes, headed. Never kill all firefox processes — the author's own are open; the
  scripts close only their own browser (memory: e2e-firefox-quirks).
- **Never save a file under tools/promo/src, films or the game's src while a render runs.** Vite
  reloads the page and the render dies with «promo is not defined». Edit between renders.
- **Ports.** The renderer is on 127.0.0.1:5195, the live game on 127.0.0.1:5297. Another session
  may hold a port (5196 was taken once): change PORT/LIVE_PORT in `lib/paths.mjs` and the two vite
  configs together. Vite must listen on 127.0.0.1 — on `localhost` it took IPv6 and Firefox
  could not connect.
- **Orphan servers.** A vite started through npx outlived its stopped parent and kept serving an
  old config. `promo.mjs stop` now also ends any process listening on the two ports whose command
  line is one of the promo's vite configs. If pages behave like old code, run `stop` first.
- **The live server must see tools/promo changes** (it imports live-mount.tsx): only `.local` and
  `out` are ignored by its watcher. A stale module once put vite's index.html into the game's asset
  store as a "sound": broken avatars in the guestbook. Missing files under /local/ are a 404 now.
- **Frame counts** come from the plan (`f1 - f0`), never from a scene's duration × 30 — rounding
  differs by a frame and the edit then reads a frame that was never rendered.
- **Stale frames.** Each scene's frames are in `.local/films/<film>/frames/<scene id>/`; ids are
  index + kind, so inserting a scene renames the ones after it — re-render them (a missing
  frame shows magenta in the film, on purpose).
- **Git Bash mangles arguments that look like paths** (`/api/users/x` became
  `C:/Program Files/Git/api/...`): `lib/fetch.mjs` calls av.mjs from Node, not through bash. When
  calling av.mjs by hand from Git Bash, prefix `MSYS_NO_PATHCONV=1`.
- **Profiles need sign-in** (av.mjs, as @faygooich, read only); assets and /api/looks are public.
- **The send limit is 30 MB**: `mix` makes a `-share.mp4` copy when the film is bigger.

## Music

- **The drop is not on the grid.** Beat-grid cuts felt late; cutting on `t.onset()` fixed it.
- Long silence at the end of a track file is common (`musicEnd` < duration): end the film a bit
  after `musicEnd`, don't let 6 s of silence run.

## Pictures

- **Матии built from parts:** a part group the Матия lacks (Фейга has no hat) used to make an
  empty beat that looked like a hat appearing; `assemblyGroups` now skips missing groups — give
  `parts` one time per group the Матия really has.
- **Centring:** measure, don't eyeball. The author spotted 6% off the card's middle and 7% off in
  a walking scene. Walking scenes swing ±3% with the pose; aim for the mean.
- **Live editor:** the editor's camera follows the selected object, so moving it looks like
  nothing; the «Место» tab of a floor picture is nearly empty (a big white panel). Use «Вид» and
  grow it with «Размер». The room tag would sit over the panel: `tagUntil` the moment it opens.
- **Live guestbook:** avatars and frames come through /api/looks; the script shows all entries for
  3 s in real time first so they land, then hides them and starts the clock.
- **Live window size:** 720 CSS px wide for the editor, 600 for the guestbook (bigger interface in
  the frame); `VIEW` in lib/live.mjs.
- **Stickers' white «cut» edge** is invisible on white: the profile card is paper-coloured.

## Content

- Skip out-of-context provocative player content (religious symbols, slurs, «nohomo») and
  pictures that look like official art of other games; tell the author what was skipped.
- Room names and @ids: take them from the site (`av.mjs subspaces`) — file names differ from the
  rooms' real names (THE ONE AND ONLY!.subspace is «When did you start being yourself?» @the_fool).
