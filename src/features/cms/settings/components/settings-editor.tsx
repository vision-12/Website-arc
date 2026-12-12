'use client';
import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { useHydrated } from '@/hooks/use-hydrated';
import type { Result } from '@/lib/actions/result';
import { cn } from '@/lib/utils';
import { ConflictDialog } from '@/features/content/components/editor-notices';
import {
  EditorEnvContext,
  SelectField,
  SwitchField,
  TextAreaField,
  TextField,
} from '@/features/appearance/components/fields';
import { updateContact, updateFeatures, updateLocale, updateSchoolDetails } from '../actions';
import type { SiteSettings } from '../schema';
import { DATE_FORMATS, Features, Locale, SchoolDetails } from '../settings-forms';
import { ContactConfig } from '../schema';

const TABS = [
  { key: 'school', label: 'School details' },
  { key: 'contact', label: 'Contact' },
  { key: 'locale', label: 'Time zone & dates' },
  { key: 'features', label: 'Features' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const TIME_ZONES = [
  'Africa/Kampala',
  'Africa/Nairobi',
  'Africa/Dar_es_Salaam',
  'Africa/Kigali',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'Europe/London',
  'UTC',
];
const DATE_LABELS: Record<(typeof DATE_FORMATS)[number], string> = {
  'd MMM yyyy': '2 Feb 2027',
  'd MMMM yyyy': '2 February 2027',
  'dd/MM/yyyy': '02/02/2027',
  'yyyy-MM-dd': '2027-02-02',
};

export interface SettingsEditorProps {
  version: number;
  settings: SiteSettings;
  canManage: boolean;
  /** School details live under appearance in the database (update_site_settings). */
  canEditDetails: boolean;
}

/** The Settings screen (spec §5.4 `/admin/settings`, P5-G). Each tab saves on its own button. */
export function SettingsEditor({
  version,
  settings,
  canManage,
  canEditDetails,
}: SettingsEditorProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [tab, setTab] = useState<TabKey>('school');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [school, setSchool] = useState(() => SchoolDetails.parse(settings.identity));
  const [contact, setContact] = useState(settings.contact);
  const [locale, setLocale] = useState(
    () =>
      Locale.safeParse(settings.locale).data ?? {
        timezone: 'Africa/Kampala',
        dateFormat: 'd MMM yyyy' as const,
      },
  );
  const [features, setFeatures] = useState({
    ...settings.features,
    showAltrastateCredit: settings.attribution.showAltrastateCredit,
  });

  const editable = tab === 'school' ? canEditDetails : canManage;

  async function save<T>(
    schema: {
      safeParse: (v: unknown) => {
        success: boolean;
        error?: { issues: Array<{ path: PropertyKey[]; message: string }> };
      };
    },
    value: T,
    action: (input: { version: number; value: T }) => Promise<Result<unknown>>,
    prefix: string,
  ) {
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const i of parsed.error?.issues ?? [])
        found[[prefix, ...i.path.map(String)].join('.')] ??= i.message;
      setErrors(found);
      toast.error('Not saved', 'Please check the highlighted fields.');
      return;
    }
    setErrors({});
    setBusy(true);
    const r = await action({ version, value });
    setBusy(false);
    if (!r.ok) {
      if (r.error.code === 'CONFLICT') return setConflict(true);
      const found: Record<string, string> = {};
      for (const [k, m] of Object.entries(r.error.fieldErrors ?? {}))
        found[k.replace(/^value/, prefix)] ??= m[0] ?? 'Please check this.';
      setErrors(found);
      return toast.error('Not saved', r.error.message);
    }
    toast.success('Saved', 'The website shows the change now.');
    router.refresh();
  }

  const saveBar = (onSave: () => void) =>
    editable ? (
      <div className="flex justify-end border-t pt-4">
        <Button disabled={!hydrated || busy} onClick={onSave}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </div>
    ) : (
      <p className="border-t pt-4 text-sm text-muted-foreground">
        You can see these settings but not change them.
      </p>
    );

  return (
    <EditorEnvContext.Provider
      value={{
        editable,
        media: {},
        addMedia: () => undefined,
        pages: [],
        canUpload: false,
        canDescribe: false,
        errors,
      }}
    >
      <ConflictDialog open={conflict} onOpenChange={setConflict} />
      <div className="space-y-4">
        <div role="tablist" aria-label="Settings" className="flex flex-wrap gap-1 border-b">
          {TABS.map((t) => (
            <button
              key={t.key}
              id={`tab-${t.key}`}
              role="tab"
              type="button"
              aria-selected={tab === t.key}
              aria-controls={`panel-${t.key}`}
              tabIndex={tab === t.key ? 0 : -1}
              onClick={() => {
                setTab(t.key);
                setErrors({});
              }}
              onKeyDown={(e) => {
                const i = TABS.findIndex((x) => x.key === tab);
                const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                const next = TABS[(i + step + TABS.length) % TABS.length];
                if (next) {
                  setTab(next.key);
                  document.getElementById(`tab-${next.key}`)?.focus();
                }
              }}
              className={cn(
                '-mb-px min-h-11 border-b-2 px-3 text-sm font-medium',
                tab === t.key
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={`panel-${tab}`}
          aria-labelledby={`tab-${tab}`}
          className="max-w-2xl space-y-5"
        >
          {tab === 'school' ? (
            <>
              <TextField
                label="School name"
                value={school.name}
                maxLength={120}
                path="identity.name"
                onChange={(name) => setSchool({ ...school, name })}
              />
              <TextField
                label="Short name"
                value={school.shortName}
                maxLength={20}
                path="identity.shortName"
                hint="Used where space is tight, such as the phone menu."
                onChange={(shortName) => setSchool({ ...school, shortName })}
              />
              <TextField
                label="Motto (optional)"
                value={school.motto ?? ''}
                maxLength={160}
                onChange={(v) => setSchool({ ...school, motto: v || undefined })}
              />
              <TextField
                label="Year founded (optional)"
                value={school.foundedYear ? String(school.foundedYear) : ''}
                inputMode="numeric"
                path="identity.foundedYear"
                onChange={(v) =>
                  setSchool({ ...school, foundedYear: /^\d{4}$/.test(v) ? Number(v) : undefined })
                }
              />
              <SelectField
                label="Type of school"
                value={school.schoolType}
                onChange={(schoolType) => setSchool({ ...school, schoolType })}
                options={[
                  { value: 'nursery', label: 'Nursery' },
                  { value: 'primary', label: 'Primary' },
                  { value: 'secondary', label: 'Secondary' },
                  { value: 'tertiary', label: 'Tertiary' },
                  { value: 'international', label: 'International' },
                  { value: 'mixed', label: 'Mixed (several levels)' },
                ]}
              />
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Curricula taught</legend>
                {(['UNEB', 'Cambridge', 'IB', 'Other'] as const).map((c) => (
                  <SwitchField
                    key={c}
                    label={c === 'IB' ? 'International Baccalaureate (IB)' : c}
                    checked={school.curricula.includes(c)}
                    onChange={(on) =>
                      setSchool({
                        ...school,
                        curricula: on
                          ? [...school.curricula, c]
                          : school.curricula.filter((x) => x !== c),
                      })
                    }
                  />
                ))}
              </fieldset>
              {saveBar(() => void save(SchoolDetails, school, updateSchoolDetails, 'identity'))}
            </>
          ) : tab === 'contact' ? (
            <>
              <Rows
                title="Phone numbers"
                noun="phone number"
                max={6}
                items={contact.phones}
                editable={editable}
                make={() => ({ label: 'School office', number: '+' })}
                onChange={(phones) => setContact({ ...contact, phones })}
                render={(row, set, i) => (
                  <>
                    <TextField
                      label="Label"
                      value={row.label}
                      maxLength={40}
                      onChange={(label) => set({ ...row, label })}
                    />
                    <TextField
                      label="Number"
                      type="tel"
                      value={row.number}
                      path={`contact.phones.${i}.number`}
                      hint="International format: a plus sign, the country code and the number, without spaces."
                      onChange={(n) => set({ ...row, number: n.replace(/\s/g, '') })}
                    />
                  </>
                )}
              />
              <Rows
                title="Email addresses"
                noun="email address"
                max={6}
                items={contact.emails}
                editable={editable}
                make={() => ({ label: 'School office', address: '' })}
                onChange={(emails) => setContact({ ...contact, emails })}
                render={(row, set, i) => (
                  <>
                    <TextField
                      label="Label"
                      value={row.label}
                      maxLength={40}
                      onChange={(label) => set({ ...row, label })}
                    />
                    <TextField
                      label="Address"
                      type="email"
                      value={row.address}
                      path={`contact.emails.${i}.address`}
                      onChange={(address) => set({ ...row, address })}
                    />
                  </>
                )}
              />
              <TextAreaField
                label="Postal and street address"
                value={contact.address}
                maxLength={300}
                onChange={(address) => setContact({ ...contact, address })}
              />
              <Rows
                title="Opening hours"
                noun="line"
                max={7}
                items={contact.hours}
                editable={editable}
                make={() => ({ days: 'Monday to Friday', times: '8:00 am to 5:00 pm' })}
                onChange={(hours) => setContact({ ...contact, hours })}
                render={(row, set) => (
                  <>
                    <TextField
                      label="Days"
                      value={row.days}
                      maxLength={40}
                      onChange={(days) => set({ ...row, days })}
                    />
                    <TextField
                      label="Times"
                      value={row.times}
                      maxLength={40}
                      onChange={(times) => set({ ...row, times })}
                    />
                  </>
                )}
              />
              <Rows
                title="Enquiry subjects"
                noun="subject"
                max={12}
                items={contact.enquirySubjects.map((v) => ({ v }))}
                editable={editable}
                make={() => ({ v: '' })}
                onChange={(rows) =>
                  setContact({ ...contact, enquirySubjects: rows.map((r) => r.v) })
                }
                render={(row, set, i) => (
                  <TextField
                    label="Subject"
                    value={row.v}
                    maxLength={60}
                    path={`contact.enquirySubjects.${i}`}
                    onChange={(v) => set({ v })}
                  />
                )}
              />
              {saveBar(() => void save(ContactConfig, contact, updateContact, 'contact'))}
            </>
          ) : tab === 'locale' ? (
            <>
              <SelectField
                label="Time zone"
                value={locale.timezone}
                path="locale.timezone"
                hint="Dates and times on the website and in the admin area use this time zone."
                onChange={(timezone) => setLocale({ ...locale, timezone })}
                options={[...new Set([locale.timezone, ...TIME_ZONES])].map((z) => ({
                  value: z,
                  label: z.replace(/_/g, ' '),
                }))}
              />
              <SelectField
                label="How dates are written"
                value={locale.dateFormat}
                onChange={(dateFormat) => setLocale({ ...locale, dateFormat })}
                options={DATE_FORMATS.map((f) => ({ value: f, label: DATE_LABELS[f] }))}
              />
              {saveBar(() => void save(Locale, locale, updateLocale, 'locale'))}
            </>
          ) : (
            <>
              <SwitchField
                label="Pages need approval before they go live"
                checked={features.contentApproval}
                hint="When on, only approvers (such as the head teacher) can publish. Others send pages for approval."
                onChange={(contentApproval) => setFeatures({ ...features, contentApproval })}
              />
              <SwitchField
                label="Families can track their application"
                checked={features.admissionsTracking}
                hint="Used once online admissions are set up."
                onChange={(admissionsTracking) => setFeatures({ ...features, admissionsTracking })}
              />
              <SwitchField
                label="All administrators must use two-step sign-in"
                checked={features.mfaRequiredForAdmins}
                hint="Super Administrators and admissions staff always use it. This extends it to everyone with admin access."
                onChange={(mfaRequiredForAdmins) =>
                  setFeatures({ ...features, mfaRequiredForAdmins })
                }
              />
              <SwitchField
                label="Show “Website by Altrastate” in the footer"
                checked={features.showAltrastateCredit}
                onChange={(showAltrastateCredit) =>
                  setFeatures({ ...features, showAltrastateCredit })
                }
              />
              {saveBar(() => void save(Features, features, updateFeatures, 'features'))}
            </>
          )}
        </div>
      </div>
    </EditorEnvContext.Provider>
  );
}

/** A short list of rows (phones, emails, opening hours) with Add and Remove. */
function Rows<T>({
  title,
  noun,
  items,
  max,
  make,
  onChange,
  render,
  editable,
}: {
  title: string;
  noun: string;
  items: T[];
  max: number;
  make: () => T;
  onChange: (next: T[]) => void;
  render: (row: T, set: (v: T) => void, index: number) => ReactNode;
  editable: boolean;
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">{title}</legend>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : null}
      {items.map((row, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
          <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
            {render(row, (v) => onChange(items.map((x, j) => (j === i ? v : x))), i)}
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={!editable}
            aria-label={`Remove ${noun} ${i + 1}`}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!editable || items.length >= max}
        onClick={() => onChange([...items, make()])}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add a {noun}
      </Button>
    </fieldset>
  );
}
