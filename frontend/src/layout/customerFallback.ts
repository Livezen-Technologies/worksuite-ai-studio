import { appCatalog, type AppDefinition } from '@worksuite/react';

/**
 * TEMPORARY until OneAuth accepts app tokens on me/apps (owner decision pending). Delete this file then.
 *
 * Launcher tiles are managed in Cloud Admin › Launcher apps; AI Studio only displays them. Customers (My Workspace)
 * would read WorkSuite Account `me/apps`, but AI Studio keeps no OneAuth token server-side, so they get these five
 * enabled customer tiles instead, never the staff feed and never an empty launcher. Icon, accent and section come
 * from `appCatalog`.
 */
const CUSTOMER: { id: string; name: string; url: string; catalog: string }[] = [
  { id: 'smtp', name: 'SMTP', url: 'https://smtp.worksuitecloud.com/', catalog: 'smtp' },
  { id: 'mail', name: 'Mail', url: 'https://mail.worksuitecloud.com/app/', catalog: 'mail' },
  { id: 'domain', name: 'Domain', url: 'https://domain.worksuitecloud.com/', catalog: 'domain' },
  { id: 'iot-portal', name: 'IoT', url: 'https://iot.worksuitecloud.com/', catalog: 'iot' },
  { id: 'aistudio-portal', name: 'AI Studio', url: 'https://aistudio.worksuitecloud.com/', catalog: 'aistudio' },
];

export const CUSTOMER_FALLBACK_APPS: AppDefinition[] = CUSTOMER.map(({ id, name, url, catalog }, order) => {
  const c = appCatalog[catalog];
  return { id, name, url, access: 'open', category: c?.category ?? 'business', ...(c ? { icon: c.icon, accent: c.accent } : {}), order };
});
