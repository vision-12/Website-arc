import { t } from '@/lib/i18n/t';
import { SmartLink } from './smart-link';

export interface SectionLink {
  label: string;
  href: string;
  current?: boolean;
}

/** "In this section": the side menu of the with-sidebar page layout. */
export function SectionNav({ links }: { links: readonly SectionLink[] }) {
  return (
    <nav aria-label={t('site.inThisSection')}>
      <h2 className="tpl-label text-tpl-ink-muted">{t('site.inThisSection')}</h2>
      <ul className="mt-3 space-y-1">
        {links.map((link) => (
          <li key={link.href}>
            <SmartLink
              href={link.href}
              className="flex min-h-11 items-center font-medium aria-[current=page]:text-tpl-brand-text"
              {...(link.current ? { 'aria-current': 'page' as const } : {})}
            >
              {link.label}
            </SmartLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
