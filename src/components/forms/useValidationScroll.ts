import { useRef } from "react";
import { View } from "react-native";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";

/** Measure against scroll content, not the viewport or a nested section's origin. */
export function useValidationScroll() {
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const targets = useRef<Record<string, View | null>>({});
  const targetRef = (key: string) => (view: View | null) => { targets.current[key] = view; };
  const reveal = (key: string) => {
    requestAnimationFrame(() => {
      const scroll = scrollRef.current;
      const target = targets.current[key];
      const content = scroll?.getInnerViewNode();
      if (!scroll || !target || !content) return;
      target.measureLayout(content, (_x, y) => scroll.scrollTo({ y: Math.max(0, y - 12), animated: true }), () => undefined);
    });
  };
  return { scrollRef, targetRef, reveal };
}
