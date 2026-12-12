import type { HomeSectionType } from '@/features/templates/shared/section-settings';

const EMPTY_DOC = { type: 'doc', content: [] };

/** What each homepage section is called and does, for the builder (plain language, MP §11). */
export const SECTION_META: Record<
  HomeSectionType,
  {
    label: string;
    description: string;
    /** The module that fills it, when that module isn't built yet: the section shows nothing. */
    awaiting?: string;
    /** Can't be added until its module exists (it needs data from it). */
    locked?: string;
    defaults: Record<string, unknown>;
  }
> = {
  hero: {
    label: 'Hero banner',
    description: 'Large photos at the top of the homepage, with a heading and a button.',
    defaults: { slides: [], autoplaySeconds: 7 },
  },
  introduction: {
    label: 'Welcome / introduction',
    description: 'A short welcome with a photo and a link to read more.',
    defaults: { heading: 'Welcome', body: EMPTY_DOC, imageMediaId: null },
  },
  quickInfo: {
    label: 'Quick facts',
    description: 'Up to six facts with icons: term dates, curriculum, school day…',
    defaults: { items: [{ icon: 'calendar', label: '', value: '' }] },
  },
  latestNews: {
    label: 'Latest news',
    description: 'The newest news articles.',
    awaiting: 'News',
    defaults: { heading: 'Latest news', count: 3, categoryId: null },
  },
  upcomingEvents: {
    label: 'Upcoming events',
    description: 'The next events from the calendar.',
    awaiting: 'Events',
    defaults: { heading: 'Upcoming events', count: 3 },
  },
  academicOverview: {
    label: 'Academic overview',
    description: 'The school’s levels and programmes.',
    awaiting: 'Academics',
    defaults: { heading: 'Academics' },
  },
  galleryPreview: {
    label: 'Photo gallery',
    description: 'A few recent photos from the gallery.',
    awaiting: 'Gallery',
    defaults: { heading: 'School life', source: 'latest', albumId: null },
  },
  admissionsCta: {
    label: 'Admissions call-to-action',
    description: 'Invites families to apply. Shows only while admissions are open.',
    defaults: { heading: 'Admissions', body: '', ctaLabel: 'Apply now' },
  },
  leadershipMessage: {
    label: 'Head teacher’s message',
    description: 'A message from a member of staff, with their photo.',
    awaiting: 'Staff directory',
    locked: 'This needs a staff profile, which arrives with the Staff directory.',
    defaults: { heading: 'A message from the head teacher', message: EMPTY_DOC },
  },
  statistics: {
    label: 'Key numbers',
    description: 'Two to six numbers that describe the school.',
    defaults: {
      items: [
        { value: '', label: '' },
        { value: '', label: '' },
      ],
    },
  },
  testimonials: {
    label: 'Testimonials',
    description: 'Quotes from parents and former students.',
    defaults: { heading: 'What families say', items: [{ quote: '', name: '' }] },
  },
  customRichText: {
    label: 'Text block',
    description: 'Your own heading and text. Up to five.',
    defaults: { body: EMPTY_DOC, layout: 'narrow' },
  },
};
