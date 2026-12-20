import { describe, expect, it } from 'vitest';
import {
  addMark,
  applyTextEdit,
  BLOCK_TYPES,
  blockDocument,
  blockSummary,
  blockTypesFor,
  concatRich,
  embedFor,
  hasMark,
  inlineRuns,
  linkAt,
  newBlock,
  parseInline,
  serializeInline,
  sliceRich,
  toggleMark,
} from './admin-blocks';
import { AdminField } from './admin-resource';

describe('block fields', () => {
  it('is a known field type whose options pick the insert menu', () => {
    const field = AdminField.parse({
      name: 'content',
      type: 'blocks',
      rawType: 'blocks',
      label: 'Content',
      options: ['paragraph', 'heading', 'hologram'],
    });
    expect(field.type).toBe('blocks');
    expect(blockTypesFor(field)).toEqual(['paragraph', 'heading']);
    expect(blockTypesFor({ options: null })).toEqual([...BLOCK_TYPES]);
  });

  it('reads documents from objects or JSON text, keeping unknown block types', () => {
    const doc = blockDocument(
      JSON.stringify({
        version: 1,
        blocks: [
          { id: 'a', type: 'paragraph', data: { text: 'Hello' } },
          { id: 'a', type: 'hologram', data: { beam: 1 } },
          { type: 'divider' },
          'junk',
          { id: 'z', data: {} },
        ],
      }),
    );
    expect(doc.blocks.map((b) => b.type)).toEqual(['paragraph', 'hologram', 'divider']);
    expect(new Set(doc.blocks.map((b) => b.id)).size).toBe(3);
    expect(doc.blocks[2]?.data).toEqual({});
    expect(blockDocument(null)).toEqual({ version: 1, blocks: [] });
    expect(blockDocument('{nope')).toEqual({ version: 1, blocks: [] });
  });

  it('counts blocks and words across text blocks', () => {
    const doc = {
      version: 1,
      blocks: [
        { id: '1', type: 'heading', data: { text: 'Two words', level: 2 } },
        { id: '2', type: 'paragraph', data: { text: 'Three <b>more</b> words' } },
        { id: '3', type: 'list', data: { style: 'unordered', items: ['one', 'two'] } },
        { id: '4', type: 'table', data: { content: [['a b', 'c']] } },
        { id: '5', type: 'divider', data: {} },
      ],
    };
    expect(blockSummary(doc)).toMatchObject({ blocks: 5, words: 10, text: '5 blocks · 10 words' });
    expect(blockSummary({ version: 1, blocks: [] }).text).toBe('No content yet');
  });

  it('makes empty blocks of every type', () => {
    for (const type of BLOCK_TYPES) {
      const block = newBlock(type);
      expect(block.type).toBe(type);
      expect(block.id).toMatch(/^[a-z0-9]{10}$/);
    }
    expect(newBlock('heading').data).toEqual({ text: '', level: 2 });
  });
});

describe('inline text', () => {
  it('parses the inline subset, aliases and entities', () => {
    const rich = parseInline(
      'Hi <strong>bold <em>both</em></strong> &amp; <a href="https://example.com">link</a><br>next',
    );
    expect(rich.text).toBe('Hi bold both & link\nnext');
    expect(rich.marks).toEqual([
      { type: 'b', start: 3, end: 12 },
      { type: 'i', start: 8, end: 12 },
      { type: 'a', start: 15, end: 19, href: 'https://example.com' },
    ]);
  });

  it('drops unsafe links and unknown tags, keeping their text', () => {
    const rich = parseInline('<span>a</span> <a href="javascript:alert(1)">b</a> <script>c</script>');
    expect(rich).toEqual({ text: 'a b c', marks: [] });
  });

  it('round-trips through HTML with valid nesting', () => {
    const html =
      'Hi <b>bold <i>both</i></b><i> italic</i> &lt;tag&gt; <a href="/about?a=1&amp;b=2">link</a><br>x';
    const rich = parseInline(html);
    const out = serializeInline(rich);
    expect(parseInline(out)).toEqual(rich);
    expect(out).toBe(
      'Hi <b>bold <i>both</i></b><i> italic</i> &lt;tag&gt; <a href="/about?a=1&amp;b=2">link</a><br>x',
    );
  });

  it('splits text into runs for rendering', () => {
    const runs = inlineRuns(parseInline('a<b>b<i>c</i></b>d'));
    expect(runs.map((r) => [r.text, r.marks])).toEqual([
      ['a', []],
      ['b', ['b']],
      ['c', ['b', 'i']],
      ['d', []],
    ]);
  });

  it('moves marks with typing, deleting and pasting', () => {
    const rich = parseInline('one <b>two</b> three');
    // Typing inside bold stays bold.
    expect(serializeInline(applyTextEdit(rich, 'one twXo three'))).toBe('one <b>twXo</b> three');
    // Typing at the end of bold extends it.
    expect(serializeInline(applyTextEdit(rich, 'one twos three'))).toBe('one <b>twos</b> three');
    // Typing before bold doesn't.
    expect(serializeInline(applyTextEdit(rich, 'one Xtwo three'))).toBe('one X<b>two</b> three');
    // Deleting all of it removes the mark.
    expect(serializeInline(applyTextEdit(rich, 'one  three'))).toBe('one  three');
    // Deleting across its start keeps the rest.
    expect(serializeInline(applyTextEdit(rich, 'onwo three'))).toBe('on<b>wo</b> three');
    // Pasting before shifts it.
    expect(serializeInline(applyTextEdit(rich, 'pasted one two three'))).toBe('pasted one <b>two</b> three');
  });

  it("doesn't grow links or code by typing at their end", () => {
    const rich = parseInline('<a href="/x">go</a> and <code>x</code>');
    expect(serializeInline(applyTextEdit(rich, 'gone and x'))).toBe(
      '<a href="/x">go</a>ne and <code>x</code>',
    );
    expect(serializeInline(applyTextEdit(rich, 'go and xy'))).toBe('<a href="/x">go</a> and <code>x</code>y');
  });

  it('toggles marks over a selection', () => {
    const rich = parseInline('make this bold');
    const on = toggleMark(rich, 'b', 5, 9);
    expect(serializeInline(on)).toBe('make <b>this</b> bold');
    expect(hasMark(on, 'b', 5, 9)).toBe(true);
    expect(hasMark(on, 'b', 4, 9)).toBe(false);
    const wider = toggleMark(on, 'b', 0, 14);
    expect(serializeInline(wider)).toBe('<b>make this bold</b>');
    expect(serializeInline(toggleMark(wider, 'b', 5, 9))).toBe('<b>make </b>this<b> bold</b>');
  });

  it('adds and finds links, replacing an overlapping one', () => {
    const rich = addMark(
      parseInline('read <a href="/a">the docs</a>'),
      'a',
      5,
      13,
      'https://example.com/docs',
    );
    expect(serializeInline(rich)).toBe('read <a href="https://example.com/docs">the docs</a>');
    expect(linkAt(rich, 7, 7)?.href).toBe('https://example.com/docs');
    expect(linkAt(rich, 1, 2)).toBeNull();
  });
});

describe('splitting and joining', () => {
  it('splits a paragraph at the cursor and joins it back', () => {
    const rich = parseInline('one <b>two three</b> four');
    const left = sliceRich(rich, 0, 8);
    const right = sliceRich(rich, 8);
    expect(serializeInline(left)).toBe('one <b>two </b>');
    expect(serializeInline(right)).toBe('<b>three</b> four');
    expect(serializeInline(concatRich(left, right))).toBe('one <b>two three</b> four');
  });
});

describe('embeds', () => {
  it('turns page links into player links for the allowed hosts', () => {
    expect(embedFor('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toMatchObject({
      service: 'youtube',
      embed: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
    });
    expect(embedFor('https://youtu.be/dQw4w9WgXcQ')?.embed).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(embedFor('https://vimeo.com/76979871')?.embed).toBe('https://player.vimeo.com/video/76979871');
    expect(embedFor('https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3')?.embed).toBe(
      'https://open.spotify.com/embed/album/1DFixLWuPkv3KT3TnV35m3',
    );
    expect(embedFor('https://codepen.io/someone/pen/abcDEF')?.embed).toBe(
      'https://codepen.io/someone/embed/abcDEF',
    );
    expect(embedFor('https://soundcloud.com/artist/track')?.embed).toBe(
      'https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Ftrack',
    );
  });

  it('refuses other links', () => {
    expect(embedFor('https://example.com/video')).toBeNull();
    expect(embedFor('not a url')).toBeNull();
    expect(embedFor('https://www.youtube.com/feed')).toBeNull();
  });
});
