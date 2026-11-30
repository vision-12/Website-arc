'use client';
import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { FileText, GripVertical, MoreHorizontal } from 'lucide-react';
import { EmptyState } from '@/components/shared/empty-state';
import { StatusBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toast';
import { duplicatePage, movePage } from '../actions';
import type { PageTreeRow } from '../queries';
import { buildTree, movesFor, type MoveTarget, type TreeNode } from '../tree';
import { NewPageDialog } from './new-page-dialog';

export interface TreePermissions {
  create: boolean;
  edit: boolean;
  delete: boolean;
}

/**
 * The website's pages as a tree (spec §5.4 /admin/pages). Every move is available from the row's
 * menu (keyboard and screen-reader friendly, WCAG 2.5.7); drag reorders siblings on a mouse or pen.
 */
export function PagesTree({ pages, can }: { pages: PageTreeRow[]; can: TreePermissions }) {
  const router = useRouter();
  const [rows, setRows] = useState(pages);
  const [pending, start] = useTransition();
  const [newUnder, setNewUnder] = useState<string | null | undefined>(undefined);
  const [shown, setShown] = useState(pages);
  // New server data (after router.refresh) replaces the optimistic order.
  if (pages !== shown) {
    setShown(pages);
    setRows(pages);
  }
  const tree = useMemo(() => buildTree(rows), [rows]);

  const move = (row: PageTreeRow, target: MoveTarget, announce: string) =>
    start(async () => {
      const result = await movePage({
        id: row.id,
        version: row.version,
        parentId: target.parentId,
        position: target.position,
      });
      if (result.ok) {
        toast.success(announce);
        router.refresh();
      } else {
        toast.error(result.error.message);
        router.refresh();
      }
    });

  const duplicate = (row: PageTreeRow) =>
    start(async () => {
      const result = await duplicatePage({ id: row.id });
      if (result.ok) router.push(`/admin/pages/${result.data.id}` as Route);
      else toast.error(result.error.message);
    });

  if (rows.length === 0) {
    return (
      <>
        <EmptyState
          icon={FileText}
          title="No pages yet"
          description="Pages hold the information that rarely changes: About the school, fees, uniform, term dates. Start with one."
          action={
            can.create ? <Button onClick={() => setNewUnder(null)}>New page</Button> : undefined
          }
        />
        <NewPageDialog
          open={newUnder !== undefined}
          onOpenChange={(o) => !o && setNewUnder(undefined)}
          pages={rows}
          defaultParentId={newUnder ?? null}
        />
      </>
    );
  }

  return (
    <div aria-busy={pending}>
      {can.create ? (
        <div className="mb-4">
          <Button onClick={() => setNewUnder(null)}>New page</Button>
        </div>
      ) : null}
      <Branch
        nodes={tree}
        roots={tree}
        can={can}
        busy={pending}
        onMove={move}
        onReorder={(row, position) => {
          // Optimistic: show the new order at once; the server confirms and refreshes.
          setRows((list) => {
            const siblings = list
              .filter((r) => r.parentId === row.parentId && r.id !== row.id)
              .sort((a, b) => a.navOrder - b.navOrder);
            siblings.splice(position, 0, row);
            const order = new Map(siblings.map((r, i) => [r.id, i]));
            return list.map((r) =>
              order.has(r.id) ? { ...r, navOrder: order.get(r.id) ?? r.navOrder } : r,
            );
          });
          move(row, { parentId: row.parentId, position }, 'Order changed');
        }}
        onNewChild={(id) => setNewUnder(id)}
        onDuplicate={duplicate}
      />
      <NewPageDialog
        open={newUnder !== undefined}
        onOpenChange={(o) => !o && setNewUnder(undefined)}
        pages={rows}
        defaultParentId={newUnder ?? null}
      />
    </div>
  );
}

function Branch({
  nodes,
  roots,
  can,
  busy,
  onMove,
  onReorder,
  onNewChild,
  onDuplicate,
}: {
  nodes: TreeNode<PageTreeRow>[];
  roots: TreeNode<PageTreeRow>[];
  can: TreePermissions;
  busy: boolean;
  onMove: (row: PageTreeRow, target: MoveTarget, announce: string) => void;
  onReorder: (row: PageTreeRow, position: number) => void;
  onNewChild: (id: string) => void;
  onDuplicate: (row: PageTreeRow) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );
  const ids = nodes.map((n) => n.row.id);
  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    const node = nodes[from];
    if (node && to >= 0) onReorder(node.row, to);
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className={nodes[0]?.depth === 1 ? 'divide-y rounded-lg border bg-card' : 'border-t'}>
          {nodes.map((node) => (
            <TreeItem
              key={node.row.id}
              node={node}
              roots={roots}
              can={can}
              busy={busy}
              onMove={onMove}
              onReorder={onReorder}
              onNewChild={onNewChild}
              onDuplicate={onDuplicate}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function TreeItem({
  node,
  roots,
  can,
  busy,
  onMove,
  onReorder,
  onNewChild,
  onDuplicate,
}: {
  node: TreeNode<PageTreeRow>;
  roots: TreeNode<PageTreeRow>[];
  can: TreePermissions;
  busy: boolean;
  onMove: (row: PageTreeRow, target: MoveTarget, announce: string) => void;
  onReorder: (row: PageTreeRow, position: number) => void;
  onNewChild: (id: string) => void;
  onDuplicate: (row: PageTreeRow) => void;
}) {
  const { row } = node;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
    disabled: !can.edit || busy,
  });
  const moves = movesFor(roots, row.id);
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={isDragging ? 'relative z-10 bg-card shadow-lg' : undefined}
    >
      <div
        className="flex items-center gap-2 px-3 py-2"
        style={{ paddingLeft: `${(node.depth - 1) * 1.5 + 0.75}rem` }}
      >
        {can.edit ? (
          <button
            type="button"
            className="hidden size-9 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-accent pointer-fine:inline-flex"
            aria-label={`Drag to reorder ${row.title}`}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <Link href={`/admin/pages/${row.id}` as Route} className="font-medium hover:underline">
            {row.title}
          </Link>
          <p className="truncate text-xs text-muted-foreground">{row.path}</p>
        </div>
        <div className="hidden shrink-0 items-center gap-2 sm:flex">
          {row.hasChanges && row.status === 'published' ? (
            <Badge variant="outline">
              {row.changesSubmitted ? 'Changes waiting for approval' : 'Unpublished changes'}
            </Badge>
          ) : null}
          <StatusBadge status={row.status} />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Actions for ${row.title}`}
              disabled={busy}
            >
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={`/admin/pages/${row.id}` as Route}>Edit</Link>
            </DropdownMenuItem>
            {can.create && node.depth < 3 ? (
              <DropdownMenuItem onSelect={() => onNewChild(row.id)}>
                Add a sub-page
              </DropdownMenuItem>
            ) : null}
            {can.create ? (
              <DropdownMenuItem onSelect={() => onDuplicate(row)}>Duplicate</DropdownMenuItem>
            ) : null}
            {can.edit && (moves.up || moves.down || moves.in || moves.out) ? (
              <DropdownMenuSeparator />
            ) : null}
            {can.edit && moves.up ? (
              <DropdownMenuItem onSelect={() => moves.up && onReorder(row, moves.up.position)}>
                Move up
              </DropdownMenuItem>
            ) : null}
            {can.edit && moves.down ? (
              <DropdownMenuItem onSelect={() => moves.down && onReorder(row, moves.down.position)}>
                Move down
              </DropdownMenuItem>
            ) : null}
            {can.edit && moves.in ? (
              <DropdownMenuItem
                onSelect={() =>
                  moves.in && onMove(row, moves.in, `Moved under “${moves.in.parentTitle}”`)
                }
              >
                Move under “{moves.in.parentTitle}”
              </DropdownMenuItem>
            ) : null}
            {can.edit && moves.out ? (
              <DropdownMenuItem
                onSelect={() =>
                  moves.out && onMove(row, moves.out, `Moved out of “${moves.out.parentTitle}”`)
                }
              >
                Move out of “{moves.out.parentTitle}”
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {node.children.length > 0 ? (
        <Branch
          nodes={node.children}
          roots={roots}
          can={can}
          busy={busy}
          onMove={onMove}
          onReorder={onReorder}
          onNewChild={onNewChild}
          onDuplicate={onDuplicate}
        />
      ) : null}
    </li>
  );
}
