// Capture the recorded still behind the loading veil and the static fallback
// (design-audit ticket 08 / issue #24): one default view, textures confirmed
// ready, saved as a JPEG under public/materials/ so it ships with the build.
//
//   node experiments/capture-entry-still.mjs
//
// Provenance matters (TICKETS.md: the fallback still records its source scene
// version): the capture is pinned to the baseline epoch like every baseline, and
// the scene commit it was captured from is written next to the image as
// entry-still-v5.SOURCE.txt. Re-running the script keeps the provenance trail honest.
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import {
  BASELINE_EPOCH,
  DESKTOP_VIEWPORT,
  baselineInitScript,
  freePort,
  gitCommit,
  sceneResourcesReady,
  startDevServer,
  waitForExploreReady,
} from './baseline-harness.mjs';

const STILL_FILE = 'entry-still-v5.jpg';
const SOURCE_FILE = 'entry-still-v5.SOURCE.txt';

const port = await freePort();
const server = await startDevServer(port);
const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  await page.addInitScript(baselineInitScript);
  // Live explore framing (not capture=1) starts at orbital angle ~0 where Mira B
  // sits clearly to the right of Mira A with the full braided L1 bridge and
  // baroque cosmic river + subtle astrolabe chart in full view.
  await page.goto(`${server.baseUrl}/?epoch=${encodeURIComponent(BASELINE_EPOCH)}`, { waitUntil: 'networkidle' });
  await waitForExploreReady(page);
  // A still from the fallback path must never stand in for the real scene.
  if (!(await sceneResourcesReady(page))) {
    throw new Error('scene resources never reported ready — refusing to record a degraded still');
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // The still must never pose as explorable: no UI chrome baked into the image.
  await page.addStyleTag({ content: '[data-testid="explore-ui"] { display: none !important; }' });
  await page.waitForTimeout(1600);
  if (errors.length > 0) {
    throw new Error(`runtime errors during entry still capture:\n${errors.join('\n')}`);
  }
  const outDir = path.join('public', 'materials');
  await mkdir(outDir, { recursive: true });
  await page.screenshot({ path: path.join(outDir, STILL_FILE), type: 'jpeg', quality: 88 });
  const provenance = [
    `file: ${STILL_FILE}`,
    `source-scene-commit: ${gitCommit() ?? 'unknown'}`,
    `captured-on: ${new Date().toISOString().slice(0, 10)}`,
    `epoch: ${BASELINE_EPOCH}`,
    `view: default (${DESKTOP_VIEWPORT.width}x${DESKTOP_VIEWPORT.height}, dpr 1, quality tier pinned high)`,
    'captured-by: experiments/capture-entry-still.mjs',
    'note: made from the Phase 2 baroque cosmic river + Roche astrolabe pass; v4 came from 5f8c926 (#132), v3 from da2fad0 (#129), v2 from b53ed9e (#62), v1 from d601df1 via ticket 11 (#29)',
    '',
  ].join('\n');
  await writeFile(path.join(outDir, SOURCE_FILE), provenance);
  console.log(`entry still written to ${path.join(outDir, STILL_FILE)}`);
  console.log(provenance);
} finally {
  await browser.close();
  server.child.kill();
}
