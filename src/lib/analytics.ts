/** False for automated browsers and for people who ask not to be tracked. */
export function mayCount(): boolean {
  const { webdriver, doNotTrack, globalPrivacyControl } = navigator as Navigator & { globalPrivacyControl?: boolean };
  return !webdriver && doNotTrack !== '1' && !globalPrivacyControl;
}

/**
 * Loads Cloudflare Web Analytics on the live site only. Cloudflare's script has
 * no do-not-track check of its own, so don't paste its snippet into the HTML.
 * `spa: false` stops each search counting as another visit. The token is public.
 */
export function loadAnalytics(): void {
  if (location.hostname !== 'jeemok.github.io' || !mayCount()) return;
  const script = document.createElement('script');
  script.type = 'module';
  script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  script.dataset.cfBeacon = JSON.stringify({ token: '2d1d4eeef9cf4a27ae331b83facefd0d', spa: false });
  document.body.append(script);
}
