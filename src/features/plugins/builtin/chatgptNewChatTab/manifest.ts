import type { PluginManifest } from '../../types';

/** Middle click on ChatGPT's New chat button opens a new tab, as a link would. */
export const CHATGPT_NEW_CHAT_TAB_MANIFEST: PluginManifest = {
  id: 'voyager.chatgpt-new-chat-tab',
  name: 'ChatGPT · Middle-click New chat',
  version: '1.0.0',
  description: 'Middle-click New chat in the sidebar to open a new chat in a new tab.',
  i18n: {
    zh: {
      name: 'ChatGPT · 中键打开新聊天',
      description: '用鼠标中键点侧边栏的「新聊天」，在新标签页打开新聊天。',
    },
    zh_TW: {
      name: 'ChatGPT · 中鍵開啟新聊天',
      description: '用滑鼠中鍵點側邊欄的「新聊天」，在新分頁開啟新聊天。',
    },
    ja: {
      name: 'ChatGPT · 中クリックで新しいチャット',
      description:
        'サイドバーの「新しいチャット」を中クリックすると、新しいタブで新しいチャットを開きます。',
    },
    ko: {
      name: 'ChatGPT · 가운데 클릭으로 새 채팅',
      description:
        '사이드바의 새 채팅을 마우스 가운데 버튼으로 클릭하면 새 탭에서 새 채팅을 엽니다.',
    },
    fr: {
      name: 'ChatGPT · Nouveau chat au clic molette',
      description:
        'Cliquez avec la molette sur « Nouveau chat » dans la barre latérale pour ouvrir un nouveau chat dans un nouvel onglet.',
    },
    es: {
      name: 'ChatGPT · Nuevo chat con clic central',
      description:
        'Haz clic central en «Nuevo chat» en la barra lateral para abrir un chat nuevo en otra pestaña.',
    },
    pt: {
      name: 'ChatGPT · Novo chat com clique do meio',
      description:
        'Clique com o botão do meio em "Novo chat" na barra lateral para abrir um novo chat em outra aba.',
    },
    ru: {
      name: 'ChatGPT · Новый чат средней кнопкой',
      description:
        'Нажмите «Новый чат» в боковой панели средней кнопкой мыши, чтобы открыть новый чат в новой вкладке.',
    },
    ar: {
      name: 'ChatGPT · دردشة جديدة بالزر الأوسط',
      description:
        'انقر بزر الفأرة الأوسط على «دردشة جديدة» في الشريط الجانبي لفتح دردشة جديدة في علامة تبويب جديدة.',
    },
  },
  author: 'voyager-official',
  category: 'productivity',
  license: 'GPL-3.0-or-later',
  engine: '>=1.2.0',
  tier: 'declarative',
  matches: ['https://chatgpt.com/*', 'https://chat.openai.com/*'],
  contributes: {},
};
