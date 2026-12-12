import 'server-only';
import type { SiteSettings } from '@/features/cms/settings/schema';
import { publicEnv } from '@/lib/env/public';
import { getImageRefs } from './loaders/media';

/** schema.org data about the school for the homepage (MP §10 SEO), built only from settings. */
export async function schoolJsonLd(settings: SiteSettings): Promise<Record<string, unknown>> {
  const { identity, contact, social } = settings;
  const url = new URL('/', publicEnv.NEXT_PUBLIC_SITE_URL).toString();
  const logo = identity.logoMediaId
    ? (await getImageRefs([identity.logoMediaId]))[identity.logoMediaId]
    : undefined;
  const phone = contact.phones[0]?.number;
  const email = contact.emails[0]?.address;
  return {
    '@context': 'https://schema.org',
    '@type': identity.schoolType === 'secondary' ? 'HighSchool' : 'School',
    name: identity.name,
    url,
    ...(identity.motto ? { slogan: identity.motto } : {}),
    ...(identity.foundedYear ? { foundingDate: String(identity.foundedYear) } : {}),
    ...(logo ? { logo: logo.src } : {}),
    ...(phone ? { telephone: phone } : {}),
    ...(email ? { email } : {}),
    ...(contact.address ? { address: contact.address } : {}),
    ...(social.length ? { sameAs: social.map((s) => s.url) } : {}),
  };
}
