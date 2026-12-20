import { useRef, useState } from 'react';
import { Animated, type LayoutChangeEvent, PanResponder, type PanResponderInstance } from 'react-native';
import { dropIndex } from './ops';

/**
 * Drag to reorder blocks with React Native's own PanResponder and Animated, as the menu builder
 * does: pressing a block's handle lifts it, dragging picks the gap it drops into (shown as a
 * line), and letting go moves it there.
 */
export function useBlockDrag(ids: readonly string[], onDrop: (id: string, to: number) => void) {
  const layouts = useRef(new Map<string, { y: number; height: number }>());
  const dy = useRef(new Animated.Value(0)).current;
  const [dragging, setDragging] = useState<string | null>(null);
  /** The y of the drop line, in the list's coordinates. */
  const [lineY, setLineY] = useState<number | null>(null);
  const state = useRef({ ids, onDrop });
  state.current.ids = ids;
  state.current.onDrop = onDrop;

  const lineFor = (id: string, moveY: number) => {
    const order = state.current.ids;
    const at = dropIndex(order, id, layouts.current, moveY);
    const rest = order.filter((x) => x !== id);
    const below = rest[at] ? layouts.current.get(rest[at]) : undefined;
    const last = rest[rest.length - 1];
    const lastBox = last ? layouts.current.get(last) : undefined;
    return below ? below.y : lastBox ? lastBox.y + lastBox.height : 0;
  };

  const handlers = useRef(new Map<string, PanResponderInstance>());
  const handleFor = (id: string): PanResponderInstance => {
    const existing = handlers.current.get(id);
    if (existing) return existing;
    const end = () => {
      dy.setValue(0);
      setDragging(null);
      setLineY(null);
    };
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        dy.setValue(0);
        setDragging(id);
      },
      onPanResponderMove: (_e, g) => {
        dy.setValue(g.dy);
        setLineY(lineFor(id, g.dy));
      },
      onPanResponderRelease: (_e, g) => {
        const to = dropIndex(state.current.ids, id, layouts.current, g.dy);
        end();
        state.current.onDrop(id, to);
      },
      onPanResponderTerminate: end,
    });
    handlers.current.set(id, responder);
    return responder;
  };

  const onLayout = (id: string) => (e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    layouts.current.set(id, { y, height });
  };

  return { dragging, dy, lineY, handleFor, onLayout };
}
