import { useState } from "react";
import { Text, TextInput, View, type TextInputProps } from "react-native";
import type { AppPalette } from "@/theme/tokens";

/** Persistent border label, shared by compact form fields. */
export function OutlinedInput({ label, palette, style, onFocus, onBlur, ...props }: TextInputProps & { label: string; palette: AppPalette }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ flex: 1, minWidth: 0, marginTop: 8, borderWidth: 1, borderRadius: 8,
      borderColor: focused ? palette.primary : palette.border, backgroundColor: palette.surface }}>
      <Text pointerEvents="none" accessible={false} numberOfLines={1} style={{ position: "absolute", top: -8, left: 8, maxWidth: "92%", paddingHorizontal: 4,
        backgroundColor: palette.surface, color: focused ? palette.primary : palette.onSurfaceMuted, fontSize: 12, lineHeight: 16 }}>{label}</Text>
      <TextInput {...props} accessibilityLabel={props.accessibilityLabel || label}
        onFocus={event => { setFocused(true); onFocus?.(event); }}
        onBlur={event => { setFocused(false); onBlur?.(event); }}
        style={[style, { flex: 0, borderWidth: 0, borderRadius: 8, minHeight: 44, height: undefined, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4, color: palette.onSurface, backgroundColor: "transparent" }]} />
    </View>
  );
}
