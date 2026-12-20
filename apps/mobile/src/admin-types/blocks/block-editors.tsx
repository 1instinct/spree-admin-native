import {
  type Block,
  type BlockType,
  embedFor,
  formatBytes,
  parseInline,
  type RichText,
  serializeInline,
} from '@instincts/spree-domain';
import { radius, space } from '@instincts/spree-ui';
import { useMutation } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { Button, TextField } from '@/components/primitives';
import { Text } from '@/components/text';
import { useTheme } from '@/theme/theme';
import { useTRPC } from '@/trpc/trpc';
import { MAX_UPLOAD_BYTES, pickImageFile } from '../attachments';
import { RichTextInput, variantStyle } from './rich-text-input';

/** What every block editor gets from the editor screen. */
export interface BlockEditorProps {
  block: Block;
  /** Merges into the block's data. */
  set: (data: Record<string, unknown>) => void;
  /** Focus the block's main text (cursor at `at`, -1 the end) when this changes. */
  focusAt: { at: number } | null;
  onFocus: () => void;
  /** Return in a paragraph or heading: split there. */
  onEnter: (left: RichText, right: RichText) => void;
  onBackspaceAtStart: () => void;
  /** Return on the last list item when it is empty: leave the list for a paragraph below. */
  onExitList: () => void;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strings = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : '')) : []);

function Chips<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chips}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${label}: ${o.label}`}
            onPress={() => onChange(o.value)}
            style={[
              styles.chip,
              {
                borderColor: on ? colors.ink : colors.line,
                backgroundColor: on ? colors.ink : colors.surface,
              },
            ]}
          >
            <Text size="caption" font="uiMedium" style={{ color: on ? colors.bg : colors.ink }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A plain one-line field inside a block (alt text, a language), smaller than a form field. */
function SmallInput({
  label,
  value,
  onChange,
  placeholder,
  mono,
  keyboardType,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  keyboardType?: 'url' | 'default';
}) {
  const { colors, fonts } = useTheme();
  return (
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder ?? label}
      placeholderTextColor={colors.inkMuted}
      autoCapitalize={keyboardType === 'url' || mono ? 'none' : 'sentences'}
      autoCorrect={!(keyboardType === 'url' || mono)}
      keyboardType={keyboardType}
      style={[
        styles.small,
        { color: colors.ink, borderColor: colors.line, fontFamily: mono ? fonts.mono : fonts.ui },
      ]}
    />
  );
}

export function ParagraphEditor({
  block,
  set,
  focusAt,
  onFocus,
  onEnter,
  onBackspaceAtStart,
}: BlockEditorProps) {
  return (
    <RichTextInput
      html={str(block.data.text)}
      onChange={(text) => set({ text })}
      placeholder="Write, or tap + to add a block"
      accessibilityLabel="Text"
      focusAt={focusAt}
      onFocus={onFocus}
      onEnter={onEnter}
      onBackspaceAtStart={onBackspaceAtStart}
    />
  );
}

export function HeadingEditor({
  block,
  set,
  focusAt,
  onFocus,
  onEnter,
  onBackspaceAtStart,
}: BlockEditorProps) {
  const level = [2, 3, 4].includes(Number(block.data.level)) ? Number(block.data.level) : 2;
  return (
    <View style={{ gap: space[1] }}>
      <RichTextInput
        html={str(block.data.text)}
        onChange={(text) => set({ text })}
        variant={level === 2 ? 'h2' : level === 3 ? 'h3' : 'h4'}
        placeholder="Heading"
        accessibilityLabel={`Heading ${level}`}
        focusAt={focusAt}
        onFocus={onFocus}
        onEnter={onEnter}
        onBackspaceAtStart={onBackspaceAtStart}
      />
      <Chips
        label="Heading level"
        value={level}
        options={[
          { value: 2, label: 'H2' },
          { value: 3, label: 'H3' },
          { value: 4, label: 'H4' },
        ]}
        onChange={(l) => set({ level: l })}
      />
    </View>
  );
}

export function ListEditor({
  block,
  set,
  focusAt,
  onFocus,
  onBackspaceAtStart,
  onExitList,
}: BlockEditorProps) {
  const { colors } = useTheme();
  const theme = useTheme();
  const items = strings(block.data.items);
  const ordered = block.data.style === 'ordered';
  const [focusItem, setFocusItem] = useState<{ index: number; at: number } | null>(null);
  const shown = items.length ? items : [''];
  const write = (next: string[]) => set({ items: next });
  return (
    <View style={{ gap: space[1] }}>
      {shown.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: list items are plain strings with no ids
        <View key={i} style={{ flexDirection: 'row', gap: space[2], alignItems: 'flex-start' }}>
          <Text style={[variantStyle(theme, 'body'), { color: colors.inkMuted, minWidth: 18 }]}>
            {ordered ? `${i + 1}.` : '•'}
          </Text>
          <RichTextInput
            html={item}
            style={{ flex: 1 }}
            onChange={(html) => write(shown.map((x, j) => (j === i ? html : x)))}
            placeholder="List item"
            accessibilityLabel={`Item ${i + 1}`}
            focusAt={focusItem?.index === i ? focusItem : i === 0 ? focusAt : null}
            onFocus={onFocus}
            onEnter={(left, right) => {
              // Return on an empty last item leaves the list.
              if (!left.text && !right.text && i === shown.length - 1 && shown.length > 1) {
                write(shown.slice(0, -1));
                onExitList();
                return;
              }
              const next = [...shown];
              next.splice(i, 1, serializeInline(left), serializeInline(right));
              write(next);
              setFocusItem({ index: i + 1, at: 0 });
            }}
            onBackspaceAtStart={() => {
              if (i === 0) return onBackspaceAtStart();
              const next = [...shown];
              const prev = next[i - 1] ?? '';
              next.splice(i - 1, 2, `${prev}${item}`);
              write(next);
              setFocusItem({ index: i - 1, at: parseInline(prev).text.length });
            }}
          />
        </View>
      ))}
      <Chips
        label="List style"
        value={ordered ? 'ordered' : 'unordered'}
        options={[
          { value: 'unordered', label: 'Bullets' },
          { value: 'ordered', label: 'Numbers' },
        ]}
        onChange={(style) => set({ style })}
      />
    </View>
  );
}

export function QuoteEditor({ block, set, focusAt, onFocus, onBackspaceAtStart }: BlockEditorProps) {
  const { colors } = useTheme();
  return (
    <View style={[styles.quote, { borderLeftColor: colors.accent }]}>
      <RichTextInput
        html={str(block.data.text)}
        onChange={(text) => set({ text })}
        variant="quote"
        placeholder="Quote"
        accessibilityLabel="Quote"
        focusAt={focusAt}
        onFocus={onFocus}
        onBackspaceAtStart={onBackspaceAtStart}
      />
      <RichTextInput
        html={str(block.data.caption)}
        onChange={(caption) => set({ caption })}
        variant="caption"
        placeholder="Who said it"
        accessibilityLabel="Quote source"
        onFocus={onFocus}
      />
    </View>
  );
}

const TONES = [
  { value: 'info', label: 'Info' },
  { value: 'success', label: 'Success' },
  { value: 'warning', label: 'Warning' },
  { value: 'danger', label: 'Danger' },
] as const;

export function CalloutEditor({ block, set, focusAt, onFocus, onBackspaceAtStart }: BlockEditorProps) {
  const { colors } = useTheme();
  const tone = TONES.some((t) => t.value === block.data.tone) ? (block.data.tone as string) : 'info';
  const ink = {
    info: colors.info,
    success: colors.positive,
    warning: colors.attention,
    danger: colors.critical,
  }[tone as 'info'];
  return (
    <View style={{ gap: space[2] }}>
      <View style={[styles.callout, { borderColor: ink, backgroundColor: colors.surface }]}>
        <RichTextInput
          html={str(block.data.title)}
          onChange={(title) => set({ title })}
          variant="title"
          placeholder="Title (optional)"
          accessibilityLabel="Callout title"
          onFocus={onFocus}
        />
        <RichTextInput
          html={str(block.data.message)}
          onChange={(message) => set({ message })}
          placeholder="Message"
          accessibilityLabel="Callout message"
          focusAt={focusAt}
          onFocus={onFocus}
          onBackspaceAtStart={onBackspaceAtStart}
        />
      </View>
      <Chips label="Tone" value={tone} options={TONES} onChange={(t) => set({ tone: t })} />
    </View>
  );
}

export function CodeEditor({ block, set, focusAt, onFocus }: BlockEditorProps) {
  const { colors, fonts } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <TextInput
        accessibilityLabel="Code"
        value={str(block.data.code)}
        onChangeText={(code) => set({ code })}
        onFocus={onFocus}
        autoFocus={!!focusAt}
        multiline
        scrollEnabled={false}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        placeholder="Code"
        placeholderTextColor={colors.inkMuted}
        style={[
          styles.code,
          { color: colors.ink, backgroundColor: colors.surfaceSunk, fontFamily: fonts.mono },
        ]}
      />
      <SmallInput
        label="Language"
        value={str(block.data.language)}
        onChange={(language) => set({ language })}
        placeholder="Language (js, ruby…)"
        mono
      />
    </View>
  );
}

export function DividerEditor() {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel="Divider" style={{ paddingVertical: space[3] }}>
      <View style={{ height: 2, backgroundColor: colors.line, marginHorizontal: space[8] }} />
    </View>
  );
}

/** Picks a photo and uploads it to the store; resolves to its permanent URL, or null. */
export function usePhotoUpload() {
  const trpc = useTRPC();
  const upload = useMutation(trpc.resources.upload.mutationOptions());
  const [picking, setPicking] = useState(false);
  const choose = async (): Promise<string | null> => {
    setPicking(true);
    try {
      const picked = await pickImageFile();
      if (picked.status === 'denied') {
        Alert.alert('No access to your photos', 'Allow access to your photos in Settings to add one.');
        return null;
      }
      if (picked.status !== 'picked') return null;
      const { file } = picked;
      if (file.size !== null && file.size > MAX_UPLOAD_BYTES) {
        Alert.alert('This photo is too big', `The store takes files up to ${formatBytes(MAX_UPLOAD_BYTES)}.`);
        return null;
      }
      const blob = await upload.mutateAsync({ file: { uri: file.uri, name: file.name, type: file.type } });
      if (!blob.url) {
        Alert.alert("Couldn't add the photo", "The store didn't say where it keeps the file.");
        return null;
      }
      return blob.url;
    } catch (e) {
      Alert.alert("Couldn't upload the photo", e instanceof Error ? e.message : 'Try again.');
      return null;
    } finally {
      setPicking(false);
    }
  };
  return { choose, busy: picking || upload.isPending };
}

export function ImageEditor({ block, set, onFocus }: BlockEditorProps) {
  const { colors } = useTheme();
  const photo = usePhotoUpload();
  const url = str(block.data.url);
  const width = ['normal', 'wide', 'full'].includes(str(block.data.width)) ? str(block.data.width) : 'normal';
  const choose = async () => {
    const next = await photo.choose();
    if (next) set({ url: next, asset_id: null });
  };
  return (
    <View style={{ gap: space[2] }}>
      {url ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Replace photo"
          onPress={() => void choose()}
        >
          <Image
            source={{ uri: url }}
            accessibilityLabel={str(block.data.alt) || 'Photo'}
            contentFit="cover"
            style={[styles.image, { backgroundColor: colors.surfaceSunk }]}
          />
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose a photo"
          onPress={() => void choose()}
          style={[styles.placeholder, { borderColor: colors.line, backgroundColor: colors.surface }]}
        >
          {photo.busy ? <ActivityIndicator /> : <Text tone="muted">Tap to choose a photo</Text>}
        </Pressable>
      )}
      {url && photo.busy ? <ActivityIndicator accessibilityLabel="Uploading photo" /> : null}
      <RichTextInput
        html={str(block.data.caption)}
        onChange={(caption) => set({ caption })}
        variant="caption"
        placeholder="Caption"
        accessibilityLabel="Caption"
        onFocus={onFocus}
      />
      <SmallInput
        label="Alt text"
        value={str(block.data.alt)}
        onChange={(alt) => set({ alt })}
        placeholder="Alt text: what the photo shows"
      />
      <Chips
        label="Width"
        value={width}
        options={[
          { value: 'normal', label: 'Normal' },
          { value: 'wide', label: 'Wide' },
          { value: 'full', label: 'Full width' },
        ]}
        onChange={(w) => set({ width: w })}
      />
    </View>
  );
}

interface GalleryImage {
  url: string;
  alt?: string;
  caption?: string;
  asset_id?: number | null;
}

export function GalleryEditor({ block, set }: BlockEditorProps) {
  const { colors } = useTheme();
  const photo = usePhotoUpload();
  const images = (Array.isArray(block.data.images) ? block.data.images : []).filter(
    (i): i is GalleryImage =>
      typeof i === 'object' && i !== null && typeof (i as GalleryImage).url === 'string',
  );
  const columns = [2, 3, 4].includes(Number(block.data.columns)) ? Number(block.data.columns) : 3;
  const add = async () => {
    const url = await photo.choose();
    if (url) set({ images: [...images, { url, alt: '', caption: '' }] });
  };
  return (
    <View style={{ gap: space[2] }}>
      <View style={styles.grid}>
        {images.map((img, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the same photo can appear twice
          <View key={`${img.url}-${i}`} style={{ width: `${100 / columns}%`, padding: 3 }}>
            <Image
              source={{ uri: img.url }}
              accessibilityLabel={img.alt || `Photo ${i + 1}`}
              contentFit="cover"
              style={[styles.tile, { backgroundColor: colors.surfaceSunk }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove photo ${i + 1}`}
              hitSlop={8}
              onPress={() => set({ images: images.filter((_, j) => j !== i) })}
              style={[styles.remove, { backgroundColor: colors.ink, top: 7, right: 7 }]}
            >
              <Text size="caption" style={{ color: colors.bg }}>
                ✕
              </Text>
            </Pressable>
          </View>
        ))}
        <View style={{ width: `${100 / columns}%`, padding: 3 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a photo to the gallery"
            onPress={() => void add()}
            style={[
              styles.tile,
              styles.addTile,
              { borderColor: colors.line, backgroundColor: colors.surface },
            ]}
          >
            {photo.busy ? (
              <ActivityIndicator />
            ) : (
              <Text tone="muted" size="title3">
                +
              </Text>
            )}
          </Pressable>
        </View>
      </View>
      <Chips
        label="Columns"
        value={columns}
        options={[
          { value: 2, label: '2 across' },
          { value: 3, label: '3 across' },
          { value: 4, label: '4 across' },
        ]}
        onChange={(c) => set({ columns: c })}
      />
    </View>
  );
}

export function EmbedEditor({ block, set, onFocus }: BlockEditorProps) {
  const source = str(block.data.source);
  const [typed, setTyped] = useState(source);
  const info = typed.trim() ? embedFor(typed) : null;
  return (
    <View style={{ gap: space[2] }}>
      <TextField
        label="Link to embed"
        value={typed}
        onFocus={onFocus}
        onChangeText={(text) => {
          setTyped(text);
          const found = embedFor(text);
          set(found ? { ...found } : { service: '', source: text.trim(), embed: '' });
        }}
        placeholder="https://www.youtube.com/watch?v=…"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        error={typed.trim() && !info ? 'Use a YouTube, Vimeo, Spotify, SoundCloud or CodePen link.' : null}
      />
      {info ? (
        <Text size="footnote" tone="muted">
          {`${info.service.charAt(0).toUpperCase()}${info.service.slice(1)} player`}
        </Text>
      ) : null}
      <RichTextInput
        html={str(block.data.caption)}
        onChange={(caption) => set({ caption })}
        variant="caption"
        placeholder="Caption"
        accessibilityLabel="Embed caption"
        onFocus={onFocus}
      />
    </View>
  );
}

export function TableEditor({ block, set, onFocus }: BlockEditorProps) {
  const { colors } = useTheme();
  const rows = (Array.isArray(block.data.content) ? block.data.content : []).map(strings);
  const width = Math.max(1, ...rows.map((r) => r.length));
  const grid = (rows.length ? rows : [['']]).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
  const headings = block.data.with_headings === true || block.data.withHeadings === true;
  const write = (content: string[][]) => set({ content });
  return (
    <View style={{ gap: space[2] }}>
      <View style={[styles.table, { borderColor: colors.line }]}>
        {grid.map((row, r) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
          <View key={r} style={{ flexDirection: 'row' }}>
            {row.map((cell, c) => (
              <View
                // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                key={c}
                style={[
                  styles.cell,
                  {
                    borderColor: colors.line,
                    backgroundColor: headings && r === 0 ? colors.surfaceSunk : colors.surface,
                  },
                ]}
              >
                <RichTextInput
                  html={cell}
                  onChange={(html) =>
                    write(grid.map((x, i) => (i === r ? x.map((y, j) => (j === c ? html : y)) : x)))
                  }
                  variant={headings && r === 0 ? 'cellHeading' : 'cell'}
                  accessibilityLabel={`Row ${r + 1}, column ${c + 1}`}
                  onFocus={onFocus}
                />
              </View>
            ))}
          </View>
        ))}
      </View>
      <View style={styles.chips}>
        <Button
          size="small"
          variant="tonal"
          title="+ Row"
          onPress={() => write([...grid, Array(width).fill('')])}
        />
        <Button
          size="small"
          variant="tonal"
          title="+ Column"
          onPress={() => write(grid.map((r) => [...r, '']))}
        />
        {grid.length > 1 ? (
          <Button size="small" variant="plain" title="− Row" onPress={() => write(grid.slice(0, -1))} />
        ) : null}
        {width > 1 ? (
          <Button
            size="small"
            variant="plain"
            title="− Column"
            onPress={() => write(grid.map((r) => r.slice(0, -1)))}
          />
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Text size="footnote" style={{ flex: 1 }}>
          First row is headings
        </Text>
        <Switch
          accessibilityLabel="First row is headings"
          value={headings}
          onValueChange={(on) => set({ with_headings: on, withHeadings: undefined })}
        />
      </View>
    </View>
  );
}

export function ButtonEditor({ block, set, onFocus }: BlockEditorProps) {
  const { colors } = useTheme();
  const style = block.data.style === 'secondary' ? 'secondary' : 'primary';
  const text = str(block.data.text);
  return (
    <View style={{ gap: space[2] }}>
      <View
        style={[
          styles.buttonPreview,
          style === 'primary'
            ? { backgroundColor: colors.accent }
            : { borderWidth: 1, borderColor: colors.ink, backgroundColor: 'transparent' },
        ]}
      >
        <TextInput
          accessibilityLabel="Button text"
          value={text}
          onChangeText={(t) => set({ text: t })}
          onFocus={onFocus}
          placeholder="Button text"
          placeholderTextColor={style === 'primary' ? colors.onAccent : colors.inkMuted}
          style={{
            color: style === 'primary' ? colors.onAccent : colors.ink,
            fontWeight: '600',
            textAlign: 'center',
            minWidth: 120,
            padding: 0,
          }}
        />
      </View>
      <SmallInput
        label="Button link"
        value={str(block.data.url)}
        onChange={(url) => set({ url: url.trim() })}
        placeholder="https://… or /page"
        keyboardType="url"
      />
      <Chips
        label="Button style"
        value={style}
        options={[
          { value: 'primary', label: 'Filled' },
          { value: 'secondary', label: 'Outline' },
        ]}
        onChange={(s) => set({ style: s })}
      />
    </View>
  );
}

export function ProductEditor({ block, set }: BlockEditorProps) {
  return (
    <TextField
      label="Product slug"
      value={str(block.data.slug)}
      onChangeText={(slug) => set({ slug: slug.trim() })}
      placeholder="the-product-slug"
      autoCapitalize="none"
      autoCorrect={false}
    />
  );
}

export function UnknownEditor({ block }: BlockEditorProps) {
  return (
    <View style={{ gap: space[1] }}>
      <Text font="uiSemibold">{block.type}</Text>
      <Text size="footnote" tone="muted">
        Not editable here. It stays in the content as it is.
      </Text>
    </View>
  );
}

export const EDITORS: Record<BlockType, (props: BlockEditorProps) => React.JSX.Element> = {
  paragraph: ParagraphEditor,
  heading: HeadingEditor,
  list: ListEditor,
  quote: QuoteEditor,
  image: ImageEditor,
  gallery: GalleryEditor,
  embed: EmbedEditor,
  code: CodeEditor,
  divider: DividerEditor,
  callout: CalloutEditor,
  table: TableEditor,
  button: ButtonEditor,
  product: ProductEditor,
};

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { paddingHorizontal: space[3], paddingVertical: 4, borderRadius: radius.pill, borderWidth: 1 },
  small: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: space[1],
    fontSize: 14,
  },
  quote: { borderLeftWidth: 3, paddingLeft: space[3], gap: space[1] },
  callout: {
    borderLeftWidth: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.badge,
    padding: space[3],
    gap: space[1],
  },
  code: {
    borderRadius: radius.badge,
    padding: space[3],
    fontSize: 14,
    minHeight: 64,
    textAlignVertical: 'top',
  },
  image: { width: '100%', aspectRatio: 16 / 10, borderRadius: radius.badge },
  placeholder: {
    height: 140,
    borderRadius: radius.badge,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  tile: { width: '100%', aspectRatio: 1, borderRadius: radius.badge },
  addTile: { borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  remove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.badge, overflow: 'hidden' },
  cell: { flex: 1, borderWidth: StyleSheet.hairlineWidth, padding: space[2], minHeight: 40 },
  buttonPreview: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: space[5],
    paddingVertical: space[3],
  },
});
