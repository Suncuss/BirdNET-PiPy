// Replay fixtures/ against the live app shell and capture the carousel
// screenshots: PNGs in out/, WebP straight into the landing page.
//
//   npm run shoot                 # all pages
//   npm run shoot -- dashboard    # only some pages
//   npm run shoot -- --no-webp    # PNGs only, leave the landing page alone
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SITE, FIXTURES, OUT, LANDING, CONTEXT, LAUNCH, PAGES, isFixtureRequest, isStream, pathFor, LIVE_WAIT_MS, LIVE_HIGHPASS_HZ } from './config.mjs';

const args = process.argv.slice(2);
const writeWebp = !args.includes('--no-webp');
const only = args.filter(a => !a.startsWith('--'));
const pages = only.length ? PAGES.filter(p => only.includes(p.name)) : PAGES;
if (!pages.length) throw new Error(`no such page: ${only.join(', ')}. Pages: ${PAGES.map(p => p.name).join(', ')}`);

const manifest = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'manifest.json'), 'utf8'));
const recordedAt = new Date(manifest.recordedAt);
const liveFeed = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'live_feed.json'), 'utf8'));
const streamFile = path.join(FIXTURES, 'live_stream.mp3');
const misses = new Set();

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(LAUNCH);

async function newPage({ live }) {
  const context = await browser.newContext(CONTEXT);
  const page = await context.newPage();
  // Pin the page clock to the recording time so date-based queries match the
  // fixtures (time still flows from there).
  await page.clock.setSystemTime(recordedAt);

  await page.route('**/*', async route => {
    const url = route.request().url();
    if (isStream(url)) {
      return route.fulfill({ status: 200, contentType: 'audio/mpeg', body: fs.readFileSync(streamFile) });
    }
    if (!isFixtureRequest(url) || !['GET', 'HEAD'].includes(route.request().method())) return route.continue();
    const e = manifest.entries[url];
    if (!e) { misses.add(url); return route.continue(); }
    if (e.location) return route.fulfill({ status: e.status, headers: { location: e.location } });
    return route.fulfill({ status: e.status, contentType: e.contentType, body: fs.readFileSync(path.join(FIXTURES, 'files', e.file)) });
  });

  // Socket.io stays connected to the real server, but its detections are
  // dropped; on the Live Feed we push the fixture detections ourselves.
  let socket;
  await page.routeWebSocket(/socket\.io/, ws => {
    const server = ws.connectToServer();
    server.onMessage(m => { if (!(typeof m === 'string' && m.startsWith('42["bird_detected"'))) ws.send(m); });
    socket = ws;
  });
  const emit = d => socket?.send('42' + JSON.stringify(['bird_detected', d]));
  return { context, page, emit, hasSocket: () => !!socket };
}

// Mean brightness (0-255) of the Live Feed spectrogram canvas, or null.
const canvasBrightness = page => page.evaluate(() => {
  const c = document.querySelector('canvas');
  try {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3;
    return s / (d.length / 4);
  } catch { return null; }
});

for (const def of pages) {
  let { context, page, emit, hasSocket } = await newPage(def);
  await page.goto(SITE + pathFor(def, recordedAt));
  if (def.live) {
    // Playback occasionally fails to start in headless Chrome, leaving the
    // canvas black: check it, and retry with a fresh page.
    for (let attempt = 1; ; attempt++) {
      await page.getByRole('button', { name: /Start Audio/ }).click();
      await page.waitForTimeout(LIVE_WAIT_MS);
      const b = await canvasBrightness(page);
      if (b === null || b > 8 || attempt === 3) {
        if (b !== null && b <= 8) console.warn('live feed: spectrogram still blank after 3 tries');
        break;
      }
      console.warn(`live feed: spectrogram blank (brightness ${b.toFixed(1)}), retrying`);
      await context.close();
      ({ context, page, emit, hasSocket } = await newPage(def));
      await page.goto(SITE + pathFor(def, recordedAt));
    }
    if (!hasSocket()) throw new Error('live feed: socket.io never upgraded to a WebSocket');
    for (const d of liveFeed) emit(d);
    await page.waitForTimeout(1200);
    emit(liveFeed.at(-1)); // re-detect the newest bird to get the "just heard" highlight
    await page.waitForTimeout(350);
    // Move the high-pass slider only now, so it shows a value while the
    // spectrogram already on screen stays unfiltered.
    if (LIVE_HIGHPASS_HZ) await page.locator('#live-highpass').fill(String(LIVE_HIGHPASS_HZ));
  } else {
    await def.prepare(page);
  }
  const png = path.join(OUT, `${def.name}.png`);
  await page.screenshot({ path: png });
  if (writeWebp) {
    execFileSync('cwebp', ['-quiet', '-q', '80', '-m', '6', png, '-o', path.join(LANDING, `${def.name}.webp`)]);
  }
  console.log('shot', def.name);
  await context.close();
}

await browser.close();
if (misses.size) {
  console.warn(`\n${misses.size} request(s) were not in the fixtures and went to the live site:`);
  for (const m of misses) console.warn('  ' + m);
  console.warn('Re-run `npm run record` if the app now asks for data it did not before.');
}
