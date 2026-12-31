/** Everything the counter may count. The site and the helper share this list, so nothing else can be stored. */
const PAGES = ['open-en', 'open-ms'] as const;
const ACTIONS = ['search', 'search-none', 'locate', 'report', 'share', 'play'] as const;
export const COUNTED_STATES = [
  'Johor', 'Kedah', 'Kelantan', 'Melaka', 'Negeri Sembilan', 'Pahang', 'Penang', 'Perak', 'Perlis', 'Selangor',
  'Terengganu', 'Sabah', 'Sarawak', 'Kuala Lumpur', 'Labuan', 'Putrajaya', 'unknown',
] as const;
export type CountName = (typeof PAGES)[number] | (typeof ACTIONS)[number] | `state:${(typeof COUNTED_STATES)[number]}`;

/**
 * The most each name can reach in a day. The free plan allows 100,000 database
 * writes a day, shared with the gauges, so a flood of fake counts must run out
 * long before that. Together these allow 55,000.
 */
export const CAPS = new Map<string, number>([
  ...PAGES.map((name) => [name, 10_000] as const),
  ...ACTIONS.map((name) => [name, 3_000] as const),
  ...COUNTED_STATES.map((name) => [`state:${name}`, 1_000] as const),
]);
