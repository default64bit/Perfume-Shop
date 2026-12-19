import type { Editor } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";

/** Move the top-level block that starts at `pos` one place up (`-1`) or down (`1`); false at either end. */
export function moveTopLevelNode(editor: Editor, pos: number, direction: -1 | 1): boolean {
  const { doc, tr } = editor.state;
  const blocks: Array<{ node: (typeof doc)["firstChild"] & object; offset: number }> = [];
  doc.forEach((node, offset) => blocks.push({ node, offset }));
  const index = blocks.findIndex((block) => block.offset === pos);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= blocks.length) return false;
  const nodes = blocks.map((block) => block.node);
  [nodes[index], nodes[target]] = [nodes[target]!, nodes[index]!];
  tr.replaceWith(0, doc.content.size, Fragment.fromArray(nodes));
  const movedPos = nodes.slice(0, target).reduce((sum, node) => sum + node.nodeSize, 0);
  tr.setSelection(NodeSelection.create(tr.doc, movedPos));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
  return true;
}

/** Remove the top-level block that starts at `pos`; the document keeps its required empty paragraph. */
export function removeTopLevelNode(editor: Editor, pos: number): boolean {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return false;
  editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize).scrollIntoView());
  editor.view.focus();
  return true;
}

/** Position right after the top-level block holding the selection (or the selection end when there is none). */
export function insertionPos(editor: Editor): number {
  const { $to, to } = editor.state.selection;
  return $to.depth >= 1 ? $to.after(1) : to;
}

/** Every `perfumeId` of a `perfumeCard` block in the document, in order. */
export function perfumeCardIds(editor: Editor): string[] {
  const ids: string[] = [];
  editor.state.doc.forEach((node) => {
    if (node.type.name === "perfumeCard") ids.push(node.attrs.perfumeId as string);
  });
  return ids;
}

export function countBlocks(editor: Editor, type: string): number {
  let count = 0;
  editor.state.doc.forEach((node) => {
    if (node.type.name === type) count += 1;
  });
  return count;
}
