import { useState } from "react";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { Text, TextInput, Menu } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Sheet } from "@/features/restaurant/components/Sheet";
import { useAppearance } from "@/theme/AppearanceProvider";

export type ItemGroupFilter = { value: string; options: { value: string; label: string }[]; onChange: (value: string) => void };
export function ItemGroupSelector({ value, options, onChange }: ItemGroupFilter) {
  const { palette } = useAppearance();
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rows = [{ value: "", label: "All Groups" }, ...options.filter(row => row.value)];
  const active = rows.find(row => row.value === value)?.label || value;
  const trigger = <Pressable accessibilityRole="button" accessibilityLabel={`Item groups: ${active}`} accessibilityState={{ expanded: open }}
    onPress={() => { setQuery(""); setOpen(true); }} style={{ minHeight: 44, minWidth: 44, maxWidth: 210, borderWidth: 1, borderRadius: 8, borderColor: value ? palette.primary : palette.border, backgroundColor: value ? palette.navSelected : palette.surface, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
    <MaterialCommunityIcons name="layers-outline" size={20} color={value ? palette.primary : palette.onSurfaceMuted} />
    {width >= 600 && <Text numberOfLines={1} style={{ flexShrink: 1 }}>Group: {active}</Text>}
    {value && width < 600 && <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: palette.primary }} />}
  </Pressable>;
  const content = <>
    <TextInput mode="outlined" autoFocus label="Search item groups" accessibilityLabel="Search item groups" value={query} onChangeText={setQuery} />
    {!rows.some(row => row.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())) && <Text style={{ padding: 12, color: palette.onSurfaceMuted }}>No matching groups</Text>}
    {rows.filter(row => row.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(row =>
      <Pressable key={row.value} accessibilityRole="radio" accessibilityState={{ selected: row.value === value }} onPress={() => { onChange(row.value); setOpen(false); }}
        style={{ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: palette.border }}>
        <Text style={{ flex: 1 }}>{row.label}</Text>{row.value === value && <MaterialCommunityIcons name="check" size={20} color={palette.primary} />}
      </Pressable>)}
  </>;
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
    {width >= 600 ? <Menu visible={open} onDismiss={() => setOpen(false)} anchor={trigger} contentStyle={{ width: 280, padding: 12 }}><ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">{content}</ScrollView></Menu> : trigger}
    {value && <Pressable accessibilityRole="button" accessibilityLabel={`Clear item group: ${active}`} onPress={() => onChange("")} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name="close" color={palette.primary} size={18} /></Pressable>}
    {width < 600 && <Sheet visible={open} keyboardAware title="Item groups" onClose={() => setOpen(false)}>{content}</Sheet>}
  </View>;
}
