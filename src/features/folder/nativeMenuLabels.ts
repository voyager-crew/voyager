import { getTranslationSyncUnsafe } from '@/utils/i18n';

const RENAME_FALLBACK_LABELS = [
  'rename',
  '重新命名',
  '重命名',
  '名前を変更',
  '이름 바꾸기',
  'renombrar',
  'cambiar nombre',
  'renommer',
  'renomear',
  'umbenennen',
  'rinomina',
  'переименовать',
  'إعادة تسمية',
  'naam wijzigen',
  'hernoemen',
  'zmień nazwę',
  'yeniden adlandır',
  'перейменувати',
  'नाम बदलें',
  'ganti nama',
  'ubah nama',
  'đổi tên',
  'เปลี่ยนชื่อ',
  'přejmenovat',
  'byt namn',
  'omdøb',
  'gi nytt navn',
  'nimeä uudelleen',
  'μετονομασία',
  'שינוי שם',
  'átnevezés',
  'redenumește',
];

export function getRenameKeywords(): string[] {
  const translated = getTranslationSyncUnsafe('folder_rename')?.trim().toLowerCase();
  const labels = new Set<string>(RENAME_FALLBACK_LABELS);
  if (translated && translated !== 'folder_rename') labels.add(translated);
  return Array.from(labels);
}

/** Visible label text of a menu item, excluding decorative icon ligatures and SVGs. */
export function extractMenuItemVisibleText(item: HTMLElement): string {
  const walker = item.ownerDocument.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  const decorations =
    'svg, mat-icon, .material-icons, kbd, [aria-hidden="true"], [hidden], style, script';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim();
    if (text && !node.parentElement?.closest(decorations)) parts.push(text);
  }
  return parts.join(' ');
}
