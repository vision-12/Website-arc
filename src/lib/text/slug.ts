/** URL slugs: lowercase ASCII words joined by hyphens, as the database CHECK requires. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MAX = 120;

/**
 * Turns a title into a slug: accents removed, "&" read as "and", anything else non-alphanumeric
 * becomes a hyphen. Falls back to "page" when nothing usable is left (e.g. a title in another script).
 */
export function slugify(input: string, fallback = 'page'): string {
  const slug = input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
  return slug || fallback;
}

/** `fees` → `fees-2`, `fees-2` → `fees-3`. */
export function nextSlug(slug: string): string {
  const match = /^(.*?)-(\d+)$/.exec(slug);
  const base = match?.[1] ?? slug;
  const n = match ? Number(match[2]) + 1 : 2;
  return `${base.slice(0, SLUG_MAX - String(n).length - 1)}-${n}`;
}
