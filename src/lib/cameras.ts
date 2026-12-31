import { distanceKm } from './evidence';
import { get } from './http';
import { MINUTE } from './time';

/**
 * Singapore publishes its road cameras as open data, and a few overlook the two
 * crossings to Johor. No Malaysian operator we found offers current pictures
 * with permission to reuse them.
 */
const CROSSINGS = [
  { ids: ['2701', '2702'], name: 'Johor Causeway', lat: 1.4465, lon: 103.77 },
  { ids: ['4703'], name: 'Second Link at Tuas', lat: 1.3487, lon: 103.635 },
];
const NEAR_KM = 15;
const MAX_AGE = 15 * MINUTE;

export interface Camera { name: string; km: number; image: string; time: number }
interface Feed { items?: { cameras?: { camera_id: string; image: string; timestamp: string }[] }[] }

const crossingsNear = (lat: number, lon: number) =>
  CROSSINGS.map((c) => ({ ...c, km: distanceKm(lat, lon, c.lat, c.lon) })).filter((c) => c.km <= NEAR_KM);

export function pickCameras(feed: Feed, lat: number, lon: number, now: number): Camera[] {
  const cameras = feed.items?.[0]?.cameras ?? [];
  return crossingsNear(lat, lon).flatMap(({ ids, name, km }) => ids.flatMap((id) => {
    const camera = cameras.find((c) => c.camera_id === id);
    const time = Date.parse(camera?.timestamp ?? '');
    if (!camera || !(now - time <= MAX_AGE) || !camera.image.startsWith('https://images.data.gov.sg/')) return [];
    return [{ name, km, image: camera.image, time }];
  }));
}

/** Asks Singapore's service only when the place is near a crossing. */
export async function fetchCameras(lat: number, lon: number): Promise<Camera[]> {
  if (!crossingsNear(lat, lon).length) return [];
  return pickCameras(await (await get('https://api.data.gov.sg/v1/transport/traffic-images')).json(), lat, lon, Date.now());
}
