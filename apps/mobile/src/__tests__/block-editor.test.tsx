import type { Session } from '@instincts/spree-api';
import type { AdminRecord, AdminResource, BlockDocument } from '@instincts/spree-domain';
import {
  type GemAdminResource,
  mapGemResource,
  unsupportedCustomers,
  unsupportedProducts,
} from '@instincts/spree-sdk';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { changedValues, displayValue, draftsFor, payload } from '@/admin-types/values';
import RecordScreen from '@/app/(tabs)/more/admin/[key]/[id]';
import BlocksRoute from '@/app/(tabs)/more/admin/blocks';
import { AppThemeProvider } from '@/theme/theme';
import { ApiProvider } from '@/trpc/trpc';

/** Block content fields (gem 0.8): the form's summary and the full-screen block editor. */
const mockBack = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: {
    back: () => mockBack(),
    push: (...a: unknown[]) => mockPush(...a),
    replace: jest.fn(),
    dismissTo: jest.fn(),
  },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
}));
jest.mock('@/session/session', () => ({
  useCan: () => () => true,
  useSession: () => ({ state: { store: null }, signOut: jest.fn() }),
}));

const GEM = '0.8.0';
const posts: GemAdminResource = {
  key: 'posts',
  label: 'Posts',
  singular: 'Post',
  group: 'Content',
  title_field: 'title',
  fields: [
    { name: 'title', type: 'string', label: 'Title', required: true },
    { name: 'content', type: 'blocks', label: 'Content', options: ['paragraph', 'heading', 'list', 'quote'] },
  ],
  create: true,
  update: true,
  destroy: true,
};
const types = [posts].map((t) => mapGemResource(t, GEM)).filter((t): t is AdminResource => t !== null);
const contentField = types[0]?.fields.find((f) => f.name === 'content');

const content = (): BlockDocument => ({
  version: 1,
  blocks: [
    { id: 'h1', type: 'heading', data: { text: 'Welcome', level: 2 } },
    { id: 'p1', type: 'paragraph', data: { text: 'Make this bold please' } },
    { id: 'x1', type: 'hologram', data: { beam: true } },
  ],
});
const rec = (values: Record<string, unknown>): AdminRecord => ({
  id: '5',
  title: 'Hello',
  subtitle: null,
  values,
  actions: [],
  can: { update: true, destroy: true },
  version: '3',
});

function setup() {
  const resources = {
    manifest: jest.fn(async () => ({ types, meta: { gemVersion: GEM } })),
    list: jest.fn(),
    get: jest.fn(async () => rec({ title: 'Hello', content: content() })),
    create: jest.fn(),
    update: jest.fn(async (_k: string, _id: string, values: Record<string, unknown>) =>
      rec({ title: 'Hello', ...values }),
    ),
    remove: jest.fn(),
    perform: jest.fn(),
    upload: jest.fn(),
    tree: jest.fn(),
    moveTree: jest.fn(),
  };
  const session = {
    probe: { baseUrl: 'https://shop.test', currency: 'USD', capabilities: ['admin.resources'] },
    adapter: {
      family: 'api-v1',
      orders: {},
      products: unsupportedProducts,
      customers: unsupportedCustomers,
      resources,
    },
  } as unknown as Session;
  const tree = (editing: boolean) => (
    <AppThemeProvider>
      <ApiProvider session={session}>
        <RecordScreen />
        {editing ? <BlocksRoute /> : null}
      </ApiProvider>
    </AppThemeProvider>
  );
  /** The record form, then (`openEditor`) the editor it pushed, with the form still mounted. */
  const ui = async () => {
    const view = await render(tree(false));
    await waitFor(() => expect(screen.getByText('3 blocks · 5 words')).toBeTruthy());
    const openEditor = async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Edit Content' }));
      mockParams = { ...mockParams, request: mockPush.mock.calls[0]?.[0].params.request as string };
      await view.rerender(tree(true));
    };
    return { view, openEditor };
  };
  const editorOnly = () =>
    render(
      <AppThemeProvider>
        <ApiProvider session={session}>
          <BlocksRoute />
        </ApiProvider>
      </AppThemeProvider>,
    );
  return { resources, ui, editorOnly };
}

beforeEach(() => {
  mockBack.mockClear();
  mockPush.mockClear();
  mockParams = {};
});

describe('block field values', () => {
  it('reads the document, sends it as an object and counts it for lists', () => {
    if (!contentField) throw new Error('no content field');
    expect(contentField.type).toBe('blocks');
    const drafts = draftsFor([contentField], { content: content() });
    expect(payload(contentField, drafts.content ?? null)).toEqual(content());
    expect(displayValue(contentField, content())).toBe('3 blocks · 5 words');
    const edited = { ...content(), blocks: content().blocks.slice(0, 1) };
    expect(changedValues([contentField], drafts, { content: edited })).toEqual({ content: edited });
    expect(changedValues([contentField], drafts, draftsFor([contentField], { content: content() }))).toEqual(
      {},
    );
  });
});

describe('block editor', () => {
  it('edits, formats, adds and reorders blocks, and the form saves the document', async () => {
    mockParams = { key: 'posts', id: '5' };
    const { resources, ui } = setup();
    const { openEditor } = await ui();
    await openEditor();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/more/admin/blocks',
      params: { request: expect.any(String) },
    });
    // The form's summary and the editor's.
    expect(screen.getAllByText('3 blocks · 5 words')).toHaveLength(2);
    // A block type the app doesn't know is kept, not editable.
    expect(screen.getByText(/Not editable here/)).toBeTruthy();

    // Select "bold" in the paragraph and press Bold.
    const text = screen.getByLabelText('Text');
    await fireEvent(text, 'focus');
    await fireEvent(text, 'selectionChange', { nativeEvent: { selection: { start: 10, end: 14 } } });
    await fireEvent.press(screen.getByRole('button', { name: 'Bold' }));
    // Then type at the end.
    await fireEvent.changeText(screen.getByLabelText('Text'), 'Make this bold please!');

    // Add a list at the end from the insert menu.
    await fireEvent.press(screen.getByRole('button', { name: 'Add a block at the end' }));
    expect(screen.queryByText('Gallery')).toBeNull(); // the field offers four types
    await fireEvent.press(screen.getByRole('button', { name: /^List/ }));
    await fireEvent.changeText(screen.getByLabelText('Item 1'), 'First');

    // Move the paragraph above the heading with its accessibility action.
    await fireEvent(screen.getByLabelText('Text, block 2 of 4'), 'accessibilityAction', {
      nativeEvent: { actionName: 'up' },
    });
    expect(screen.getByLabelText('Text, block 1 of 4')).toBeTruthy();

    // Back in the form, Save sends the edited document.
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    });
    await waitFor(() => expect(resources.update).toHaveBeenCalled());
    const sent = resources.update.mock.calls[0]?.[2] as { content: BlockDocument };
    expect(sent.content.blocks.map((b) => [b.type, b.data.text ?? b.data.items ?? b.data])).toEqual([
      ['paragraph', 'Make this <b>bold</b> please!'],
      ['heading', 'Welcome'],
      ['hologram', { beam: true }],
      ['list', ['First']],
    ]);
  });

  it('splits a paragraph on Return and joins it back on Backspace', async () => {
    mockParams = { key: 'posts', id: '5' };
    const { ui } = setup();
    const { openEditor } = await ui();
    await openEditor();

    const text = screen.getByLabelText('Text');
    await fireEvent(text, 'selectionChange', { nativeEvent: { selection: { start: 9, end: 9 } } });
    await fireEvent(text, 'submitEditing');
    const parts = screen.getAllByLabelText('Text');
    expect(parts).toHaveLength(2);
    expect(screen.getAllByText('4 blocks · 5 words')).toHaveLength(2);

    await fireEvent(parts[1] as never, 'selectionChange', {
      nativeEvent: { selection: { start: 0, end: 0 } },
    });
    await fireEvent(parts[1] as never, 'keyPress', { nativeEvent: { key: 'Backspace' } });
    expect(screen.getAllByLabelText('Text')).toHaveLength(1);
    expect(screen.getAllByText('3 blocks · 5 words')).toHaveLength(2);
  });

  it('says so when its form is gone', async () => {
    mockParams = { request: 'blocks-gone' };
    const { editorOnly } = setup();
    await editorOnly();
    expect(screen.getByText('Nothing to edit')).toBeTruthy();
  });
});
