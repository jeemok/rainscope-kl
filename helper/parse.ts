/** Parsers for the pages the helper reads. No network or storage here, so they can be tested on saved pages. */

export interface Gauge { name: string; lat: number; lon: number; mm: number; time: number }
export interface Airport { name: string; lat: number; lon: number; raining: boolean; time: number }
export type Stations = Record<string, [lat: number, lon: number]>;
export interface Row { code: string; name: string; district: string; time: number; mm: number }

const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** "31/12/2026 10:00:00" in Malaysian time. */
function parseTime(value: string): number | null {
  const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)/.exec(value);
  return m ? Date.parse(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00+08:00`) : null;
}

/**
 * Reads a JPS rainfall table. Columns are found from the headings, because
 * "Daily Rainfall" is one heading over several date columns and is easy to
 * mistake for the latest reading. Throws if the layout is not recognised.
 */
export function parseRainTable(html: string): Row[] {
  const headEnd = html.indexOf('</thead>');
  const headStart = html.lastIndexOf('<thead', headEnd);
  if (headEnd < 0) throw new Error('Rain table: no header');
  const columns: string[] = [];
  for (const m of html.slice(Math.max(0, headStart), headEnd).matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/g)) {
    const span = Number(/colspan\s*=\s*['"]?(\d+)/.exec(m[1]!)?.[1] ?? 1);
    if (!/rowspan/.test(m[1]!) && span === 1) continue; // the dates under "Daily Rainfall"
    for (let i = 0; i < span; i++) columns.push(text(m[2]!));
  }
  const column = (pattern: RegExp) => {
    const i = columns.findIndex((c) => pattern.test(c));
    if (i < 0) throw new Error(`Rain table: no column like ${pattern}`);
    return i;
  };
  const code = column(/^Station ID$/i);
  const name = column(/^Station$/i);
  const district = column(/^District$/i);
  const updated = column(/^Last Updated$/i);
  const hour = column(/^Total 1 Hour/i);

  const cells = html.slice(headEnd).split(/<td\b[^>]*>/).slice(1).map((c) => text(c.split('</td>')[0]!));
  const rows: Row[] = [];
  for (let i = 0; i + columns.length <= cells.length; i += columns.length) {
    const time = parseTime(cells[i + updated]!);
    const raw = cells[i + hour]!;
    const mm = raw === '' ? NaN : Number(raw);
    if (time === null || !(mm >= 0 && mm <= 300)) continue; // offline stations and -9999 style fillers
    rows.push({ code: cells[i + code]!, name: cells[i + name]!, district: cells[i + district]!, time, mm });
  }
  return rows;
}

export function locate(state: string, rows: Row[], stations: Stations): Gauge[] {
  return rows.flatMap(({ code, name, time, mm }) => {
    const at = stations[`${state}|${code}`];
    return at ? [{ name, lat: at[0], lon: at[1], mm, time }] : [];
  });
}

interface Metar { icaoId?: string; name?: string; lat?: number; lon?: number; obsTime?: number; wxString?: string | null; rawOb?: string }

/** Rain or drizzle at the airport itself. VCSH means showers in the vicinity, and RE means rain that has ended. */
export const isRaining = (wx: string) => wx.split(/\s+/).some((code) => /^[+-]?(MI|BC|PR|SH|TS|FZ)?(DZ|RA|SN|GR|GS)*(RA|DZ)/.test(code));

export function parseAirports(raw: Metar[]): Airport[] {
  return raw.flatMap((m) => {
    if (!/^W[BM]/.test(m.icaoId ?? '') || m.icaoId === 'WBSB' /* Brunei */ || typeof m.lat !== 'number' || typeof m.lon !== 'number' || !m.obsTime) return [];
    if (/ \/\/ /.test(m.rawOb ?? '')) return []; // the weather sensor is out
    const name = `${(m.name ?? m.icaoId!).split(',')[0]!.replace(/\s+(Arpt|Airport|Intl).*$/i, '')} airport`;
    return [{ name, lat: m.lat, lon: m.lon, raining: isRaining(m.wxString ?? ''), time: m.obsTime * 1000 }];
  });
}
