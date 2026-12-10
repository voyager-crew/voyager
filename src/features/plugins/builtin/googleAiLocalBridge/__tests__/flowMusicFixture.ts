import { mountFlowMusicSettingsMenu } from './flowMusicSettingsFixture';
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
      <button type="button" aria-label="Chat settings">Settings</button>
      <button type="button" aria-label="Send message">Send</button>
    </form>
  `;

  const settingsBtn = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Chat settings"]',
  )!;
  mountFlowMusicSettingsMenu(settingsBtn);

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
