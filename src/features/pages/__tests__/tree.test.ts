import { describe, expect, it } from 'vitest';
import { buildTree, movesFor, parentOptions, subtreeHeight, type TreeRow } from '../tree';

const row = (id: string, parentId: string | null, navOrder: number, isSystem = false): TreeRow => ({
  id,
  parentId,
  title: id.toUpperCase(),
  navOrder,
  isSystem,
});

// a ─ a1 ─ a1x
//   └ a2
// b
// c (system)
const rows = [
  row('b', null, 1),
  row('a', null, 0),
  row('a2', 'a', 1),
  row('a1', 'a', 0),
  row('a1x', 'a1', 0),
  row('c', null, 2, true),
];

describe('buildTree', () => {
  it('nests pages and sorts siblings by their order', () => {
    const tree = buildTree(rows);
    expect(tree.map((n) => n.row.id)).toEqual(['a', 'b', 'c']);
    expect(tree[0]?.children.map((n) => n.row.id)).toEqual(['a1', 'a2']);
    expect(tree[0]?.children[0]?.children[0]?.depth).toBe(3);
  });

  it('treats a page whose parent is missing as top level', () => {
    expect(buildTree([row('orphan', 'gone', 0)])[0]?.depth).toBe(1);
  });

  it('measures subtree height', () => {
    const tree = buildTree(rows);
    expect(subtreeHeight(tree[0]!)).toBe(3);
    expect(subtreeHeight(tree[1]!)).toBe(1);
  });
});

describe('movesFor', () => {
  const tree = buildTree(rows);

  it('offers up and down among siblings', () => {
    expect(movesFor(tree, 'b')).toMatchObject({
      up: { parentId: null, position: 0 },
      down: { parentId: null, position: 2 },
    });
    expect(movesFor(tree, 'a').up).toBeUndefined();
  });

  it('moves a page into the one above, as its last sub-page', () => {
    expect(movesFor(tree, 'b').in).toEqual({ parentId: 'a', position: 2, parentTitle: 'A' });
  });

  it('never nests deeper than three levels', () => {
    // a2 under a1 would put a2 at level 3: allowed. a1 (with a child) under nothing above: none.
    expect(movesFor(tree, 'a2').in).toEqual({ parentId: 'a1', position: 1, parentTitle: 'A1' });
    const deep = buildTree([
      row('p', null, 0),
      row('q', null, 1),
      row('q1', 'q', 0),
      row('q2', 'q1', 0),
    ]);
    expect(movesFor(deep, 'q').in).toBeUndefined();
  });

  it('moves a page out to just after its parent', () => {
    expect(movesFor(tree, 'a1x').out).toEqual({ parentId: 'a', position: 1, parentTitle: 'A1' });
    expect(movesFor(tree, 'a1').out).toEqual({ parentId: null, position: 1, parentTitle: 'A' });
  });

  it('only reorders system pages', () => {
    expect(movesFor(tree, 'c')).toEqual({ up: { parentId: null, position: 1 } });
  });
});

describe('parentOptions', () => {
  it('lists pages above the deepest level, indented', () => {
    expect(parentOptions(buildTree(rows)).map((o) => o.label)).toEqual([
      'A',
      '— A1',
      '— A2',
      'B',
      'C',
    ]);
  });
});
