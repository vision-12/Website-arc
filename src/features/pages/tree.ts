/**
 * The page tree and the moves available from it (plan P4-F: keyboard "Move up / down / in / out"
 * and drag both become one movePage(parentId, position) call). Pure and client-safe.
 */
export interface TreeRow {
  id: string;
  parentId: string | null;
  title: string;
  navOrder: number;
  isSystem: boolean;
}

export interface TreeNode<R extends TreeRow = TreeRow> {
  row: R;
  depth: number;
  children: TreeNode<R>[];
}

export const MAX_DEPTH = 3;

const order = <R extends TreeRow>(a: TreeNode<R>, b: TreeNode<R>) =>
  a.row.navOrder - b.row.navOrder || a.row.title.localeCompare(b.row.title, 'en-GB');

export function buildTree<R extends TreeRow>(rows: readonly R[]): TreeNode<R>[] {
  const nodes = new Map<string, TreeNode<R>>(
    rows.map((row) => [row.id, { row, depth: 1, children: [] }]),
  );
  const roots: TreeNode<R>[] = [];
  for (const node of nodes.values()) {
    const parent = node.row.parentId ? nodes.get(node.row.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const settle = (list: TreeNode<R>[], depth: number) => {
    list.sort(order);
    for (const node of list) {
      node.depth = depth;
      settle(node.children, depth + 1);
    }
  };
  settle(roots, 1);
  return roots;
}

/** Levels in a subtree, counting the node itself (a leaf is 1). */
export function subtreeHeight(node: TreeNode): number {
  return 1 + Math.max(0, ...node.children.map(subtreeHeight));
}

export interface MoveTarget {
  parentId: string | null;
  position: number;
}

export interface Moves {
  up?: MoveTarget;
  down?: MoveTarget;
  /** Under the sibling above, as its last sub-page. */
  in?: MoveTarget & { parentTitle: string };
  /** Out to the parent's level, just after the parent. */
  out?: MoveTarget & { parentTitle: string };
}

interface Located<R extends TreeRow> {
  node: TreeNode<R>;
  siblings: TreeNode<R>[];
  index: number;
  parent: TreeNode<R> | null;
  grandSiblings: TreeNode<R>[] | null;
}

function locate<R extends TreeRow>(
  roots: TreeNode<R>[],
  id: string,
  parent: TreeNode<R> | null = null,
  parentSiblings: TreeNode<R>[] | null = null,
): Located<R> | null {
  const siblings = parent ? parent.children : roots;
  for (const [index, node] of siblings.entries()) {
    if (node.row.id === id) return { node, siblings, index, parent, grandSiblings: parentSiblings };
    const found = locate(roots, id, node, siblings);
    if (found) return found;
  }
  return null;
}

export function movesFor<R extends TreeRow>(roots: TreeNode<R>[], id: string): Moves {
  const at = locate(roots, id);
  if (!at) return {};
  const { node, siblings, index, parent, grandSiblings } = at;
  const parentId = parent?.row.id ?? null;
  const moves: Moves = {};
  if (index > 0) moves.up = { parentId, position: index - 1 };
  if (index < siblings.length - 1) moves.down = { parentId, position: index + 1 };
  if (node.row.isSystem) return moves; // system pages keep their place in the tree
  const above = siblings[index - 1];
  if (above && above.depth + subtreeHeight(node) <= MAX_DEPTH) {
    moves.in = {
      parentId: above.row.id,
      position: above.children.length,
      parentTitle: above.row.title,
    };
  }
  if (parent && grandSiblings) {
    const parentIndex = grandSiblings.indexOf(parent);
    moves.out = {
      parentId: parent.row.parentId,
      position: parentIndex + 1,
      parentTitle: parent.row.title,
    };
  }
  return moves;
}

/** Pages a new page may go under: anything above the deepest level. */
export function parentOptions<R extends TreeRow>(
  roots: TreeNode<R>[],
): { id: string; label: string }[] {
  const out: { id: string; label: string }[] = [];
  const walk = (list: TreeNode<R>[]) => {
    for (const node of list) {
      if (node.depth < MAX_DEPTH) {
        out.push({ id: node.row.id, label: `${'— '.repeat(node.depth - 1)}${node.row.title}` });
        walk(node.children);
      }
    }
  };
  walk(roots);
  return out;
}
