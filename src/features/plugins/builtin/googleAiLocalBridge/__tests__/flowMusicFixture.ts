import { bindFileInputFiles } from './siteHarness';

export function mountFlowMusicPage(options: { loggedIn?: boolean } = {}) {
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');

  if (options.loggedIn === false) {
    document.body.innerHTML = `
      <header><button type="button">登录</button></header>
      <main><textarea aria-label="Chat message"></textarea></main>
    `;
    return;
  }

  document.body.innerHTML = `
    <header><span class="user-pill">Ultra</span></header>
    <main class="chat-stream"></main>
    <form class="chat-composer">
      <div class="attachments"></div>
      <input type="file" aria-label="Upload audio file" accept="audio/*" />
      <input type="file" aria-label="Upload image file" accept="image/*" />
      <textarea aria-label="Chat message" placeholder="Describe a song..."></textarea>
      <button type="button" aria-label="Chat settings">Lyria 2</button>
      <button type="button" aria-label="Send message">Send</button>
    </form>
  `;

  const settingsBtn = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Chat settings"]',
  )!;
  let selectedModel = 'Lyria 2';
  let selectedDuration = '30s';
  let instrumental = false;
  settingsBtn.addEventListener('click', () => {
    const existing = document.querySelector('.chat-settings-popover');
    if (existing) {
      existing.remove();
      settingsBtn.setAttribute('aria-expanded', 'false');
      return;
    }
    settingsBtn.setAttribute('aria-expanded', 'true');
    const pop = document.createElement('div');
    pop.className = 'chat-settings-popover';
    pop.setAttribute('role', 'menu');
    pop.innerHTML = `
      <button type="button" role="menuitemradio" data-model-id="lyria-2" aria-checked="${selectedModel === 'Lyria 2'}">Lyria 2</button>
      <button type="button" role="menuitemradio" data-model-id="lyria-pro" aria-checked="${selectedModel === 'Lyria Pro'}">Lyria Pro</button>
      <button type="button" role="menuitemradio" aria-checked="${selectedDuration === '30s'}">30s</button>
      <button type="button" role="menuitemradio" aria-checked="${selectedDuration === '60s'}">60s</button>
      <button type="button" role="menuitemcheckbox" data-tool-id="instrumental" aria-checked="${instrumental}">Instrumental</button>
    `;
    pop.querySelector('[data-model-id="lyria-pro"]')!.addEventListener('click', (e) => {
      selectedModel = 'Lyria Pro';
      (e.currentTarget as HTMLElement).setAttribute('aria-checked', 'true');
      settingsBtn.textContent = 'Lyria Pro';
    });
    for (const durBtn of pop.querySelectorAll('button')) {
      if (durBtn.textContent === '60s') {
        durBtn.addEventListener('click', () => {
          selectedDuration = '60s';
          durBtn.setAttribute('aria-checked', 'true');
        });
      }
    }
    pop.querySelector('[data-tool-id="instrumental"]')!.addEventListener('click', (e) => {
      instrumental = !instrumental;
      (e.currentTarget as HTMLElement).setAttribute('aria-checked', String(instrumental));
    });
    document.body.appendChild(pop);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelector('.chat-settings-popover')?.remove();
      settingsBtn.setAttribute('aria-expanded', 'false');
    }
  });

  const attachBox = document.querySelector('.attachments')!;
  for (const input of document.querySelectorAll<HTMLInputElement>('input[type="file"]')) {
    bindFileInputFiles(input);
    input.addEventListener('change', () => {
      for (const file of Array.from(input.files ?? [])) {
        const chip = document.createElement('div');
        chip.className = 'attachment-chip';
        chip.textContent = file.name;
        attachBox.appendChild(chip);
      }
    });
  }

  const stream = document.querySelector('.chat-stream')!;
  const textarea = document.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Chat message"]',
  )!;
  const sendBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!;
  sendBtn.addEventListener('click', () => {
    const prompt = textarea.value;
    textarea.value = '';
    const userTurn = document.createElement('div');
    userTurn.setAttribute('data-role', 'user');
    userTurn.id = 'fm-u1';
    userTurn.textContent = prompt;
    const assistantTurn = document.createElement('div');
    assistantTurn.setAttribute('data-role', 'assistant');
    assistantTurn.id = 'fm-a1';
    assistantTurn.innerHTML = `<div role="progressbar">Composing...</div>`;
    stream.append(userTurn, assistantTurn);
  });
}
