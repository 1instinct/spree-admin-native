import {
  type Block,
  type BlockDocument,
  type BlockType,
  blockId,
  newBlock,
  parseInline,
  type RichText,
  serializeInline,
} from '@instincts/spree-domain';

/** Document edits for the block editor. Each returns a new document; the input is never changed. */

export function insertBlock(doc: BlockDocument, index: number, block: Block): BlockDocument {
  const blocks = [...doc.blocks];
  blocks.splice(Math.max(0, Math.min(index, blocks.length)), 0, block);
  return { ...doc, blocks };
}

export function removeBlock(doc: BlockDocument, id: string): BlockDocument {
  return { ...doc, blocks: doc.blocks.filter((b) => b.id !== id) };
}

export function updateBlock(doc: BlockDocument, id: string, data: Record<string, unknown>): BlockDocument {
  return {
    ...doc,
    blocks: doc.blocks.map((b) => (b.id === id ? { ...b, data: { ...b.data, ...data } } : b)),
  };
}

/** Moves a block to `to`, counted among the other blocks (0 is the top). */
export function moveBlock(doc: BlockDocument, id: string, to: number): BlockDocument {
  const from = doc.blocks.findIndex((b) => b.id === id);
  if (from < 0) return doc;
  const rest = doc.blocks.filter((b) => b.id !== id);
  const at = Math.max(0, Math.min(to, rest.length));
  if (at === from) return doc;
  rest.splice(at, 0, doc.blocks[from] as Block);
  return { ...doc, blocks: rest };
}

export function duplicateBlock(doc: BlockDocument, id: string): BlockDocument {
  const at = doc.blocks.findIndex((b) => b.id === id);
  if (at < 0) return doc;
  const copy = JSON.parse(JSON.stringify(doc.blocks[at])) as Block;
  return insertBlock(doc, at + 1, { ...copy, id: blockId() });
}

/** A text block's main text, as inline HTML. */
export function mainText(block: Block): string {
  const d = block.data;
  if (block.type === 'callout') return typeof d.message === 'string' ? d.message : '';
  if (block.type === 'list') return Array.isArray(d.items) ? d.items.map(String).join('<br>') : '';
  return typeof d.text === 'string' ? d.text : '';
}

/**
 * Turns a text block into another text type (paragraph, heading, quote, callout, list), keeping
 * its text; a list's items join with line breaks and a paragraph's lines become items.
 */
export function convertBlock(doc: BlockDocument, id: string, type: BlockType): BlockDocument {
  return {
    ...doc,
    blocks: doc.blocks.map((b) => {
      if (b.id !== id || b.type === type) return b;
      const text = mainText(b);
      const fresh = newBlock(type, b.id);
      if (type === 'callout') return { ...fresh, data: { ...fresh.data, message: text } };
      if (type === 'list') {
        const items = text.split(/<br\s*\/?>/i).filter((i) => i.trim() !== '');
        return { ...fresh, data: { ...fresh.data, items: items.length ? items : [''] } };
      }
      return { ...fresh, data: { ...fresh.data, text } };
    }),
  };
}

/** Return in a paragraph: the text after the cursor moves to a new paragraph below. */
export function splitBlock(
  doc: BlockDocument,
  id: string,
  left: RichText,
  right: RichText,
): { doc: BlockDocument; newId: string } {
  const at = doc.blocks.findIndex((b) => b.id === id);
  const fresh = newBlock('paragraph');
  const updated = updateBlock(doc, id, { text: serializeInline(left) });
  return {
    doc: insertBlock(updated, at + 1, { ...fresh, data: { text: serializeInline(right) } }),
    newId: fresh.id,
  };
}

/**
 * Backspace at the start of a text block: joins it onto the text block above (paragraph, heading
 * or quote), or removes it when it is empty. Returns where the cursor goes, or null for no change.
 */
export function mergeIntoPrevious(
  doc: BlockDocument,
  id: string,
): { doc: BlockDocument; focusId: string; cursor: number } | null {
  const at = doc.blocks.findIndex((b) => b.id === id);
  const block = doc.blocks[at];
  const prev = doc.blocks[at - 1];
  if (!block || !prev) return null;
  const text = parseInline(mainText(block));
  if (['paragraph', 'heading', 'quote'].includes(prev.type)) {
    const before = parseInline(typeof prev.data.text === 'string' ? prev.data.text : '');
    const joined = serializeInline({
      text: before.text + text.text,
      marks: [
        ...before.marks,
        ...text.marks.map((m) => ({
          ...m,
          start: m.start + before.text.length,
          end: m.end + before.text.length,
        })),
      ],
    });
    return {
      doc: removeBlock(updateBlock(doc, prev.id, { text: joined }), id),
      focusId: prev.id,
      cursor: before.text.length,
    };
  }
  if (text.text === '') return { doc: removeBlock(doc, id), focusId: prev.id, cursor: -1 };
  return null;
}

/** Where a dragged block lands: how many other blocks sit above the middle of where it is now. */
export function dropIndex(
  ids: readonly string[],
  id: string,
  layouts: ReadonlyMap<string, { y: number; height: number }>,
  dy: number,
): number {
  const box = layouts.get(id);
  if (!box) return Math.max(0, ids.indexOf(id));
  const middle = box.y + box.height / 2 + dy;
  let count = 0;
  for (const other of ids) {
    if (other === id) continue;
    const row = layouts.get(other);
    if (row && row.y + row.height / 2 < middle) count += 1;
  }
  return count;
}
