# Carousel screenshots

Regenerates the eight app screenshots in the landing-page carousel
(`dashboard`, `bird_gallery`, `bird_details`, `live_feed`, `charts`, `table`,
`detection_detail`, `settings`). Each one is 2908×2086 WebP.

Run it on a Mac. Headless Chromium there renders with the system SF fonts,
the same as a manual screenshot in Chrome. On the Pi it falls back to Linux
fonts.

## How it works

- **The app UI is always live.** The browser loads the current app from
  https://birdnet-pipy.suncuss.me, so the screenshots show whatever version the
  demo is running.
- **The data is frozen.** Every `/api/*` response, bird photo, spectrogram and
  recording comes from `fixtures/`. The page clock is pinned to the recording
  time, so date-based queries match the fixtures exactly.
- **The Live Feed is scripted.** Real detections from the server are dropped.
  The script then pushes the detections in `fixtures/live_feed.json` over the
  WebSocket. It re-sends the newest one to get the green "just heard"
  highlight. The audio stream is replaced by `fixtures/live_stream.mp3`
  (today's recordings joined end to end), which draws the spectrogram.

## Usage

```bash
npm install && npm run setup   # once: Playwright + Chromium
```

```bash
npm run record   # freeze the demo's current data into fixtures/
```

```bash
npm run shoot    # replay fixtures, write PNGs to out/ and WebP to the landing page
```

To shoot only some pages, or to write PNGs only and leave the landing page
alone:

```bash
npm run shoot -- dashboard live_feed
```

```bash
npm run shoot -- --no-webp
```

You need `cwebp` and `ffmpeg` (`brew install webp ffmpeg`).

### After a UI change

Once the demo runs the new version, run `npm run shoot`. The committed
fixtures keep the same birds, photos and recordings, so only the UI changes.
Check the WebPs (e.g. `python3 -m http.server -d ../..` and open the page),
then commit them. Run `record` first only when you want new data, or when
`shoot` reports requests missing from the fixtures.

## Tweaking the content

- Run `record` when the demo looks good, for example on a busy spring day. It
  replaces all of `fixtures/`.
- The JSON in `fixtures/files/` is plain API output. Edit it by hand to change
  species, counts or settings, then run `shoot` again. `fixtures/manifest.json`
  maps each URL to its file.
- `fixtures/live_feed.json` holds the Live Feed list, oldest first. The last
  entry becomes the highlighted one.
- In `config.mjs`:
  - `DETAILS_SPECIES` picks the bird on the Bird Details slide.
  - `CURATION` is applied by `record` on top of the real data. It sets the
    Dashboard's latest observation, the first Gallery cards, and per-species
    photo picks. Photo picks are Wikimedia `fileTitle`s taken from
    `/api/wikimedia_image/candidates?species=<name>`. `CURATION.recordings`
    takes the Bird Details recordings grid from another station (currently the
    dev box, whose clips are cleaner than the demo's). That station must be
    reachable when you run `record`, but not for `shoot`.
  - `DETAILS_PHOTO_POSITION` pins the Bird Details photo crop.
  - `CURATION.detailAudio` swaps the audio of the Detection Detail page (the
    Dashboard's latest observation) for a cut of
    a local recording, so its spectrogram is clean.
  - `CURATION.liveStream` sets the audio behind the Live Feed spectrogram.
    It's either a local file in `audio/` or recordings pulled from a station.
  - `LIVE_WAIT_MS` picks which part of the audio is visible in the
    spectrogram.
  - `LIVE_HIGHPASS_HZ` sets the Live Feed high-pass slider (0 = Off). It's
    moved just before the screenshot, so the spectrogram stays unfiltered.
    (Filtering this clean recording cuts its low end to black, unlike the
    gradual fade the hissy real stream gives.)
  - `PAGES` holds each page's route and the clicks that set up its state.
- `record.mjs` replaces every RTSP/TCP stream address in the recorded JSON with
  a placeholder before anything is written (`scrub` and `PATCHES`). The demo's
  real stream host never reaches the repo.

If `shoot` warns that some requests were not in the fixtures, the app now asks
for data it didn't when you last recorded. Run `record` again.

## Audio credit

The Detection Detail and Live Feed spectrograms are drawn from a robin song by Jonathon Jongsma
(Xeno-canto XC128490, via Wikimedia Commons), licensed CC BY-SA 3.0. See
`audio/CREDITS.md`. Wherever `detection_detail.webp` or `live_feed.webp` is shown, credit it
(the landing page does, under the carousel label), e.g.:

> Audio: American Robin by Jonathon Jongsma (XC128490), CC BY-SA 3.0.

The demo's own stream recordings carry compression artifacts and repeat one
clip, which is why this recording is used instead.
