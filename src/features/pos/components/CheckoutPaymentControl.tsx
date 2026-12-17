import { Pressable, TextInput, View, useWindowDimensions } from "react-native";
import { Text } from "react-native-paper";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSellingPalette } from "@/theme/useSellingPalette";
import { radii, spacing, typography } from "@/theme/tokens";

/** Presentation only: each workspace owns allocation, validation and gateway state. */
export function CheckoutPaymentControl({ mode, amount, currency, placeholder = "0.00", disabled = false,
  selected = false, onChange, onAllocate }: {
  mode: string; amount: string; currency: string; placeholder?: string; disabled?: boolean;
  selected?: boolean; onChange: (value: string) => void; onAllocate: () => void;
}) {
  const palette = useSellingPalette();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 280;
  const wide = width >= 900;
  return <View style={{ flexDirection: stacked ? "column" : "row", gap: spacing.xs, marginTop: spacing.sm, opacity: disabled ? 0.5 : 1 }}>
    <View style={{ flex: stacked ? 0 : 7, minWidth: 0, minHeight: 48, flexDirection: "row", alignItems: "center",
      borderWidth: 1, borderColor: palette.border, borderRadius: radii.md, backgroundColor: palette.surfaceContainer, paddingLeft: spacing.sm }}>
      <Text numberOfLines={1} style={{ position: "absolute", top: -9, left: spacing.sm, maxWidth: "90%", paddingHorizontal: spacing.xs,
        backgroundColor: palette.surfaceContainer, color: palette.onSurfaceMuted, fontSize: typography.size.tiny }}>{mode}</Text>
      <Text style={{ color: palette.onSurfaceMuted, fontSize: typography.size.tiny }}>{currency}</Text>
      <TextInput accessibilityLabel={`${mode} amount`} accessibilityState={{ disabled }} editable={!disabled}
        inputMode="decimal" keyboardType="decimal-pad" value={amount} placeholder={placeholder}
        placeholderTextColor={palette.onSurfaceMuted} onChangeText={value => { if (!disabled) onChange(value); }}
        style={{ flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: spacing.sm, color: palette.onSurface,
          fontSize: typography.size.body, fontVariant: ["tabular-nums"], textAlign: "right" }} />
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={`Allocate all to ${mode}`} accessibilityState={{ disabled, selected }} disabled={disabled}
      onPress={() => { if (!disabled) onAllocate(); }} style={{ flex: stacked ? 0 : 3, minWidth: 44, minHeight: 48, justifyContent: "center", alignItems: "center",
        padding: spacing.xs, borderWidth: 1, borderRadius: radii.md, borderColor: selected ? palette.primary : palette.border,
        backgroundColor: selected ? palette.navSelected : palette.surfaceContainerHigh }}>
      {wide ? <Text style={{ color: selected ? palette.primary : palette.onSurface, textAlign: "center", fontFamily: typography.fontFamily.semibold }}>{mode}</Text>
        : <MaterialCommunityIcons name="check" size={20} color={selected ? palette.primary : palette.onSurface} />}
    </Pressable>
  </View>;
}
