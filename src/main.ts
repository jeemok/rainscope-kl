import '@fontsource-variable/overpass';
import './style.css';
import { fetchCameras } from './lib/cameras';
import { around, fetchEvidence, GAUGE_WET_MM, groundPoints, HELPER, sendReport, type Evidence, type NearbyEvidence } from './lib/evidence';
import { fetchAgreement, type HourAgreement } from './lib/models';
import { DEFAULT_PLACE, describe, inBounds, placeFromUrl, placeToUrl, recentPlaces, rememberPlace, search, type Place } from './lib/places';
import { fetchRadarIndex, LEVELS, RAIN_LEVEL, readRadar, type RadarIndex, type RadarReading } from './lib/radar';
import { fmtHour, fmtRange, fmtTime, fmtWhen, MINUTE } from './lib/time';
import { decide } from './lib/verdict';
import { fetchWarnings, namesState, type Warning, type WarningCheck } from './lib/warnings';
import { RainMap } from './map';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const REFRESH = 5 * MINUTE;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let place: Place = placeFromUrl(location.search) ?? recentPlaces()[0] ?? DEFAULT_PLACE;
let radarIndex: RadarIndex | null = null;
let warnings: WarningCheck | 'loading' | 'failed' = 'loading';
let evidence: Evidence | 'loading' | null = 'loading';
/** The last radar and forecast for this place, so a new report can update the answer without reloading them. */
let latest: { radar: RadarReading; hours: HourAgreement[] | null } | null = null;
let lastCheck = 0;
/** Bumped whenever the place or data changes, so slow answers for an old place are dropped. */
let ticket = 0;
let toastTimer = 0;

function toast(message: string) {
  $('toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($('toast').textContent = ''), 5000);
}

/* ---------- Rendering ---------- */

/** Names the place but never the live answer, which search engines and bookmarks would keep long after it changed. */
const nameTab = () => { document.title = `${place.name}: will it rain soon? | RainScope`; };

function renderVerdict(radar: RadarReading, hours: HourAgreement[] | null, nearby: NearbyEvidence | null) {
  const verdict = decide(radar, hours, Date.now(), nearby);
  document.querySelector('main')!.dataset.tone = verdict.tone;
  $('headline').textContent = verdict.headline;
  $('detail').textContent = verdict.detail;
  const ground = { dry: '#ffd12e', unsure: '#c3d0db', later: '#8cc6f2', rain: '#15508f', unknown: '#e4e9ed' }[verdict.tone];
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', ground);
}

function renderGround(nearby: NearbyEvidence | null) {
  $('nearby').hidden = !HELPER;
  $('ground-credit').hidden = !HELPER;
  const loaded = !!evidence && evidence !== 'loading';
  $('gauge-key').hidden = !loaded;
  $('gauge-credit').hidden = !loaded || !(evidence as Evidence).gauges.length;
  if (!HELPER) return;
  const line = (wet: boolean, text: string) => el('li', { className: wet ? 'wet' : '', textContent: text });
  const km = (n: number) => `${Math.max(1, Math.round(n))} km away`;
  const lines: HTMLElement[] = [];
  if (nearby?.reports.length) {
    const raining = nearby.reports.filter((r) => r.raining).length;
    const dry = nearby.reports.length - raining;
    const time = Math.max(...nearby.reports.map((r) => r.time));
    const said = [raining && `${raining} said raining`, dry && `${dry} said dry`].filter(Boolean).join(', ');
    lines.push(line(raining > dry, `Visitor reports within 3 km: ${said}. Latest at ${fmtTime(time)}.`));
  }
  if (nearby?.airport) lines.push(line(nearby.airport.raining, `${nearby.airport.name}, ${km(nearby.airport.km)}: ${nearby.airport.raining ? 'rain' : 'no rain'} at ${fmtTime(nearby.airport.time)}.`));
  for (const g of nearby?.gauges ?? [])
    lines.push(line(g.mm >= GAUGE_WET_MM, `Rain gauge at ${g.name}, ${km(g.km)}: ${g.mm ? `${g.mm} mm` : 'no rain'} in the hour to ${fmtTime(g.time)}.`));
  if (!lines.length) lines.push(el('li', { className: 'none', textContent: evidence === 'loading' ? 'Loading ground readings…' : nearby ? 'No recent ground readings within 10 km.' : 'Ground readings didn’t load, so this answer uses radar and forecasts only.' }));
  $('ground').replaceChildren(...lines);
}

function renderAnswer() {
  if (!latest) return;
  const nearby = !evidence || evidence === 'loading' ? null : around(evidence, place.lat, place.lon, Date.now());
  renderVerdict(latest.radar, latest.hours, nearby);
  renderGround(nearby);
}

function renderPast(radar: RadarReading) {
  const bars = $('bars');
  const axis = $('past-axis');
  axis.replaceChildren();
  const past = bars.parentElement!;
  const levels = radar.status === 'ok' ? radar.history.map((h) => h.level) : [];
  const quiet = levels.length > 0 && levels.every((l) => l !== null && l < RAIN_LEVEL);
  past.classList.toggle('quiet', quiet);
  $('past-note').hidden = !quiet;
  $('past-note').textContent = levels.some((l) => l === 1) ? 'Only faint echoes here in the past 2 hours.' : 'No rain seen here in the past 2 hours.';
  if (radar.status !== 'ok') {
    bars.replaceChildren(el('p', { textContent: {
      stale: 'The latest radar picture is too old to use.',
      'no-coverage': 'Radar doesn’t reach this spot.',
      error: 'Radar didn’t load. We’ll try again in a few minutes.',
    }[radar.status] }));
    return;
  }
  bars.replaceChildren(...radar.history.map(({ time, level }, i) => {
    const label = level === null ? 'no picture' : level === 0 ? 'no rain' : level === 1 ? 'faint echo' : `${LEVELS[level]} rain`;
    const bar = el('button', { type: 'button', title: `${fmtTime(time)}: ${label}`, ariaLabel: `${fmtTime(time)}: ${label}. Show on map` }, el('i'));
    bar.dataset.level = level === null ? 'missing' : String(level);
    bar.addEventListener('click', () => { stop(); showFrame(i); });
    return bar;
  }));
  axis.append(el('span', { textContent: fmtTime(radar.history[0]!.time) }), el('span', { textContent: fmtTime(radar.time) }));
  markFrame();
}

function renderNext(hours: HourAgreement[] | null) {
  $('key').hidden = !hours;
  if (!hours) {
    $('dots').replaceChildren(el('li', {}, 'The forecast didn’t load. We’ll try again in a few minutes.'));
    return;
  }
  $('dots').replaceChildren(...hours.map((h) => {
    const stack = el('span', { className: 'stack', ariaHidden: 'true' });
    for (let i = 0; i < h.total; i++) stack.append(el('i', { className: i < h.wet ? 'wet' : '' }));
    return el('li', { title: `${fmtRange(h.start, h.end)}: ${h.wet} of ${h.total} models show rain` },
      el('span', { className: 'sr', textContent: `${fmtRange(h.start, h.end)}: ${h.wet} of ${h.total} models show rain` }),
      stack, el('span', { className: 'hour', ariaHidden: 'true', textContent: fmtHour(h.start) }));
  }));
}

function renderWarnings() {
  const box = $('warnings');
  const alert = $('alert');
  alert.hidden = true;
  if (warnings === 'loading') return;
  if (warnings === 'failed') {
    box.replaceChildren(el('p', {}, 'We couldn’t check for warnings. Look at ', el('a', { href: 'https://www.met.gov.my/', textContent: 'MET Malaysia' }), ' directly.'));
    return;
  }
  const now = Date.now();
  const current = warnings.list.filter((w) => w.until > now);
  const named = current.filter((w) => namesState(w, place.state));
  if (named.length) {
    alert.replaceChildren(`MET Malaysia warning naming ${place.state}: ${named.map((w) => w.title.replace(/ warning$/i, '').toLowerCase()).join(', ')}. `, el('a', { href: '#warn-title', textContent: 'Read it' }));
    alert.hidden = false;
  }
  const asOf = fmtTime(warnings.fetchedAt);
  if (!current.length) {
    box.replaceChildren(el('p', { textContent: warnings.outdated ? `We couldn’t refresh the warnings. There were none at ${asOf}, but that may have changed.` : 'MET Malaysia has no weather warnings in force right now.' }));
    return;
  }
  const rank = (w: Warning) => (named.includes(w) ? 0 : w.kind === 'land' ? 1 : 2);
  box.replaceChildren(...[...current].sort((a, b) => rank(a) - rank(b)).map((w) => {
    const scope = named.includes(w) ? `Names ${place.state}. ` : w.kind === 'sea' ? 'For the sea and coast. ' : '';
    const issued = w.issued ? `Issued ${fmtWhen(w.issued, now)}.` : '';
    return el('details', { className: named.includes(w) ? 'named' : '', open: named.includes(w) },
      el('summary', {}, w.title, el('span', { textContent: `${scope}Until ${fmtWhen(w.until, now)}. ${issued}` })),
      el('p', { textContent: w.text }));
  }));
  if (warnings.outdated) box.prepend(el('p', { textContent: `We couldn’t refresh the warnings. This is the list from ${asOf}.` }));
}

function renderRecent() {
  const others = recentPlaces().filter((p) => p.name !== place.name).slice(0, 4);
  $('recent').hidden = !others.length;
  $('recent').replaceChildren(...others.map((p) => {
    const button = el('button', { type: 'button', textContent: p.name });
    button.addEventListener('click', () => choose(p));
    return button;
  }));
}

/* ---------- Radar playback ---------- */

let frame = -1;
let playing = 0;

function markFrame() {
  const last = (radarIndex?.frames.length ?? 0) - 1;
  $('bars').querySelectorAll('button').forEach((b, i) => {
    b.setAttribute('aria-pressed', String(i === frame));
    b.classList.toggle('picked', i === frame && i !== last); // the latest picture is the normal state
  });
}

function showFrame(i: number) {
  const time = radarIndex?.frames[i]?.time;
  if (!time) return;
  frame = i;
  map.showFrame(i);
  $('frame').textContent = `Radar at ${fmtTime(time)}`;
  markFrame();
}

function stop() {
  clearInterval(playing);
  playing = 0;
  $('play').textContent = 'Play last 2 hours';
}

$('play').addEventListener('click', () => {
  if (!radarIndex) return;
  const last = radarIndex.frames.length - 1;
  if (playing) return stop();
  $('play').textContent = 'Pause';
  showFrame(frame >= last ? 0 : frame + 1);
  playing = window.setInterval(() => (frame >= last ? stop() : showFrame(frame + 1)), 650);
});

/* ---------- Loading ---------- */

async function loadRadarIndex() {
  try {
    const next = await fetchRadarIndex();
    const changed = next.frames.at(-1)!.path !== radarIndex?.frames.at(-1)!.path;
    radarIndex = next;
    if (changed) {
      stop();
      map.setRadar(next);
      showFrame(next.frames.length - 1);
    }
    $<HTMLButtonElement>('play').disabled = false;
  } catch (error) {
    console.warn('Radar list failed', error);
    radarIndex = null;
    stop();
    map.setRadar(null);
    $<HTMLButtonElement>('play').disabled = true;
    $('frame').textContent = 'Radar didn’t load';
  }
}

async function loadEvidence(reload = false) {
  if (!HELPER) return;
  try {
    evidence = await fetchEvidence(reload);
  } catch (error) {
    console.warn('Ground readings failed', error);
    evidence = null;
  }
  map.setGround(evidence ? groundPoints(evidence, Date.now()) : []);
}

async function loadCameras(mine: number) {
  const box = $('cameras');
  const cameras = await fetchCameras(place.lat, place.lon).catch((error) => { console.warn('Cameras failed', error); return []; });
  if (mine !== ticket) return;
  box.hidden = $('camera-credit').hidden = !cameras.length;
  box.replaceChildren(...cameras.map((c) => {
    const figure = el('figure', {}, el('img', { src: c.image, alt: `Road camera at the ${c.name}`, loading: 'lazy' }),
      el('figcaption', { textContent: `${c.name}, ${Math.max(1, Math.round(c.km))} km away, at ${fmtTime(c.time)}` }));
    figure.querySelector('img')!.addEventListener('error', () => figure.remove());
    return figure;
  }));
}

async function check(refreshRadar: boolean) {
  const mine = ++ticket;
  const { lat, lon } = place;
  lastCheck = Date.now();
  latest = null;
  // Never waited for: the radar and forecast answer comes first, and this refines it.
  void loadEvidence().then(renderAnswer);
  void loadCameras(mine);
  if (refreshRadar) await loadRadarIndex();
  if (mine !== ticket) return;
  const [radar, hours] = await Promise.all([
    radarIndex
      ? readRadar(radarIndex, lat, lon).catch((error): RadarReading => { console.warn('Radar read failed', error); return { status: 'error' }; })
      : Promise.resolve<RadarReading>({ status: 'error' }),
    fetchAgreement(lat, lon).catch((error) => { console.warn('Forecast failed', error); return null; }),
  ]);
  if (mine !== ticket) return;
  latest = { radar, hours };
  renderAnswer();
  renderPast(radar);
  renderNext(hours);
  $('updated').textContent = `Checked ${fmtTime(Date.now())} MYT`;
}

async function loadWarnings() {
  try {
    warnings = await fetchWarnings();
  } catch (error) {
    console.warn('Warnings failed', error);
    warnings = 'failed';
  }
  renderWarnings();
}

function choose(next: Place, fly = true) {
  place = { name: next.name, lat: next.lat, lon: next.lon, state: next.state };
  history.replaceState(null, '', placeToUrl(place));
  rememberPlace(place);
  $('results').hidden = true;
  $('place').textContent = place.name;
  nameTab();
  document.querySelector('main')!.dataset.tone = 'loading';
  $('headline').textContent = 'Checking the rain…';
  $('detail').textContent = 'Reading radar and forecasts.';
  map.moveTo(place.lat, place.lon, fly);
  showWaze();
  renderRecent();
  renderWarnings();
  void check(true);
}

/* ---------- Choosing a place ---------- */

let naming: AbortController | null = null;

/** Names a raw coordinate before using it, and turns away spots outside Malaysia. */
async function chooseCoordinates(lat: number, lon: number, fly: boolean) {
  naming?.abort();
  naming = new AbortController();
  const { signal } = naming;
  if (!inBounds(lat, lon)) return toast('That spot is outside Malaysia. RainScope only covers Malaysia.');
  let found: Awaited<ReturnType<typeof describe>>;
  try {
    found = await describe(lat, lon, signal);
  } catch {
    if (signal.aborted) return;
    found = { name: 'Dropped pin', state: null };
  }
  if (signal.aborted) return;
  if (found === 'abroad') return toast('That spot is outside Malaysia. RainScope only covers Malaysia.');
  choose({ ...found, lat, lon }, fly);
}

$('search').addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = $<HTMLInputElement>('query').value.trim();
  const box = $('results');
  if (query.length < 2) return toast('Type a town, venue or 5-digit postcode.');
  naming?.abort();
  box.hidden = false;
  box.replaceChildren(el('p', { textContent: 'Searching…' }));
  try {
    const results = (await search(query)).filter((r) => inBounds(r.lat, r.lon));
    if (results.length === 1) return pick(results[0]!);
    if (!results.length) {
      box.replaceChildren(el('p', { textContent: `Nothing in Malaysia matches “${query}”. Try a nearby town, or tap the map.` }));
      return;
    }
    box.replaceChildren(...results.map((r) => {
      const button = el('button', { type: 'button' }, r.name, el('small', { textContent: r.context }));
      button.addEventListener('click', () => pick(r));
      return button;
    }));
    box.querySelector('button')?.focus();
  } catch (error) {
    console.warn('Search failed', error);
    box.replaceChildren(el('p', { textContent: 'Search isn’t responding. Tap the map to pick a spot instead.' }));
  }
});

function pick(next: Place) {
  $<HTMLInputElement>('query').value = '';
  choose(next);
}

document.addEventListener('click', (e) => { if (!$('search').contains(e.target as Node)) $('results').hidden = true; });
$('search').addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  $('results').hidden = true;
  $('query').focus();
});

$('locate').addEventListener('click', () => {
  const button = $<HTMLButtonElement>('locate');
  if (!navigator.geolocation) return toast('This browser can’t share your location. Search or tap the map instead.');
  button.disabled = true;
  button.textContent = 'Finding you…';
  const done = () => { button.disabled = false; button.textContent = 'Use my location'; };
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => { done(); void chooseCoordinates(coords.latitude, coords.longitude, true); },
    (error) => { done(); toast(error.code === error.PERMISSION_DENIED ? 'Location is blocked for this site. Allow it in your browser, or search instead.' : 'Couldn’t find your location. Search or tap the map instead.'); },
    { timeout: 10_000, maximumAge: MINUTE },
  );
});

for (const button of document.querySelectorAll<HTMLButtonElement>('.report button'))
  button.addEventListener('click', () => {
    if (!navigator.geolocation) return toast('This browser can’t share your location, so it can’t send a report.');
    const buttons = document.querySelectorAll<HTMLButtonElement>('.report button');
    const lock = (on: boolean) => buttons.forEach((b) => (b.disabled = on));
    lock(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const result = await sendReport(coords.latitude, coords.longitude, button.dataset.raining === 'true');
          toast(result === 'saved' ? 'Thanks. Your report is on for people near you.' : 'You’ve just sent a report. You can send another in 10 minutes.');
          if (result === 'saved') { await loadEvidence(true); renderAnswer(); }
        } catch (error) {
          console.warn('Report failed', error);
          toast('Your report didn’t send. Try again in a moment.');
        } finally { lock(false); }
      },
      () => { lock(false); toast('A report needs your location. Allow it in your browser and try again.'); },
      { timeout: 10_000, maximumAge: MINUTE },
    );
  });

let wazeInView = false;

/** Waze's own embed. Only a new place reloads it, so the regular refresh never interrupts someone using it. */
function showWaze() {
  if (!wazeInView) return;
  const frame = el('iframe', { title: `Waze traffic map around ${place.name}`, allowFullscreen: true });
  frame.allow = 'geolocation; fullscreen'; // for Waze's own "your location" button
  frame.src = `https://embed.waze.com/iframe?zoom=14&lat=${place.lat}&lon=${place.lon}&pin=1`;
  // A new frame each time: changing the address of an old one would add steps to the Back button.
  $('waze').replaceChildren(frame);
}

// Waze downloads about 3.5 MB, so it waits until someone scrolls near it. The browser's own lazy loading starts far too early.
new IntersectionObserver((entries, observer) => {
  if (!entries.some((e) => e.isIntersecting)) return;
  observer.disconnect();
  wazeInView = true;
  showWaze();
}, { rootMargin: '100px' }).observe($('waze'));

$('share').addEventListener('click', async () => {
  const url = new URL(placeToUrl(place), location.href).href;
  try {
    if (navigator.share) await navigator.share({ title: `Rain at ${place.name}`, url });
    else { await navigator.clipboard.writeText(url); toast('Link copied.'); }
  } catch (error) {
    if ((error as Error).name !== 'AbortError') toast('Couldn’t share. Copy the address from your browser instead.');
  }
});

/* ---------- Start ---------- */

const map = new RainMap($('map'), place.lat, place.lon, (lat, lon) => void chooseCoordinates(lat, lon, false));
$('place').textContent = place.name;
if (placeFromUrl(location.search)) nameTab();
renderRecent();
void check(true);
void loadWarnings();

const refreshIfDue = () => {
  if (document.hidden || Date.now() - lastCheck < REFRESH) return;
  void check(true);
  void loadWarnings();
};
setInterval(refreshIfDue, MINUTE / 2);
document.addEventListener('visibilitychange', refreshIfDue);
