import { useState, type Ref } from "react";
import { Text, TextInput, View, type TextInputProps } from "react-native";
import type { AppPalette } from "@/theme/tokens";

/** Persistent border label, shared by compact form fields. */
export function OutlinedInput({ label, palette, style, onFocus, onBlur, required, error, inputRef, ...props }: TextInputProps & { label: string; palette: AppPalette; required?: boolean; error?: string; inputRef?: Ref<TextInput> }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
    <View style={{ marginTop: 8, borderWidth: 1, borderRadius: 8,
      borderColor: error ? palette.error : focused ? palette.primary : palette.border, backgroundColor: palette.surface }}>
      <Text pointerEvents="none" accessible={false} numberOfLines={1} style={{ position: "absolute", top: -8, left: 8, maxWidth: "92%", paddingHorizontal: 4,
        backgroundColor: palette.surface, color: error ? palette.error : focused ? palette.primary : palette.onSurfaceMuted, fontSize: 12, lineHeight: 16 }}>{label}{required ? " *" : ""}</Text>
      <TextInput {...props} ref={inputRef} accessibilityLabel={props.accessibilityLabel || label}
        accessibilityHint={error || props.accessibilityHint || (required ? "Required" : undefined)}
        onFocus={event => { setFocused(true); onFocus?.(event); }}
        onBlur={event => { setFocused(false); onBlur?.(event); }}
        style={[style, { flex: 0, borderWidth: 0, borderRadius: 8, minHeight: 44, height: undefined, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4, color: palette.onSurface, backgroundColor: "transparent" }]} />
    </View>
    {error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: palette.error, fontSize: 12, marginTop: 4 }}>{error}</Text>}
    </View>
  );
}
