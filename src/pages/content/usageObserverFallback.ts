/** Firefox 115 lacks reliable manifest MAIN-world support, so retain its DOM fallback. */
export function injectObserverFallback(buildTarget: string): void {
  if (buildTarget !== 'firefox') return;
  for (const src of [
    'usage-observer.js',
    'gemini-session-channel.js',
    'gemini-network-observer.js',
  ]) {
    try {
      const script = document.createElement('script');
      script.src = chrome.runtime.getURL(src);
      script.async = false;
      (document.documentElement || document.head || document.body).appendChild(script);
      script.remove();
    } catch {
      // Usage falls back to DOM scraping; timestamps fall back to first-seen time.
    }
  }
}
