import type { PluginManifest } from '../../types';

export const GEMINI_LOCAL_BRIDGE_PLUGIN_ID = 'voyager.gemini-local-bridge';
export const FLOW_LOCAL_BRIDGE_PLUGIN_ID = 'voyager.flow-local-bridge';
export const FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID = 'voyager.flowmusic-local-bridge';
export const NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID = 'voyager.notebooklm-local-bridge';
export const AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID = 'voyager.aistudio-local-bridge';

function localBridgeManifest(config: {
  readonly id: string;
  readonly siteEn: string;
  readonly siteZh: string;
  readonly siteZhTw: string;
  readonly siteJa: string;
  readonly siteKo: string;
  readonly siteFr: string;
  readonly siteEs: string;
  readonly sitePt: string;
  readonly siteRu: string;
  readonly siteAr: string;
  readonly matches: readonly string[];
}): PluginManifest {
  return {
    id: config.id,
    name: `${config.siteEn} · Local Bridge`,
    description: `Let the paired Voyager CLI on this computer send prompts to ${config.siteEn} in a tab Voyager opens and read the replies. Off until you turn it on.`,
    version: '1.0.0',
    i18n: {
      zh: {
        name: `${config.siteZh} · 本地桥`,
        description: `让本机已配对的 Voyager CLI 在 Voyager 打开的标签页里向 ${config.siteZh} 发送提示并读取回复。打开后才会生效。`,
      },
      zh_TW: {
        name: `${config.siteZhTw} · 本機橋接`,
        description: `讓本機已配對的 Voyager CLI 在 Voyager 開啟的分頁中向 ${config.siteZhTw} 傳送提示並讀取回覆。開啟後才會生效。`,
      },
      ja: {
        name: `${config.siteJa} · ローカルブリッジ`,
        description: `このコンピューターでペアリングした Voyager CLI が、Voyager の開いたタブで ${config.siteJa} にプロンプトを送り、回答を読み取れるようにします。オンにするまで動作しません。`,
      },
      ko: {
        name: `${config.siteKo} · 로컬 브리지`,
        description: `이 컴퓨터에서 페어링한 Voyager CLI가 Voyager가 연 탭에서 ${config.siteKo}에 프롬프트를 보내고 답변을 읽을 수 있게 합니다. 켜기 전에는 작동하지 않습니다.`,
      },
      fr: {
        name: `${config.siteFr} · Pont local`,
        description: `Permet au Voyager CLI associé sur cet ordinateur d’envoyer des requêtes à ${config.siteFr} dans un onglet ouvert par Voyager et d’en lire les réponses. Inactif tant que vous ne l’activez pas.`,
      },
      es: {
        name: `${config.siteEs} · Puente local`,
        description: `Permite que el Voyager CLI vinculado en este equipo envíe instrucciones a ${config.siteEs} en una pestaña que abre Voyager y lea las respuestas. No hace nada hasta que lo actives.`,
      },
      pt: {
        name: `${config.sitePt} · Ponte local`,
        description: `Permite que o Voyager CLI pareado neste computador envie prompts ao ${config.sitePt} em uma aba aberta pelo Voyager e leia as respostas. Fica inativo até você ativá-lo.`,
      },
      ru: {
        name: `${config.siteRu} · Локальный мост`,
        description: `Позволяет сопряжённому Voyager CLI на этом компьютере отправлять запросы в ${config.siteRu} во вкладке, которую открывает Voyager, и читать ответы. Не работает, пока вы его не включите.`,
      },
      ar: {
        name: `${config.siteAr} · الجسر المحلي`,
        description: `يتيح لـ Voyager CLI المقترن على هذا الكمبيوتر إرسال الطلبات إلى ${config.siteAr} في علامة تبويب يفتحها Voyager وقراءة الردود. لا يعمل حتى تشغّله.`,
      },
    },
    author: 'voyager-official',
    category: 'productivity',
    license: 'GPL-3.0-or-later',
    engine: '>=1.2.0',
    tier: 'declarative',
    matches: [...config.matches],
    contributes: {},
  };
}

export const GEMINI_LOCAL_BRIDGE_MANIFEST: PluginManifest = localBridgeManifest({
  id: GEMINI_LOCAL_BRIDGE_PLUGIN_ID,
  siteEn: 'Gemini',
  siteZh: 'Gemini',
  siteZhTw: 'Gemini',
  siteJa: 'Gemini',
  siteKo: 'Gemini',
  siteFr: 'Gemini',
  siteEs: 'Gemini',
  sitePt: 'Gemini',
  siteRu: 'Gemini',
  siteAr: 'Gemini',
  matches: ['https://gemini.google.com/*'],
});

export const FLOW_LOCAL_BRIDGE_MANIFEST: PluginManifest = localBridgeManifest({
  id: FLOW_LOCAL_BRIDGE_PLUGIN_ID,
  siteEn: 'Google Flow',
  siteZh: 'Google Flow',
  siteZhTw: 'Google Flow',
  siteJa: 'Google Flow',
  siteKo: 'Google Flow',
  siteFr: 'Google Flow',
  siteEs: 'Google Flow',
  sitePt: 'Google Flow',
  siteRu: 'Google Flow',
  siteAr: 'Google Flow',
  matches: ['https://flow.google.com/*'],
});

export const FLOWMUSIC_LOCAL_BRIDGE_MANIFEST: PluginManifest = localBridgeManifest({
  id: FLOWMUSIC_LOCAL_BRIDGE_PLUGIN_ID,
  siteEn: 'Flow Music',
  siteZh: 'Flow Music',
  siteZhTw: 'Flow Music',
  siteJa: 'Flow Music',
  siteKo: 'Flow Music',
  siteFr: 'Flow Music',
  siteEs: 'Flow Music',
  sitePt: 'Flow Music',
  siteRu: 'Flow Music',
  siteAr: 'Flow Music',
  matches: ['https://www.flowmusic.app/*', 'https://flowmusic.app/*'],
});

export const NOTEBOOKLM_LOCAL_BRIDGE_MANIFEST: PluginManifest = localBridgeManifest({
  id: NOTEBOOKLM_LOCAL_BRIDGE_PLUGIN_ID,
  siteEn: 'NotebookLM',
  siteZh: 'NotebookLM',
  siteZhTw: 'NotebookLM',
  siteJa: 'NotebookLM',
  siteKo: 'NotebookLM',
  siteFr: 'NotebookLM',
  siteEs: 'NotebookLM',
  sitePt: 'NotebookLM',
  siteRu: 'NotebookLM',
  siteAr: 'NotebookLM',
  matches: ['https://notebook.google.com/*', 'https://notebooklm.google.com/*'],
});

export const AISTUDIO_LOCAL_BRIDGE_MANIFEST: PluginManifest = localBridgeManifest({
  id: AISTUDIO_LOCAL_BRIDGE_PLUGIN_ID,
  siteEn: 'AI Studio',
  siteZh: 'AI Studio',
  siteZhTw: 'AI Studio',
  siteJa: 'AI Studio',
  siteKo: 'AI Studio',
  siteFr: 'AI Studio',
  siteEs: 'AI Studio',
  sitePt: 'AI Studio',
  siteRu: 'AI Studio',
  siteAr: 'AI Studio',
  matches: ['https://aistudio.google.com/*'],
});

export const GOOGLE_AI_LOCAL_BRIDGE_MANIFESTS: readonly PluginManifest[] = [
  GEMINI_LOCAL_BRIDGE_MANIFEST,
  FLOW_LOCAL_BRIDGE_MANIFEST,
  FLOWMUSIC_LOCAL_BRIDGE_MANIFEST,
  NOTEBOOKLM_LOCAL_BRIDGE_MANIFEST,
  AISTUDIO_LOCAL_BRIDGE_MANIFEST,
];
