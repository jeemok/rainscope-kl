import type { CountName } from '../../helper/counts';
import { mayCount } from './analytics';
import { HELPER } from './evidence';

/**
 * Adds one to a daily total. Sends only the name: no ID, place or typed text.
 * Skips automated browsers and people who ask not to be tracked. Never waited
 * for, and a failure is ignored, because the page must work without it.
 */
export function count(name: CountName): void {
  if (!HELPER || !mayCount()) return;
  // A plain string body avoids a second, permission-checking request.
  fetch(`${HELPER}/count`, { method: 'POST', body: name, keepalive: true }).catch(() => {});
}
