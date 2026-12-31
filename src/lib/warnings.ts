import { get } from './http';
import { canonicalState } from './places';
import { MINUTE, parseMyt } from './time';

/** English decides what a warning is about. `ms` is MET's own Malay wording, only ever shown. */
export interface Warning { title: string; text: string; ms?: { title: string; text: string }; issued: number | null; until: number; kind: 'land' | 'sea' }

interface RawWarning {
  warning_issue?: { issued?: string; title_en?: string; title_bm?: string };
  valid_from?: string | null; valid_to?: string | null; text_en?: string | null; text_bm?: string | null;
}

/** Keeps warnings in force now. The feed also carries expired entries and "No Advisory" notices. */
export function parseWarnings(raw: RawWarning[], now: number): Warning[] {
  const found = new Map<string, Warning>();
  for (const w of raw) {
    const title = w.warning_issue?.title_en?.trim() ?? '';
    const from = parseMyt(w.valid_from);
    const until = parseMyt(w.valid_to);
    const text = w.text_en?.trim() ?? '';
    if (!title || /^no\b/i.test(title) || until === null || until < now || (from !== null && from > now)) continue;
    // The feed repeats a notice once per validity period, so keep the one that ends last.
    const same = found.get(title + text);
    if (same && same.until >= until) continue;
    const kind = !/over the states? of/i.test(text) && (/\bseas?\b/i.test(title) || /over the waters? of/i.test(text)) ? 'sea' : 'land';
    const titleMs = w.warning_issue?.title_bm?.trim();
    const textMs = w.text_bm?.trim();
    found.set(title + text, { title, text, ...(titleMs && textMs ? { ms: { title: titleMs, text: textMs } } : {}), issued: parseMyt(w.warning_issue?.issued), until, kind });
  }
  return [...found.values()];
}

const SPELLINGS: Record<string, string[]> = { Penang: ['Penang', 'Pulau Pinang'], Melaka: ['Melaka', 'Malacca'], 'Negeri Sembilan': ['Negeri Sembilan', 'N. Sembilan'] };

/** Whether a land warning names the state. Sea warnings name states too, but mean their waters. */
export function namesState(warning: Warning, state: string | null): boolean {
  const canonical = canonicalState(state);
  if (!canonical || warning.kind === 'sea') return false;
  return (SPELLINGS[canonical] ?? [canonical]).some((s) => warning.text.toLowerCase().includes(s.toLowerCase()));
}

const CACHE = 'rainscope:warnings';

export interface WarningCheck { list: Warning[]; fetchedAt: number; /** The latest check failed, so this is an older answer. */ outdated: boolean }

function cached(maxAge: number): { at: number; raw: RawWarning[] } | null {
  try {
    const { at, raw } = JSON.parse(localStorage.getItem(CACHE) ?? 'null');
    const age = Date.now() - at;
    return Array.isArray(raw) && age >= 0 && age < maxAge ? { at, raw } : null;
  } catch {
    return null;
  }
}

/** data.gov.my allows only a few requests a minute, so reloads reuse a recent answer. */
export async function fetchWarnings(): Promise<WarningCheck> {
  const recent = cached(4 * MINUTE);
  if (recent) return { list: parseWarnings(recent.raw, Date.now()), fetchedAt: recent.at, outdated: false };
  try {
    // The trailing slash matters: without it the API redirects.
    const raw = await (await get('https://api.data.gov.my/weather/warning/?limit=50')).json();
    if (!Array.isArray(raw)) throw new Error('Unexpected warnings format');
    const at = Date.now();
    try { localStorage.setItem(CACHE, JSON.stringify({ at, raw })); } catch { /* storage is optional */ }
    return { list: parseWarnings(raw, at), fetchedAt: at, outdated: false };
  } catch (error) {
    const old = cached(20 * MINUTE);
    if (!old) throw error;
    return { list: parseWarnings(old.raw, Date.now()), fetchedAt: old.at, outdated: true };
  }
}
