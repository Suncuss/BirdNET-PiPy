// Visit the demo site, capture every API response and image the screenshot pages
// use, and freeze them into fixtures/. Run this when the demo looks good.
//
//   npm run record
//
// Afterwards the JSON files in fixtures/files/ can be hand-edited; shoot.mjs
// replays them exactly.
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SITE, FIXTURES, CONTEXT, LAUNCH, PAGES, CURATION, isFixtureRequest, isStream, pathFor } from './config.mjs';

const FILES = path.join(FIXTURES, 'files');
fs.rmSync(FIXTURES, { recursive: true, force: true });
fs.mkdirSync(FILES, { recursive: true });

// Edits applied to recorded JSON, keyed by API path.
const PATCHES = {
  // Don't publish the demo's real stream address.
  '/api/settings': s => {
    for (const src of s.audio?.sources ?? []) {
      if (src.url) src.url = 'rtsp://192.168.1.50:8554/birdcam';
    }
    return s;
  },
};

// Stream addresses can also appear in free text (e.g. recorder error messages).
const scrub = text => text
  .replace(/\b(rtsps?|rtmp|tcp|udp):\/\/[^\s"'):]+(:\d+)?([^\s"')]*)?/g, '$1://192.168.1.50:8554/birdcam');

const MAX_IMAGE_BYTES = 1_000_000;
const shrinkJpeg = file => execFileSync('sips', ['-Z', '2000', '-s', 'formatOptions', '85', file, '--out', file], { stdio: 'ignore' });

const recordedAt = Date.now();
const entries = {};
const seen = new Set();
const used = new Set();

function fileNameFor(url, contentType) {
  const u = new URL(url);
  const slug = (u.hostname === new URL(SITE).hostname ? '' : u.hostname + '_') +
    decodeURIComponent(u.pathname).replace(/^\/(api\/)?/, '').replace(/[^\w.-]+/g, '_').slice(0, 80);
  const hash = createHash('sha1').update(url).digest('hex').slice(0, 8);
  const ext = contentType.includes('json') ? '.json'
    : (contentType.match(/image\/(\w+)/)?.[1]?.replace('jpeg', 'jpg').replace(/^/, '.') ?? '.bin');
  let name = `${slug}__${hash}`.replace(/\.(json|jpe?g|png|webp|gif|svg|mp3)__/i, '__') + ext;
  if (used.has(name)) name = `${hash}_${name}`;
  used.add(name);
  return name;
}

async function capture(response) {
  const req = response.request();
  const url = req.url();
  // `seen` is set before the first await, so a URL the page requests twice at
  // once is only saved once.
  if (req.method() !== 'GET' || !isFixtureRequest(url) || seen.has(url)) return;
  seen.add(url);
  const status = response.status();
  if (status >= 300 && status < 400) {
    entries[url] = { status, location: response.headers()['location'] };
    return;
  }
  let body;
  try { body = await response.body(); } catch { return; }
  const contentType = response.headers()['content-type'] || 'application/octet-stream';
  const file = fileNameFor(url, contentType);
  const pathname = new URL(url).pathname;
  if (contentType.includes('json')) {
    let data = JSON.parse(body.toString('utf8'));
    if (PATCHES[pathname]) data = PATCHES[pathname](data);
    fs.writeFileSync(path.join(FILES, file), scrub(JSON.stringify(data, null, 2)) + '\n');
  } else {
    fs.writeFileSync(path.join(FILES, file), body);
    // Some photos are full-size Commons originals (5-10 MB). The screenshots
    // never show them above ~1000 px, so cap them to keep the repo small.
    if (/image\/jpe?g/.test(contentType) && body.length > MAX_IMAGE_BYTES) shrinkJpeg(path.join(FILES, file));
  }
  entries[url] = { status, contentType, file };
}

const browser = await chromium.launch(LAUNCH);
const context = await browser.newContext(CONTEXT);
const page = await context.newPage();
const pending = new Set();
page.on('response', r => { const p = capture(r); pending.add(p); p.finally(() => pending.delete(p)); });
// Media elements fetch audio with range requests whose bodies Playwright can't
// read, so note those URLs and download them whole afterwards.
const mediaUrls = new Set();
page.on('request', r => {
  if (r.method() === 'GET' && isFixtureRequest(r.url()) && new URL(r.url()).pathname.startsWith('/api/audio/')) mediaUrls.add(r.url());
});
// Keep the live stream out of the recording (it never ends).
await page.route(u => isStream(u.href), route => route.abort());

// CURATION: rewrite responses before the page sees them, so whatever the page
// then loads for the curated birds (photos, recordings) is recorded too.
// Shift a zone-less local timestamp ("2026-11-28T16:21:43") by some minutes.
const shift = (ts, minutes) => new Date(new Date(ts + 'Z').getTime() + minutes * 60000).toISOString().slice(0, 19);
const api = async p => (await context.request.get(SITE + '/api' + p)).json();
let speciesAll;
let latestShift; // { id, minutes }: how far the curated latest detection was moved
const TRANSFORMS = {
  '/api/sightings/unique': async list => {
    speciesAll ??= await api('/species/all');
    const template = list[0] ?? {};
    const byName = new Map(list.map(b => [b.common_name, b]));
    const curated = CURATION.gallery.map((name, i) => {
      if (byName.has(name)) return byName.get(name);
      const sp = speciesAll.find(s => s.common_name === name);
      if (!sp) { console.warn(`gallery: unknown species "${name}"`); return null; }
      const ts = shift(template.timestamp, -(i + 1) * 7);
      return { ...template, common_name: name, display_common_name: sp.display_common_name ?? name,
        scientific_name: sp.scientific_name, timestamp: ts, group_timestamp: ts, id: 9000000 + i };
    }).filter(Boolean);
    return [...curated, ...list.filter(b => !CURATION.gallery.includes(b.common_name))];
  },
  '/api/wikimedia_image': async (img, url) => {
    const species = url.searchParams.get('species');
    const file = CURATION.photos[species];
    if (!file) return img;
    const { candidates } = await api('/wikimedia_image/candidates?species=' + encodeURIComponent(species));
    const pick = candidates.find(c => c.fileTitle === file);
    if (!pick) { console.warn(`photo: "${file}" is no longer a candidate for ${species}`); return img; }
    return { ...img, ...pick };
  },
  '/api/dashboard': async d => {
    const name = CURATION.latestSpecies;
    const recent = d.recentObservations;
    const bird = recent.unique.find(b => b.common_name === name);
    if (!bird) { console.warn(`dashboard: ${name} is not among today's recent detections`); return d; }
    // Make it the newest detection, two minutes after the current latest.
    const ts = shift(recent.unique[0].timestamp, 2);
    latestShift = { id: bird.id, minutes: (new Date(ts + 'Z') - new Date(bird.timestamp + 'Z')) / 60000 };
    const latest = { ...bird, timestamp: ts, group_timestamp: ts };
    d.latestObservation = { ...d.latestObservation, ...latest };
    recent.unique = [latest, ...recent.unique.filter(b => b !== bird)];
    recent.all = [latest, ...recent.all].slice(0, recent.all.length);
    return d;
  },
};
// Recordings from another station: serve its list, and fetch the spectrogram
// and audio files it names from that station.
const remoteMedia = new Map(); // filename -> station base URL
const recordingsPick = pathname => {
  const m = pathname.match(/^\/api\/bird\/(.+)\/recordings$/);
  return m && CURATION.recordings?.[decodeURIComponent(m[1])];
};
await page.route(u => u.origin === SITE && recordingsPick(u.pathname), async route => {
  const url = new URL(route.request().url());
  const { source, ids } = recordingsPick(url.pathname);
  const res = await context.request.get(`${source}${url.pathname}?sort=best&limit=1000`);
  const all = await res.json();
  const picked = ids.map(id => all.find(r => r.id === id)).filter(Boolean);
  if (picked.length < ids.length) console.warn(`recordings: only ${picked.length}/${ids.length} ids found on ${source}`);
  for (const r of picked) for (const f of [r.spectrogram_filename, r.audio_filename]) if (f) remoteMedia.set(f, source);
  return route.fulfill({ status: 200, json: picked });
});
const remoteFile = u => {
  const m = u.pathname.match(/^\/api\/(spectrogram|audio)\/(.+)$/);
  return m && remoteMedia.has(decodeURIComponent(m[2])) ? remoteMedia.get(decodeURIComponent(m[2])) + u.pathname + u.search : null;
};
await page.route(u => u.origin === SITE && remoteFile(u), async route => {
  const res = await context.request.get(remoteFile(new URL(route.request().url())));
  return route.fulfill({ status: res.status(), contentType: res.headers()['content-type'], body: await res.body() });
});

// Extra monthly detections: patch the species summary and its 6-month/year
// distribution charts (both label bars by month name).
const extraFor = pathname => {
  const m = pathname.match(/^\/api\/bird\/([^/]+)(\/detection_distribution)?$/);
  const months = m && CURATION.extraMonths?.[decodeURIComponent(m[1])];
  return months ? { months, chart: !!m[2] } : null;
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
await page.route(u => u.origin === SITE && extraFor(u.pathname), async route => {
  const url = new URL(route.request().url());
  const { months, chart } = extraFor(url.pathname);
  const res = await route.fetch();
  if (!res.ok()) return route.fulfill({ response: res });
  const d = await res.json();
  if (!chart) {
    const added = Object.values(months).reduce((a, b) => a + b, 0);
    d.total_visits += added;
    const earliest = Object.keys(months).sort()[0] + '-03T07:12:00';
    if (earliest < d.first_detected) d.first_detected = earliest;
  } else if (['6month', 'year'].includes(url.searchParams.get('view'))) {
    const year = (url.searchParams.get('date') ?? '').slice(0, 4);
    for (const [ym, n] of Object.entries(months)) {
      const i = d.labels.indexOf(MONTHS[Number(ym.slice(5)) - 1]);
      if (ym.startsWith(year) && i >= 0) d.data[i] += n;
    }
  }
  return route.fulfill({ response: res, json: d });
});

// The Detection Detail of the curated latest detection: move its times by the
// same amount as on the Dashboard, so the modal agrees with it.
const isLatestRecording = u => latestShift && u.pathname.endsWith(`/recording/${latestShift.id}`) && u.pathname.startsWith('/api/bird/');
await page.route(u => u.origin === SITE && isLatestRecording(u), async route => {
  const res = await route.fetch();
  if (!res.ok()) return route.fulfill({ response: res });
  const d = await res.json();
  const m = latestShift.minutes;
  d.timestamp = shift(d.timestamp, m);
  if (d.group_timestamp) d.group_timestamp = shift(d.group_timestamp, m);
  for (const g of d.group_detections ?? []) g.timestamp = shift(g.timestamp, m);
  detailAudioFile = d.audio_filename;
  return route.fulfill({ response: res, json: d });
});
let detailAudioFile;

await page.route(u => u.origin === SITE && TRANSFORMS[u.pathname], async route => {
  const url = new URL(route.request().url());
  const res = await route.fetch();
  if (!res.ok()) return route.fulfill({ response: res });
  return route.fulfill({ response: res, json: await TRANSFORMS[url.pathname](await res.json(), url) });
});

for (const def of PAGES) {
  console.log('recording', def.name);
  await page.goto(SITE + pathFor(def, new Date(recordedAt)));
  if (def.prepare) await def.prepare(page);
  else await page.waitForTimeout(2500);
}
await Promise.all(pending);

for (const url of mediaUrls) {
  if (entries[url]) continue;
  const res = await context.request.get(remoteFile(new URL(url)) ?? url);
  if (!res.ok()) { console.warn('media fetch failed', res.status(), url); continue; }
  const file = fileNameFor(url, 'audio/mpeg').replace(/\.bin$/, '.mp3');
  fs.writeFileSync(path.join(FILES, file), await res.body());
  entries[url] = { status: 200, contentType: 'audio/mpeg', file };
}

// Detection Detail audio: replace the recorded clip with a cut of the curated
// recording, the same length, rate and bitrate as the backend's own clips.
const da = CURATION.detailAudio;
const daUrl = da && detailAudioFile && Object.keys(entries).find(u =>
  decodeURIComponent(new URL(u).pathname) === `/api/audio/${detailAudioFile}`);
if (da && !daUrl) console.warn('detailAudio: the Detection Detail audio was not recorded');
if (daUrl) {
  const file = path.join(FILES, entries[daUrl].file);
  const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim();
  const tmpOut = file + '.new.mp3';
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-ss', String(da.start), '-t', dur,
    '-i', path.resolve(path.dirname(FIXTURES), da.file), '-ac', '1', '-ar', '32000',
    '-c:a', 'libmp3lame', '-b:a', '320k', tmpOut]);
  fs.renameSync(tmpOut, file);
  entries[daUrl].contentType = 'audio/mpeg';
}

// Live Feed: today's unique recent detections become the detection list, and
// their recordings, joined end to end, stand in for the live audio stream.
const dashboardUrl = Object.keys(entries).find(u => new URL(u).pathname === '/api/dashboard');
const dashboard = JSON.parse(fs.readFileSync(path.join(FILES, entries[dashboardUrl].file), 'utf8'));
const recent = dashboard.recentObservations.unique.slice(0, 8);
const liveFeed = recent.map(d => ({
  common_name: d.common_name,
  scientific_name: d.scientific_name,
  confidence: d.confidence,
  timestamp: d.timestamp,
})).reverse(); // oldest first; shoot.mjs emits them in this order
fs.writeFileSync(path.join(FIXTURES, 'live_feed.json'), JSON.stringify(liveFeed, null, 2) + '\n');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pipy-audio-'));
const clips = [];
const out = path.join(FIXTURES, 'live_stream.mp3');
const ls = CURATION.liveStream;
if (ls?.file) {
  // Curated: a local recording, used as is (optionally filtered).
  const src = path.resolve(path.dirname(FIXTURES), ls.file);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', src, '-ac', '1', '-ar', '48000',
    ...(ls.filter ? ['-af', ls.filter] : []), '-c:a', 'libmp3lame', '-b:a', '192k', out]);
  clips.push(src);
} else if (ls) {
  // Curated: specific recordings from another station, crossfaded so the
  // joins don't show.
  const listUrl = `${ls.source}/api/bird/${encodeURIComponent(ls.species)}/recordings?sort=best&limit=1000`;
  const all = await (await context.request.get(listUrl)).json();
  for (const id of ls.ids) {
    const r = all.find(x => x.id === id);
    if (!r) { console.warn(`liveStream: recording ${id} not found on ${ls.source}`); continue; }
    const res = await context.request.get(`${ls.source}/api/audio/${encodeURIComponent(r.audio_filename)}`);
    if (!res.ok()) { console.warn('liveStream: audio fetch failed', res.status(), id); continue; }
    const f = path.join(tmp, `live${id}.mp3`);
    fs.writeFileSync(f, await res.body());
    clips.push(f);
  }
  if (clips.length) {
    const inputs = clips.flatMap(c => ['-i', c]);
    let graph = clips.map((_, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=mono[c${i}];`).join('');
    let last = 'c0';
    for (let i = 1; i < clips.length; i++) {
      graph += `[${last}][c${i}]acrossfade=d=0.6:c1=tri:c2=tri[x${i}];`;
      last = `x${i}`;
    }
    graph += `[${last}]${ls.filter || 'anull'}[out]`;
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph,
      '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', '128k', out]);
  }
}
for (const [i, d] of (ls ? [] : recent.entries())) {
  if (!d.bird_song_file_name) continue;
  const url = `${SITE}/api/audio/${encodeURIComponent(d.bird_song_file_name)}${d.audio_sig ? '?' + d.audio_sig : ''}`;
  const res = await context.request.get(url);
  if (!res.ok()) { console.warn('audio fetch failed', res.status(), d.common_name); continue; }
  const f = path.join(tmp, `clip${i}.mp3`);
  fs.writeFileSync(f, await res.body());
  clips.push(f);
}
if (clips.length && !ls) {
  const list = path.join(tmp, 'list.txt');
  fs.writeFileSync(list, clips.map(c => `file '${c}'`).join('\n'));
  // A faint pink-noise floor fills the digital silence between clips, which
  // would otherwise show as black bands in the live spectrogram.
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
    '-filter_complex', '[0:a]aresample=48000,aformat=channel_layouts=mono[a];' +
      'anoisesrc=c=pink:a=0.004:r=48000[n];[a][n]amix=inputs=2:duration=first:normalize=0',
    '-c:a', 'libmp3lame', '-b:a', '96k', out]);
}
fs.rmSync(tmp, { recursive: true, force: true });

fs.writeFileSync(path.join(FIXTURES, 'manifest.json'), JSON.stringify({
  site: SITE,
  recordedAt: new Date(recordedAt).toISOString(),
  entries,
}, null, 2) + '\n');

await browser.close();
console.log(`recorded ${Object.keys(entries).length} responses, ${clips.length} audio clips -> ${FIXTURES}`);
