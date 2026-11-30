'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { useHydrated } from '@/hooks/use-hydrated';
import { createPage } from '../actions';
import type { PageTreeRow } from '../queries';
import { CreatePageInput } from '../schema';
import { buildTree, parentOptions } from '../tree';

export function NewPageDialog({
  open,
  onOpenChange,
  pages,
  defaultParentId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: PageTreeRow[];
  defaultParentId: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel="Close">
        <DialogHeader>
          <DialogTitle>New page</DialogTitle>
          <DialogDescription>
            It starts as a draft. Nobody sees it until you publish it.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <NewPageForm
            pages={pages}
            defaultParentId={defaultParentId}
            onCancel={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function NewPageForm({
  pages,
  defaultParentId,
  onCancel,
}: {
  pages: PageTreeRow[];
  defaultParentId: string | null;
  onCancel: () => void;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [title, setTitle] = useState('');
  const [parentId, setParentId] = useState(defaultParentId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const options = useMemo(() => parentOptions(buildTree(pages)), [pages]);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const parsed = CreatePageInput.safeParse({ title, parentId: parentId || null });
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? 'Give the page a title.');
          return;
        }
        start(async () => {
          const result = await createPage(parsed.data);
          if (result.ok) router.push(`/admin/pages/${result.data.id}` as Route);
          else setError(result.error.fieldErrors?.title?.[0] ?? result.error.message);
        });
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="new-page-title">Title</Label>
        <Input
          id="new-page-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-invalid={error ? true : undefined}
          {...(error ? { 'aria-describedby': 'new-page-error' } : {})}
        />
        {error ? (
          <p id="new-page-error" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="new-page-parent">Belongs under</Label>
        <NativeSelect
          id="new-page-parent"
          value={parentId}
          onChange={(e) => setParentId(e.target.value)}
        >
          <option value="">Nothing (a top-level page)</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!hydrated || pending}>
          {pending ? 'Creating…' : 'Create page'}
        </Button>
      </DialogFooter>
    </form>
  );
}
