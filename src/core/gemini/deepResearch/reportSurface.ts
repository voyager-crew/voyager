/**
 * A Deep Research report's own surface: the panel it opens in and the panel's
 * Share & Export menu. The report's export items read it, and so does
 * conversation export, which joins that menu while a report is open.
 */
import packaged from '@/features/plugins/catalog/sites/gemini/selector-data/deep-research-packaged.json';

/** Whether a Deep Research report panel is open on the page. */
export function isDeepResearchReportOpen(doc: Document = document): boolean {
  return doc.querySelector(packaged['deepResearch.panel']) !== null;
}

/** Whether `menuPanel` is a report's Share & Export menu. */
export function isDeepResearchReportMenuPanel(menuPanel: HTMLElement): boolean {
  if (!menuPanel.matches(packaged['deepResearch.menuPanel'])) return false;
  const menuContent = menuPanel.querySelector(packaged['deepResearch.menuContent']);
  if (!(menuContent instanceof HTMLElement)) return false;

  const hasReportShareActions = Boolean(
    menuContent.querySelector(packaged['deepResearch.menuShare']),
  );
  const hasReportExportActions = Boolean(
    menuContent.querySelector(packaged['deepResearch.menuExport']),
  );

  return hasReportShareActions && hasReportExportActions;
}
