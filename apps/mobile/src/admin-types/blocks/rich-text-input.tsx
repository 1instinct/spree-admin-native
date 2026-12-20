import {
  addMark,
  applyTextEdit,
  hasMark,
  inlineRuns,
  linkAt,
  type MarkType,
  parseInline,
  type RichText,
  removeMark,
  serializeInline,
  sliceRich,
  toggleMark,
} from '@instincts/spree-domain';
import { typeScale } from '@instincts/spree-ui';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Text as RNText,
  type StyleProp,
  TextInput,
  type TextInputInstance,
  type TextStyle,
} from 'react-native';
import { INPUT_FONT_SIZE } from '@/components/primitives';
import { type ResolvedTheme, useTheme } from '@/theme/theme';

/** The marks the format bar toggles, in its order. */
export const TOOLBAR_MARKS: readonly { type: MarkType; label: string; name: string }[] = [
  { type: 'b', label: 'B', name: 'Bold' },
  { type: 'i', label: 'I', name: 'Italic' },
  { type: 'u', label: 'U', name: 'Underline' },
  { type: 's', label: 'S', name: 'Strikethrough' },
  { type: 'mark', label: 'H', name: 'Highlight' },
  { type: 'code', label: '</>', name: 'Inline code' },
];

/** What the format bar can do to the focused text. */
export interface FormatTarget {
  /** Marks on at the cursor or across the selection (pending ones included). */
  active: () => Set<MarkType>;
  link: () => string | null;
  hasSelection: () => boolean;
  toggle: (type: MarkType) => void;
  setLink: (href: string | null) => void;
}

interface FormatContextValue {
  target: FormatTarget | null;
  /** Bumped when the focused text's selection or marks change, so the bar redraws. */
  revision: number;
  focus: (target: FormatTarget) => void;
  changed: () => void;
}

const FormatContext = createContext<FormatContextValue | null>(null);

export function FormatProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<FormatTarget | null>(null);
  const [revision, setRevision] = useState(0);
  const value = useMemo(
    () => ({
      target,
      revision,
      focus: (t: FormatTarget) => setTarget(() => t),
      changed: () => setRevision((r) => r + 1),
    }),
    [target, revision],
  );
  return <FormatContext.Provider value={value}>{children}</FormatContext.Provider>;
}

export function useFormat() {
  return useContext(FormatContext);
}

export type RichVariant =
  | 'body'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'quote'
  | 'title'
  | 'caption'
  | 'cell'
  | 'cellHeading';

/** The look of each kind of text while it is edited, close to how a storefront shows it. */
export function variantStyle(t: ResolvedTheme, variant: RichVariant): TextStyle {
  const { colors, fonts, fontScale } = t;
  const body = INPUT_FONT_SIZE * fontScale.ui;
  switch (variant) {
    case 'h2':
    case 'h3':
    case 'h4': {
      const size =
        (variant === 'h2' ? typeScale.title2 : variant === 'h3' ? typeScale.title3 : typeScale.callout) *
        fontScale.display;
      return {
        fontFamily: fonts.display,
        fontSize: size,
        lineHeight: Math.round(size * 1.2),
        color: colors.ink,
      };
    }
    case 'quote':
      return {
        fontFamily: fonts.ui,
        fontSize: body + 2,
        lineHeight: Math.round((body + 2) * 1.45),
        fontStyle: 'italic',
        color: colors.ink,
      };
    case 'title':
      return {
        fontFamily: fonts.uiSemibold,
        fontWeight: '600',
        fontSize: body,
        lineHeight: Math.round(body * 1.4),
        color: colors.ink,
      };
    case 'caption':
      return {
        fontFamily: fonts.ui,
        fontSize: typeScale.footnote * fontScale.ui,
        lineHeight: 18,
        color: colors.inkMuted,
      };
    case 'cellHeading':
      return {
        fontFamily: fonts.uiSemibold,
        fontWeight: '600',
        fontSize: typeScale.footnote * fontScale.ui + 1,
        color: colors.ink,
      };
    case 'cell':
      return { fontFamily: fonts.ui, fontSize: typeScale.footnote * fontScale.ui + 1, color: colors.ink };
    default:
      return { fontFamily: fonts.ui, fontSize: body, lineHeight: Math.round(body * 1.5), color: colors.ink };
  }
}

function markStyle(t: ResolvedTheme, marks: readonly MarkType[], base: TextStyle): TextStyle {
  const style: { -readonly [K in keyof TextStyle]: TextStyle[K] } = {};
  if (marks.includes('b')) {
    style.fontWeight = '700';
    if (base.fontFamily === t.fonts.ui) style.fontFamily = t.fonts.uiSemibold;
  }
  if (marks.includes('i')) style.fontStyle = 'italic';
  const lines = [
    marks.includes('u') || marks.includes('a') ? 'underline' : '',
    marks.includes('s') ? 'line-through' : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (lines) style.textDecorationLine = lines as TextStyle['textDecorationLine'];
  if (marks.includes('code')) {
    style.fontFamily = t.fonts.mono;
    style.backgroundColor = t.colors.surfaceSunk;
  }
  if (marks.includes('mark')) {
    style.backgroundColor = t.colors.accent;
    style.color = t.colors.onAccent;
  }
  if (marks.includes('a')) style.color = t.colors.info;
  return style;
}

/** Styled runs of inline text, for showing a block read-only or inside the editing field. */
export function InlineText({ rich, base }: { rich: RichText; base: TextStyle }) {
  const theme = useTheme();
  return (
    <>
      {inlineRuns(rich).map((run, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: runs have no identity beyond their order
        <RNText key={i} style={run.marks.length ? markStyle(theme, run.marks, base) : undefined}>
          {run.text}
        </RNText>
      ))}
    </>
  );
}

/** Rich text doesn't render as children of a field on the web; there it edits plain text. */
const STYLED_CHILDREN = Platform.OS !== 'web';

export interface RichTextInputProps {
  html: string;
  onChange: (html: string) => void;
  variant?: RichVariant;
  placeholder?: string;
  accessibilityLabel: string;
  /** Return splits the text here (a new block below); without it Return is a line break. */
  onEnter?: (left: RichText, right: RichText) => void;
  /** Backspace with the cursor at the very start (join with the block above). */
  onBackspaceAtStart?: () => void;
  /** Focus with the cursor here (-1: at the end) when this changes to a number. */
  focusAt?: { at: number } | null;
  onFocus?: () => void;
  style?: StyleProp<TextStyle>;
  testID?: string;
}

/**
 * A text field that edits inline HTML as styled text: bold looks bold, links look like links,
 * and the format bar works on the selection. Marks follow the text as it's typed, deleted or
 * pasted (see `applyTextEdit`); toggling a mark with no selection applies it to what is typed next.
 */
export function RichTextInput({
  html,
  onChange,
  variant = 'body',
  placeholder,
  accessibilityLabel,
  onEnter,
  onBackspaceAtStart,
  focusAt,
  onFocus,
  style,
  testID,
}: RichTextInputProps) {
  const theme = useTheme();
  const format = useFormat();
  const rich = useMemo(() => parseInline(html), [html]);
  const ref = useRef<TextInputInstance>(null);
  const selection = useRef({ start: rich.text.length, end: rich.text.length });
  /**
   * Marks toggled with no selection, on (true) or off (false) for text typed next at `at`. Typing
   * anywhere else just drops them.
   */
  const pending = useRef<{ at: number; marks: Map<MarkType, boolean> }>({ at: -1, marks: new Map() });
  const pendingHere = () => {
    const { start, end } = selection.current;
    return start === end && start === pending.current.at ? pending.current.marks : null;
  };
  const latest = useRef({ rich, onChange, format });
  latest.current = { rich, onChange, format };
  const base = variantStyle(theme, variant);

  useEffect(() => {
    if (!focusAt) return;
    const input = ref.current;
    input?.focus();
    const at = focusAt.at < 0 ? latest.current.rich.text.length : focusAt.at;
    selection.current = { start: at, end: at };
    input?.setSelection?.(at, at);
  }, [focusAt]);

  const emit = (next: RichText) => latest.current.onChange(serializeInline(next));

  const target: FormatTarget = {
    active: () => {
      const { rich: r } = latest.current;
      const { start, end } = selection.current;
      const on = new Set<MarkType>();
      for (const m of ['b', 'i', 'u', 's', 'mark', 'code'] as MarkType[]) {
        const p = pendingHere()?.get(m);
        if (p ?? hasMark(r, m, start, end)) on.add(m);
      }
      return on;
    },
    link: () => {
      const { start, end } = selection.current;
      return linkAt(latest.current.rich, start, end)?.href ?? null;
    },
    hasSelection: () => selection.current.end > selection.current.start,
    toggle: (type) => {
      const { start, end } = selection.current;
      if (end > start) emit(toggleMark(latest.current.rich, type, start, end));
      else {
        const marks = pendingHere() ?? new Map<MarkType, boolean>();
        const now = marks.get(type) ?? hasMark(latest.current.rich, type, start, end);
        marks.set(type, !now);
        pending.current = { at: start, marks };
      }
      latest.current.format?.changed();
    },
    setLink: (href) => {
      const { rich: r } = latest.current;
      let { start, end } = selection.current;
      const existing = linkAt(r, start, end);
      if (end <= start && existing) ({ start, end } = existing);
      if (end <= start) return;
      emit(href ? addMark(r, 'a', start, end, href) : removeMark(r, 'a', start, end));
      latest.current.format?.changed();
    },
  };
  const targetRef = useRef(target);
  targetRef.current = target;
  // One stable object for the bar, reading the latest state through the ref.
  const stable = useMemo<FormatTarget>(
    () => ({
      active: () => targetRef.current.active(),
      link: () => targetRef.current.link(),
      hasSelection: () => targetRef.current.hasSelection(),
      toggle: (t) => targetRef.current.toggle(t),
      setLink: (h) => targetRef.current.setLink(h),
    }),
    [],
  );

  const onChangeText = (text: string) => {
    const before = latest.current.rich;
    let next = applyTextEdit(before, text);
    const grew = text.length - before.text.length;
    const { at, marks } = pending.current;
    // Where the typing went: the end of what the old and new text share at the start.
    let p = 0;
    while (p < before.text.length && before.text[p] === text[p]) p += 1;
    if (marks.size && grew > 0 && p === at)
      for (const [type, on] of marks)
        next = on ? addMark(next, type, at, at + grew) : removeMark(next, type, at, at + grew);
    pending.current = { at: -1, marks: new Map() };
    emit(next);
  };

  return (
    <TextInput
      ref={ref}
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.inkMuted}
      multiline
      scrollEnabled={false}
      submitBehavior={onEnter ? 'submit' : 'newline'}
      onSubmitEditing={
        onEnter
          ? () => {
              const { start, end } = selection.current;
              const r = latest.current.rich;
              onEnter(sliceRich(r, 0, start), sliceRich(r, end));
            }
          : undefined
      }
      onKeyPress={(e) => {
        const { start, end } = selection.current;
        if (e.nativeEvent.key === 'Backspace' && start === 0 && end === 0) onBackspaceAtStart?.();
      }}
      onFocus={() => {
        format?.focus(stable);
        onFocus?.();
      }}
      onSelectionChange={(e) => {
        selection.current = e.nativeEvent.selection;
        latest.current.format?.changed();
      }}
      onChangeText={onChangeText}
      style={[{ padding: 0, margin: 0, textAlignVertical: 'top' }, base, style]}
      {...(STYLED_CHILDREN ? {} : { value: rich.text })}
    >
      {STYLED_CHILDREN ? <InlineText rich={rich} base={base} /> : undefined}
    </TextInput>
  );
}
