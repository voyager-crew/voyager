export interface GeminiFixtureTurn {
  readonly id?: string;
  readonly userText: string;
  readonly assistantText?: string;
  readonly thoughts?: string;
  readonly loading?: boolean;
  readonly actions?: boolean;
  readonly researchConfirmButton?: boolean;
  readonly imageSrc?: string;
  readonly audioSrc?: string;
  readonly downloadButton?: boolean;
}

export interface GeminiFixtureOptions {
  readonly route?: string;
  readonly loggedIn?: boolean;
  readonly mode?: 'chat' | 'task';
  readonly includeModeButtons?: boolean;
  readonly includeTempChat?: boolean;
  readonly includeFileInput?: boolean;
  readonly activeModel?: string;
  readonly activeThinking?: string;
  readonly turns?: readonly GeminiFixtureTurn[];
  readonly notebooks?: readonly { readonly id: string; readonly name: string }[];
}

export function mountLoggedOutGeminiPage(): void {
  document.body.innerHTML = '';
  history.replaceState({}, '', '/app');
  const signIn = document.createElement('a');
  signIn.href = 'https://accounts.google.com/ServiceLogin';
  signIn.setAttribute('aria-label', '登录');
  signIn.textContent = '登录';
  document.body.appendChild(signIn);
}

export function mountGeminiPage(options: GeminiFixtureOptions = {}) {
  document.body.innerHTML = '';
  history.replaceState({}, '', options.route ?? '/app');

  let execCommandCount = 0;
  let clickCount = 0;
  let currentModel = options.activeModel ?? '4 Carbon';
  let currentThinking = options.activeThinking ?? '高';
  let currentMode: 'chat' | 'task' = options.mode ?? 'chat';
  let tempChatActive = false;
  const activeTools = new Set<string>(['search']);

  const overlay = document.createElement('div');
  overlay.className = 'cdk-overlay-container';

  // Sidebar notebooks
  const sidenav = document.createElement('project-sidenav-list');
  for (const nb of options.notebooks ?? []) {
    const link = document.createElement('a');
    link.href = `/notebook/${nb.id}`;
    link.textContent = nb.name;
    link.addEventListener('click', (e) => {
      e.preventDefault();
      clickCount += 1;
      history.pushState({}, '', `/notebook/${nb.id}`);
      const win = document.createElement('project-chat-window');
      const h1 = document.createElement('h1');
      h1.textContent = nb.name;
      win.appendChild(h1);
      document.body.appendChild(win);
    });
    sidenav.appendChild(link);
  }
  document.body.appendChild(sidenav);

  // Mode segmented buttons
  const modeGroup = document.createElement('gem-segmented-button-row');
  if (options.includeModeButtons !== false) {
    const chatBtn = document.createElement('button');
    chatBtn.className = 'gem-segmented-button-action';
    chatBtn.textContent = '对话';
    chatBtn.setAttribute('aria-pressed', String(currentMode === 'chat'));
    const taskBtn = document.createElement('button');
    taskBtn.className = 'gem-segmented-button-action';
    taskBtn.textContent = '任务';
    taskBtn.setAttribute('aria-pressed', String(currentMode === 'task'));
    chatBtn.addEventListener('click', () => {
      clickCount += 1;
      currentMode = 'chat';
      chatBtn.setAttribute('aria-pressed', 'true');
      taskBtn.setAttribute('aria-pressed', 'false');
    });
    taskBtn.addEventListener('click', () => {
      clickCount += 1;
      currentMode = 'task';
      chatBtn.setAttribute('aria-pressed', 'false');
      taskBtn.setAttribute('aria-pressed', 'true');
    });
    modeGroup.append(chatBtn, taskBtn);
    document.body.appendChild(modeGroup);
  }

  // Temp chat button
  if (options.includeTempChat !== false) {
    const tempWrap = document.createElement('temp-chat-button');
    const tempBtn = document.createElement('button');
    tempBtn.setAttribute('aria-label', '临时对话');
    tempBtn.setAttribute('aria-pressed', 'false');
    tempBtn.addEventListener('click', () => {
      clickCount += 1;
      tempChatActive = true;
      modeGroup.remove();
      tempBtn.setAttribute('aria-pressed', 'true');
    });
    tempWrap.appendChild(tempBtn);
    document.body.appendChild(tempWrap);
  }

  // Thread history container
  const historyEl = document.createElement('infinite-scroller');
  historyEl.className = 'chat-history-scroll-container';
  historyEl.id = 'chat-history';
  document.body.appendChild(historyEl);

  const appendTurn = (turn: GeminiFixtureTurn) => {
    const container = document.createElement('div');
    container.className = 'conversation-container';
    if (turn.id) container.id = turn.id;

    const uq = document.createElement('user-query');
    const uqContent = document.createElement('div');
    uqContent.className = 'user-query-container';
    const p = document.createElement('p');
    p.textContent = turn.userText;
    uqContent.appendChild(p);
    uq.appendChild(uqContent);
    container.appendChild(uq);

    if (
      turn.assistantText !== undefined ||
      turn.thoughts !== undefined ||
      turn.loading ||
      turn.researchConfirmButton ||
      turn.imageSrc ||
      turn.audioSrc
    ) {
      const mr = document.createElement('model-response');
      if (turn.thoughts) {
        const mt = document.createElement('model-thoughts');
        const tc = document.createElement('div');
        tc.className = 'thoughts-content';
        tc.textContent = turn.thoughts;
        mt.appendChild(tc);
        mr.appendChild(mt);
      }
      if (turn.loading) {
        const loader = document.createElement('chat-loading-animation');
        mr.appendChild(loader);
      }
      if (turn.assistantText !== undefined) {
        const sc = document.createElement('structured-content-container');
        sc.className = 'model-response-text';
        const mc = document.createElement('message-content');
        const rp = document.createElement('p');
        rp.textContent = turn.assistantText;
        mc.appendChild(rp);
        sc.appendChild(mc);
        mr.appendChild(sc);
      }
      if (turn.researchConfirmButton) {
        const confirmBtn = document.createElement('button');
        confirmBtn.textContent = '开始研究';
        confirmBtn.addEventListener('click', () => {
          clickCount += 1;
          confirmBtn.remove();
        });
        mr.appendChild(confirmBtn);
      }
      if (turn.imageSrc) {
        const gi = document.createElement('generated-image');
        const img = document.createElement('img');
        img.src = turn.imageSrc;
        img.alt = 'Generated art';
        gi.appendChild(img);
        if (turn.downloadButton) {
          const dl = document.createElement('button');
          dl.setAttribute('aria-label', '下载完整尺寸图片');
          gi.appendChild(dl);
        }
        mr.appendChild(gi);
      }
      if (turn.audioSrc) {
        const audio = document.createElement('audio');
        audio.src = turn.audioSrc;
        audio.setAttribute('aria-label', 'Generated track');
        mr.appendChild(audio);
      }
      if (turn.downloadButton && !turn.imageSrc) {
        const dl = document.createElement('a');
        dl.setAttribute('download', 'report.txt');
        dl.href = 'https://googleusercontent.com/report.txt';
        dl.textContent = '下载报告';
        mr.appendChild(dl);
      }
      if (turn.actions) {
        const ma = document.createElement('message-actions');
        const copyBtn = document.createElement('button');
        copyBtn.setAttribute('aria-label', '复制');
        ma.appendChild(copyBtn);
        mr.appendChild(ma);
      }
      container.appendChild(mr);
    }

    historyEl.appendChild(container);
    return container;
  };

  for (const t of options.turns ?? []) appendTurn(t);

  // Composer area
  const inputArea = document.createElement('input-area-v2');
  const richTextarea = document.createElement('rich-textarea');
  const editor = document.createElement('div');
  editor.className = 'ql-editor ql-blank';
  editor.setAttribute('role', 'textbox');
  editor.setAttribute('contenteditable', 'true');
  Object.defineProperty(editor, 'isContentEditable', { value: true, configurable: true });
  editor.getBoundingClientRect = () =>
    ({ width: 400, height: 48, top: 10, left: 10, right: 410, bottom: 58 }) as DOMRect;
  richTextarea.appendChild(editor);
  inputArea.appendChild(richTextarea);

  // Send / stop button
  const sendWrapper = document.createElement('div');
  sendWrapper.className = 'send-button submit';
  const sendBtn = document.createElement('button');
  sendBtn.setAttribute('aria-label', '发送');
  sendBtn.disabled = true;
  sendWrapper.appendChild(sendBtn);
  inputArea.appendChild(sendWrapper);

  // Upload & Tools trigger
  const toolsTrigger = document.createElement('button');
  toolsTrigger.setAttribute('aria-label', '上传和工具');
  inputArea.appendChild(toolsTrigger);

  // Model picker trigger
  const modeSwitcher = document.createElement('bard-mode-switcher');
  const modelTrigger = document.createElement('button');
  modelTrigger.setAttribute('data-test-id', 'bard-mode-menu-button');
  modelTrigger.setAttribute('aria-expanded', 'false');
  modelTrigger.textContent = currentModel;
  modeSwitcher.appendChild(modelTrigger);
  inputArea.appendChild(modeSwitcher);

  // Hidden file input when enabled
  let fileInput: HTMLInputElement | null = null;
  let storedInputFiles: File[] = [];
  if (options.includeFileInput !== false) {
    fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.multiple = true;
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      get: () => storedInputFiles,
      set: (files: File[]) => {
        storedInputFiles = [...files];
      },
    });
    fileInput.addEventListener('change', () => {
      for (const file of Array.from(fileInput!.files ?? [])) {
        const chip = document.createElement('uploader-file-preview');
        chip.textContent = file.name;
        inputArea.prepend(chip);
      }
      if ((fileInput?.files?.length ?? 0) > 0) sendBtn.disabled = false;
    });
    inputArea.appendChild(fileInput);
  }

  editor.addEventListener('paste', (ev) => {
    const dt = (ev as ClipboardEvent).clipboardData;
    for (const file of Array.from(dt?.files ?? [])) {
      const chip = document.createElement('uploader-file-preview');
      chip.textContent = file.name;
      inputArea.prepend(chip);
    }
    if ((dt?.files?.length ?? 0) > 0) sendBtn.disabled = false;
  });

  document.body.appendChild(inputArea);
  document.body.appendChild(overlay);

  const syncSendEnabled = () => {
    const hasText = (editor.textContent ?? '').trim().length > 0;
    sendBtn.disabled = !hasText;
  };

  document.execCommand = (cmd: string, _ui?: boolean, val?: string): boolean => {
    execCommandCount += 1;
    if (cmd === 'insertText') {
      // Inserting nothing over a selection, as a "replace with ''" does, deletes it.
      const selection = window.getSelection();
      if (!val && selection && !selection.isCollapsed && editor.contains(selection.anchorNode)) {
        editor.textContent = '';
        editor.classList.add('ql-blank');
        syncSendEnabled();
        return true;
      }
      editor.classList.remove('ql-blank');
      editor.textContent = `${editor.textContent ?? ''}${val ?? ''}`;
      syncSendEnabled();
      return true;
    }
    if (cmd === 'insertParagraph') {
      editor.textContent = `${editor.textContent ?? ''}\n`;
      syncSendEnabled();
      return true;
    }
    if (cmd === 'delete') {
      editor.textContent = '';
      editor.classList.add('ql-blank');
      syncSendEnabled();
      return true;
    }
    return false;
  };

  // Model menu builder
  const openModelMenu = () => {
    overlay.innerHTML = '';
    modelTrigger.setAttribute('aria-expanded', 'true');
    const menu = document.createElement('gem-popover-menu');
    menu.setAttribute('role', 'menu');
    for (const [id, label] of [
      ['bard-mode-option-auto', '自动'],
      ['bard-mode-option-4-hydrogen', '4 Hydrogen'],
      ['bard-mode-option-4-neon', '4 Neon'],
      ['bard-mode-option-4-carbon', '4 Carbon'],
      ['bard-mode-option-pro', 'Pro'],
    ]) {
      const item = document.createElement('gem-menu-item');
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('data-test-id', id);
      item.setAttribute('aria-checked', String(label === currentModel));
      item.textContent = label;
      item.addEventListener('click', () => {
        clickCount += 1;
        currentModel = label;
        modelTrigger.textContent = label;
        for (const sibling of menu.querySelectorAll('[data-test-id^="bard-mode-option-"]')) {
          sibling.setAttribute('aria-checked', String(sibling === item));
        }
      });
      menu.appendChild(item);
    }
    const thinkingGroup = document.createElement('div');
    const header = document.createElement('div');
    header.textContent = '思考等级';
    thinkingGroup.appendChild(header);
    for (const level of ['低', '中', '高']) {
      const item = document.createElement('gem-menu-item');
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(level === currentThinking));
      item.textContent = level;
      item.addEventListener('click', () => {
        clickCount += 1;
        currentThinking = level;
        for (const sibling of thinkingGroup.querySelectorAll('gem-menu-item')) {
          sibling.setAttribute('aria-checked', String(sibling === item));
        }
      });
      thinkingGroup.appendChild(item);
    }
    menu.appendChild(thinkingGroup);
    overlay.appendChild(menu);
  };

  modelTrigger.addEventListener('click', () => {
    clickCount += 1;
    if (overlay.querySelector('[role="menu"]')) {
      overlay.innerHTML = '';
      modelTrigger.setAttribute('aria-expanded', 'false');
    } else {
      openModelMenu();
    }
  });

  // Tools menu builder
  const openToolsMenu = () => {
    overlay.innerHTML = '';
    const menu = document.createElement('gem-popover-menu');
    menu.setAttribute('role', 'menu');
    const topTools: readonly [string, string][] = [
      ['search', '在 Google 上搜索'],
      ['image', '制作图片'],
      ['video', '制作视频'],
      ['music', '制作音乐'],
      ['canvas', 'Canvas'],
    ];
    for (const [id, label] of topTools) {
      const item = document.createElement('gem-menu-item');
      item.setAttribute('role', 'menuitemcheckbox');
      item.setAttribute('aria-checked', String(activeTools.has(id)));
      item.textContent = label;
      item.addEventListener('click', () => {
        clickCount += 1;
        if (activeTools.has(id)) activeTools.delete(id);
        else activeTools.add(id);
        item.setAttribute('aria-checked', String(activeTools.has(id)));
      });
      menu.appendChild(item);
    }
    const more = document.createElement('gem-menu-item');
    more.textContent = '更多工具';
    more.addEventListener('click', () => {
      clickCount += 1;
      for (const [id, label] of [
        ['deep-research', 'Deep Research'],
        ['learning', '学习辅导'],
      ]) {
        if (menu.querySelector(`[data-tool="${id}"]`)) continue;
        const sub = document.createElement('gem-menu-item');
        sub.setAttribute('role', 'menuitemcheckbox');
        sub.setAttribute('data-tool', id);
        sub.setAttribute('aria-checked', String(activeTools.has(id)));
        sub.textContent = label;
        sub.addEventListener('click', () => {
          clickCount += 1;
          if (activeTools.has(id)) activeTools.delete(id);
          else activeTools.add(id);
          sub.setAttribute('aria-checked', String(activeTools.has(id)));
        });
        menu.appendChild(sub);
      }
    });
    menu.appendChild(more);
    overlay.appendChild(menu);
  };

  toolsTrigger.addEventListener('click', () => {
    clickCount += 1;
    if (overlay.querySelector('[role="menu"]')) overlay.innerHTML = '';
    else openToolsMenu();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      overlay.innerHTML = '';
      modelTrigger.setAttribute('aria-expanded', 'false');
    }
  });

  let sendHandler: (() => void) | null = () => {
    const promptText = (editor.textContent ?? '').trim();
    editor.textContent = '';
    editor.classList.add('ql-blank');
    syncSendEnabled();
    setTimeout(() => {
      if (location.pathname === '/app') history.pushState({}, '', '/app/conv-gem-123');
      appendTurn({ id: 'turn-new', userText: promptText });
      const chatId = /^\/app\/([^/]+)$/.exec(location.pathname)?.[1];
      const sent = document.getElementById('turn-new');
      if (chatId && sent) stampGeminiTurn(sent, chatId);
    }, 20);
  };

  sendBtn.addEventListener('click', () => {
    clickCount += 1;
    sendHandler?.();
  });

  return {
    editor,
    inputArea,
    sendBtn,
    modelTrigger,
    toolsTrigger,
    overlay,
    historyEl,
    fileInput,
    appendTurn,
    setSendHandler: (fn: (() => void) | null) => {
      sendHandler = fn;
    },
    isTempChatActive: () => tempChatActive,
    setStopMode: (stopping: boolean) => {
      if (stopping) {
        sendWrapper.className = 'send-button stop';
        sendBtn.setAttribute('aria-label', '停止生成');
        sendBtn.disabled = false;
      } else {
        sendWrapper.className = 'send-button submit';
        sendBtn.setAttribute('aria-label', '发送');
        syncSendEnabled();
      }
    },
    events: () => ({ execCommand: execCommandCount, clicks: clickCount }),
  };
}

/**
 * Live Gemini: once a chat has its id, its turns' `jslog` carries
 * `BardVeMetadataKey:<base64 JSON>` with `["r_<response>", "c_<conversation>", …]`.
 */
export function stampGeminiTurn(turn: Element, conversationId: string): void {
  const meta = btoa(JSON.stringify([['r_fixture', 'c_' + conversationId, null, null, 1]]));
  turn.setAttribute('jslog', `173904;track:generic_click,impression;BardVeMetadataKey:${meta}`);
}
