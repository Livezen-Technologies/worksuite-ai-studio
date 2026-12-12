/**
 * Public site chrome: the shared WorkSuite site shell (WorkSuite UI 0.11.0), as on the other product sites. The skip
 * link, @worksuite/shell's WorkSuiteHeader (Products mega menu with AI Studio current, the launcher, theme switch, Sign
 * in), the page, and the shared WorkSuiteFooter with one AI Studio column. Full width, light and dark, RTL-safe
 * (logical utilities only), kit tokens only.
 */
import '@fontsource-variable/inter';
import { CtaBand, SiteProvider, SkipLink, WorkSuiteFooter, WorkSuiteHeader, defineSiteConfig, worksuiteProducts, type CtaConfig } from '@worksuite/site-shell';
import { ProductMark } from '@worksuite/shell';
import { forwardRef, useEffect, useMemo, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { PRODUCT, PRODUCT_ID, account, domain, footerConfig, headerConfig, mainNav } from './shell';

/** The AI Studio lockup: the catalogue mark and the product name. */
export function SiteLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <ProductMark id={PRODUCT.icon} size="sm" />
      <span className="text-base font-semibold tracking-tight whitespace-nowrap">{PRODUCT.name}</span>
    </span>
  );
}

/** The kit's links: the site's own paths through the router, everything else a plain anchor. */
const ShellLink = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }>(function ShellLink({ href, ...rest }, ref) {
  if (href.startsWith('/') && !href.startsWith('//')) return <RouterLink ref={ref} to={href} {...rest} />;
  return <a ref={ref} href={href} {...rest} />;
});

const siteConfig = defineSiteConfig({
  product: { id: PRODUCT_ID, name: PRODUCT.name, tagline: PRODUCT.description },
  nav: mainNav,
  header: { variant: 'fullWidth', account: true },
  auth: { signIn: account.signIn, trial: account.createAccount, dashboard: '/' },
  apps: worksuiteProducts({ domain }),
  theme: { cookieDomain: `.${domain}` },
});

const defaultCta: CtaConfig = {
  eyebrow: 'Get started',
  title: 'Build AI that speaks Sinhala. On your own servers.',
  body: 'Chat, speech, datasets and training in one control plane — with every model and every byte of data kept where you decide.',
  primary: { label: 'Get Started', href: account.createAccount },
  secondary: { label: 'Request a Demo', href: account.demo },
};

/** Every public page: the title, the page at the top on navigation, and the shared header and footer around it. */
export function SitePage({ title, hero, cta, children }: { title: string; hero?: ReactNode; cta?: CtaConfig | false; children?: ReactNode }) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  useEffect(() => {
    document.title = title;
    window.scrollTo(0, 0);
  }, [title]);
  const logo = useMemo(() => <SiteLogo />, []);
  const config = useMemo(() => ({ ...siteConfig, product: { ...siteConfig.product, logo }, currentPath: pathname }), [logo, pathname]);
  const header = useMemo(() => {
    const c = headerConfig(pathname, !!user);
    return { ...c, app: { ...c.app, logo } };
  }, [logo, pathname, user]);
  const band = cta === undefined ? defaultCta : cta;
  return (
    <SiteProvider config={config} linkComponent={ShellLink as never}>
      <div data-site-shell="" data-product={PRODUCT_ID} className="site relative flex min-h-dvh flex-col overflow-x-clip bg-site-bg font-['Inter_Variable','Inter_Fallback',ui-sans-serif,system-ui,sans-serif] text-site-fg antialiased">
        <SkipLink />
        <WorkSuiteHeader config={header} linkComponent={ShellLink as never} />
        <main id="main" tabIndex={-1} className="relative flex-1 focus:outline-none">
          {hero}
          {children}
        </main>
        {band && <CtaBand {...band} />}
        <WorkSuiteFooter config={footerConfig} />
      </div>
    </SiteProvider>
  );
}
