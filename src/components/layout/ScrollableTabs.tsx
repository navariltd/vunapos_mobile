import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSellingPalette } from "@/theme/useSellingPalette";

export function ScrollableTabs({ tabs, active, onSelect, testID }: {
  tabs: { id: string; label: string }[]; active: string; onSelect: (id: string) => void; testID?: string;
}) {
  const palette = useSellingPalette();
  const ref = useRef<ScrollView>(null);
  const [offset, setOffset] = useState(0), [width, setWidth] = useState(0), [contentWidth, setContentWidth] = useState(0);
  const [layouts, setLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const record = useCallback((id: string, layout: { x: number; width: number }) => {
    setLayouts(current => current[id]?.x === layout.x && current[id]?.width === layout.width ? current : { ...current, [id]: layout });
  }, []);
  useEffect(() => {
    const layout = layouts[active];
    if (layout && width && contentWidth) ref.current?.scrollTo({ x: Math.max(0, Math.min(contentWidth - width, layout.x + (layout.width - width) / 2)), animated: false });
  }, [active, layouts, width, contentWidth]);
  return <View style={{ flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderColor: palette.borderSubtle, backgroundColor: palette.surface }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Scroll tabs left" disabled={offset <= 1} onPress={() => ref.current?.scrollTo({ x: Math.max(0, offset - width * 0.7), animated: true })} style={{ width: 44, height: 48, alignItems: "center", justifyContent: "center", opacity: offset <= 1 ? 0.3 : 1 }}><MaterialCommunityIcons name="chevron-left" size={20} color={palette.onSurface}/></Pressable>
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} testID={testID} style={{ flex: 1 }} onLayout={event => setWidth(event.nativeEvent.layout.width)} onContentSizeChange={setContentWidth} onScroll={event => setOffset(event.nativeEvent.contentOffset.x)} scrollEventThrottle={32}>
      <View accessibilityRole="tablist" style={{ flexDirection: "row" }}>{tabs.map(tab => <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: active === tab.id }} onPress={() => onSelect(tab.id)} onLayout={event => record(tab.id, event.nativeEvent.layout)} style={{ minHeight: 48, paddingHorizontal: 16, justifyContent: "center", borderBottomWidth: 2, borderBottomColor: active === tab.id ? palette.primary : palette.surface }}>
        <Text style={{ fontSize: 14, fontWeight: "600", color: active === tab.id ? palette.primary : palette.onSurfaceMuted }}>{tab.label}</Text>
      </Pressable>)}</View>
    </ScrollView>
    <Pressable accessibilityRole="button" accessibilityLabel="Scroll tabs right" disabled={offset + width >= contentWidth - 1} onPress={() => ref.current?.scrollTo({ x: Math.max(0, Math.min(contentWidth - width, offset + width * 0.7)), animated: true })} style={{ width: 44, height: 48, alignItems: "center", justifyContent: "center", opacity: offset + width >= contentWidth - 1 ? 0.3 : 1 }}><MaterialCommunityIcons name="chevron-right" size={20} color={palette.onSurface}/></Pressable>
  </View>;
}
