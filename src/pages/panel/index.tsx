import { createRoot } from 'react-dom/client';

import { LanguageProvider } from '@/contexts/LanguageContext';
import { prepareExtensionPageLanguage } from '@/utils/extensionPageLanguage';

import { PanelApp } from './PanelApp';
import { startPanelBootstrap } from './bootstrap';
import { isScriptedProbeFrame, runScriptedProbe } from './create/scriptedProbe';
import './styles/panel.css';
import './styles/rows.css';
import './styles/fontSize.css';
import './styles/sync.css';
import './styles/create.css';

if (isScriptedProbeFrame()) {
  void runScriptedProbe();
} else {
  startPanel();
}

function startPanel(): void {
  // Start reading language preference & locale chunk immediately in parallel with token redemption.
  const initialLanguagePromise = prepareExtensionPageLanguage();
  startPanelBootstrap(async (session, signal) => {
    // The first frame already speaks Voyager's language.
    const initialLanguage = await initialLanguagePromise;
    if (signal.aborted) return;
    const container = document.getElementById('__root');
    if (container) {
      createRoot(container).render(
        <LanguageProvider initialLanguage={initialLanguage}>
          <PanelApp session={session} />
        </LanguageProvider>,
      );
    }
  });
}
