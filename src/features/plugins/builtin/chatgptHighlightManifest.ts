import type { PluginManifest } from '../types';

/** Saved highlights on ChatGPT. The plugin switch is the only setting; the colors are shared. */
export const CHATGPT_HIGHLIGHT_MANIFEST: PluginManifest = {
  id: 'voyager.chatgpt-highlight',
  name: 'ChatGPT · Highlights',
  version: '1.0.0',
  description:
    'Highlight text in a reply, choose a color and add a note. Saved in this browser for the current account, without cloud sync.',
  i18n: {
    zh: {
      name: 'ChatGPT · 高亮',
      description:
        '高亮选中的回答文字、选择颜色并添加批注。保存在当前账号的本机浏览器中，不会云同步。',
    },
    zh_TW: {
      name: 'ChatGPT · 醒目標記',
      description:
        '標記選取的回答文字、選擇顏色並加上註解。儲存在目前帳號的本機瀏覽器中，不會雲端同步。',
    },
    ja: {
      name: 'ChatGPT · ハイライト',
      description:
        '選択した回答テキストをハイライトし、色とメモを付けられます。現在のアカウントごとにこのブラウザへ保存され、クラウド同期はされません。',
    },
    ko: {
      name: 'ChatGPT · 하이라이트',
      description:
        '선택한 답변 텍스트를 강조하고 색상과 메모를 추가합니다. 현재 계정별로 이 브라우저에 저장되며 클라우드로 동기화되지 않습니다.',
    },
    fr: {
      name: 'ChatGPT · Surlignages',
      description:
        'Surlignez le texte d’une réponse, choisissez une couleur et ajoutez une note. Enregistrés dans ce navigateur pour le compte actuel, sans synchronisation cloud.',
    },
    es: {
      name: 'ChatGPT · Resaltados',
      description:
        'Resalta texto de una respuesta, elige un color y añade una nota. Se guardan en este navegador para la cuenta actual, sin sincronización en la nube.',
    },
    pt: {
      name: 'ChatGPT · Destaques',
      description:
        'Destaque o texto de uma resposta, escolha uma cor e adicione uma nota. Ficam salvos neste navegador para a conta atual, sem sincronização na nuvem.',
    },
    ru: {
      name: 'ChatGPT · Выделения',
      description:
        'Выделяйте текст ответа, выбирайте цвет и добавляйте заметки. Хранятся в этом браузере для текущего аккаунта, без облачной синхронизации.',
    },
    ar: {
      name: 'ChatGPT · التمييز',
      description:
        'ميّز نص الإجابة واختر لونًا وأضف ملاحظة. تُحفظ في هذا المتصفح للحساب الحالي دون مزامنة سحابية.',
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
