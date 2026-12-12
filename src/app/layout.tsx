import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import { getSiteSettings } from '@/features/cms/settings/queries';
import { getImageRefs } from '@/features/templates/shared/loaders/media';
import { fontVariableClassNames } from '@/lib/fonts/fonts';
import { publicEnv } from '@/lib/env/public';
import '@/lib/fonts/fallbacks.css';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getSiteSettings();
  const { faviconMediaId } = settings.identity;
  const { ogImageMediaId } = settings.seo;
  const images = await getImageRefs(
    [faviconMediaId, ogImageMediaId].filter((id): id is string => id !== null),
  );
  const icon = faviconMediaId ? images[faviconMediaId] : undefined;
  const og = ogImageMediaId ? images[ogImageMediaId] : undefined;
  return {
    metadataBase: new URL(publicEnv.NEXT_PUBLIC_SITE_URL),
    title: {
      default: settings.identity.name,
      template: settings.seo.defaultTitleTemplate.includes('%s')
        ? settings.seo.defaultTitleTemplate
        : `%s | ${settings.identity.name}`,
    },
    ...(settings.seo.defaultDescription ? { description: settings.seo.defaultDescription } : {}),
    robots: settings.seo.indexable ? undefined : { index: false, follow: false },
    // The browser icon and sharing picture chosen on the Appearance screen (Phase 5).
    ...(icon ? { icons: { icon: icon.src, apple: icon.src } } : {}),
    openGraph: {
      siteName: settings.identity.name,
      ...(og ? { images: [{ url: og.src, width: og.width, height: og.height, alt: og.alt }] } : {}),
    },
  };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

/**
 * Makes every route request-bound without delaying the prerendered shell.
 * Why: Next.js stamps the per-request CSP nonce on its inline scripts only when a route has a
 * dynamic part. A fully static route would be served with un-nonced scripts that the CSP blocks.
 * See docs/adr/000-stack.md, "CSP and static shells".
 */
async function RequestBoundary() {
  await connection();
  return null;
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { version } = await getSiteSettings();
  return (
    <html lang="en-GB" className={fontVariableClassNames}>
      <head>
        {/* School theme as a same-origin stylesheet: render-blocking (no unthemed flash), CSP-safe, cacheable. */}
        <link rel="stylesheet" href={`/theme.css?v=${version}`} precedence="theme" />
      </head>
      <body>
        {children}
        <Suspense fallback={null}>
          <RequestBoundary />
        </Suspense>
      </body>
    </html>
  );
}
