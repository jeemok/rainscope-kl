import '@fontsource-variable/overpass';
import './style.css';
import { fetchAgreement, type HourAgreement } from './lib/models';
import { DEFAULT_PLACE, describe, inBounds, placeFromUrl, placeToUrl, recentPlaces, rememberPlace, search, type Place } from './lib/places';
import { fetchRadarIndex, LEVELS, readRadar, type RadarIndex, type RadarReading } from './lib/radar';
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

function renderVerdict(radar: RadarReading, hours: HourAgreement[] | null) {
  const verdict = decide(radar, hours, Date.now());
  $('answer').dataset.tone = verdict.tone;
  $('headline').textContent = verdict.headline;
  $('detail').textContent = verdict.detail;
  document.title = `${verdict.headline}: ${place.name} | RainScope`;
  const ground = { dry: '#ffd12e', unsure: '#c3d0db', rain: '#15508f', unknown: '#e4e9ed' }[verdict.tone];
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', ground);
}

function renderPast(radar: RadarReading) {
  const bars = $('bars');
  const axis = $('past-axis');
  axis.replaceChildren();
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
  $('bars').querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === frame)));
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

async function check(refreshRadar: boolean) {
  const mine = ++ticket;
  const { lat, lon } = place;
  lastCheck = Date.now();
  if (refreshRadar) await loadRadarIndex();
  if (mine !== ticket) return;
  const [radar, hours] = await Promise.all([
    radarIndex
      ? readRadar(radarIndex, lat, lon).catch((error): RadarReading => { console.warn('Radar read failed', error); return { status: 'error' }; })
      : Promise.resolve<RadarReading>({ status: 'error' }),
    fetchAgreement(lat, lon).catch((error) => { console.warn('Forecast failed', error); return null; }),
  ]);
  if (mine !== ticket) return;
  renderVerdict(radar, hours);
  renderPast(radar);
  renderNext(hours);
  $('updated').textContent = `Checked at ${fmtTime(Date.now())}, Malaysian time`;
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
  $('answer').dataset.tone = 'loading';
  $('headline').textContent = 'Checking the rain…';
  $('detail').textContent = 'Reading radar and forecasts.';
  map.moveTo(place.lat, place.lon, fly);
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
