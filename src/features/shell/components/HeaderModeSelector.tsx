import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, Text } from "react-native";
import { Menu } from "react-native-paper";
import { useAppearance } from "@/theme/AppearanceProvider";

export type HeaderMode = { label: string; value: string; options: { value: string; label: string }[]; disabled?: boolean; onChange: (value: string) => void };
export function HeaderModeSelector({ label, value, options, disabled, onChange }: HeaderMode) {
  const { palette } = useAppearance();
  const [open, setOpen] = useState(false);
  const locked = disabled || options.length < 2;
  return <Menu visible={open && !locked} onDismiss={() => setOpen(false)} anchor={
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${options.find(row => row.value === value)?.label || value}`}
      accessibilityState={{ disabled: Boolean(locked), expanded: open && !locked }} disabled={locked} onPress={() => setOpen(true)}
      style={{ minHeight: 44, maxWidth: 190, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surfaceContainer, flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, fontWeight: "500", color: palette.onSurface }}>{options.find(row => row.value === value)?.label || value}</Text>
      <MaterialCommunityIcons name="chevron-down" size={20} color={palette.onSurfaceMuted} />
    </Pressable>}>
    {options.map(row => <Menu.Item key={row.value} title={row.label} onPress={() => { setOpen(false); onChange(row.value); }} />)}
  </Menu>;
}
