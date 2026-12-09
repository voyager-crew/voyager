/**
 * An AI Studio chat page (`/prompts/new_chat?model=…`) for the bridge tests,
 * built from the 2026-12-09 survey: account switcher, empty paywall hosts,
 * the `ms-prompt-box` composer, the run settings for a text, image or video
 * model, and the model picker. `run` / `finish` / `save` play a run's life:
 * Run → "Stop" spinner → thought turn + answer turn → saved as `/prompts/<id>`.
 */
import {
  matSelect,
  radioToggle,
  settingsItem,
  slideToggle,
  wireMatSelects,
  wireRadios,
  wireSwitches,
  wireSystemInstructions,
} from './aiStudioControls';
import { bindFileInputFiles } from './siteHarness';

export type AiStudioKind = 'text' | 'image' | 'video';

const MODELS: Readonly<Record<AiStudioKind, readonly [string, string]>> = {
  text: ['Gemini 4 Neon', 'gemini-4-neon'],
  image: ['Nano Banana 3', 'gemini-nano-banana-3'],
  video: ['Gemini Omni 1.2 Flash', 'gemini-omni-1.2-flash'],
};

const SELECT_OPTIONS = {
  'Thinking Level': ['Low', 'Medium', 'High', 'Extra High'],
  'Aspect ratio': ['Auto', '1:1', '9:16', '16:9', '3:4'],
  Resolution: ['Auto', '1K', '2K', '4K'],
  'Video Resolution': ['360p', '720p', '1080p'],
} as const;

function settingsFor(kind: AiStudioKind): string {
  const [title, id] = MODELS[kind];
  const card = `<ms-model-selector><button class="model-selector-card"><span class="title">${title}</span><span data-test-id="model-name" class="subtitle">${id}</span><span data-test-id="model-description" class="subtitle">About it.</span></button></ms-model-selector>`;
  const si = `<ms-system-instructions-panel><button data-test-system-instructions-card aria-label="System instructions"${kind === 'video' ? ' aria-disabled="true"' : ''}><span class="title">System instructions</span></button></ms-system-instructions-panel>`;
  if (kind === 'video') {
    return `${card}${si}${settingsItem('Aspect ratio', matSelect('Aspect ratio', 'Auto'))}${settingsItem(
      'Video duration',
      `<ms-slider title="Video duration in seconds"><input type="range" aria-label="Video duration in seconds" min="3" max="15" value="10"><input role="spinbutton" type="number" aria-label="Video duration in seconds" min="3" max="15" value="10"></ms-slider>`,
    )}${settingsItem('Resolution', matSelect('Video Resolution', '360p'))}`;
  }
  const thinking = `<ms-thinking-level-setting>${settingsItem('Thinking level', matSelect('Thinking Level', kind === 'image' ? 'Medium' : 'High'))}</ms-thinking-level-setting>`;
  const tools =
    kind === 'image'
      ? slideToggle('Grounding with Google Search', true) + slideToggle('Image search', false)
      : slideToggle('Structured outputs', false) +
        slideToggle('Code execution', false) +
        slideToggle('Function calling', false) +
        slideToggle('Grounding with Google Search', true) +
        slideToggle('Browse the url context', false);
  const image =
    kind === 'image'
      ? settingsItem(
          'Output format',
          radioToggle(
            '',
            [
              ['2', 'Images &amp; text'],
              ['3', 'Images only'],
            ],
            '2',
          ),
        ) +
        settingsItem('Aspect ratio', matSelect('Aspect ratio', '1:1')) +
        settingsItem('Resolution', matSelect('Resolution', '2K')) +
        settingsItem(
          'Background',
          radioToggle(
            'arialabel="Background" data-test-id="imageBackgroundToggle"',
            [
              ['auto', 'Auto'],
              ['opaque', 'Opaque'],
              ['transparent', 'Transparent'],
            ],
            'auto',
          ),
          'data-test-id="imageBackgroundContainer"',
        )
      : '';
  return `${card}${si}${image}${thinking}<div class="field-group"><p class="group-title">Tools</p>${tools}</div>`;
}

const PICKER_ROWS = [
  ['Gemini 4 Neon', 'gemini-4-neon', ''],
  ['Gemini 4 Hydrogen', 'gemini-4-hydrogen', ''],
  ['Genie 4', 'genie-4', '<ms-badge class="badge">Paid</ms-badge>'],
] as const;

function wirePicker(): void {
  const card = document.querySelector<HTMLElement>('ms-model-selector button')!;
  card.addEventListener('click', () => {
    const dialog = document.createElement('mat-dialog-container');
    dialog.innerHTML = `<button aria-label="Close panel" data-test-close-button></button><ms-model-carousel role="region" aria-label="Model carousel"><ms-input-field><input ms-input type="text" aria-label="Search" placeholder="Search for a model or agent"></ms-input-field><div class="model-list-container">${PICKER_ROWS.map(
      ([title, id, badge]) =>
        `<ms-model-carousel-row><button class="content-button"><span class="model-title-text">${title}</span>${badge}<span class="model-subtitle">${id}</span></button></ms-model-carousel-row>`,
    ).join('')}</div></ms-model-carousel>`;
    const search = dialog.querySelector('input')!;
    search.addEventListener('input', () => {
      for (const row of dialog.querySelectorAll<HTMLElement>('ms-model-carousel-row')) {
        row.hidden = !row.textContent!.includes(search.value);
      }
    });
    for (const row of dialog.querySelectorAll<HTMLElement>('ms-model-carousel-row')) {
      row.querySelector('button')!.addEventListener('click', () => {
        card.querySelector('.title')!.textContent =
          row.querySelector('.model-title-text')!.textContent;
        card.querySelector('[data-test-id="model-name"]')!.textContent =
          row.querySelector('.model-subtitle')!.textContent;
        dialog.remove();
      });
    }
    dialog
      .querySelector('[data-test-close-button]')!
      .addEventListener('click', () => dialog.remove());
    document.body.appendChild(dialog);
  });
}

const RUN_IDLE =
  '<span class="run-button-label"> Run </span><span aria-hidden="true" class="material-symbols-outlined"> keyboard_return </span>';
const RUN_BUSY =
  '<span aria-hidden="true" class="spin material-symbols-outlined"> progress_activity </span><span>Stop</span>';

export interface AiStudioChatPage {
  readonly systemInstruction: { text: string };
  /** The model answers: a thought turn, then text, an image or a video. */
  finish(kind: AiStudioKind, text?: string): void;
  /** The chat is saved as `/prompts/<id>` (pushState, no reload). */
  save(id: string): void;
}

export function mountAiStudioChat(
  options: { kind?: AiStudioKind; signedIn?: boolean; gate?: string } = {},
): AiStudioChatPage {
  const kind = options.kind ?? 'text';
  history.replaceState(null, '', `/prompts/new_chat?model=${MODELS[kind][1]}`);
  if (options.signedIn === false) {
    document.body.innerHTML =
      '<ms-app><a href="https://accounts.google.com/ServiceLogin">Sign in</a></ms-app>';
    return { systemInstruction: { text: '' }, finish: () => {}, save: () => {} };
  }
  document.body.innerHTML = `
    <div class="gv-pm-panel"><textarea placeholder="Prompt 文本"></textarea></div>
    <ms-app>
      <ms-account-switcher><button aria-label="Google Account: someone@example.com"></button></ms-account-switcher>
      <ms-payment-gate-view>${options.gate ?? ''}</ms-payment-gate-view><ms-paid-api-key-callout></ms-paid-api-key-callout>
      <ms-chunk-editor><div class="chat-container"></div></ms-chunk-editor>
      <ms-prompt-box><div class="prompt-box-container"><textarea rows="1" formcontrolname="promptText" aria-label="Enter a prompt"></textarea><div class="buttons-row">
        <ms-add-media-button><button data-test-id="add-media-button" aria-label="Insert images, videos, audio, or files"></button><input type="file" data-test-upload-file-input class="file-input" accept="text/*,application/*,image/*,video/*,audio/*" multiple></ms-add-media-button>
        <ms-run-button class="composer-send-button"><button ms-button class="ctrl-enter-submits ms-button-primary" aria-disabled="true">${RUN_IDLE}</button></ms-run-button>
      </div></div></ms-prompt-box>
      <ms-run-settings class="expanded"><ms-prompt-run-settings>${settingsFor(kind)}</ms-prompt-run-settings></ms-run-settings>
    </ms-app>`;
  const systemInstruction = { text: '' };
  wireMatSelects(SELECT_OPTIONS);
  wireSwitches();
  wireRadios();
  wireSystemInstructions(systemInstruction);
  wirePicker();

  const area = document.querySelector<HTMLTextAreaElement>('ms-prompt-box textarea')!;
  const run = document.querySelector<HTMLButtonElement>('ms-run-button button')!;
  const chat = document.querySelector('.chat-container')!;
  const input = document.querySelector<HTMLInputElement>('input[data-test-upload-file-input]')!;
  bindFileInputFiles(input);
  input.addEventListener('change', () => {
    for (const file of Array.from(input.files ?? [])) {
      const chip = document.createElement('ms-prompt-media');
      chip.setAttribute('title', file.name);
      document.querySelector('.prompt-box-container')!.appendChild(chip);
    }
  });
  area.addEventListener('input', () =>
    run.setAttribute('aria-disabled', String(area.value === '')),
  );
  let turns = 0;
  const turn = (role: 'User' | 'Model', body: string, extra = '') => {
    turns += 1;
    const el = document.createElement('ms-chat-turn');
    el.id = `turn-${role}-${turns}`;
    el.className = `text-chunk-host ${role === 'User' ? 'user-turn' : 'agent-turn'} ${extra}`;
    el.innerHTML = `<div data-turn-role="${role}"><div role="heading" aria-level="3"> ${role} </div><ms-prompt-chunk>${body}</ms-prompt-chunk></div>`;
    chat.appendChild(el);
  };
  run.addEventListener('click', () => {
    if (run.getAttribute('aria-disabled') === 'true') return;
    turn(
      'User',
      `<ms-text-chunk><div class="markdown-wrapper"><p>${area.value}</p></div></ms-text-chunk>`,
    );
    area.value = '';
    run.innerHTML = RUN_BUSY;
  });
  return {
    systemInstruction,
    finish(answer, text = 'The sky is blue because of **Rayleigh** scattering.') {
      turn(
        'Model',
        '<ms-agent-activity-steps><button class="steps-header" aria-expanded="false"><span>Thought</span></button><div class="steps-list"><div class="step-item"><button class="tool-summary-row"><span class="tool-primary">Recalling light scattering</span></button><ms-conversation-markdown class="thought-detail-text"><p>Short wavelengths scatter more.</p></ms-conversation-markdown></div></div></ms-agent-activity-steps>',
        'thought-activity-host',
      );
      const body =
        answer === 'text'
          ? `<ms-text-chunk><div class="markdown-wrapper"><ms-cmark-node><p>${text}</p><ul><li>short waves</li></ul></ms-cmark-node></div></ms-text-chunk>`
          : answer === 'image'
            ? '<ms-image-chunk><div class="image-container"><button aria-label="Download"></button><img class="loaded-image" alt="Generated Image December 09, 2026 - 11:22PM.jpg" src="blob:https://aistudio.google.com/7a5bf85d"></div></ms-image-chunk>'
            : '<ms-video-generation-gallery><ms-video-generation-gallery-video><video class="video" src="blob:https://aistudio.google.com/d98e4bb7"></video></ms-video-generation-gallery-video></ms-video-generation-gallery>';
      turn('Model', body);
      run.innerHTML = RUN_IDLE;
      run.setAttribute('aria-disabled', 'true');
    },
    save(id) {
      history.pushState(null, '', `/prompts/${id}`);
      document.title = 'Blue sky | Google AI Studio';
    },
  };
}
