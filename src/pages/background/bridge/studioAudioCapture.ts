/**
 * Resolves the official download URL of a NotebookLM Studio Audio Overview card
 * in a background tab by clicking its card menu Download item while temporarily
 * capturing `window.open` in the page's MAIN world.
 */
export async function captureStudioAudioDownloadUrl(
  tabId: number,
  cardIndex: number,
): Promise<string | null> {
  const exec = globalThis.chrome?.scripting?.executeScript;
  if (!exec) return null;
  try {
    const [res] = await exec({
      target: { tabId },
      world: 'MAIN',
      args: [cardIndex],
      func: async (idx: number): Promise<string | null> => {
        const studio = document.querySelector('artifact-library, studio-panel') ?? document;
        const playRe = /播放|play_arrow|\bplay\b/i;
        const stopRe = /停止|stop/i;
        const cards: HTMLElement[] = [];
        const seen = new Set<HTMLElement>();
        for (const btn of Array.from(studio.querySelectorAll<HTMLElement>('button'))) {
          const label = `${btn.getAttribute('aria-label') ?? ''} ${btn.textContent ?? ''}`;
          if (!playRe.test(label) || stopRe.test(label)) continue;
          const card =
            btn.closest<HTMLElement>('.artifact-card, [data-artifact-id], artifact-library > *') ??
            btn.parentElement ??
            btn;
          if (seen.has(card)) continue;
          seen.add(card);
          cards.push(card);
        }
        const card = cards[idx];
        if (!card) return null;
        const moreBtn = Array.from(card.querySelectorAll<HTMLElement>('button')).find((b) => {
          const t = `${b.getAttribute('aria-label') ?? ''} ${b.textContent ?? ''}`;
          return /更多|more_vert|\bmore\b/i.test(t);
        });
        if (!moreBtn) return null;
        let captured: string | null = null;
        const origOpen = window.open;
        window.open = ((url?: string | URL) => {
          if (url && !captured) captured = String(url);
          return null;
        }) as typeof window.open;
        try {
          moreBtn.click();
          for (let i = 0; i < 12; i += 1) {
            await new Promise((r) => setTimeout(r, 100));
            const dlBtn = Array.from(
              document.querySelectorAll<HTMLElement>('[role="menuitem"], .mat-mdc-menu-item'),
            ).find((el) => /下载|\bdownload\b/i.test(el.textContent ?? ''));
            if (dlBtn) {
              dlBtn.click();
              break;
            }
          }
          for (let i = 0; i < 15 && !captured; i += 1) {
            await new Promise((r) => setTimeout(r, 100));
          }
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return captured;
        } finally {
          window.open = origOpen;
        }
      },
    });
    return typeof res?.result === 'string' && res.result ? res.result : null;
  } catch {
    return null;
  }
}
