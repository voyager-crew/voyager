/** A NotebookLM notebook page (sources, chat, Studio) for the bridge tests. */
import { bindFileInputFiles } from './siteHarness';

export function mountNotebookWorkspace(notebookId: string, title = 'Paper Review') {
  history.replaceState(null, '', `/notebook/${notebookId}`);
  document.body.innerHTML = `
    <h1 class="notebook-title">${title}</h1>
    <source-panel>
      <button type="button" aria-label="添加来源">添加来源</button>
      <div class="source-list">
        <div class="source-item"><span class="source-title">existing-brief.pdf</span></div>
      </div>
    </source-panel>
    <chat-panel>
      <div class="messages"></div>
      <query-box>
        <textarea aria-label="查询框"></textarea>
        <button type="button" aria-label="提交">提交</button>
      </query-box>
    </chat-panel>
    <studio-panel>
      <button type="button" aria-label="Fast Research" aria-pressed="false">Fast Research</button>
      <button type="button" aria-label="Web" aria-pressed="false">Web</button>
      <basic-create-artifact-button aria-label="Audio Overview">Audio Overview</basic-create-artifact-button>
      <artifact-library></artifact-library>
    </studio-panel>
  `;

  document.querySelector('button[aria-label="添加来源"]')!.addEventListener('click', () => {
    if (document.querySelector('source-picker')) return;
    const picker = document.createElement('source-picker');
    picker.innerHTML = `<input type="file" multiple />`;
    const input = picker.querySelector<HTMLInputElement>('input[type="file"]')!;
    bindFileInputFiles(input);
    input.addEventListener('change', () => {
      const list = document.querySelector('.source-list')!;
      for (const file of Array.from(input.files ?? [])) {
        const item = document.createElement('div');
        item.className = 'source-item';
        item.innerHTML = `<span class="source-title">${file.name}</span><time datetime="2026-12-07T10:00:00Z"></time>`;
        list.appendChild(item);
      }
    });
    document.querySelector('source-panel')!.appendChild(picker);
  });

  for (const label of ['Fast Research', 'Web']) {
    const btn = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(next));
    });
  }

  const messages = document.querySelector('chat-panel .messages')!;
  const textarea = document.querySelector<HTMLTextAreaElement>(
    'query-box textarea[aria-label="查询框"]',
  )!;
  const submit = document.querySelector<HTMLButtonElement>('query-box button[aria-label="提交"]')!;
  submit.addEventListener('click', () => {
    const query = textarea.value;
    textarea.value = '';
    const u = document.createElement('div');
    u.className = 'from-user-container';
    u.id = 'nb-u1';
    u.textContent = query;
    const a = document.createElement('div');
    a.className = 'to-user-container';
    a.id = 'nb-a1';
    a.innerHTML = `<div role="progressbar">Thinking...</div>`;
    messages.append(u, a);
  });
}
