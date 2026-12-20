import {
  BLOCK_INFO,
  type Block,
  type BlockDocument,
  type BlockType,
  blockSummary,
  isBlockType,
  isSafeHref,
  newBlock,
  TEXT_BLOCK_TYPES,
} from '@instincts/spree-domain';
import { layout, radius, space } from '@instincts/spree-ui';
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  type AccessibilityActionEvent,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { ActionMenu, type MenuAction } from '@/components/action-menu';
import { Button, EmptyState, Screen, TextField } from '@/components/primitives';
import { Text } from '@/components/text';
import { useTheme } from '@/theme/theme';
import { EDITORS, UnknownEditor } from './block-editors';
import { blockEditorSession, forgetBlockEditor, sendBlocks } from './channel';
import {
  convertBlock,
  duplicateBlock,
  insertBlock,
  mergeIntoPrevious,
  moveBlock,
  removeBlock,
  splitBlock,
  updateBlock,
} from './ops';
import { FormatProvider, TOOLBAR_MARKS, useFormat } from './rich-text-input';
import { useBlockDrag } from './use-block-drag';

const TURN_INTO: readonly BlockType[] = [...TEXT_BLOCK_TYPES, 'list'];

/**
 * The full-screen block editor for a `blocks` field (gem 0.8). Text blocks edit in place and look
 * like themselves (headings large, quotes in italics, bold as bold); the bar above the keyboard
 * formats the selection, adds links and inserts blocks; blocks drag by their handle to reorder,
 * and each has a menu to move, duplicate, turn into another text block or delete. Every edit goes
 * straight back to the record form, whose Save sends it.
 */
export function BlockEditorScreen({ request }: { request: string }) {
  const session = blockEditorSession(request);
  useEffect(() => () => forgetBlockEditor(request), [request]);
  if (!session)
    return (
      <Screen>
        <EmptyState title="Nothing to edit" body="The form this content belongs to was closed." />
      </Screen>
    );
  return (
    <FormatProvider>
      <Editor request={request} label={session.label} initial={session.doc} types={session.types} />
    </FormatProvider>
  );
}

function Editor({
  request,
  label,
  initial,
  types,
}: {
  request: string;
  label: string;
  initial: BlockDocument;
  types: readonly BlockType[];
}) {
  const { colors } = useTheme();
  const [doc, setDoc] = useState(initial);
  const docRef = useRef(doc);
  const update = (next: BlockDocument) => {
    docRef.current = next;
    setDoc(next);
    sendBlocks(request, next);
  };
  /** The block the person is working in; + inserts below it. */
  const [current, setCurrent] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; at: number } | null>(null);
  const [inserting, setInserting] = useState<number | null>(null);
  const [menuFor, setMenuFor] = useState<Block | null>(null);
  const [linking, setLinking] = useState(false);

  const ids = doc.blocks.map((b) => b.id);
  const drag = useBlockDrag(ids, (id, to) => update(moveBlock(docRef.current, id, to)));
  const summary = blockSummary(doc);

  const add = (type: BlockType, at: number) => {
    const block = newBlock(type);
    update(insertBlock(docRef.current, at, block));
    setCurrent(block.id);
    setFocus({ id: block.id, at: 0 });
  };
  const indexOf = (id: string | null) => (id ? docRef.current.blocks.findIndex((b) => b.id === id) : -1);
  const insertBelowCurrent = () => {
    const at = indexOf(current);
    setInserting(at < 0 ? docRef.current.blocks.length : at + 1);
  };

  const blockActions = (block: Block): MenuAction[] => {
    const at = indexOf(block.id);
    const last = docRef.current.blocks.length - 1;
    const list: MenuAction[] = [];
    if (at > 0)
      list.push({
        key: 'up',
        label: 'Move up',
        onPress: () => update(moveBlock(docRef.current, block.id, at - 1)),
      });
    if (at < last)
      list.push({
        key: 'down',
        label: 'Move down',
        onPress: () => update(moveBlock(docRef.current, block.id, at + 1)),
      });
    list.push({ key: 'above', label: 'Insert above…', onPress: () => setInserting(at) });
    list.push({ key: 'below', label: 'Insert below…', onPress: () => setInserting(at + 1) });
    if ((TURN_INTO as readonly string[]).includes(block.type))
      for (const type of TURN_INTO.filter((t) => t !== block.type && types.includes(t)))
        list.push({
          key: `to-${type}`,
          label: `Turn into ${BLOCK_INFO[type].label.toLowerCase()}`,
          onPress: () => update(convertBlock(docRef.current, block.id, type)),
        });
    list.push({
      key: 'dup',
      label: 'Duplicate',
      onPress: () => update(duplicateBlock(docRef.current, block.id)),
    });
    list.push({
      key: 'delete',
      label: 'Delete',
      destructive: true,
      onPress: () => update(removeBlock(docRef.current, block.id)),
    });
    return list;
  };

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: label,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Done"
              onPress={() => router.back()}
              hitSlop={8}
            >
              <Text font="uiSemibold" style={{ color: colors.accentInk }}>
                Done
              </Text>
            </Pressable>
          ),
        }}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}
      >
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          scrollEnabled={!drag.dragging}
          contentContainerStyle={{ paddingVertical: space[4], paddingBottom: space[12] }}
        >
          <Text
            size="footnote"
            tone="muted"
            style={{ paddingHorizontal: layout.gutter, marginBottom: space[2] }}
          >
            {summary.text}
          </Text>
          <View>
            {doc.blocks.map((block, i) => (
              <BlockRow
                key={block.id}
                block={block}
                position={i + 1}
                count={doc.blocks.length}
                current={current === block.id}
                lifted={drag.dragging === block.id}
                dy={drag.dy}
                pan={drag.handleFor(block.id)}
                onLayout={drag.onLayout(block.id)}
                onMenu={() => setMenuFor(block)}
                onStep={(step) => update(moveBlock(docRef.current, block.id, step === 'up' ? i - 1 : i + 1))}
              >
                <BlockBody
                  block={block}
                  focusAt={focus?.id === block.id ? focus : null}
                  onFocus={() => setCurrent(block.id)}
                  set={(data) => update(updateBlock(docRef.current, block.id, data))}
                  onEnter={(left, right) => {
                    const split = splitBlock(docRef.current, block.id, left, right);
                    update(split.doc);
                    setCurrent(split.newId);
                    setFocus({ id: split.newId, at: 0 });
                  }}
                  onBackspaceAtStart={() => {
                    const merged = mergeIntoPrevious(docRef.current, block.id);
                    if (!merged) return;
                    update(merged.doc);
                    setCurrent(merged.focusId);
                    setFocus({ id: merged.focusId, at: merged.cursor });
                  }}
                  onExitList={() => add('paragraph', indexOf(block.id) + 1)}
                />
              </BlockRow>
            ))}
            {drag.lineY !== null ? (
              <View
                pointerEvents="none"
                style={[styles.dropLine, { top: drag.lineY - 1, backgroundColor: colors.accent }]}
              />
            ) : null}
          </View>
          {!doc.blocks.length ? (
            <Text tone="muted" style={{ paddingHorizontal: layout.gutter, paddingVertical: space[4] }}>
              Start with a block of text, a heading or a photo.
            </Text>
          ) : null}
          <View style={{ paddingHorizontal: layout.gutter, paddingTop: space[3] }}>
            <Button
              variant="tonal"
              title="+ Add block"
              accessibilityLabel="Add a block at the end"
              onPress={() => setInserting(docRef.current.blocks.length)}
            />
          </View>
          {drag.dragging ? null : (
            <Text
              size="caption"
              tone="muted"
              style={{ paddingHorizontal: layout.gutter, paddingTop: space[3] }}
            >
              Drag ⠿ to reorder. Return starts a new paragraph.
            </Text>
          )}
        </ScrollView>
        <FormatBar onInsert={insertBelowCurrent} onLink={() => setLinking(true)} />
      </KeyboardAvoidingView>

      <ActionMenu
        visible={inserting !== null}
        title="Add a block"
        actions={types.map((type) => ({
          key: type,
          label: BLOCK_INFO[type].label,
          detail: BLOCK_INFO[type].description,
          onPress: () => add(type, inserting ?? docRef.current.blocks.length),
        }))}
        onClose={() => setInserting(null)}
      />
      <ActionMenu
        visible={menuFor !== null}
        title={menuFor ? (isBlockType(menuFor.type) ? BLOCK_INFO[menuFor.type].label : menuFor.type) : ''}
        actions={menuFor ? blockActions(menuFor) : []}
        onClose={() => setMenuFor(null)}
      />
      <LinkDialog visible={linking} onClose={() => setLinking(false)} />
    </Screen>
  );
}

function BlockBody(props: Parameters<(typeof EDITORS)['paragraph']>[0]) {
  const Editor = isBlockType(props.block.type) ? EDITORS[props.block.type] : UnknownEditor;
  return <Editor {...props} />;
}

function BlockRow({
  block,
  position,
  count,
  current,
  lifted,
  dy,
  pan,
  onLayout,
  onMenu,
  onStep,
  children,
}: {
  block: Block;
  position: number;
  count: number;
  current: boolean;
  lifted: boolean;
  dy: Animated.Value;
  pan: ReturnType<ReturnType<typeof useBlockDrag>['handleFor']>;
  onLayout: ReturnType<ReturnType<typeof useBlockDrag>['onLayout']>;
  onMenu: () => void;
  onStep: (step: 'up' | 'down') => void;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const name = isBlockType(block.type) ? BLOCK_INFO[block.type].label : block.type;
  const actions = [
    ...(position > 1 ? [{ name: 'up', label: 'Move up' }] : []),
    ...(position < count ? [{ name: 'down', label: 'Move down' }] : []),
    { name: 'menu', label: 'Block actions' },
  ];
  const onAction = (e: AccessibilityActionEvent) => {
    const action = e.nativeEvent.actionName;
    if (action === 'up' || action === 'down') onStep(action);
    else if (action === 'menu') onMenu();
  };
  return (
    <Animated.View
      onLayout={onLayout}
      style={[
        styles.row,
        {
          backgroundColor: lifted ? colors.surface : colors.bg,
          borderLeftColor: current ? colors.accent : 'transparent',
          zIndex: lifted ? 10 : 0,
          transform: lifted ? [{ translateY: dy }] : [],
        },
        lifted && styles.lifted,
      ]}
    >
      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${name}, block ${position} of ${count}`}
        accessibilityHint="Drag to reorder, or use the actions to move it"
        accessibilityActions={actions}
        onAccessibilityAction={onAction}
        testID={`drag-${block.id}`}
        hitSlop={8}
        style={styles.handle}
      >
        <Text tone="muted">⠿</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Actions for ${name.toLowerCase()} block ${position}`}
        onPress={onMenu}
        hitSlop={8}
        style={styles.menu}
      >
        <Text tone="muted" font="uiSemibold">
          •••
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/** The bar above the keyboard: insert a block, then bold, italic… and link for the focused text. */
function FormatBar({ onInsert, onLink }: { onInsert: () => void; onLink: () => void }) {
  const { colors, fonts } = useTheme();
  const format = useFormat();
  const target = format?.target ?? null;
  const active = target?.active() ?? new Set();
  const link = target?.link() ?? null;
  const button = (
    key: string,
    label: string,
    name: string,
    on: boolean,
    onPress: () => void,
    disabled = false,
  ) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tool,
        { backgroundColor: on ? colors.ink : 'transparent', opacity: disabled ? 0.35 : pressed ? 0.6 : 1 },
      ]}
    >
      <Text
        font="uiSemibold"
        style={[
          { color: on ? colors.bg : colors.ink },
          key === 'i' && { fontStyle: 'italic' },
          key === 'u' && { textDecorationLine: 'underline' },
          key === 's' && { textDecorationLine: 'line-through' },
          key === 'code' && { fontFamily: fonts.mono, fontSize: 13 },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={[styles.bar, { borderTopColor: colors.line, backgroundColor: colors.surface }]}>
      {button('insert', '+', 'Add a block below', false, onInsert)}
      <View style={[styles.sep, { backgroundColor: colors.line }]} />
      {TOOLBAR_MARKS.map((m) =>
        button(m.type, m.label, m.name, active.has(m.type), () => target?.toggle(m.type), !target),
      )}
      {button(
        'link',
        '🔗',
        link ? 'Edit link' : 'Add link',
        !!link,
        onLink,
        !target || (!target.hasSelection() && !link),
      )}
    </View>
  );
}

function LinkDialog({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const format = useFormat();
  const current = format?.target?.link() ?? null;
  const [href, setHref] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (visible) {
      setHref(current ?? '');
      setError(null);
    }
  }, [visible, current]);
  const apply = () => {
    const value = href.trim();
    if (!isSafeHref(value)) return setError('Use https://…, mailto:…, a /path or a #section.');
    format?.target?.setLink(value);
    onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, styles.scrim]}>
        <View style={[styles.dialog, { backgroundColor: colors.bg }]}>
          <TextField
            label="Link"
            value={href}
            onChangeText={(t) => {
              setHref(t);
              setError(null);
            }}
            placeholder="https://example.com"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            error={error}
            onSubmitEditing={apply}
          />
          <View style={{ flexDirection: 'row', gap: space[2], justifyContent: 'flex-end' }}>
            {current ? (
              <Button
                size="small"
                variant="destructive"
                title="Remove link"
                onPress={() => {
                  format?.target?.setLink(null);
                  onClose();
                }}
              />
            ) : null}
            <Button size="small" variant="plain" title="Cancel" onPress={onClose} />
            <Button size="small" title="Apply" onPress={apply} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[1],
    paddingVertical: space[2],
    paddingRight: space[2],
    paddingLeft: space[1],
    borderLeftWidth: 3,
  },
  lifted: {
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    borderRadius: radius.badge,
  },
  handle: { width: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
  menu: { width: 32, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
  dropLine: { position: 'absolute', left: layout.gutter, right: layout.gutter, height: 2, borderRadius: 1 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: space[2],
    paddingVertical: space[1],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tool: {
    minWidth: 36,
    height: 36,
    borderRadius: radius.badge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sep: { width: StyleSheet.hairlineWidth, height: 24, marginHorizontal: space[1] },
  scrim: { backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: layout.gutter },
  dialog: { borderRadius: radius.sheet, padding: layout.gutter, gap: space[3] },
});
