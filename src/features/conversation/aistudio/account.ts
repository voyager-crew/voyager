import { detectAccountContextFromDocument } from '@/core/services/AccountIsolationService';
import { hashString53 } from '@/core/utils/hash';
import { getFolderPlatformForHost } from '@/features/folder/platforms';

export function readAiStudioAccountKey(doc: Document): string | null {
  if (getFolderPlatformForHost(doc.location?.hostname) !== 'aistudio') return null;
  const { email, routeUserId } = detectAccountContextFromDocument(doc.location.href, doc);
  const token = email ? 'email:' + email : routeUserId ? 'route:' + routeUserId : null;
  return token ? 'aistudio:' + hashString53(token) : null;
}
