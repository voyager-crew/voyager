import type { PluginManifest } from '../types';

export const GEMINI_SIDEBAR_SWIPE_MANIFEST: PluginManifest = {
  id: 'voyager.gemini-sidebar-swipe',
  name: 'Gemini · Swipe to toggle sidebar',
  description: 'Swipe right with two fingers to open the Gemini sidebar and left to close it.',
  version: '1.0.0',
  i18n: {
    zh: {
      name: 'Gemini · 双指滑动开关侧栏',
      description: '在 Gemini 中，用触控板双指右滑展开侧栏，左滑收起。',
    },
    zh_TW: {
      name: 'Gemini · 雙指滑動開關側欄',
      description: '在 Gemini 中，用觸控板雙指向右滑展開側欄，向左滑收合。',
    },
    ja: {
      name: 'Gemini · スワイプでサイドバーを開閉',
      description:
        'Gemini でトラックパッドを 2 本指で右にスワイプするとサイドバーが開き、左にスワイプすると閉じます。',
    },
    ko: {
      name: 'Gemini · 스와이프로 사이드바 열고 닫기',
      description:
        'Gemini에서 트랙패드를 두 손가락으로 오른쪽으로 쓸면 사이드바가 열리고 왼쪽으로 쓸면 닫힙니다.',
    },
    es: {
      name: 'Gemini · Deslizar para abrir y cerrar la barra lateral',
      description:
        'En Gemini, desliza dos dedos hacia la derecha para abrir la barra lateral y hacia la izquierda para cerrarla.',
    },
    pt: {
      name: 'Gemini · Deslizar para abrir e fechar a barra lateral',
      description:
        'No Gemini, deslize dois dedos para a direita para abrir a barra lateral e para a esquerda para fechá-la.',
    },
    fr: {
      name: 'Gemini · Balayer pour ouvrir ou fermer la barre latérale',
      description:
        'Dans Gemini, balayez avec deux doigts vers la droite pour ouvrir la barre latérale et vers la gauche pour la fermer.',
    },
    ru: {
      name: 'Gemini · Управление боковой панелью смахиванием',
      description:
        'В Gemini проведите двумя пальцами вправо, чтобы открыть боковую панель, и влево, чтобы закрыть её.',
    },
    ar: {
      name: 'Gemini · فتح الشريط الجانبي وإغلاقه بالسحب',
      description: 'في Gemini، اسحب بإصبعين إلى اليمين لفتح الشريط الجانبي وإلى اليسار لإغلاقه.',
    },
  },
  author: 'voyager-official',
  category: 'readability',
  license: 'GPL-3.0-or-later',
  engine: '>=1.2.0',
  tier: 'declarative',
  matches: ['https://gemini.google.com/*'],
  requires: { formFactors: ['desktop'] },
  contributes: {},
};
