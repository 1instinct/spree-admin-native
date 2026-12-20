import type { AdminField } from './admin-resource';

/**
 * Gem 0.8 block content fields (`r.field :content, :blocks`): a JSON column holding a block
 * document, the shape Editor.js saves, so a host's web editor and the app share one column.
 *
 *   { "version": 1, "blocks": [{ "id": "a1b2", "type": "paragraph", "data": { "text": "Hi <b>there</b>" } }] }
 *
 * Inline text is HTML limited to INLINE_TAGS. Blocks of a type the app doesn't know are kept as
 * they are and shown as "Not editable here", never dropped.
 */

export const BLOCK_TYPES = [
  'paragraph',
  'heading',
  'list',
  'quote',
  'image',
  'gallery',
  'embed',
  'code',
  'divider',
  'callout',
  'table',
  'button',
  'product',
] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export interface Block {
  id: string;
  /** A BlockType, or another type the app keeps but can't edit. */
  type: string;
  data: Record<string, unknown>;
}

export interface BlockDocument {
  version: number;
  blocks: Block[];
}

/** Names and one-line descriptions for the insert menu. */
export const BLOCK_INFO: Record<BlockType, { label: string; description: string }> = {
  paragraph: { label: 'Text', description: 'A paragraph of writing' },
  heading: { label: 'Heading', description: 'A section title' },
  list: { label: 'List', description: 'Bullets or numbered steps' },
  quote: { label: 'Quote', description: 'A pull quote with its source' },
  image: { label: 'Image', description: 'A photo with a caption' },
  gallery: { label: 'Gallery', description: 'Several photos in a grid' },
  embed: { label: 'Embed', description: 'A video, song, map or pen by its link' },
  code: { label: 'Code', description: 'Preformatted code' },
  divider: { label: 'Divider', description: 'A break between sections' },
  callout: { label: 'Callout', description: 'A boxed note, tip or warning' },
  table: { label: 'Table', description: 'Rows and columns' },
  button: { label: 'Button', description: 'A link styled as a button' },
  product: { label: 'Product', description: 'A product card from the store' },
};

export const isBlockType = (type: string): type is BlockType =>
  (BLOCK_TYPES as readonly string[]).includes(type);

/** Block types that hold text and can turn into one another without losing it. */
export const TEXT_BLOCK_TYPES = ['paragraph', 'heading', 'quote', 'callout'] as const;

/** The block types a field offers in its insert menu: its `options`, else all of them. */
export function blockTypesFor(field: Pick<AdminField, 'options'>): BlockType[] {
  const listed = (field.options ?? []).map((o) => String(o.value)).filter(isBlockType);
  return listed.length ? listed : [...BLOCK_TYPES];
}

let counter = 0;
/** A short id like Editor.js makes (10 characters), unique enough within a document. */
export function blockId(): string {
  counter = (counter + 1) % 1296;
  const random = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return `${random}${counter.toString(36).padStart(2, '0')}`;
}

/** A new, empty block of a type. */
export function newBlock(type: BlockType, id = blockId()): Block {
  const data: Record<BlockType, Record<string, unknown>> = {
    paragraph: { text: '' },
    heading: { text: '', level: 2 },
    list: { style: 'unordered', items: [''] },
    quote: { text: '', caption: '' },
    image: { url: '', alt: '', caption: '', width: 'normal' },
    gallery: { images: [], columns: 3 },
    embed: { service: '', source: '', embed: '', caption: '' },
    code: { code: '', language: '' },
    divider: {},
    callout: { title: '', message: '', tone: 'info' },
    table: {
      with_headings: true,
      content: [
        ['', ''],
        ['', ''],
      ],
    },
    button: { text: '', url: '', style: 'primary' },
    product: { slug: '' },
  };
  return { id, type, data: data[type] };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A field's value as a document: an object or JSON text in the contract's shape. Anything else is
 * an empty document; blocks without an id get one, and malformed blocks are left out.
 */
export function blockDocument(value: unknown): BlockDocument {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = raw.trim() ? JSON.parse(raw) : null;
    } catch {
      raw = null;
    }
  }
  if (!isObject(raw)) return { version: 1, blocks: [] };
  const blocks = Array.isArray(raw.blocks) ? raw.blocks : [];
  const seen = new Set<string>();
  const out: Block[] = [];
  for (const item of blocks) {
    if (!isObject(item) || typeof item.type !== 'string' || !item.type) continue;
    let id = typeof item.id === 'string' && item.id ? item.id : blockId();
    if (seen.has(id)) id = blockId();
    seen.add(id);
    out.push({ id, type: item.type, data: isObject(item.data) ? item.data : {} });
  }
  return { version: typeof raw.version === 'number' ? raw.version : 1, blocks: out };
}

export const isBlockDocument = (v: unknown): v is BlockDocument =>
  isObject(v) && Array.isArray(v.blocks) && typeof v.version === 'number';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** A block's text as plain words, for counts and summaries. */
export function blockPlainText(block: Block): string {
  const d = block.data;
  const parts: unknown[] = [];
  switch (block.type) {
    case 'paragraph':
    case 'heading':
      parts.push(d.text);
      break;
    case 'list':
      parts.push(...(Array.isArray(d.items) ? d.items : []));
      break;
    case 'quote':
      parts.push(d.text, d.caption);
      break;
    case 'callout':
      parts.push(d.title, d.message);
      break;
    case 'table':
      parts.push(...(Array.isArray(d.content) ? d.content.flat() : []));
      break;
    case 'image':
    case 'embed':
      parts.push(d.caption);
      break;
    case 'gallery':
      parts.push(...(Array.isArray(d.images) ? d.images.map((i) => (isObject(i) ? i.caption : '')) : []));
      break;
    case 'button':
      parts.push(d.text);
      break;
  }
  return parts
    .map((p) => (typeof p === 'string' ? parseInline(p).text : isObject(p) ? str(p.content) : ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "12 blocks · 840 words". */
export function blockSummary(doc: BlockDocument): { blocks: number; words: number; text: string } {
  const words = doc.blocks.map(blockPlainText).join(' ').split(/\s+/).filter(Boolean).length;
  const n = doc.blocks.length;
  const text = n
    ? `${n} ${n === 1 ? 'block' : 'blocks'} · ${words} ${words === 1 ? 'word' : 'words'}`
    : 'No content yet';
  return { blocks: n, words, text };
}

// ---------------------------------------------------------------------------------------------
// Inline text: HTML limited to a few tags, edited as plain text plus mark ranges.

export const MARK_TYPES = ['b', 'i', 'u', 's', 'code', 'mark', 'a', 'sup', 'sub'] as const;
export type MarkType = (typeof MARK_TYPES)[number];

/** A formatting range over `[start, end)` of the plain text. `href` only for links. */
export interface Mark {
  type: MarkType;
  start: number;
  end: number;
  href?: string | undefined;
}

/** Inline text as the editor holds it. `\n` stands for `<br>`. */
export interface RichText {
  text: string;
  marks: Mark[];
}

/** Tags the contract allows inline, and the aliases browsers write for them. */
export const INLINE_TAGS = [
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'strike',
  'code',
  'mark',
  'a',
  'br',
  'sup',
  'sub',
];
const ALIAS: Record<string, MarkType> = {
  b: 'b',
  strong: 'b',
  i: 'i',
  em: 'i',
  u: 'u',
  s: 's',
  del: 's',
  strike: 's',
  code: 'code',
  mark: 'mark',
  a: 'a',
  sup: 'sup',
  sub: 'sub',
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      if (code === 160) return ' ';
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

const escapeText = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (t: string) => escapeText(t).replace(/"/g, '&quot;');

/** A link the contract keeps: http(s), mailto, a site path or an #anchor. */
export function isSafeHref(href: string): boolean {
  return /^(?:https?:\/\/\S+|mailto:\S+|\/(?!\/)\S*|#\S*)$/i.test(href.trim());
}

/** Inline HTML as plain text and marks. Unknown tags are dropped and their text kept. */
export function parseInline(html: string | null | undefined): RichText {
  const source = html ?? '';
  let text = '';
  const marks: Mark[] = [];
  const open: { type: MarkType; start: number; href?: string | undefined; tag: string }[] = [];
  const tag = /<(\/?)([a-z0-9]+)\b([^>]*)>/gi;
  let last = 0;
  for (let m = tag.exec(source); m; m = tag.exec(source)) {
    text += decode(source.slice(last, m.index));
    last = m.index + m[0].length;
    const closing = m[1] === '/';
    const name = (m[2] ?? '').toLowerCase();
    if (name === 'br') {
      if (!closing) text += '\n';
      continue;
    }
    const type = ALIAS[name];
    if (!type) continue;
    if (!closing) {
      const href =
        type === 'a'
          ? decode(
              /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/i
                .exec(m[3] ?? '')
                ?.slice(1)
                .find((x) => x !== undefined) ?? '',
            )
          : undefined;
      open.push({ type, start: text.length, tag: name, ...(type === 'a' ? { href } : {}) });
    } else {
      const at = open.map((o) => o.tag).lastIndexOf(name);
      if (at < 0) continue;
      const [o] = open.splice(at, 1);
      if (!o) continue;
      if (o.type === 'a' && !(o.href && isSafeHref(o.href))) continue;
      marks.push({
        type: o.type,
        start: o.start,
        end: text.length,
        ...(o.type === 'a' ? { href: o.href } : {}),
      });
    }
  }
  text += decode(source.slice(last));
  for (const o of open) {
    if (o.type === 'a' && !(o.href && isSafeHref(o.href))) continue;
    marks.push({
      type: o.type,
      start: o.start,
      end: text.length,
      ...(o.type === 'a' ? { href: o.href } : {}),
    });
  }
  return { text, marks: normalizeMarks(marks, text.length) };
}

const sameMark = (a: Mark, b: Mark) => a.type === b.type && (a.type !== 'a' || a.href === b.href);

/** Marks clipped to the text, without empty ranges, and touching ranges of one kind merged. */
export function normalizeMarks(marks: readonly Mark[], length: number): Mark[] {
  const clipped = marks
    .map((m) => ({
      ...m,
      start: Math.max(0, Math.min(m.start, length)),
      end: Math.max(0, Math.min(m.end, length)),
    }))
    .filter((m) => m.end > m.start)
    .sort((a, b) => MARK_TYPES.indexOf(a.type) - MARK_TYPES.indexOf(b.type) || a.start - b.start);
  const out: Mark[] = [];
  for (const m of clipped) {
    const prev = out[out.length - 1];
    if (prev && sameMark(prev, m) && m.start <= prev.end) prev.end = Math.max(prev.end, m.end);
    else if (prev && prev.type === m.type && m.start < prev.end) {
      // Two links overlapping: the later one starts where the earlier ends.
      if (m.end > prev.end) out.push({ ...m, start: prev.end });
    } else out.push({ ...m });
  }
  return out;
}

/** One stretch of text with the same formatting, for rendering. */
export interface InlineRun {
  text: string;
  marks: MarkType[];
  href: string | null;
}

export function inlineRuns(rich: RichText): InlineRun[] {
  const cuts = new Set([0, rich.text.length]);
  for (const m of rich.marks) {
    cuts.add(m.start);
    cuts.add(m.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const runs: InlineRun[] = [];
  for (let k = 0; k < points.length - 1; k += 1) {
    const start = points[k] as number;
    const end = points[k + 1] as number;
    if (end <= start) continue;
    const active = rich.marks.filter((m) => m.start <= start && m.end >= end);
    runs.push({
      text: rich.text.slice(start, end),
      marks: active.map((m) => m.type),
      href: active.find((m) => m.type === 'a')?.href ?? null,
    });
  }
  return runs;
}

/** Plain text and marks back to the contract's inline HTML. */
export function serializeInline(rich: RichText): string {
  const marks = normalizeMarks(rich.marks, rich.text.length);
  const cuts = new Set([0, rich.text.length]);
  for (const m of marks) {
    cuts.add(m.start);
    cuts.add(m.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  let html = '';
  let stack: Mark[] = [];
  const openTag = (m: Mark) => (m.type === 'a' ? `<a href="${escapeAttr(m.href ?? '')}">` : `<${m.type}>`);
  for (let k = 0; k < points.length - 1; k += 1) {
    const start = points[k] as number;
    const end = points[k + 1] as number;
    const active = marks.filter((m) => m.start <= start && m.end >= end);
    // Keep the longest prefix of open tags that is still active, close the rest.
    let keep = 0;
    while (keep < stack.length && active.includes(stack[keep] as Mark)) keep += 1;
    for (let j = stack.length - 1; j >= keep; j -= 1) html += `</${(stack[j] as Mark).type}>`;
    stack = stack.slice(0, keep);
    // Open the rest, the longest-running first so fewer tags reopen later.
    const toOpen = active
      .filter((m) => !stack.includes(m))
      .sort((a, b) => b.end - a.end || MARK_TYPES.indexOf(a.type) - MARK_TYPES.indexOf(b.type));
    for (const m of toOpen) {
      html += openTag(m);
      stack.push(m);
    }
    html += escapeText(rich.text.slice(start, end)).replace(/\n/g, '<br>');
  }
  for (let j = stack.length - 1; j >= 0; j -= 1) html += `</${(stack[j] as Mark).type}>`;
  return html;
}

/** Marks that grow when text is typed at their end (not links or code). */
const EXTENDS = new Set<MarkType>(['b', 'i', 'u', 's', 'mark', 'sup', 'sub']);

/**
 * The text after an edit (from `onChangeText`), with the marks moved to follow it. The edit is
 * found by the common start and end of the old and new text, so typing, deleting and pasting all
 * work without knowing the selection. Text typed at the end of bold is bold; at a link's end, not.
 */
export function applyTextEdit(rich: RichText, next: string): RichText {
  const prev = rich.text;
  if (prev === next) return rich;
  let p = 0;
  const max = Math.min(prev.length, next.length);
  while (p < max && prev[p] === next[p]) p += 1;
  let s = 0;
  while (s < max - p && prev[prev.length - 1 - s] === next[next.length - 1 - s]) s += 1;
  const oldEnd = prev.length - s;
  const inserted = next.length - s - p;
  const delta = next.length - prev.length;
  const marks = rich.marks.map((m) => {
    const start = m.start < p ? m.start : m.start >= oldEnd ? m.start + delta : p;
    let end: number;
    if (m.end === p && oldEnd === p) end = EXTENDS.has(m.type) && inserted > 0 ? p + inserted : p;
    else if (m.end <= p) end = m.end;
    else if (m.end >= oldEnd) end = m.end + delta;
    else end = p + inserted;
    return { ...m, start: Math.min(start, end), end };
  });
  return { text: next, marks: normalizeMarks(marks, next.length) };
}

/** Whether `[start, end)` is entirely of a mark type (for a collapsed range, the mark around it). */
export function hasMark(rich: RichText, type: MarkType, start: number, end: number): boolean {
  if (end <= start) return rich.marks.some((m) => m.type === type && m.start < start && m.end >= start);
  let at = start;
  const ranges = rich.marks.filter((m) => m.type === type).sort((a, b) => a.start - b.start);
  for (const m of ranges) {
    if (m.start > at) break;
    if (m.end > at) at = m.end;
    if (at >= end) return true;
  }
  return at >= end;
}

/** Removes a mark type from `[start, end)`, splitting ranges that reach past it. */
export function removeMark(rich: RichText, type: MarkType, start: number, end: number): RichText {
  const marks: Mark[] = [];
  for (const m of rich.marks) {
    if (m.type !== type || m.end <= start || m.start >= end) {
      marks.push(m);
      continue;
    }
    if (m.start < start) marks.push({ ...m, end: start });
    if (m.end > end) marks.push({ ...m, start: end });
  }
  return { text: rich.text, marks: normalizeMarks(marks, rich.text.length) };
}

/** Adds a mark over `[start, end)`; a link replaces any link there. */
export function addMark(rich: RichText, type: MarkType, start: number, end: number, href?: string): RichText {
  if (end <= start) return rich;
  const base = type === 'a' ? removeMark(rich, 'a', start, end) : rich;
  const mark: Mark = { type, start, end, ...(type === 'a' ? { href: href ?? '' } : {}) };
  return { text: rich.text, marks: normalizeMarks([...base.marks, mark], rich.text.length) };
}

/** Bold on or off over a selection, the way a toolbar button does it. */
export function toggleMark(rich: RichText, type: MarkType, start: number, end: number): RichText {
  return hasMark(rich, type, start, end)
    ? removeMark(rich, type, start, end)
    : addMark(rich, type, start, end);
}

/** The part of the text in `[start, end)`, with its marks. */
export function sliceRich(rich: RichText, start: number, end = rich.text.length): RichText {
  const marks = rich.marks
    .filter((m) => m.end > start && m.start < end)
    .map((m) => ({ ...m, start: Math.max(m.start, start) - start, end: Math.min(m.end, end) - start }));
  const text = rich.text.slice(start, end);
  return { text, marks: normalizeMarks(marks, text.length) };
}

/** Two texts one after the other (joining a paragraph onto the one above). */
export function concatRich(a: RichText, b: RichText): RichText {
  const shift = a.text.length;
  const text = a.text + b.text;
  return {
    text,
    marks: normalizeMarks(
      [...a.marks, ...b.marks.map((m) => ({ ...m, start: m.start + shift, end: m.end + shift }))],
      text.length,
    ),
  };
}

/** The link around or across a selection, if any. */
export function linkAt(rich: RichText, start: number, end: number): Mark | null {
  return (
    rich.marks.find(
      (m) =>
        m.type === 'a' && (end > start ? m.start < end && m.end > start : m.start <= start && m.end >= start),
    ) ?? null
  );
}

// ---------------------------------------------------------------------------------------------
// Embeds: a page link (a YouTube watch page…) and the player URL a storefront frames.

export interface EmbedInfo {
  service: string;
  source: string;
  embed: string;
}

/**
 * The player for a page link the contract's hosts serve: YouTube, Vimeo, Spotify, SoundCloud,
 * CodePen and Google Maps embed links. null for anything else (the store would refuse it).
 */
export function embedFor(link: string): EmbedInfo | null {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const source = url.toString();
  const path = url.pathname.split('/').filter(Boolean);
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    const id =
      host === 'youtu.be'
        ? path[0]
        : path[0] === 'watch'
          ? url.searchParams.get('v')
          : path[0] === 'embed' || path[0] === 'shorts' || path[0] === 'live'
            ? path[1]
            : null;
    if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
    return { service: 'youtube', source, embed: `https://www.youtube.com/embed/${id}` };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = path.find((p) => /^\d+$/.test(p));
    return id ? { service: 'vimeo', source, embed: `https://player.vimeo.com/video/${id}` } : null;
  }
  if (host === 'open.spotify.com') {
    const parts = path[0] === 'embed' ? path.slice(1) : path;
    const [kind, id] = parts;
    if (!kind || !id || !/^(track|album|playlist|episode|show|artist)$/.test(kind)) return null;
    return { service: 'spotify', source, embed: `https://open.spotify.com/embed/${kind}/${id}` };
  }
  if (host === 'soundcloud.com') {
    return {
      service: 'soundcloud',
      source,
      embed: `https://w.soundcloud.com/player/?url=${encodeURIComponent(source)}`,
    };
  }
  if (host === 'codepen.io') {
    const at = path.indexOf('pen');
    const user = path[0];
    const id = at > 0 ? path[at + 1] : null;
    return user && id
      ? { service: 'codepen', source, embed: `https://codepen.io/${user}/embed/${id}` }
      : null;
  }
  if ((host === 'google.com' || host === 'maps.google.com') && url.pathname.startsWith('/maps/embed')) {
    return {
      service: 'gmaps',
      source,
      embed: `https://www.google.com/maps/embed${url.pathname.slice(11)}${url.search}`,
    };
  }
  return null;
}
