// Puts a recipe (e2e/fixtures/recipes.ts) into the open room the way «Рецепты» used to: its objects
// as one group next to the Матия, its variables and achievements added to the room's lists.
// The fixture is bundled with esbuild on first use; the game itself no longer has recipes.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const OUT = 'e2e/out/.fixtures/recipes.mjs';
let built = null;

async function load() {
  if (built) return built;
  mkdirSync('e2e/out/.fixtures', { recursive: true });
  execFileSync(process.execPath, ['node_modules/esbuild/bin/esbuild', 'e2e/fixtures/recipes.ts', '--bundle', '--format=esm', '--platform=node', `--outfile=${OUT}`, '--log-level=warning']);
  built = await import(pathToFileURL(OUT).href + `?t=${Date.now()}`);
  return built;
}

/** Places recipe `id` ('cafe', 'door'…) in the room; the café's barista wears the first of your Матии. */
export async function placeRecipe(page, id) {
  const R = await load();
  const ctx = await page.evaluate(() => {
    const app = window.__antiVoid;
    const game = app.game;
    const client = app.screen.get().session.client;
    const p = game.suggestPlacement('spatial');
    return {
      at: p.kind === 'floor' ? { x: p.x, z: p.z } : { x: 0, z: 0 },
      room: client.state.subspace.room,
      varDefs: client.state.subspace.varDefs ?? [],
      achievements: client.state.subspace.achievements ?? [],
      npc: app.matias.get()[0] ?? null,
    };
  });
  const recipe = R.buildRecipe(id, { lang: 'ru', ...(ctx.npc ? { npc: ctx.npc } : {}) });
  const placed = R.placeRecipe(recipe, ctx.at, ctx.room);
  const defs = R.mergeVarDefs(ctx.varDefs, recipe.varDefs);
  const achievements = [...ctx.achievements, ...recipe.achievements];
  await page.evaluate(
    (placed, defs, achievements) => {
      const client = window.__antiVoid.screen.get().session.client;
      client.history.together(() => {
        for (const o of placed) client.createObject(o);
      });
      client.setVarDefs(defs);
      if (achievements.length) client.setAchievements(achievements);
    },
    placed,
    defs,
    achievements,
  );
  return placed;
}
