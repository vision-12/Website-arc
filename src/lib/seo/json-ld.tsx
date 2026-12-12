/**
 * Structured data for search engines (MP §10 SEO). The JSON is written into a data block, so every
 * character that could close the <script> element or start markup is escaped as a \u sequence:
 * school-entered text can't break out, whatever it contains (Phase 3 plan §9).
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** React writes a script element's text as-is, so no raw-HTML escape hatch is needed (MP §7.5). */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json">{serializeJsonLd(data)}</script>;
}
