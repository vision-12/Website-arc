import { z } from '@/lib/zod';
import { ContactConfig, SiteSettings } from './schema';

/** The Settings screen's tabs (P5-G). Client-safe: the forms check with these as the admin types. */

const Version = z.number().int().positive();

export const SchoolDetails = SiteSettings.shape.identity.omit({
  logoMediaId: true,
  faviconMediaId: true,
});
export type SchoolDetails = z.infer<typeof SchoolDetails>;

/** IANA time zones the browser and server both know; Africa/Kampala is the default. */
export const TimeZone = z.string().refine(
  (tz) => {
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  },
  { error: 'Choose a time zone from the list.' },
);

export const DATE_FORMATS = ['d MMM yyyy', 'd MMMM yyyy', 'dd/MM/yyyy', 'yyyy-MM-dd'] as const;
export const Locale = z.object({ timezone: TimeZone, dateFormat: z.enum(DATE_FORMATS) });

export const Features = SiteSettings.shape.features.extend({ showAltrastateCredit: z.boolean() });

export const UpdateSchoolDetailsInput = z.object({ version: Version, value: SchoolDetails });
export const UpdateContactInput = z.object({ version: Version, value: ContactConfig });
export const UpdateLocaleInput = z.object({ version: Version, value: Locale });
export const UpdateFeaturesInput = z.object({ version: Version, value: Features });
