/**
 * The shared WorkSuite public-site shell for AI Studio's public pages (WorkSuite UI 0.11.0), set up the way the CMS
 * and WorkSuite One sites set theirs:
 *
 *   PRODUCT        the catalogue entry ("aistudio" in @worksuite/shell/products) for the name, description and icon
 *   headerConfig() the bar: Products ▾ (the catalogue menu with AI Studio current) and this site's pages, Sign in
 *   footerConfig   the shared WorkSuite footer with one AI Studio column
 *
 * Every WorkSuite host comes from the cloud domain: the build's NEXT_PUBLIC_CLOUD_DOMAIN (vite.config.ts passes it to
 * the kit), otherwise the page's data-cloud-domain, otherwise the kit's default. Nothing here names a domain.
 */
import { productById, productUrl } from '@worksuite/shell/products';
import { CLOUD_DOMAIN, productsMegaMenu, railChildren, type NavItem, type WorkSuiteFooterConfig, type WorkSuiteShellConfig } from '@worksuite/shell';

export const PRODUCT_ID = 'aistudio';
/** The catalogue entry (name, one-line description, icon key). */
export const PRODUCT = productById(PRODUCT_ID)!;

export const domain = CLOUD_DOMAIN;
/** `https://<sub>.<cloud domain>`, or the main site with no sub. */
export const host = (sub = ''): string => `https://${sub ? `${sub}.` : ''}${domain}`;
/** This site (canonical address). */
export const siteUrl = productUrl(PRODUCT, domain);
const portal = host('portal');

/** The portal's onboarding route, as on the other product sites; AI Studio's own /login stays the app's sign-in. */
export const account = {
  createAccount: `${portal}/account/start/?${new URLSearchParams({ from: PRODUCT_ID, intent: 'signup', next: siteUrl })}`,
  demo: `${host()}/contact/?${new URLSearchParams({ kind: 'demo', product: PRODUCT_ID })}`,
  signIn: '/login',
};

export const legal = {
  privacy: `${host()}/legal/privacy/`,
  terms: `${host()}/legal/terms/`,
};

const products = productsMegaMenu({ current: PRODUCT_ID, domain });

/** The bar: Products ▾ · Model training · Pricing · Company · Blog. */
export const mainNav: NavItem[] = [
  { label: 'Products', href: `${host()}/products/`, mega: products, children: railChildren(products) },
  { label: 'Model training', href: '/ai-model-training' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Company', href: '/company' },
  { label: 'Blog', href: '/blog' },
];

export function headerConfig(currentPath: string, signedIn: boolean): WorkSuiteShellConfig {
  return {
    app: { id: PRODUCT_ID, name: 'AI Studio', homeHref: '/' },
    variant: 'site',
    nav: mainNav,
    currentPath,
    launcher: { audience: 'guest' },
    auth: { signedIn: false, signInHref: account.signIn, createAccountHref: account.createAccount },
    primaryAction: signedIn ? { label: 'Open the app', href: '/' } : { label: 'Get Started', href: account.createAccount },
    theme: { cookieDomain: `.${domain}` },
  } as WorkSuiteShellConfig;
}

export const footerConfig: WorkSuiteFooterConfig = {
  homeHref: host(),
  productColumn: {
    title: PRODUCT.name,
    links: [
      { label: 'Overview', href: '/' },
      { label: 'Model training', href: '/ai-model-training' },
      { label: 'Pricing', href: '/pricing' },
      { label: 'Company', href: '/company' },
      { label: 'Blog', href: '/blog' },
      { label: 'Sign in', href: account.signIn },
    ],
  },
};
