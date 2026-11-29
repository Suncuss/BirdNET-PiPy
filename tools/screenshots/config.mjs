// Shared settings for record.mjs and shoot.mjs.
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const SITE = 'https://birdnet-pipy.suncuss.me';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES = path.join(here, 'fixtures');
export const OUT = path.join(here, 'out');            // raw PNGs
export const LANDING = path.resolve(here, '..', '..'); // landing-page/ (webp goes here)

// 1454x1043 CSS px at 2x = 2908x2086, the size of the existing carousel images.
export const CONTEXT = {
  viewport: { width: 1454, height: 1043 },
  deviceScaleFactor: 2,
  timezoneId: 'America/New_York',
  locale: 'en-US',
};

export const LAUNCH = { args: ['--autoplay-policy=no-user-gesture-required'] };

// How long the Live Feed plays fixtures/live_stream.mp3 before the screenshot.
// The spectrogram shows roughly the last 12 s, so this picks which calls are
// visible. It must stay above ~13 s or the left edge is still unpainted.
export const LIVE_WAIT_MS = 16000;
// Live Feed high-pass slider (Hz, 0-6000 in steps of 50; 0 = Off). It's moved
// just before the screenshot, so the spectrogram itself stays unfiltered.
export const LIVE_HIGHPASS_HZ = 1500;

// Species shown on the Bird Details slide.
export const DETAILS_SPECIES = 'Carolina Chickadee';
// CSS object-position for the Bird Details photo. Without it the app's
// smartcrop picks the framing; null keeps that. '50% 35%' matches the v0.7.4 shot.
export const DETAILS_PHOTO_POSITION = '50% 35%';

// Applied by record.mjs on top of the demo's real data.
export const CURATION = {
  // Becomes the Dashboard's "Latest Observation" (and tops Recent Observations
  // and the Live Feed). Must be among today's recent unique detections.
  latestSpecies: 'American Robin',
  // First cards on the Gallery's "Today's Detections" tab, in order. Birds not
  // detected today are added with today's date.
  gallery: [
    'Red-bellied Woodpecker', 'Northern Cardinal', 'Willow Flycatcher', 'Downy Woodpecker',
    'American Goldfinch', 'Blue Jay', 'Red-winged Blackbird', 'Tufted Titmouse',
  ],
  // Photo overrides: species -> Wikimedia fileTitle, picked from
  // /api/wikimedia_image/candidates?species=<name>.
  photos: {
    'Carolina Chickadee': 'File:Carolina chickadee (Poecile carolinensis).jpg', // lwolfartist
    'Red-winged Blackbird': 'File:Agelaius phoeniceus PP.jpg',                  // Cephas
  },
  // Extra detections per month ('YYYY-MM' -> count), added to the Bird Details
  // distribution chart and to the summary (total, first detected).
  extraMonths: {
    'Carolina Chickadee': { '2026-07': 455 },
  },
  // Audio behind the Live Feed spectrogram. Either:
  //   { file: 'audio/<name>' }  a local recording (see audio/CREDITS.md), or
  //   { source, species, ids }  recordings from a station, crossfaded together.
  // Either form takes an optional ffmpeg audio `filter`. Without liveStream,
  // today's recent clips are joined over a faint noise floor.
  liveStream: {
    file: 'audio/robin_XC128490_excerpt.mp3', // Jonathon Jongsma, XC128490, CC BY-SA 3.0
  },
  // Audio of the latestSpecies detection on the Detection Detail page:
  // `file` cut from `start` seconds, as long as the real clip (the app marks
  // its last 3 s as "detected").
  detailAudio: {
    file: 'audio/robin_XC128490_excerpt.mp3', // Jonathon Jongsma, XC128490, CC BY-SA 3.0
    start: 12,
  },
  // Recordings grid on Bird Details: species -> recordings (in display order)
  // taken from another BirdNET-PiPy station, with their spectrograms and audio.
  // The demo's own clips have stream-compression artifacts. Ids come from
  // <source>/api/bird/<name>/recordings?sort=best.
  recordings: {
    'Carolina Chickadee': {
      source: 'http://192.168.85.164', // dev box
      ids: [1157658, 1136601, 1177664, 1120013],
    },
  },
};

const settle = (page, ms = 2500) =>
  page.waitForLoadState('networkidle').catch(() => {}).then(() => page.waitForTimeout(ms));

// Each entry: output name (matches the landing-page file), route, and the steps
// that put the page into its screenshot state. record.mjs runs the same steps so
// every request the page makes is captured.
export const PAGES = [
  { name: 'dashboard', path: '/', prepare: p => settle(p) },
  { name: 'bird_gallery', path: '/gallery', prepare: p => settle(p, 3500) },
  {
    name: 'bird_details',
    path: '/bird/' + encodeURIComponent(DETAILS_SPECIES),
    prepare: async p => {
      await settle(p);
      await p.getByRole('button', { name: '6 Month', exact: true }).click();
      await settle(p);
      if (DETAILS_PHOTO_POSITION) {
        await p.locator('a[href*="commons.wikimedia.org"] img').first()
          .evaluate((img, pos) => { img.style.objectPosition = pos; }, DETAILS_PHOTO_POSITION);
      }
    },
  },
  { name: 'live_feed', path: '/live', live: true },
  { name: 'charts', path: '/charts', prepare: p => settle(p, 3000) },
  { name: 'table', path: day => `/table?date=${day}&hour=10&sort=confidence&order=desc`, prepare: p => settle(p) },
  {
    // The full Detection Detail page of the Dashboard's latest observation.
    // Its id is only known from the Dashboard, so start there and follow the link.
    name: 'detection_detail',
    path: '/',
    prepare: async p => {
      await settle(p);
      const href = await p.locator('a[href*="/recording/"]').first().getAttribute('href');
      await p.goto(new URL(href, SITE).href);
      await settle(p, 3000);
    },
  },
  { name: 'settings', path: '/settings', prepare: p => settle(p) },
];

// Requests worth freezing: the app's data API and any image/audio it pulls in.
// The app shell (JS/CSS/HTML) is always loaded live so the UI stays current.
export function isFixtureRequest(url) {
  const u = new URL(url);
  if (u.origin === SITE) return u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/auth/login');
  return /\.(jpe?g|png|webp|gif|svg)$/i.test(u.pathname) || u.hostname.endsWith('wikimedia.org');
}

// Page path for a given recording time; `path` may be a function of the day.
export const pathFor = (def, date) =>
  typeof def.path === 'function'
    ? def.path(new Intl.DateTimeFormat('en-CA', { timeZone: CONTEXT.timezoneId }).format(date))
    : def.path;

export const isStream =url => new URL(url).pathname.startsWith('/stream/');
