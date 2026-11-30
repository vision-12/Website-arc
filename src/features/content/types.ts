import { z } from 'zod';

/** Client-safe shapes shared by every publishable module (spec §1.1, §4.1). */
export const CONTENT_STATUSES = [
  'draft',
  'in_review',
  'scheduled',
  'published',
  'archived',
] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const SaveResult = z.object({
  id: z.uuid(),
  version: z.number().int(),
  status: z.enum(CONTENT_STATUSES),
  publishAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  path: z.string().nullable(),
  oldPath: z.string().nullable(),
});
export type SaveResult = z.infer<typeof SaveResult>;

export const Id = z.uuid();
export const Version = z.number().int().min(1);
/** A time chosen in the school's time zone, sent as an ISO string with its offset. */
export const PublishAt = z.iso.datetime({ offset: true });

/** Zod's .partial() output: keys may be absent or undefined (exactOptionalPropertyTypes). */
export type PartialFields<T> = { [K in keyof T]?: T[K] | undefined };

/** What the editor shows about the shared working copy (spec D4). */
export interface WorkingCopyInfo<T> {
  data: PartialFields<T>;
  baseVersion: number;
  updatedAt: string;
  updatedBy: string | null;
  updatedByName: string | null;
  submittedAt: string | null;
}

export interface LatestVersion<T> {
  version: number;
  status: ContentStatus;
  data: T;
  updatedAt: string;
  updatedByName: string | null;
}
