/**
 * AI Studio's music page (`/new_music?model=lyria-3.5`) from the 2026-12-09
 * survey: an empty state whose title button mounts the composer, Generate →
 * "Stop composing", then a footer player whose audio is a data: URL.
 */
const GENERATE = '<span class="run-button-label"> Generate </span>';
const COMPOSING =
  '<span aria-hidden="true" class="spin material-symbols-outlined"> progress_activity </span><span>Stop composing</span>';

export interface AiStudioMusicPage {
  finish(dataUrl: string, title: string): void;
}

export function mountAiStudioMusic(): AiStudioMusicPage {
  history.replaceState(null, '', '/new_music?model=lyria-3.5');
  document.body.innerHTML = `
    <ms-app>
      <ms-account-switcher><button aria-label="Google Account: someone@example.com"></button></ms-account-switcher>
      <ms-payment-gate-view></ms-payment-gate-view>
      <ms-music-prompt><div class="music-prompt-container">
        <div data-testid="zero-state-container"><ms-model-empty-state><section class="empty-state" data-kind="music"><h3><button data-testid="text-input" class="empty-state__title-button"> Describe the music you want to generate with Lyria 3.5 </button></h3></section></ms-model-empty-state></div>
      </div>
      <ms-run-settings class="expanded"><ms-music-run-settings><ms-model-selector><button class="model-selector-card"><span class="title">Lyria 3.5</span><span data-test-id="model-name" class="subtitle">lyria-3.5</span></button></ms-model-selector></ms-music-run-settings></ms-run-settings>
      </ms-music-prompt>
    </ms-app>`;
  const container = document.querySelector('.music-prompt-container')!;
  document.querySelector('[data-testid="text-input"]')!.addEventListener('click', () => {
    container.innerHTML = `<ms-music-component data-testid="main-prompt-container"><ms-music-text-input><div class="prompt-input-container"><textarea rows="1" placeholder="Describe your music..." aria-label="Prompt input" class="textarea"></textarea><ms-add-media-button><button data-test-id="add-media-button" aria-label="Add an image to the prompt"></button><input type="file" data-test-upload-file-input accept="image/*" multiple></ms-add-media-button></div></ms-music-text-input><section class="footer"><ms-audio-footer><div class="footer-controls"><ms-run-button><button ms-button class="ctrl-enter-submits ms-button-primary" aria-disabled="true">${GENERATE}</button></ms-run-button></div></ms-audio-footer></section></ms-music-component>`;
    const area = container.querySelector('textarea')!;
    const run = container.querySelector<HTMLButtonElement>('ms-run-button button')!;
    area.addEventListener('input', () =>
      run.setAttribute('aria-disabled', String(area.value === '')),
    );
    run.addEventListener('click', () => {
      if (run.getAttribute('aria-disabled') !== 'true') run.innerHTML = COMPOSING;
    });
  });
  return {
    finish(dataUrl, title) {
      const footer = document.querySelector('ms-audio-footer .footer-controls')!;
      footer.querySelector('ms-music-player')?.remove();
      const player = document.createElement('ms-music-player');
      player.innerHTML = `<input type="text" aria-label="Song title" placeholder="Untitled music" class="song-title"><div aria-label="Music player" class="player-container"><audio hidden src="${dataUrl}"></audio><button class="play-pause-button" aria-label="Pause"></button><button aria-label="Download" class="download-button"></button></div>`;
      player.querySelector('input')!.value = title;
      footer.prepend(player);
      document.querySelector('ms-run-button button')!.innerHTML = GENERATE;
    },
  };
}
