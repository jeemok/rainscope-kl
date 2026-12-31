import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { GAUGE_WET_MM, type Gauge } from './lib/evidence';
import { BOUNDS } from './lib/places';
import { RADAR_ZOOM, type RadarIndex } from './lib/radar';
import { fmtTime } from './lib/time';

const bounds = L.latLngBounds([BOUNDS.south, BOUNDS.west], [BOUNDS.north, BOUNDS.east]);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export class RainMap {
  private map: L.Map;
  private pin: L.Marker;
  private layers = new Map<string, L.TileLayer>();
  private index: RadarIndex | null = null;
  private shown = -1;
  private gauges = L.layerGroup();
  private canvas = L.canvas({ padding: 0.3 });

  constructor(el: HTMLElement, lat: number, lon: number, onPick: (lat: number, lon: number) => void) {
    this.map = L.map(el, { minZoom: 5, maxZoom: 16, maxBounds: bounds.pad(0.1), scrollWheelZoom: true }).setView([lat, lon], 9);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      className: 'base', maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(this.map);
    this.pin = L.marker([lat, lon], {
      icon: L.divIcon({ className: 'pin', iconSize: [22, 22], iconAnchor: [11, 11] }), interactive: false, keyboard: false,
    }).addTo(this.map);
    this.gauges.addTo(this.map);
    this.map.on('click', (e) => onPick(e.latlng.lat, e.latlng.lng));
    new ResizeObserver(() => this.map.invalidateSize()).observe(el);
  }

  moveTo(lat: number, lon: number, fly: boolean) {
    this.pin.setLatLng([lat, lon]);
    if (fly) this.map.setView([lat, lon], 10, { animate: !reducedMotion.matches });
  }

  setRadar(index: RadarIndex | null) {
    this.index = index;
    const keep = new Set(index?.frames.map((f) => f.path));
    for (const [path, layer] of this.layers) if (!keep.has(path)) { layer.remove(); this.layers.delete(path); }
    this.shown = -1;
    if (index) this.showFrame(index.frames.length - 1);
  }

  setGauges(gauges: Gauge[]) {
    this.gauges.clearLayers();
    for (const g of [...gauges].sort((a, b) => a.mm - b.mm)) {
      const wet = g.mm >= GAUGE_WET_MM;
      const label = document.createElement('span');
      label.textContent = `${g.name}: ${g.mm ? `${g.mm} mm` : 'no rain'} in the hour to ${fmtTime(g.time)}`;
      L.circleMarker([g.lat, g.lon], {
        renderer: this.canvas, radius: wet ? 7 : 4, weight: wet ? 2 : 1.5, color: wet ? '#fff' : '#0e2a47', fillColor: wet ? '#0b5bd3' : '#fff', fillOpacity: 1, bubblingMouseEvents: false,
      }).bindPopup(label).addTo(this.gauges);
    }
  }

  /** Frames load the first time they are shown, then stay on the map at zero opacity. */
  showFrame(i: number) {
    const frame = this.index?.frames[i];
    if (!frame || !this.index || i === this.shown) return;
    let layer = this.layers.get(frame.path);
    if (!layer) {
      // Unsmoothed (0_0) on purpose: RainViewer's smoothing erases small showers, which are
      // most of what matters here, and the headline is read from these same tiles.
      layer = L.tileLayer(`${this.index.host}${frame.path}/256/{z}/{x}/{y}/2/0_0.png`, {
        // RainViewer has no tiles past zoom 7, so Leaflet enlarges the zoom 7 ones.
        maxNativeZoom: RADAR_ZOOM, maxZoom: 19, opacity: 0, crossOrigin: 'anonymous', className: 'radar',
        attribution: 'Weather data by <a href="https://www.rainviewer.com/">RainViewer</a>',
      }).addTo(this.map);
      this.layers.set(frame.path, layer);
    }
    for (const other of this.layers.values()) other.setOpacity(other === layer ? 0.7 : 0);
    this.shown = i;
  }
}
